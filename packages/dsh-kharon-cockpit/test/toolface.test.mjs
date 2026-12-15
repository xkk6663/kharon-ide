import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MARKERS } from '../src/policy.mjs'
import {
  createToolface,
  describeTool,
  groupOf,
  parseParams,
  readAuditTail,
} from '../src/toolface.mjs'

/**
 * 工具能力页的**纯逻辑**：写级解析、参数摘要、分组、审计尾。
 * 路由与热插拔的接线在 `index.test.mjs`（真 http + 假 ctx）。
 */

function tool(name, description, properties = {}, required = []) {
  return { name, description, parameters: { type: 'object', properties, required } }
}

test('分组：桥 / 原生兜底 / 别家，三类互斥', () => {
  assert.equal(groupOf('mcp__kharon__kharon_run'), 'mcp-kharon')
  assert.equal(groupOf('kharon_status'), 'native-fallback')
  assert.equal(groupOf('read_file'), 'other-plugins')
  assert.equal(groupOf(''), 'other-plugins')
})

test('写级来自描述标记；解析不到 → L2?（保守 L2），别家一律 L?', () => {
  const bridged = describeTool(tool('mcp__kharon__kharon_run', `执行闭环 ${MARKERS.L1}`))
  assert.equal(bridged.level, 'L1')
  assert.equal(bridged.levelLabel, 'L1')
  assert.equal(bridged.raw, 'kharon_run')
  assert.equal(bridged.marked, true)

  const unmarked = describeTool(tool('mcp__kharon__kharon_serial', '串口操作'))
  assert.equal(unmarked.level, 'L2', '解析不到标记必须保守当 L2')
  assert.equal(unmarked.levelLabel, 'L2?', '页面必须看得见「这是猜的」')
  assert.equal(unmarked.marked, false)

  const foreign = describeTool(tool('read_file', `读文件 ${MARKERS.L0}`))
  assert.equal(foreign.level, null)
  assert.equal(foreign.levelLabel, 'L?', '别家插件不纳入写级体系')
})

test('参数摘要：字段名 / 类型 / 必填，不铺整段 JSON Schema', () => {
  const params = parseParams({
    type: 'object',
    properties: {
      project: { type: 'string' },
      steps: { type: 'array' },
      mode: { enum: ['a', 'b'] },
    },
    required: ['project'],
  })
  assert.deepEqual(params, [
    { name: 'project', type: 'string', required: true },
    { name: 'steps', type: 'array', required: false },
    { name: 'mode', type: 'enum', required: false },
  ])
  assert.deepEqual(parseParams(undefined), [])
  assert.deepEqual(parseParams({ type: 'object' }), [])
})

test('审计尾：只留最近 N 行；坏行原样保留（不因一行脏数据整页失败）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kharon-audit-'))
  const file = path.join(dir, 'dsh-toolface.log')
  const lines = Array.from({ length: 25 }, (_, i) => JSON.stringify({ at: `t${i}`, action: 'probe', target: 'kharon', result: 'ok' }))
  fs.writeFileSync(file, `${lines.join('\n')}\nnot-json\n`, 'utf8')

  const tail = readAuditTail(file, 3)
  assert.equal(tail.length, 3)
  assert.deepEqual(tail.at(-1), { raw: 'not-json' })

  assert.deepEqual(readAuditTail(path.join(dir, 'missing.log')), [])
  assert.deepEqual(readAuditTail(null), [])
})

test('快照：桥状态 / 双面检测 / 写级分布 / env 只给键名', () => {
  const tools = [
    tool('mcp__kharon__kharon_status', `查询 ${MARKERS.L0}`),
    tool('mcp__kharon__kharon_run', `闭环 ${MARKERS.L1}`),
    tool('kharon_status', '兜底查询'),
    tool('read_file', '别家工具'),
  ]
  const ctx = {
    tools: { getAll: () => tools },
    get: (name) => (name === 'agents' ? { list: () => [] } : undefined),
    on: () => () => {},
  }
  const face = createToolface({
    ctx,
    state: { bridge: { mode: 'registered', name: 'kharon' }, fallback: true },
    audit: () => {},
    bridgeControl: {
      online: () => true,
      enable: () => ({ mode: 'registered', changed: false }),
      disable: () => ({ mode: 'off', changed: true }),
      entry: () => ({ transport: 'stdio', command: 'x/kharon-mcp.cmd', args: [], envKeys: ['IDE_ROOT'], toolLoading: 'eager' }),
    },
    auditPath: null,
    host: { ideRoot: 'C:/x', port: 8334 },
  })

  const snap = face.snapshot()
  assert.equal(snap.counts.total, 4)
  assert.equal(snap.counts.bridged, 2)
  assert.equal(snap.counts.nativeFallback, 1)
  assert.equal(snap.counts.other, 1)
  assert.equal(snap.dualFace, true, '桥与兜底同时可见时必须亮红条')
  assert.deepEqual(snap.levels, { L0: 1, L1: 1, L2: 0, L3: 0, unknown: 1 })
  assert.deepEqual(snap.entry.envKeys, ['IDE_ROOT'])
  assert.equal(snap.bridgeOnline, true)
  face.dispose()
})

test('动作：未知动作 / 空 restrict / 别家工具 / 无 agents 服务都拒绝', async () => {
  const ctx = {
    tools: { getAll: () => [] },
    get: () => undefined,
    on: () => () => {},
  }
  const face = createToolface({
    ctx,
    state: {},
    audit: () => {},
    bridgeControl: { online: () => false, enable: () => ({ changed: true }), disable: () => ({ changed: false }) },
    auditPath: null,
  })

  await assert.rejects(() => face.runAction('nope'), /未知动作/)
  await assert.rejects(() => face.runAction('restrict', { deny: [] }), /空过滤器/)
  await assert.rejects(() => face.runAction('restrict', { deny: ['read_file'] }), /只允许限制本插件/)
  await assert.rejects(() => face.runAction('restrict', { deny: ['mcp__kharon__kharon_run'] }), /没有 agents 服务/)
  face.dispose()
})

test('动作：单飞（同一动作在飞时复用同一个 Promise）', async () => {
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const ctx = {
    tools: { getAll: () => [] },
    get: () => undefined,
    on: () => () => {},
  }
  const face = createToolface({
    ctx,
    state: {},
    audit: () => {},
    bridgeControl: {
      online: () => false,
      enable: () => { calls += 1; return { changed: true } },
      disable: () => ({ changed: false }),
    },
    auditPath: null,
  })
  // restart 需要 mcp-manager；用 bridge-on 的同步路径验不了单飞，这里直接改注入一个慢 restart。
  ctx.get = (name) => (name === 'mcpManager'
    ? { restart: () => gate.then(() => { calls += 1 }) }
    : undefined)

  const first = face.runAction('restart')
  const second = face.runAction('restart')
  assert.equal(first, second, '同一动作在飞时必须复用同一个 Promise')
  release()
  await Promise.all([first, second])
  assert.equal(calls, 1, '连点不能真的重启两次')
  face.dispose()
})
