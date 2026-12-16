import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  MANUAL_COMMAND,
  createPlatform,
  createPlatformHandler,
  parseJsonOutput,
  preview,
  scopeArgs,
  versions,
} from '../src/platform.mjs'
import { matchLocal } from '../src/allowlist.mjs'
import { localLevel } from '../src/policy.mjs'
import { API_PREFIX, createApiHandler } from '../src/routes.mjs'

const SHA = '1'.repeat(40)
const VERSIONS_JSON = JSON.stringify({
  verified: { label: '作者实测基线 4.5.99', commit: 'a'.repeat(40), verified: true },
  tags: [
    { tag: 'v4.5.0', sha: SHA, rc: false, lts: false, verified: false },
    { tag: 'v4.5.0-rc1', sha: '2'.repeat(40), rc: true, lts: false, verified: false },
  ],
  stale: true,
  hint: 'NET-HINT',
})
const PLAN_JSON = JSON.stringify({
  ok: true,
  ref: 'v4.5.0',
  sha: SHA,
  tag: 'v4.5.0',
  verified: false,
  needAccept: true,
  closure: 'local',
  changes: ['west.yml: revision a → b'],
  files: ['kharon-manifest/west.yml', 'kharon-manifest/platform.lock.json'],
  modules: { updated: 7, dropped: [] },
  sdk: { packId: 'win32-x64', sdkVersion: '0.16.8' },
})

function makeIdeRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-platform-'))
  fs.mkdirSync(path.join(tmp, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(tmp, 'services', 'elab', 'core', 'config.py'), '# marker\n')
  return tmp
}

function fakeChild(pid = 9101) {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.pid = pid
  child.exitCode = null
  return child
}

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

function fastKernel() {
  return { ok: true, ideRoot: makeIdeRoot() }
}

// ── 1. 纯逻辑 ───────────────────────────────────────────────────────

test('parseJsonOutput 能容忍前后噪声，纯 JSON 也照常', () => {
  assert.deepEqual(parseJsonOutput(['{"a":1}']), { a: 1 })
  assert.deepEqual(parseJsonOutput(['[kharon] 提示', '{"a":2}', '']), { a: 2 })
  assert.equal(parseJsonOutput(['not json']), null)
  assert.equal(parseJsonOutput([]), null)
})

test('本地端点登记：platform GET L0 / POST L2', () => {
  assert.equal(matchLocal('GET', 'platform'), true)
  assert.equal(matchLocal('POST', 'platform'), true)
  assert.equal(matchLocal('DELETE', 'platform'), false)
  assert.equal(localLevel('platform', 'GET'), 'L0')
  assert.equal(localLevel('platform', 'POST'), 'L2')
})

// ── 2. 数据面：versions / preview ───────────────────────────────────

test('versions 默认只读缓存（--offline），refresh 才联网', async () => {
  const spawnImpl = fakeSpawn((args) => (args.includes('versions')
    ? { out: [`${VERSIONS_JSON}\n`] }
    : {}))
  const kernel = fastKernel()
  const body = await versions(kernel, { spawnImpl })
  assert.equal(body.ok, true)
  assert.equal(body.tags.length, 2)
  assert.equal(body.verified.commit, 'a'.repeat(40))
  assert.equal(body.hint, 'NET-HINT')

  const call = spawnImpl.calls.at(-1)
  assert.deepEqual(call.args.slice(3), ['platform', 'versions', '--json', '--offline'])

  await versions(kernel, { spawnImpl, refresh: true })
  assert.equal(spawnImpl.calls.at(-1).args.includes('--refresh'), true)
  assert.equal(spawnImpl.calls.at(-1).args.includes('--offline'), false)
})

test('versions 输出不是 JSON 时给可展示失败', async () => {
  const spawnImpl = fakeSpawn(() => ({ out: ['Traceback…\n'], code: 1 }))
  const body = await versions(fastKernel(), { spawnImpl })
  assert.equal(body.ok, false)
  assert.equal(body.code, 'versions-failed')
  assert.equal(body.command, MANUAL_COMMAND)
})

test('scopeArgs：不传就是 CLI 默认（全量），按需走 --chip', () => {
  assert.deepEqual(scopeArgs(undefined, ''), [])
  assert.deepEqual(scopeArgs('full', 'a/b'), ['--full'])
  assert.deepEqual(scopeArgs('chip', 'a/b'), ['--chip', 'a/b'])
  assert.deepEqual(scopeArgs('chip', ['a/b', 'c/d']), ['--chip', 'a/b,c/d'])
})

test('preview 固定带 --dry-run --json，按需再带 --chip', async () => {
  const spawnImpl = fakeSpawn(() => ({ out: [`${PLAN_JSON}\n`] }))
  const body = await preview(fastKernel(), 'v4.5.0',
    { spawnImpl, mode: 'chip', chip: 'stm32f411' })
  assert.equal(body.ok, true)
  assert.equal(body.plan.needAccept, true)
  assert.deepEqual(spawnImpl.calls.at(-1).args.slice(3),
    ['platform', 'use', 'v4.5.0', '--dry-run', '--json', '--chip', 'stm32f411'])
})

// ── 3. 写操作：job 化 + 单飞 ───────────────────────────────────────

test('start 同一时间只允许一轮，结束后 status 带尾部', async () => {
  const platform = createPlatform({
    spawnImpl: fakeSpawn(() => ({ out: ['{"ok":true}\n'], code: 0 })),
  })
  const kernel = fastKernel()
  const first = platform.start(kernel, { ref: 'v4.5.0', acceptUnverified: true })
  assert.equal(first.ok, true)
  assert.ok(first.job.id.startsWith('pf-'))
  const second = platform.start(kernel, { ref: 'v4.5.0' })
  assert.equal(second.ok, false)
  assert.equal(second.code, 'busy')

  await waitFor(() => platform.status(first.job.id).status !== 'running')
  const job = platform.status(first.job.id)
  assert.equal(job.status, 'ok')
  assert.equal(job.ref, 'v4.5.0')
  platform.dispose()
})

test('start 缺 ref / 离线直接拒绝，不留下 job', () => {
  const platform = createPlatform({ spawnImpl: fakeSpawn(() => ({ code: 0 })) })
  const kernel = fastKernel()
  assert.equal(platform.start(kernel, { ref: '  ' }).code, 'bad-ref')
  assert.equal(platform.start(kernel, { ref: 'v4.5.0', env: { KHARON_OFFLINE: '1' } }).code, 'offline')
  assert.equal(platform.status(''), null)
  platform.dispose()
})

test('start 带 acceptUnverified 时透传 --accept-unverified', async () => {
  const spawnImpl = fakeSpawn(() => ({ out: ['{"ok":true}\n'], code: 0 }))
  const platform = createPlatform({ spawnImpl })
  const job = platform.start(fastKernel(), { ref: SHA, acceptUnverified: true })
  await waitFor(() => platform.status(job.job.id).status !== 'running')
  assert.equal(spawnImpl.calls.at(-1).args.includes('--accept-unverified'), true)
  assert.equal(spawnImpl.calls.at(-1).args.includes(SHA), true)
  platform.dispose()
})

// ── 4. 本地路由：200 / 400 / 409 ────────────────────────────────────

async function withRoute(platform, fn) {
  const handler = createApiHandler({
    resolveBaseUrl: async () => {
      throw new Error('本地端点不该拉起内核')
    },
    local: createPlatformHandler({
      platform,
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
    return await fn({ base, url: (p = '') => `${base}${API_PREFIX}/platform${p}` })
  }
  finally {
    server.close()
  }
}

test('GET 版本列表 200；POST 缺 confirm 400；带 confirm 200；离线 409', async () => {
  const platform = createPlatform({
    spawnImpl: fakeSpawn((args) => (args.includes('versions')
      ? { out: [`${VERSIONS_JSON}\n`] }
      : { out: ['{"ok":true}\n'], code: 0 })),
  })
  await withRoute(platform, async ({ url }) => {
    const list = await fetch(url())
    assert.equal(list.status, 200)
    const body = await list.json()
    assert.equal(body.ok, true)
    assert.equal(body.tags[0].tag, 'v4.5.0')

    const missing = await fetch(url(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'v4.5.0' }),
    })
    assert.equal(missing.status, 400)
    assert.equal((await missing.json()).code, 'confirm-required')

    const ok = await fetch(url(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'v4.5.0', confirm: true }),
    })
    assert.equal(ok.status, 200)
    assert.equal((await ok.json()).ok, true)

    const offline = await fetch(url(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'v4.5.0', confirm: true, env: { KHARON_OFFLINE: '1' } }),
    })
    assert.equal(offline.status, 409)
    assert.equal((await offline.json()).code, 'offline')
  })
  platform.dispose()
})
