import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_PORT,
  HASH_PORT_MAX,
  HASH_PORT_MIN,
  createInstanceRegistry,
  deriveWorkspaceRoot,
  hashPort,
  instanceKey,
  isPortBusy,
  resolveDefaultRoot,
  resolveSessionRoot,
  rootCandidates,
  sessionRootSources,
} from '../src/roots.mjs'

/**
 * M2 根绑定的验收（§3.5.2 / §3.5.7 M2 行）：
 *   ① 从 `…/kharon` 与 `…/kharon/kharon-ide` 开会话 → 同一 IDE 根、同一实例；
 *   ② 从 `…/kharon/zephyr-workspace` 开会话 → 同一 IDE 根 + 显式 WORKSPACE_ROOTS，**仍复用实例**；
 *   ③ 打开无关目录 → 明确 `no-ide-root`，不猜、不拉起。
 */

/** 造一个真实形状的临时环境：tmp/kharon-ide + tmp/zephyr-workspace。 */
function makeEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-roots-'))
  const ide = path.join(tmp, 'kharon-ide')
  const ws = path.join(tmp, 'zephyr-workspace')
  fs.mkdirSync(path.join(ide, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(ide, 'services', 'elab', 'core', 'config.py'), '# marker\n')
  fs.mkdirSync(path.join(ws, '.west'), { recursive: true })
  fs.writeFileSync(path.join(ws, '.west', 'config'), '[manifest]\n')
  const plain = path.join(tmp, 'plain')
  fs.mkdirSync(plain, { recursive: true })
  // 「无关目录」必须**在仓库之外**：`tmp/plain` 的上一层就是仓根，会被 up-level 规则命中。
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-outside-'))
  return { tmp, ide, ws, plain, outside }
}

/** 只提供 `get()` 的假 ctx —— 插件读服务**必须**走 `ctx.get`（直接读属性会抛错）。 */
function fakeCtx({ sessions = {}, wd = {}, defaultDirectory, workspaceRegistry } = {}) {
  const services = {
    sessions: { get: (id) => sessions[id] },
    workingDirectory: { get: (s) => s?.wd, defaultDirectory },
    workspaceRegistry,
  }
  return { get: (name) => services[name] }
}

function fakeHost(root, port) {
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    disposed: false,
    status: () => ({ owned: false }),
    async dispose() {
      this.disposed = true
    },
  }
}

test('hashPort：稳定、落在 8340–8399，同键同端口', () => {
  const k = 'c:\\some\\ide'
  const a = hashPort(k)
  assert.equal(a, hashPort(k))
  assert.ok(a >= HASH_PORT_MIN && a <= HASH_PORT_MAX, `端口越界：${a}`)
  // 不同键不会恒等（弱断言：至少不是所有键都撞同一个）
  const seen = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => hashPort(s)))
  assert.ok(seen.size > 1)
})

test('deriveWorkspaceRoot：与内核同规则（兄弟工作区（唯一带工作区标记的目录）优先，否则 IDE_ROOT/west）', () => {
  const t = makeEnv()
  assert.equal(deriveWorkspaceRoot(t.ide), path.resolve(t.ws))
  // 没有兄弟工作区 → 回落 IDE_ROOT/west（内核不检查它存在）
  const lone = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-lone-'))
  const ide2 = path.join(lone, 'kharon-ide')
  fs.mkdirSync(path.join(ide2, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(ide2, 'services', 'elab', 'core', 'config.py'), '# marker\n')
  assert.equal(deriveWorkspaceRoot(ide2), path.resolve(ide2, 'west'))
})

test('instanceKey：显式工作区根 == 默认派生 → 退回纯 IDE 根（复用实例）', () => {
  const t = makeEnv()
  const fromIde = instanceKey({ ideRoot: t.ide, workspaceRoot: null })
  const fromWs = instanceKey({ ideRoot: t.ide, workspaceRoot: t.ws })
  assert.equal(fromIde, fromWs, '从工作区开会话必须命中同一台实例')

  // 偏离默认派生（一份 IDE 根配多份工作区）→ 组合键
  const other = path.join(t.tmp, 'other-workspace')
  const combined = instanceKey({ ideRoot: t.ide, workspaceRoot: other })
  assert.notEqual(combined, fromIde)
  assert.ok(combined.includes('\u0000'), '组合键必须带分隔符')
})

test('会话根候选：workingDirectory → header.cwd → workspaceRegistry → 默认目录', () => {
  const t = makeEnv()
  const ctx = fakeCtx({
    sessions: { s1: { wd: t.ide, header: { cwd: t.ws }, workspaceId: 'w1' } },
    workspaceRegistry: { get: (id) => (id === 'w1' ? { path: t.plain } : undefined) },
    defaultDirectory: t.tmp,
  })
  const srcs = sessionRootSources(ctx, 's1')
  assert.deepEqual(srcs.map((s) => s.source), ['session-wd', 'session-header', 'session-workspace', 'default-dir'])
  assert.equal(srcs[0].dir, t.ide)
  assert.equal(srcs[1].dir, t.ws)
  assert.equal(srcs[2].dir, t.plain)
  assert.equal(srcs[3].dir, t.tmp)
})

test('ctx 没有 get / 服务缺席：不抛错，返回空候选', () => {
  assert.deepEqual(sessionRootSources({}, 's1'), [])
  assert.deepEqual(sessionRootSources({ get: () => undefined }, 's1'), [])
  // get 抛错（未 inject 的服务）也不能让插件崩
  assert.deepEqual(sessionRootSources({ get: () => { throw new Error('not injected') } }, 's1'), [])
})

test('验收①：从仓根与 IDE 根开会话 → 同一 IDE 根、同一实例', () => {
  const t = makeEnv()
  const fromRepo = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { a: { header: { cwd: t.tmp } } } }),
    sessionId: 'a',
  })
  const fromIde = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { b: { header: { cwd: t.ide } } } }),
    sessionId: 'b',
  })
  assert.equal(fromRepo.ok, true)
  assert.equal(fromIde.ok, true)
  assert.equal(fromRepo.ideRoot, fromIde.ideRoot)
  assert.equal(fromRepo.from, 'repo')
  assert.equal(fromIde.from, 'ide')
  assert.equal(fromRepo.workspaceRoot, null)
  assert.equal(instanceKey(fromRepo), instanceKey(fromIde))
})

test('验收②：从工作区本身开会话 → 同一 IDE 根 + 显式 WORKSPACE_ROOTS，仍复用实例', () => {
  const t = makeEnv()
  const fromWs = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { c: { header: { cwd: t.ws } } } }),
    sessionId: 'c',
  })
  const fromIde = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { b: { header: { cwd: t.ide } } } }),
    sessionId: 'b',
  })
  assert.equal(fromWs.from, 'workspace')
  assert.equal(fromWs.ideRoot, fromIde.ideRoot)
  assert.equal(fromWs.workspaceRoot, path.resolve(t.ws), '只有这一档需要显式给 WORKSPACE_ROOTS')
  assert.equal(instanceKey(fromWs), instanceKey(fromIde), '必须复用同一台实例')
})

test('验收③：打开无关目录 → no-ide-root，不猜、不回落进程 cwd', () => {
  const t = makeEnv()
  const r = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { d: { header: { cwd: t.outside } } } }),
    sessionId: 'd',
    processCwd: t.ide, // 有会话时**不许**拿宿主进程 cwd 兜底
  })
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'no-ide-root')
  assert.match(r.hint, /bootstrap/)
  assert.equal(r.source, null)
})

test('会话根优先于插件配置（工程由 DSH 打开的工作区决定）', () => {
  const t = makeEnv()
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-other-'))
  const otherIde = path.join(other, 'kharon-ide')
  fs.mkdirSync(path.join(otherIde, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(otherIde, 'services', 'elab', 'core', 'config.py'), '# marker\n')

  const r = resolveSessionRoot({
    ctx: fakeCtx({ sessions: { s: { header: { cwd: t.ide } } } }),
    sessionId: 's',
    configuredRoot: otherIde,
  })
  assert.equal(r.ideRoot, path.resolve(t.ide))
  assert.equal(r.source, 'session-header')
})

test('候选去重 + 无会话时才用进程 cwd', () => {
  const t = makeEnv()
  const withSession = rootCandidates({
    ctx: fakeCtx({ sessions: { s: { wd: t.ide, header: { cwd: t.ide } } } }),
    sessionId: 's',
    configuredRoot: t.ide,
    processCwd: t.tmp,
  })
  assert.equal(withSession.length, 1, '同一条路径只留第一次出现')
  assert.equal(withSession[0].source, 'session-wd')

  const noSession = rootCandidates({
    ctx: fakeCtx({}),
    configuredRoot: t.ide,
    processCwd: t.tmp,
  })
  assert.deepEqual(noSession.map((c) => c.source), ['config', 'process-cwd'])
})

test('resolveDefaultRoot：config → env → 默认目录 → 进程 cwd（工具面用）', () => {
  const t = makeEnv()
  assert.equal(resolveDefaultRoot({ ctx: fakeCtx({}), processCwd: t.tmp }).ideRoot, path.resolve(t.ide))
  assert.equal(
    resolveDefaultRoot({ ctx: fakeCtx({}), configuredRoot: t.ide, processCwd: t.plain }).source,
    'config',
  )
  assert.equal(
    resolveDefaultRoot({ ctx: fakeCtx({ defaultDirectory: t.tmp }), processCwd: t.plain }).source,
    'default-dir',
  )
  assert.equal(resolveDefaultRoot({ ctx: fakeCtx({}), processCwd: t.outside }).ok, false)
})

test('登记簿：默认根固定 8334，其它键稳定哈希；并发 ensure 只造一台', async () => {
  const t = makeEnv()
  const made = []
  const registry = createInstanceRegistry({
    createHost: (root, port) => {
      const h = fakeHost(root, port)
      made.push({ root, port, h })
      return h
    },
    primaryRoot: { ok: true, ideRoot: t.ide, workspaceRoot: null },
    defaultPort: DEFAULT_PORT,
    isBusy: async () => false,
  })

  const a = await registry.ensure({ ok: true, ideRoot: t.ide, workspaceRoot: null })
  assert.equal(a.port, DEFAULT_PORT)
  assert.equal(a.host.baseUrl, `http://127.0.0.1:${DEFAULT_PORT}`)

  const other = path.join(t.tmp, 'other-workspace')
  const [b, c] = await Promise.all([
    registry.ensure({ ok: true, ideRoot: t.ide, workspaceRoot: other }),
    registry.ensure({ ok: true, ideRoot: t.ide, workspaceRoot: other }),
  ])
  assert.equal(b, c, '并发 ensure 同一个新键必须共用一个 in-flight')
  assert.equal(made.length, 2, '只该造两台（默认根 + 另一工作区）')
  assert.ok(b.port >= HASH_PORT_MIN && b.port <= HASH_PORT_MAX)
  assert.notEqual(b.port, DEFAULT_PORT, '8334 只留给默认根')

  // 同一键再 ensure → 同一台，端口不变
  const b2 = await registry.ensure({ ok: true, ideRoot: t.ide, workspaceRoot: other })
  assert.equal(b2.port, b.port)
  assert.equal(made.length, 2)

  assert.equal(registry.list().length, 2)
  assert.equal(registry.primaryKey(), instanceKey({ ideRoot: t.ide }))

  await registry.dispose()
  assert.ok(made.every((m) => m.h.disposed), '卸载必须回收每一台')
  await assert.rejects(() => registry.ensure({ ok: true, ideRoot: t.ide }), /已卸载/)
})

test('登记簿：哈希端口被占用 → 顺延；8334 被别的进程占了也不给非默认根', async () => {
  const t = makeEnv()
  const key = instanceKey({ ideRoot: t.ide, workspaceRoot: path.join(t.tmp, 'ws2') })
  const start = hashPort(key)
  const busy = new Set([start, start + 1])

  const registry = createInstanceRegistry({
    createHost: fakeHost,
    primaryRoot: { ok: true, ideRoot: path.join(t.tmp, 'primary-ide'), workspaceRoot: null },
    defaultPort: DEFAULT_PORT,
    isBusy: async (port) => busy.has(port),
  })
  const e = await registry.ensure({ ok: true, ideRoot: t.ide, workspaceRoot: path.join(t.tmp, 'ws2') })
  assert.equal(e.port, start + 2, '占用的端口必须顺延')
  assert.notEqual(e.port, DEFAULT_PORT)
})

test('登记簿：根不可用 → 直接抛可执行提示，不造实例', async () => {
  const registry = createInstanceRegistry({ createHost: () => assert.fail('不该造实例') })
  await assert.rejects(
    () => registry.ensure({ ok: false, reason: 'no-ide-root', hint: '先执行 kharon.cmd bootstrap' }),
    /bootstrap/,
  )
})

test('isPortBusy：没人听的端口 → false（不抛）', async () => {
  // 用一个几乎不可能被占用的端口
  assert.equal(await isPortBusy(1, 200), false)
})
