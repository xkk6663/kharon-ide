import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../src/index.mjs'
import { API_PREFIX } from '../src/routes.mjs'

/**
 * 宿主装配的冒烟测试：不需要 DSH 宿主，用一个形状相同的假 ctx 走一遍 apply()。
 * 目的不是验证平台行为，而是保证**接线**不会在加载时就炸
 * （`ctx.inject` / `ctx.effect` / `ctx.on` / `ctx.tools` 的调用顺序与可选依赖处理）。
 */

function makeIdeRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-apply-'))
  const ide = path.join(tmp, 'kharon-ide')
  fs.mkdirSync(path.join(ide, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(ide, 'services', 'elab', 'core', 'config.py'), '# marker\n')
  return ide
}

/** Windows 路径里全是正则元字符，断言前转义。 */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 把路由 handler 挂到真 http server 上，方便走完整请求链。 */
function serve(handler) {  const server = http.createServer((req, res) => {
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

function fakeCtx({ mcpManager = true, webServer = true, services = {} } = {}) {
  const toolDefs = []
  const guards = []
  const listeners = {}
  const effects = []
  const injected = []
  const mcpRegistered = []
  const routes = []
  const warns = []

  function makeScope(deps) {
    const scope = {
      logger: { info() {}, warn: (m) => warns.push(m) },
      effect(fn, label) {
        const off = fn()
        effects.push({ label, off })
        return () => {}
      },
    }
    if (deps.includes('mcpManager') && mcpManager) {
      scope.mcpManager = {
        list: () => [],
        register(name, entry) {
          mcpRegistered.push({ name, entry })
          return () => mcpRegistered.push({ disposed: name })
        },
      }
    }
    if (deps.includes('webServer') && webServer) {
      scope.webServer = {
        register(route) {
          routes.push(route)
          return () => routes.splice(routes.indexOf(route), 1)
        },
      }
    }
    return scope
  }

  const ctx = {
    logger: { info() {}, warn: (m) => warns.push(m) },
    // 插件读可选服务一律走 ctx.get（cordis 里直接读未 inject 的属性会抛错）
    get: (name) => services[name],
    tools: {
      register(def) {
        toolDefs.push(def)
        return () => toolDefs.splice(toolDefs.indexOf(def), 1)
      },
      guard(fn) {
        guards.push(fn)
        return () => guards.splice(guards.indexOf(fn), 1)
      },
      getAll() {
        return toolDefs
      },
    },
    on(event, fn) {
      ;(listeners[event] ||= []).push(fn)
      return () => {}
    },
    effect(fn, label) {
      const off = fn()
      effects.push({ label, off })
      return () => {}
    },
    inject(deps, cb) {
      injected.push(deps)
      cb(makeScope(deps))
      return {}
    },
  }

  return { ctx, toolDefs, guards, listeners, effects, injected, mcpRegistered, routes, warns }
}

test('engines.dsh 下限挡住会忽略路由 auth 的宿主（<0.2.3）', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg.engines.dsh.includes('0.2.3'), '下限必须是 0.2.3（首个认路由 auth 的版本）')
  assert.ok(!pkg.engines.dsh.includes('0.2.0') && !pkg.engines.dsh.includes('0.2.2'),
    '不能允许 0.2.0–0.2.2：它们会忽略 WebRoute.auth，路由等于裸奔')
})

test('根可解析：桥 + 闸 + 路由三件都接上，且不注册兜底工具', async () => {
  const t = fakeCtx()
  const ideRoot = makeIdeRoot()
  const dispose = apply(t.ctx, { ideRoot, port: 8399 })

  assert.deepEqual(t.injected, [['mcpManager'], ['webServer']])
  assert.equal(t.mcpRegistered.length, 1)
  assert.equal(t.mcpRegistered[0].name, 'kharon')
  const entry = t.mcpRegistered[0].entry
  assert.equal(entry.transport, 'stdio')
  assert.ok(entry.command.endsWith('kharon-mcp.cmd'))
  assert.ok(entry.args.includes('--no-autostart'), '必须恒带 --no-autostart')
  assert.ok(entry.args.includes('--url'))
  assert.equal(entry.cwd, ideRoot)
  assert.equal(entry.env.IDE_ROOT, ideRoot)
  assert.equal(entry.toolLoading, 'eager')

  assert.equal(t.routes.length, 2)
  assert.equal(t.routes[0].kind, 'prefix')
  assert.equal(t.routes[0].path, '/kharon/api')
  assert.equal(t.routes[0].auth, 'required')
  const face = t.routes.find((r) => r.kind === 'exact')
  assert.equal(face.path, '/kharon/api/toolface', '工具能力页必须是本地 exact 路由')
  assert.equal(face.auth, 'required')

  assert.equal(t.listeners['tools/pre-execute'].length, 1)
  assert.equal(t.listeners['tools/result'].length, 1)
  assert.equal(t.guards.length, 1)
  assert.ok(t.effects.some((e) => e.label === 'kharon:gate'))

  // 桥在 → 兜底工具必须为 0（永不双面并存）
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(t.toolDefs.length, 0)

  // guard 没有 denyReason → 不拦
  assert.equal(t.guards[0]({ name: 'mcp__kharon__kharon_status' }), undefined)
  assert.doesNotThrow(() => dispose())
})

test('根不可解析：不猜、不接桥、工具面整体拒绝；但路由仍注册（面板按会话解析根）', async () => {
  const t = fakeCtx()
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-plain-'))
  apply(t.ctx, { ideRoot: plain })

  assert.deepEqual(t.injected, [['webServer']], '桥不接（无根）；路由照常注册')
  assert.equal(t.mcpRegistered.length, 0)
  assert.equal(t.routes.length, 2, '前缀路由 + 工具能力页 exact 路由')

  const reason = t.guards[0]({ name: 'mcp__kharon__kharon_status' })
  assert.match(reason, /kharon 环境不可用/)
  assert.match(reason, /bootstrap/)
  // 别家插件的工具不受影响
  assert.equal(t.guards[0]({ name: 'read_file' }), undefined)

  // 无会话请求 → 503 no-ide-root，且**不拉起内核**
  const s = await serve(t.routes[0].handler)
  try {
    const res = await fetch(`${s.base}${API_PREFIX}/capabilities`)
    assert.equal(res.status, 503)
    assert.equal((await res.json()).code, 'no-ide-root')
  }
  finally {
    s.server.close()
  }
})

test('M2：会话根决定实例 —— 会话开在另一套环境时不复用默认根', async () => {
  const ide = makeIdeRoot()
  const other = makeIdeRoot()
  const t = fakeCtx({
    services: {
      sessions: { get: (id) => (id === 's1' ? { header: { cwd: other } } : undefined) },
    },
  })
  const dispose = apply(t.ctx, { ideRoot: ide, port: 8399 })

  const s = await serve(t.routes[0].handler)
  try {
    // 临时环境没有 venv → 内核托管会在「找解释器」这一步失败，错误里带着它选中的根。
    const noSession = await fetch(`${s.base}${API_PREFIX}/capabilities`)
    assert.equal(noSession.status, 503)
    assert.match((await noSession.json()).message, new RegExp(escapeRe(ide)))

    const withSession = await fetch(`${s.base}${API_PREFIX}/capabilities?sessionId=s1`)
    assert.equal(withSession.status, 503)
    assert.match((await withSession.json()).message, new RegExp(escapeRe(other)))
  }
  finally {
    s.server.close()
    dispose()
  }
})

test('无 mcp-manager：兜底工具注册（缺包只记 warn 不崩）', {
  // npm 7+ 会自动装 peerDependencies（@deepseek-ai/dsh-tools），本机/CI 装了包时
  // 这段"缺包"分支根本走不到 —— 那条契约由下面的 bridge 单测覆盖，这里只在真缺包时跑。
  skip: await import('@deepseek-ai/dsh-tools').then(() => '平台包在场（peer 被自动安装），缺包分支见 bridge 单测').catch(() => false),
}, async () => {
  const t = fakeCtx({ mcpManager: false })
  const ideRoot = makeIdeRoot()
  apply(t.ctx, { ideRoot })

  assert.equal(t.mcpRegistered.length, 0)
  // 平台包在本仓不存在 → 懒加载失败 → warn，插件仍然活着
  await new Promise((r) => setTimeout(r, 50))
  assert.ok(t.warns.some((m) => /兜底工具注册失败/.test(m)), `应记 warn，实际：${JSON.stringify(t.warns)}`)
  assert.equal(t.routes.length, 2, '路由与桥互不影响（前缀 + 工具能力页）')
})

test('兜底注册被拒（平台包缺失）：warn 一次、不占工具面、桥状态不可用', async () => {
  const { createBridge } = await import('../src/bridge.mjs')
  const warns = []
  const state = { bridge: null }
  const bridge = createBridge({
    state,
    buildEntry: () => ({}),
    registerFallback: () => Promise.reject(new Error("Cannot find package '@deepseek-ai/dsh-tools'")),
    logger: { warn: (m) => warns.push(m) },
  })

  bridge.attach({ mcpManager: null })
  await new Promise((r) => setTimeout(r, 30))

  const snap = bridge.snapshot()
  assert.equal(snap.fallback, false, '失败后不能假装有兜底工具')
  assert.equal(snap.bridge.mode, 'unavailable')
  assert.ok(warns.some((m) => /兜底工具注册失败/.test(m)), `应记 warn，实际：${JSON.stringify(warns)}`)
})

test('webServer 不在场：只少一条数据通道，桥与闸照常', () => {
  const t = fakeCtx({ webServer: false })
  apply(t.ctx, { ideRoot: makeIdeRoot() })
  assert.equal(t.routes.length, 0)
  assert.equal(t.mcpRegistered.length, 1)
  assert.equal(t.guards.length, 1)
})

test('config 开关：bridge=false 只表示默认不接，routes=false 不注册路由', () => {
  const t = fakeCtx()
  apply(t.ctx, { ideRoot: makeIdeRoot(), bridge: false, routes: false })
  assert.deepEqual(t.injected, [['mcpManager']], 'mcpManager 仍注入：设置页的 bridge-on 要能用')
  assert.equal(t.mcpRegistered.length, 0, 'bridge=false → 默认不注册')
  assert.equal(t.routes.length, 0, 'routes=false → 不注册任何路由')
})

// ── 工具能力页（M3/M4）：本地 exact 路由 + 两级热插拔 ────────────────────

async function withFaceRoute(t) {
  const route = t.routes.find((r) => r.kind === 'exact')
  const s = await serve(route.handler)
  return s
}

test('GET /kharon/api/toolface：只读快照（统计 / 分组 / 桥状态 / 审计尾）', async () => {
  const t = fakeCtx()
  const dispose = apply(t.ctx, { ideRoot: makeIdeRoot() })
  const s = await withFaceRoute(t)
  try {
    const res = await fetch(`${s.base}/kharon/api/toolface`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.equal(body.bridge.mode, 'registered')
    assert.equal(body.bridgeOnline, true)
    assert.equal(body.counts.bridged, 0, '假 ctx 没有桥工具，但快照不能炸')
    assert.ok(Array.isArray(body.groups) && body.groups.length === 3)
    assert.ok(body.entry.command.endsWith('kharon-mcp.cmd'))
    assert.deepEqual(body.entry.envKeys, ['ELAB_HOST', 'ELAB_ROOT', 'IDE_ROOT'])
    assert.ok(Array.isArray(body.audit))
  }
  finally {
    s.server.close()
    dispose()
  }
})

test('工具面只许 human：带 x-kharon-actor: agent 一律 403，并留痕', async () => {
  const ideRoot = makeIdeRoot()
  const t = fakeCtx()
  const dispose = apply(t.ctx, { ideRoot })
  const s = await withFaceRoute(t)
  try {
    const res = await fetch(`${s.base}/kharon/api/toolface`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-kharon-actor': 'agent',
        'x-kharon-action': 'bridge-off',
      },
      body: JSON.stringify({ action: 'bridge-off' }),
    })
    assert.equal(res.status, 403)
    assert.equal((await res.json()).code, 'human-only')
    assert.equal(t.mcpRegistered.filter((x) => x.disposed).length, 0, 'agent 的请求不能真关桥')

    const log = fs.readFileSync(path.join(ideRoot, '.work', 'dsh-toolface.log'), 'utf8')
    const last = JSON.parse(log.trim().split('\n').at(-1))
    assert.equal(last.actor, 'agent', 'agent 的尝试必须留痕')
    assert.equal(last.action, 'bridge-off')
    assert.match(String(last.result), /^rejected:/)
  }
  finally {
    s.server.close()
    dispose()
  }
})

test('bridge-off / bridge-on：disposer 即开关，幂等且状态回填', async () => {
  const t = fakeCtx({
    services: {
      mcpManager: {
        list: () => [],
        register: () => {
          t.mcpRegistered.push({ name: 'kharon' })
          return () => t.mcpRegistered.push({ disposed: 'kharon' })
        },
      },
    },
  })
  const dispose = apply(t.ctx, { ideRoot: makeIdeRoot() })
  const s = await withFaceRoute(t)
  const post = (action) => fetch(`${s.base}/kharon/api/toolface`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  try {
    const off = await post('bridge-off')
    assert.equal(off.status, 200)
    const offBody = await off.json()
    assert.equal(offBody.result.changed, true)
    assert.equal(t.mcpRegistered.filter((x) => x.disposed === 'kharon').length >= 1, true)

    const offAgain = await post('bridge-off')
    assert.equal((await offAgain.json()).result.changed, false, '重复关桥必须幂等')

    const on = await post('bridge-on')
    const onBody = await on.json()
    assert.equal(onBody.result.changed, true)
    assert.equal(onBody.result.mode, 'registered')
    const onAgain = await post('bridge-on')
    assert.equal((await onAgain.json()).result.changed, false, '重复开桥必须幂等')
  }
  finally {
    s.server.close()
    dispose()
  }
})

test('restrict：只许本插件工具；以 agent.ctx 为准逐台挂 deny', async () => {
  const restricted = []
  const agent = {
    ctx: {
      tools: {
        restrict(filter) {
          restricted.push(filter)
          return () => restricted.push({ disposed: true })
        },
      },
    },
  }
  const t = fakeCtx({
    services: {
      agents: { list: () => [agent] },
    },
  })
  const dispose = apply(t.ctx, { ideRoot: makeIdeRoot() })
  const s = await withFaceRoute(t)
  const post = (body) => fetch(`${s.base}/kharon/api/toolface`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  try {
    const bad = await post({ action: 'restrict', deny: ['read_file'] })
    assert.equal(bad.status, 400)
    assert.equal((await bad.json()).code, 'foreign-tool')

    const empty = await post({ action: 'restrict', deny: [] })
    assert.equal(empty.status, 400, '空过滤器必须拒绝（要放开用 reset）')

    const ok = await post({ action: 'restrict', deny: ['mcp__kharon__kharon_projects'] })
    assert.equal(ok.status, 200)
    assert.deepEqual(restricted[0], { deny: ['mcp__kharon__kharon_projects'] })

    const reset = await post({ action: 'reset' })
    assert.equal(reset.status, 200)
    assert.equal(restricted.some((x) => x && x.disposed === true), true, 'reset 必须释放 restrict')
  }
  finally {
    s.server.close()
    dispose()
  }
})

test('工具能力页的坏输入：未知动作 400、非 JSON 400、PUT 405', async () => {
  const t = fakeCtx()
  const dispose = apply(t.ctx, { ideRoot: makeIdeRoot() })
  const s = await withFaceRoute(t)
  const post = (body, headers = { 'Content-Type': 'application/json' }) =>
    fetch(`${s.base}/kharon/api/toolface`, { method: 'POST', headers, body })
  try {
    assert.equal((await post(JSON.stringify({ action: 'nope' }))).status, 400)
    assert.equal((await post('not-json')).status, 400)
    assert.equal((await post(JSON.stringify({}))).status, 400)
    const put = await fetch(`${s.base}/kharon/api/toolface`, { method: 'PUT' })
    assert.equal(put.status, 405)
  }
  finally {
    s.server.close()
    dispose()
  }
})
