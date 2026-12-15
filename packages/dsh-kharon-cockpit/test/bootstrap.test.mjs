import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  MANUAL_COMMAND,
  OFFLINE_ENV,
  TAIL_LINES,
  createBootstrap,
  createBootstrapHandler,
  parsePlan,
  plan,
  probe,
} from '../src/bootstrap.mjs'
import { matchAllowed, matchLocal } from '../src/allowlist.mjs'
import { API_PREFIX, createApiHandler } from '../src/routes.mjs'

// ── 造树 / 假 spawn ─────────────────────────────────────────────────

/** 一个「能跑 bootstrap」的 IDE 根：只差 venv 与工作区（这正是首次打开的样子）。 */
function makeIdeRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-boot-'))
  fs.mkdirSync(path.join(tmp, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(tmp, 'services', 'elab', 'core', 'config.py'), '# marker\n')
  return tmp
}

function fakeChild(pid = 9001) {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.pid = pid
  child.exitCode = null
  return child
}

/**
 * 假 spawn：
 *   - `taskkill` 一律给个哑进程（收尾路径不真杀）；
 *   - 其它（python）按 `script(args)` 返回 `{out, code, stderr}` 回放。
 */
function fakeSpawn(script) {
  const calls = []
  const impl = (cmd, args = []) => {
    calls.push({ cmd, args })
    if (cmd === 'taskkill') return fakeChild(1)
    const plan = script(args) || {}
    const child = fakeChild()
    setTimeout(() => {
      for (const chunk of plan.out || []) child.stdout.emit('data', Buffer.from(chunk))
      for (const chunk of plan.stderr || []) child.stderr.emit('data', Buffer.from(chunk))
      child.exitCode = plan.code ?? 0
      child.emit('exit', plan.code ?? 0)
    }, 0)
    return child
  }
  impl.calls = calls
  return impl
}

async function waitFor(check, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return false
}

/** 内核 `bootstrap --full --dry-run` 的真实输出形状（逐字照抄，只缩小体量）。 */
const PLAN_LINES = [
  '[kharon] 计划（--dry-run：不发网络请求、不写任何文件）；通道=pinned',
  '  [ok] venv       C:/ide/.deps/venv/Scripts/python.exe',
  '  [!!] workspace  C:/zephyr-workspace',
  '[kharon] 环境包 win32-x64 → C:/Users/x/.kharon/env（2 个工具，全量约 1300 MB）',
  '  - zephyr-sdk 0.16.8  已装=是 需下载=否（约 1000 MB）',
  '      url : https://example.invalid/zephyr-sdk.7z',
  '      落点: C:/Users/x/.kharon/env/win32-x64/zephyr-sdk（需人工运行安装器）',
  '  - arm-gcc 13.3.1  已装=否 需下载=是（约 300 MB）',
  '      url : https://example.invalid/arm-gcc.zip',
  '      落点: C:/Users/x/.kharon/env/win32-x64/arm-gcc',
]

const fastKernel = () => ({ ideRoot: makeIdeRoot(), pythonPath: 'python' })

// ── 1. probe：判据就是文件系统事实，不猜 ─────────────────────────────

test('probe：IDE 根在、venv 没建 → 三行状态分别是 就绪 / 缺失 / 缺失', () => {
  const ideRoot = makeIdeRoot()
  const info = probe({ ideRoot, pythonPath: 'python' })
  assert.equal(info.ok, true)
  assert.equal(info.runner, 'python')
  assert.equal(info.python.ok, false, '首次打开没有 .deps/venv —— 这正是「一键准备」要补的')
  assert.equal(info.workspace.ok, false)
  assert.deepEqual(info.rows.map((r) => r.id), ['kernel', 'python', 'workspace'])
  assert.equal(info.rows[0].ok, true)
  assert.match(info.rows[1].detail, /一键准备会创建/)
  assert.match(info.rows[2].detail, /\.west\/config|\.west\\config/)
})

test('probe：不是 kharon 环境 → ok:false + 可执行提示（不回落任意目录）', () => {
  const info = probe({ ideRoot: '' })
  assert.equal(info.ok, false)
  assert.equal(info.code, 'no-ide-root')
  assert.match(info.hint, /services\/elab\/core\/config\.py/)
  assert.equal(info.rows[0].ok, false)
})

// ── 2. plan：只读，逐行解析 ─────────────────────────────────────────

test('plan：按行返回 dry-run 输出，并解析出通道 / 环境包 n/m / 待下载体积', async () => {
  const spawnImpl = fakeSpawn(() => ({ out: PLAN_LINES, code: 0 }))
  const body = await plan({ ideRoot: makeIdeRoot(), pythonPath: 'python' }, { spawnImpl })

  assert.equal(body.ok, true)
  assert.equal(body.command, MANUAL_COMMAND)
  assert.equal(body.plan.lineCount, PLAN_LINES.length, '行数必须与内核输出一致')
  assert.equal(body.plan.lines.length, PLAN_LINES.length)
  assert.equal(body.plan.channel, 'pinned')
  assert.equal(body.plan.packs.total, 2)
  assert.equal(body.plan.packs.ready, 1)
  assert.equal(body.plan.packs.needDownload, 1)
  assert.equal(body.plan.packs.pendingMB, 300)
  assert.deepEqual(body.plan.packs.manual, ['zephyr-sdk'], 'SDK 是 .7z：必须如实标成人工步骤')

  // 四行状态：前三行优先用**内核自己打印的**那一行（venv 在 dry-run 里是 [ok]）。
  assert.deepEqual(body.status.rows.map((r) => r.id), ['kernel', 'python', 'workspace', 'packs'])
  assert.equal(body.status.rows[1].ok, true)
  assert.equal(body.status.rows[2].ok, false)
  assert.match(body.status.rows[3].detail, /^1\/2 就绪/)
  assert.match(body.status.rows[3].detail, /待下载 1（约 300 MB）/)
  assert.equal(body.status.ok, false, '有待下载项就不算就绪')
})

test('plan：非 0 退出码原样带出（不把失败当空计划）', async () => {
  const spawnImpl = fakeSpawn(() => ({ out: ['[kharon] 环境包清单不可用\n'], stderr: ['修复：改 envpacks.json\n'], code: 2 }))
  const body = await plan({ ideRoot: makeIdeRoot(), pythonPath: 'python' }, { spawnImpl })
  assert.equal(body.ok, false)
  assert.equal(body.plan.code, 2)
  assert.match(body.message, /退出码 2/)
  assert.match(body.status.rows[3].detail, /计划读取失败/)
  assert.ok(body.plan.lines.some((l) => l.includes('环境包清单不可用')), 'stderr 也要进尾部（合并流）')
})

test('parsePlan：没有计划行时给空结构（不抛、不猜）', () => {
  const parsed = parsePlan([])
  assert.equal(parsed.channel, '')
  assert.equal(parsed.packs.total, 0)
  assert.equal(parsed.packs.ready, 0)
  assert.deepEqual(parsed.steps, {})
})

// ── 3. start：环形缓冲 + 退出码 ─────────────────────────────────────

test('start：进度尾部只留最近 200 行，退出 0 → ok', async () => {
  const out = Array.from({ length: TAIL_LINES + 50 }, (_, i) => `[kharon] 第 ${i + 1} 行\n`)
  const boot = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out, code: 0 })) })
  const started = boot.start(fastKernel())

  assert.equal(started.ok, true)
  assert.equal(started.job.status, 'running')
  assert.ok(await waitFor(() => boot.status(started.job.id).status !== 'running'))

  const snap = boot.status(started.job.id)
  assert.equal(snap.status, 'ok')
  assert.equal(snap.code, 0)
  assert.equal(snap.lineCount, TAIL_LINES + 50, '总行数照实报')
  assert.equal(snap.lines.length, TAIL_LINES, '环形缓冲上限 200 行')
  assert.equal(snap.lines.at(-1), `[kharon] 第 ${TAIL_LINES + 50} 行`, '留下的必须是尾部')
  boot.dispose()
})

test('start：非 0 退出码 → failed + code（面板据此显示最后 5 行）', async () => {
  const boot = createBootstrap({
    spawnImpl: fakeSpawn(() => ({
      out: ['[kharon] 下载 zephyr-sdk 0.16.8 → C:/tmp/zephyr-sdk.7z\n'],
      stderr: ['[kharon] ✗ Zephyr SDK: 下载失败：URLError\n'],
      code: 3,
    })),
  })
  const started = boot.start(fastKernel())
  assert.ok(await waitFor(() => boot.status(started.job.id).status !== 'running'))
  const snap = boot.status(started.job.id)
  assert.equal(snap.status, 'failed')
  assert.equal(snap.code, 3)
  assert.ok(snap.lines.at(-1).includes('下载失败'), 'stderr 必须同样进缓冲')
  boot.dispose()
})

test('start：同一时间只允许一轮（第二轮 busy，带出当前 job 的 id）', async () => {
  const boot = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out: ['[kharon] 跑着\n'], code: 0 })) })
  const first = boot.start(fastKernel())
  const second = boot.start(fastKernel())
  assert.equal(second.ok, false)
  assert.equal(second.code, 'busy')
  assert.equal(second.job.id, first.job.id)
  await waitFor(() => boot.status(first.job.id).status !== 'running')
  boot.dispose()
})

// ── 4/5. 本地路由：只读 200、缺 confirm 400、离线 409 ────────────────

/** 挂一个真实的 `createApiHandler`（含 allowlist 与本地派发），内核解析故意抛错。 */
async function withRoute(bootstrap, fn) {
  const handler = createApiHandler({
    resolveBaseUrl: async () => {
      throw new Error('本地端点不该拉起内核')
    },
    local: createBootstrapHandler({
      bootstrap,
      resolveKernel: async () => fastKernel(),
    }),
  })
  const server = http.createServer((req, res) => {
    handler(req, res).catch((err) => {
      res.statusCode = 500
      res.end(String(err))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    return await fn({ base, url: (p = '') => `${base}${API_PREFIX}/bootstrap${p}` })
  }
  finally {
    server.close()
  }
}

test('白名单：bootstrap 是本地端点，绝不进内核反代表', () => {
  assert.equal(matchAllowed('GET', 'bootstrap'), false)
  assert.equal(matchAllowed('POST', 'bootstrap'), false)
  assert.equal(matchLocal('GET', 'bootstrap'), true)
  assert.equal(matchLocal('POST', 'bootstrap'), true)
  assert.equal(matchLocal('DELETE', 'bootstrap'), false)
  assert.equal(matchLocal('GET', 'capabilities'), false, '本地表不能顺手放行内核端点')
})

test('GET /kharon/api/bootstrap 恒 200（ok:false 也是可展示状态），且不拉起内核', async () => {
  const bootstrap = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out: PLAN_LINES, code: 0 })) })
  try {
    await withRoute(bootstrap, async ({ url }) => {
      const res = await fetch(url())
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.equal(body.ok, true)
      assert.equal(body.status.rows.length, 4)
      assert.ok(Array.isArray(body.plan.lines))
      assert.equal(typeof body.command, 'string')
    })
  }
  finally {
    bootstrap.dispose()
  }
})

test('GET ?job=<id>：给出尾部；不存在的 job → 404', async () => {
  const bootstrap = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out: ['[kharon] 一行\n'], code: 0 })) })
  try {
    await withRoute(bootstrap, async ({ url }) => {
      const started = await fetch(url(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      assert.equal(started.status, 200)
      const { job } = await started.json()
      assert.ok(job.id)

      await waitFor(() => bootstrap.status(job.id).status !== 'running')
      const res = await fetch(url(`?job=${encodeURIComponent(job.id)}`))
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.equal(body.job.id, job.id)

      const missing = await fetch(url('?job=bs-nope'))
      assert.equal(missing.status, 404)
      assert.equal((await missing.json()).code, 'job-not-found')
    })
  }
  finally {
    bootstrap.dispose()
  }
})

test('POST 缺 confirm → 400 confirm-required，并把「为什么要确认」写进 hint', async () => {
  const bootstrap = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out: [], code: 0 })) })
  try {
    await withRoute(bootstrap, async ({ url }) => {
      for (const body of [{}, { confirm: 'yes' }, { confirm: 1 }, { confirm: false }]) {
        const res = await fetch(url(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        assert.equal(res.status, 400, `confirm=${JSON.stringify(body.confirm)} 必须被拒`)
        const payload = await res.json()
        assert.equal(payload.code, 'confirm-required')
        assert.equal(payload.level, 'L2', '定级来自 policy.mjs 的 LOCAL_LEVELS')
        assert.match(payload.hint, /1\.4 GB/)
        assert.match(payload.hint, /kharon\.local\.yaml/)
        assert.equal(payload.command, MANUAL_COMMAND)
      }
      assert.deepEqual(bootstrap.jobs(), [], '被拒的请求不能留下 job')
    })
  }
  finally {
    bootstrap.dispose()
  }
})

test('KHARON_OFFLINE=1：拒绝启动（plan 仍只读可用）', async () => {
  const bootstrap = createBootstrap({ spawnImpl: fakeSpawn(() => ({ out: PLAN_LINES, code: 0 })) })
  const saved = process.env[OFFLINE_ENV]
  process.env[OFFLINE_ENV] = '1'
  try {
    await withRoute(bootstrap, async ({ url }) => {
      const res = await fetch(url(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      assert.equal(res.status, 409)
      const body = await res.json()
      assert.equal(body.code, 'offline')
      assert.match(body.hint, /KHARON_OFFLINE=1/)
      assert.deepEqual(bootstrap.jobs(), [], '离线时一个进程都不许起')
    })
  }
  finally {
    if (saved === undefined) delete process.env[OFFLINE_ENV]
    else process.env[OFFLINE_ENV] = saved
    bootstrap.dispose()
  }
})
