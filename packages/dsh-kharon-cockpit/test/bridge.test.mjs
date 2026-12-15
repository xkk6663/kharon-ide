import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SERVER_NAME, createBridge } from '../src/bridge.mjs'

function setup({ list = [], registerImpl } = {}) {
  const state = {}
  const fallbackCalls = []
  const registered = []
  let fallbackLive = 0

  const bridge = createBridge({
    state,
    buildEntry: () => ({ transport: 'stdio', command: 'kharon-mcp.cmd', args: ['--no-autostart'] }),
    registerFallback: () => {
      fallbackCalls.push(1)
      fallbackLive += 1
      return [() => {
        fallbackLive -= 1
      }]
    },
    logger: { warn: () => {} },
  })

  const scope = {
    mcpManager: {
      list: () => list,
      register(name, entry) {
        registered.push({ name, entry })
        if (registerImpl) return registerImpl(name, entry)
        return () => {
          registered.push({ disposed: name })
        }
      },
    },
  }

  return { state, bridge, scope, registered, fallbackCalls, fallbackLive: () => fallbackLive }
}

test('正常注册：桥接上，兜底工具必须下线（永不双面并存）', () => {
  const t = setup()
  t.bridge.syncFallback()
  assert.equal(t.fallbackLive(), 1, '桥没接上之前先有兜底')

  const off = t.bridge.attach(t.scope)
  assert.equal(t.state.bridge.mode, 'registered')
  assert.equal(t.registered[0].name, SERVER_NAME)
  assert.deepEqual(t.registered[0].entry.args, ['--no-autostart'], '必须恒带 --no-autostart')
  assert.equal(t.fallbackLive(), 0, '桥在 → 兜底必须下线')
  assert.equal(t.state.fallback, false)

  off()
  assert.equal(t.state.bridge, null)
  // 撤桥不重新注册兜底：这个 disposer 在卸载期也会跑，再注册会留孤儿工具。
  assert.equal(t.fallbackLive(), 0)
  assert.deepEqual(t.registered.at(-1), { disposed: SERVER_NAME })
})

test('名字已被占用且在提供工具 → 复用那一台，不注册、不抛错', () => {
  const t = setup({ list: [{ name: SERVER_NAME, configured: true, status: { state: 'connected', toolCount: 12 } }] })
  const off = t.bridge.attach(t.scope)
  assert.equal(t.state.bridge.mode, 'reuse')
  assert.equal(t.registered.length, 0, '不该重复注册')
  assert.equal(t.fallbackLive(), 0)
  off()
  assert.equal(t.state.bridge, null)
  assert.equal(t.fallbackLive(), 0, '撤桥不重新注册兜底')
})

test('名字被占用但 disabled → 不能注册，退回兜底（agent 至少能探活）', () => {
  const t = setup({
    list: [{ name: SERVER_NAME, configured: true, status: { state: 'disabled' } }],
    registerImpl: () => {
      throw new Error('mcp-manager: server "kharon" is already configured or registered')
    },
  })
  t.bridge.attach(t.scope)
  assert.equal(t.state.bridge.mode, 'failed')
  assert.match(t.state.bridge.error, /already configured/)
  assert.equal(t.fallbackLive(), 1)
})

test('register 抛错（条目非法等）→ 记原因 + 兜底，插件不崩', () => {
  const t = setup({
    registerImpl: () => {
      throw new Error('mcp-manager: invalid entry')
    },
  })
  assert.doesNotThrow(() => t.bridge.attach(t.scope))
  assert.equal(t.state.bridge.mode, 'failed')
  assert.equal(t.fallbackLive(), 1)
})

test('mcp-manager 不在场 → unavailable + 兜底', () => {
  const t = setup()
  const off = t.bridge.attach({})
  assert.equal(t.state.bridge.mode, 'unavailable')
  assert.equal(t.fallbackLive(), 1)
  off()
})

test('list() 抛错 → 仍尝试注册（不因读失败就放弃）', () => {
  const state = {}
  const bridge = createBridge({
    state,
    buildEntry: () => ({ transport: 'stdio', command: 'x', args: ['--no-autostart'] }),
    registerFallback: () => [() => {}],
    logger: { warn: () => {} },
  })
  const off = bridge.attach({
    mcpManager: {
      list() {
        throw new Error('boom')
      },
      register: () => () => {},
    },
  })
  assert.equal(state.bridge.mode, 'registered')
  off()
})

test('snapshot 不自报工具清单（清单以 ctx.tools.getAll() 为准）', () => {
  const t = setup()
  t.bridge.attach(t.scope)
  const snap = t.bridge.snapshot()
  assert.equal(snap.server, SERVER_NAME)
  assert.equal(snap.bridge.mode, 'registered')
  assert.equal(snap.fallback, false)
  assert.deepEqual(snap.fallbackTools.sort(), ['kharon_projects', 'kharon_status'])
  assert.equal('tools' in snap, false)
})

test('dispose 幂等：重复调用不抛，且兜底被摘掉', () => {
  const t = setup()
  t.bridge.attach(t.scope)
  t.bridge.dispose()
  assert.doesNotThrow(() => t.bridge.dispose())
  assert.equal(t.fallbackLive(), 0)
  assert.equal(t.state.bridge, null)
})
