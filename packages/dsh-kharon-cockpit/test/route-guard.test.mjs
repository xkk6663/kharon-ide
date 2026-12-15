import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerOnce, registeredKeys } from '../src/route-guard.mjs'

function fakeHost() {
  const calls = []
  const disposes = []
  return {
    calls,
    disposes,
    webServer: {
      register(route) {
        calls.push(route)
        return () => disposes.push(route.path)
      },
    },
    logger: { warn: (m) => calls.push({ warn: m }) },
  }
}

const route = { kind: 'prefix', path: '/kharon/api', handler: () => {} }

test('同一个 ctx 上同一条路由只注册一次（重复 apply 不撞 duplicate route）', () => {
  const ctx = {}
  const host = fakeHost()
  const a = registerOnce(ctx, host, route)
  const b = registerOnce(ctx, host, route)

  assert.equal(a.registered, true)
  assert.equal(b.registered, false)
  assert.equal(host.calls.length, 1)
  assert.deepEqual(registeredKeys(ctx), ['prefix:/kharon/api'])
})

test('引用计数：两次 dispose 才真正摘掉', () => {
  const ctx = {}
  const host = fakeHost()
  const a = registerOnce(ctx, host, route)
  const b = registerOnce(ctx, host, route)

  a.dispose()
  assert.deepEqual(host.disposes, [])
  b.dispose()
  assert.deepEqual(host.disposes, ['/kharon/api'])
  assert.deepEqual(registeredKeys(ctx), [])
})

test('不同 ctx 互不影响（模块级 Set 会把第二个 ctx 误判成已注册）', () => {
  const hostA = fakeHost()
  const hostB = fakeHost()
  const a = registerOnce({}, hostA, route)
  const b = registerOnce({}, hostB, route)
  assert.equal(a.registered, true)
  assert.equal(b.registered, true)
  assert.equal(hostA.calls.length, 1)
  assert.equal(hostB.calls.length, 1)
})

test('register 抛错 → 降级不崩，且记下原因（插件仍要能装上）', () => {
  const ctx = {}
  const warns = []
  const host = {
    webServer: {
      register() {
        throw new Error('webserver: duplicate prefix route')
      },
    },
    logger: { warn: (m) => warns.push(m) },
  }
  const r = registerOnce(ctx, host, route)
  assert.equal(r.registered, false)
  assert.match(r.error, /duplicate/)
  assert.equal(warns.length, 1)
  assert.doesNotThrow(() => r.dispose())
  assert.deepEqual(registeredKeys(ctx), [])
})

test('dispose 幂等：重复调用不抛', () => {
  const ctx = {}
  const host = fakeHost()
  const r = registerOnce(ctx, host, route)
  r.dispose()
  assert.doesNotThrow(() => r.dispose())
})
