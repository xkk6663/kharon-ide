import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createKernelHost, hasWorkspaceRoot, isIdeRoot, resolveIdeRoot } from '../src/kernel.mjs'

function makeTree() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-root-'))
  const ide = path.join(tmp, 'kharon-ide')
  fs.mkdirSync(path.join(ide, 'services', 'elab', 'core'), { recursive: true })
  fs.writeFileSync(path.join(ide, 'services', 'elab', 'core', 'config.py'), '# marker\n')

  const ws = path.join(tmp, 'zephyr-workspace')
  fs.mkdirSync(path.join(ws, '.west'), { recursive: true })
  fs.writeFileSync(path.join(ws, '.west', 'config'), '[manifest]\n')

  const plain = path.join(tmp, 'plain')
  fs.mkdirSync(plain, { recursive: true })
  return { tmp, ide, ws, plain }
}

test('isIdeRoot / hasWorkspaceRoot：判据就是内核自己的那两个文件', () => {
  const t = makeTree()
  assert.equal(isIdeRoot(t.ide), true)
  assert.equal(isIdeRoot(t.ws), false)
  assert.equal(isIdeRoot(t.plain), false)
  assert.equal(isIdeRoot(''), false)
  assert.equal(hasWorkspaceRoot(t.ws), true)
  assert.equal(hasWorkspaceRoot(t.ide), false)
})

test('resolveIdeRoot：打开 IDE 根 → 直接命中，工作区根交内核派生', () => {
  const t = makeTree()
  const r = resolveIdeRoot([t.ide])
  assert.equal(r.ok, true)
  assert.equal(r.ideRoot, t.ide)
  assert.equal(r.workspaceRoot, null)
  assert.equal(r.from, 'ide')
})

test('resolveIdeRoot：打开仓根 → 向下找一层 kharon-ide', () => {
  const t = makeTree()
  const r = resolveIdeRoot([t.tmp])
  assert.equal(r.ok, true)
  assert.equal(r.ideRoot, t.ide)
  assert.equal(r.workspaceRoot, null)
  assert.equal(r.from, 'repo')
})

test('resolveIdeRoot：打开工作区本身 → 上跳一层，且必须显式给 WORKSPACE_ROOTS', () => {
  const t = makeTree()
  const r = resolveIdeRoot([t.ws])
  assert.equal(r.ok, true)
  assert.equal(r.ideRoot, t.ide)
  // 内核按「IDE 根的兄弟工作区」派生会算成别的目录，所以这里必须显式。
  assert.equal(r.workspaceRoot, t.ws)
  assert.equal(r.from, 'workspace')
})

test('resolveIdeRoot：上跳命中但没有工作区标记 → 不显式给工作区根', () => {
  const t = makeTree()
  const r = resolveIdeRoot([t.plain])
  assert.equal(r.ok, true)
  assert.equal(r.ideRoot, t.ide)
  assert.equal(r.workspaceRoot, null)
})

test('resolveIdeRoot：都不是 → 不猜，报 no-ide-root 并给可执行提示', () => {
  const r = resolveIdeRoot([os.tmpdir(), null, undefined, ''])
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'no-ide-root')
  assert.match(r.hint, /bootstrap/)
})

test('resolveIdeRoot：按候选顺序取第一个命中的', () => {
  const t = makeTree()
  const r = resolveIdeRoot([t.plain, t.ws, t.ide])
  assert.equal(r.from, 'workspace')
})

function fakeChild() {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.exitCode = null
  child.pid = 4242
  return child
}

test('ensure：内核活着就复用，绝不 spawn', async () => {
  const t = makeTree()
  let spawned = 0
  const host = createKernelHost({
    ideRoot: t.ide,
    port: 8334,
    fetchImpl: async () => ({ ok: true }),
    spawnImpl: () => {
      spawned += 1
      return fakeChild()
    },
  })
  assert.equal(await host.ensure(), 'http://127.0.0.1:8334')
  assert.equal(spawned, 0)
  assert.equal(host.status().owned, false)
})

test('ensure：拉起后轮询就绪；失败时把 stderr 尾回给调用方', async () => {
  const t = makeTree()
  const host = createKernelHost({
    ideRoot: t.ide,
    port: 8334,
    pythonPath: 'python',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED')
    },
    spawnImpl: () => {
      const child = fakeChild()
      setTimeout(() => {
        child.stderr.emit('data', Buffer.from('boom: 端口 8334 已被占用\n'))
        child.exitCode = 1
        child.emit('exit', 1)
      }, 10)
      return child
    },
  })
  await assert.rejects(
    () => host.ensure(),
    (err) => {
      assert.match(err.message, /内核启动失败/)
      assert.match(err.message, /端口 8334 已被占用/, 'stderr 尾必须回给 agent')
      return true
    },
  )
})

test('ensure：并发调用共用同一个 in-flight（不重复拉起）', async () => {
  const t = makeTree()
  let spawned = 0
  let ready = false
  const host = createKernelHost({
    ideRoot: t.ide,
    port: 8334,
    pythonPath: 'python',
    fetchImpl: async () => {
      if (!ready) throw new Error('not yet')
      return { ok: true }
    },
    spawnImpl: () => {
      spawned += 1
      ready = true
      return fakeChild()
    },
  })
  const [a, b] = await Promise.all([host.ensure(), host.ensure()])
  assert.equal(a, b)
  assert.equal(spawned, 1)
})

test('stop：没有自己拉起的进程时什么也不做', async () => {
  const t = makeTree()
  const host = createKernelHost({ ideRoot: t.ide, port: 8334, fetchImpl: async () => ({ ok: true }) })
  assert.equal(await host.stop(), false)
  assert.equal(await host.dispose(), false)
})

test('解释器缺失 → 报错指 bootstrap（不自带 Python）', async () => {
  const t = makeTree()
  const host = createKernelHost({
    ideRoot: t.ide,
    port: 8334,
    fetchImpl: async () => {
      throw new Error('down')
    },
    spawnImpl: () => fakeChild(),
  })
  await assert.rejects(() => host.ensure(), /bootstrap/)
})
