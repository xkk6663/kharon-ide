import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { COCKPIT_ERRORS, CockpitError, createCockpitClient } from '../src/cockpit.mjs'

/** @type {import('node:http').Server} */
let server
let baseUrl = ''
let closedPort = 0
let delayMs = 0

before(async () => {
  server = createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (delayMs > 0) {
      setTimeout(() => route(), delayMs)
      return
    }
    route()

    function route() {
      if (req.url === '/api/capabilities') {
        return send(200, {
          cockpit: { version: '4.0.0', dist_ready: true },
          schema_version: 1,
          python: { version: '3.12.14' },
          root: 'C:/ws/kharon-ide',
          steps: { all: ['doctor', 'build', 'flash', 'debug_verify', 'monitor'] },
          meta: { plans: [{ id: 'close', steps: ['build', 'flash'], requires_hardware: true }] },
          active_runs: [{ run: 'r-0a1b2c3d', project: 'f411_rtt', step: 'build' }],
          serial: {
            available: true,
            backend: 'pyserial',
            ports: [{ name: 'COM21', device: 'COM21', desc: 'USB CDC' }],
          },
        })
      }
      if (req.url === '/api/projects') {
        return send(200, {
          projects: [
            { name: 'f411_rtt', steps: { build: true, flash: true }, targets: ['stm32f4'], board: 'blackpill_f411ce' },
            { name: 'sysmon_bridge', steps: { build: true }, targets: [], board: 'nice_nano' },
          ],
        })
      }
      if (req.url === '/api/plan') {
        return send(500, { error: { message: '内核炸了' } })
      }
      return send(404, { error: 'not found' })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`

  // 拿一个确定关闭的端口（用来断言"连不上"这一路错误）
  const scratch = createServer((_req, res) => res.end(''))
  await new Promise((resolve) => scratch.listen(0, '127.0.0.1', resolve))
  closedPort = scratch.address().port
  await new Promise((resolve) => scratch.close(resolve))
})

after(() => {
  server.closeAllConnections?.()
  server.close()
})

test('status 只挑稳定字段，不把 capabilities 整包丢出去', async () => {
  const client = createCockpitClient({ baseUrl })
  const s = await client.status()
  assert.equal(s.ok, true)
  assert.equal(s.cockpit.version, '4.0.0')
  assert.equal(s.python, '3.12.14')
  assert.deepEqual(s.steps, ['doctor', 'build', 'flash', 'debug_verify', 'monitor'])
  assert.deepEqual(s.plans, [{ id: 'close', steps: ['build', 'flash'], requires_hardware: true }])
  assert.equal(s.active_runs.length, 1)
  assert.equal(s.serial.ports[0].name, 'COM21')
  assert.equal(JSON.stringify(s).includes('C:/ws/kharon-ide'), true) // root 保留：排障要用
})

test('projects 兼容 projects/cards 两种历史形状', async () => {
  const client = createCockpitClient({ baseUrl })
  const p = await client.projects()
  assert.equal(p.count, 2)
  assert.equal(p.projects[0].name, 'f411_rtt')
  assert.equal(p.projects[0].board, 'blackpill_f411ce')
})

test('非白名单路径直接拒绝，不发请求', async () => {
  const client = createCockpitClient({ baseUrl })
  await assert.rejects(
    () => client.get('/api/debug/session'),
    (err) => err instanceof CockpitError && err.code === COCKPIT_ERRORS.NOT_WHITELISTED,
  )
})

test('非 loopback 地址在构造期就被拒（不允许把 ICD 代理到外网）', () => {
  assert.throws(
    () => createCockpitClient({ baseUrl: 'http://10.0.0.5:8334' }),
    (err) => err instanceof CockpitError && err.code === COCKPIT_ERRORS.BAD_BASE_URL,
  )
})

test('HTTP 非 2xx 带上后端 message 与 status', async () => {
  const client = createCockpitClient({ baseUrl })
  await assert.rejects(
    () => client.get('/api/plan'),
    (err) => err instanceof CockpitError
      && err.code === COCKPIT_ERRORS.HTTP
      && err.status === 500
      && err.message.includes('内核炸了'),
  )
})

test('连不上时给 unreachable + 可执行提示', async () => {
  const client = createCockpitClient({ baseUrl: `http://127.0.0.1:${closedPort}`, timeoutMs: 1500 })
  await assert.rejects(
    () => client.status(),
    (err) => err instanceof CockpitError
      && err.code === COCKPIT_ERRORS.UNREACHABLE
      && err.hint.includes('kharon.cmd cockpit'),
  )
})

test('超时归为 timeout，不与 unreachable 混为一谈', async () => {
  delayMs = 300
  try {
    const client = createCockpitClient({ baseUrl, timeoutMs: 80 })
    await assert.rejects(
      () => client.status(),
      (err) => err instanceof CockpitError && err.code === COCKPIT_ERRORS.TIMEOUT,
    )
  }
  finally {
    delayMs = 0
  }
})
