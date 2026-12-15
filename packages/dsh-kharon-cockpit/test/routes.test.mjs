import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import { DELETE_ALLOW, GET_ALLOW, POST_ALLOW, matchAllowed } from '../src/allowlist.mjs'
import { API_PREFIX, createApiHandler, forwardSearch } from '../src/routes.mjs'

function startUpstream() {
  const seen = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      seen.push({ method: req.method, url: req.url, headers: req.headers, body })
      if (req.url.startsWith('/api/events')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write('id: 1\ndata: 第一帧\n\n')
        res.write('id: 2\ndata: 第二帧\n\n')
        res.end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, url: req.url, method: req.method, body }))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

function startRoute(handler) {
  const server = http.createServer((req, res) => {
    handler(req, res).catch((err) => {
      res.statusCode = 500
      res.end(String(err))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

async function withServers(fn, { resolveBaseUrl } = {}) {
  const up = await startUpstream()
  const handler = createApiHandler({
    resolveBaseUrl: resolveBaseUrl || (async () => up.base),
  })
  const route = await startRoute(handler)
  try {
    return await fn({ up, route, url: (p) => `${route.base}${API_PREFIX}/${p}` })
  }
  finally {
    route.server.close()
    up.server.close()
  }
}

test('白名单规模与真实路由表同量级（不是随手写的几条）', () => {
  assert.ok(GET_ALLOW.size >= 40, `GET 白名单只有 ${GET_ALLOW.size} 条`)
  assert.ok(POST_ALLOW.size >= 40, `POST 白名单只有 ${POST_ALLOW.size} 条`)
  assert.deepEqual([...DELETE_ALLOW], ['debug/session'])
})

test('适配包写端点：6 条 pkg/* 全放行、未知包动作仍拒，且注入 actor', async () => {
  const allowed = ['install', 'remove', 'update', 'verify', 'market', 'activate']
  for (const name of allowed) {
    assert.equal(matchAllowed('POST', `pkg/${name}`), true, `pkg/${name} 必须放行`)
    assert.equal(matchAllowed('GET', `pkg/${name}`), false, `pkg/${name} 只有 POST`)
  }
  assert.equal(matchAllowed('POST', 'pkg/nope'), false, '未知包动作不能通配放行')

  await withServers(async ({ url, up }) => {
    const res = await fetch(url('pkg/install'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'zephyr-stm32' }),
    })
    assert.equal(res.status, 200, '面板 POST pkg/install 不能再是 404 unknown-endpoint')
    const body = JSON.parse(up.seen.at(-1).body)
    assert.equal(body.name, 'zephyr-stm32')
    assert.equal(body.actor, 'human', '适配包写动作必须带 actor，审计才能区分人 / agent')
  })
})

test('matchAllowed：方法 + 路径双门，空路径与未知方法一律拒', () => {
  assert.equal(matchAllowed('GET', 'capabilities'), true)
  assert.equal(matchAllowed('GET', 'workspaces/current/views/footprint'), true)
  assert.equal(matchAllowed('POST', 'workspaces/current/actions/status'), true)
  assert.equal(matchAllowed('GET', 'run'), false, 'run 是 POST-only')
  assert.equal(matchAllowed('POST', 'run'), true)
  assert.equal(matchAllowed('DELETE', 'debug/session'), true)
  assert.equal(matchAllowed('DELETE', 'project'), false)
  assert.equal(matchAllowed('GET', ''), false)
  assert.equal(matchAllowed('PUT', 'run'), false)
})

test('未知端点 → 404 unknown-endpoint（不通配反代）', async () => {
  await withServers(async ({ url }) => {
    const res = await fetch(url('nope/nope'))
    assert.equal(res.status, 404)
    const body = await res.json()
    assert.equal(body.code, 'unknown-endpoint')
  })
})

test('GET 打 POST-only 端点 → 404（不是 405，避免 agent 以为换方法就行）', async () => {
  await withServers(async ({ url }) => {
    const res = await fetch(url('run'))
    assert.equal(res.status, 404)
  })
})

test('不支持的方法 → 405 + Allow 头', async () => {
  await withServers(async ({ url }) => {
    const res = await fetch(url('capabilities'), { method: 'PUT' })
    assert.equal(res.status, 405)
    assert.equal(res.headers.get('allow'), 'GET, POST, DELETE')
  })
})

test('查询串原样透传，尾斜杠不影响匹配', async () => {
  await withServers(async ({ url, up }) => {
    const res = await fetch(url('plan/?project=f411&steps=build,flash'))
    assert.equal(res.status, 200)
    assert.equal(up.seen.at(-1).url, '/api/plan?project=f411&steps=build,flash')
  })
})

test('actor 注入：面板默认 human，工具层带内部头才是 agent', async () => {
  await withServers(async ({ url, up }) => {
    await fetch(url('run'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 'f411' }),
    })
    assert.equal(JSON.parse(up.seen.at(-1).body).actor, 'human')

    await fetch(url('run'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-kharon-actor': 'agent' },
      body: JSON.stringify({ project: 'f411' }),
    })
    assert.equal(JSON.parse(up.seen.at(-1).body).actor, 'agent')
  })
})

test('actor 只注入到需要它的端点（cancel 不注入）', async () => {
  await withServers(async ({ url, up }) => {
    await fetch(url('cancel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run: 'r-1' }),
    })
    const body = JSON.parse(up.seen.at(-1).body)
    assert.equal(body.actor, undefined)
    assert.equal(body.run, 'r-1')
  })
})

test('DELETE 关闭调试会话：允许且注入 actor', async () => {
  await withServers(async ({ url, up }) => {
    const res = await fetch(url('debug/session'), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ debug_session: 'd1' }),
    })
    assert.equal(res.status, 200)
    assert.equal(up.seen.at(-1).method, 'DELETE')
    assert.equal(JSON.parse(up.seen.at(-1).body).actor, 'human')
  })
})

test('非 JSON body 原样透传（不猜、不改写）', async () => {
  await withServers(async ({ url, up }) => {
    await fetch(url('serial'), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: 'raw-bytes',
    })
    assert.equal(up.seen.at(-1).body, 'raw-bytes')
    assert.match(up.seen.at(-1).headers['content-type'], /text\/plain/)
  })
})

test('SSE 字节级透传：id: 帧原样保留，Last-Event-ID 转给上游', async () => {
  await withServers(async ({ url, up }) => {
    const res = await fetch(url('events?run=r-1'), {
      headers: { Accept: 'text/event-stream', 'Last-Event-ID': '7' },
    })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/)
    assert.match(res.headers.get('cache-control') || '', /no-transform/)

    const text = await res.text()
    assert.ok(text.includes('id: 1\ndata: 第一帧\n\n'), '第一帧被重组或丢 id')
    assert.ok(text.includes('id: 2\ndata: 第二帧\n\n'), '第二帧被重组或丢 id')
    assert.equal(up.seen.at(-1).headers['last-event-id'], '7')
    assert.equal(up.seen.at(-1).url, '/api/events?run=r-1')
  })
})

test('workspaces/ 前缀型端点放行（读视图 / 写动作同一前缀）', async () => {
  await withServers(async ({ url, up }) => {
    const res = await fetch(url('workspaces/current/views/footprint?project=f411&depth=2'))
    assert.equal(res.status, 200)
    assert.equal(up.seen.at(-1).url, '/api/workspaces/current/views/footprint?project=f411&depth=2')

    const act = await fetch(url('workspaces/current/actions/status'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(act.status, 200)
    assert.equal(up.seen.at(-1).url, '/api/workspaces/current/actions/status')
  })
})

test('内核不可用（resolveBaseUrl 抛错）→ 503 host-unavailable', async () => {
  await withServers(
    async ({ url }) => {
      const res = await fetch(url('capabilities'))
      assert.equal(res.status, 503)
      const body = await res.json()
      assert.equal(body.code, 'host-unavailable')
      assert.match(body.message, /bootstrap/)
    },
    {
      resolveBaseUrl: async () => {
        throw new Error('找不到 kharon 的 Python 解释器；先执行 kharon.cmd bootstrap')
      },
    },
  )
})

test('上游不可达 → 502 upstream-error（不是 500）', async () => {
  const handler = createApiHandler({
    resolveBaseUrl: async () => 'http://127.0.0.1:1',
  })
  const route = await startRoute(handler)
  try {
    const res = await fetch(`${route.base}${API_PREFIX}/capabilities`)
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.equal(body.code, 'upstream-error')
  }
  finally {
    route.server.close()
  }
})

test('上游状态码原样回传（不吞 404/409）', async () => {
  const up = http.createServer((req, res) => {
    res.writeHead(409, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: '串口正被闭环占着' }))
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const handler = createApiHandler({
    resolveBaseUrl: async () => `http://127.0.0.1:${up.address().port}`,
  })
  const route = await startRoute(handler)
  try {
    const res = await fetch(`${route.base}${API_PREFIX}/serial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'hi' }),
    })
    assert.equal(res.status, 409)
    assert.match(await res.text(), /串口正被闭环占着/)
  }
  finally {
    route.server.close()
    up.close()
  }
})

// ── M2 会话绑定：sessionId 决定打哪一台实例，且不外泄给内核 ──────────────

test('sessionId 交给 resolveBaseUrl，且从转发查询串里摘掉（其余参数保持原始编码）', async () => {
  const up = await startUpstream()
  const seenSessions = []
  const handler = createApiHandler({
    resolveBaseUrl: async (sessionId) => {
      seenSessions.push(sessionId)
      return up.base
    },
  })
  const route = await startRoute(handler)
  try {
    const res = await fetch(`${route.base}${API_PREFIX}/plan?project=f411&steps=build,flash&sessionId=s-42`)
    assert.equal(res.status, 200)
    assert.deepEqual(seenSessions, ['s-42'])
    assert.equal(
      up.seen.at(-1).url,
      '/api/plan?project=f411&steps=build,flash',
      'sessionId 不能外泄给内核；逗号不能被重编成 %2C',
    )
  }
  finally {
    route.server.close()
    up.server.close()
  }
})

test('没带 sessionId → resolveBaseUrl 收到 undefined（回落默认根）', async () => {
  const seen = []
  await withServers(
    async ({ url }) => {
      await fetch(url('capabilities'))
      assert.deepEqual(seen, [undefined])
    },
    {
      resolveBaseUrl: async (sessionId) => {
        seen.push(sessionId)
        return 'http://127.0.0.1:1'
      },
    },
  )
})

test('内部头 x-kharon-session-id 同样认（查询串优先）', async () => {
  const seen = []
  await withServers(
    async ({ url }) => {
      await fetch(url('capabilities?sessionId=from-query'), {
        headers: { 'x-kharon-session-id': 'from-header' },
      })
      await fetch(url('capabilities'), { headers: { 'x-kharon-session-id': 'from-header' } })
      assert.deepEqual(seen, ['from-query', 'from-header'])
    },
    {
      resolveBaseUrl: async (sessionId) => {
        seen.push(sessionId)
        return 'http://127.0.0.1:1'
      },
    },
  )
})

test('会话根解析不出来 → 503 no-ide-root（不是 500，也不拉起内核）', async () => {
  await withServers(
    async ({ url }) => {
      const res = await fetch(url('capabilities?sessionId=s-1'))
      assert.equal(res.status, 503)
      const body = await res.json()
      assert.equal(body.code, 'no-ide-root')
      assert.match(body.message, /bootstrap/)
    },
    {
      resolveBaseUrl: async () => {
        throw Object.assign(new Error('当前目录不是 kharon 环境；先执行 kharon.cmd bootstrap'), {
          code: 'no-ide-root',
        })
      },
    },
  )
})

test('forwardSearch：只摘 sessionId，其余原样', () => {
  assert.equal(forwardSearch(''), '')
  assert.equal(forwardSearch('?'), '')
  assert.equal(forwardSearch('?sessionId=s'), '')
  assert.equal(forwardSearch('?a=1&sessionId=s&b=x,y'), '?a=1&b=x,y')
  assert.equal(forwardSearch('?sessionId=s&a=1'), '?a=1')
  assert.equal(forwardSearch('?steps=build%2Cflash'), '?steps=build%2Cflash')
})
