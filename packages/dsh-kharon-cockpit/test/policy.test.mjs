import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BRIDGE_PREFIX,
  DEBUG_READ,
  FALLBACK_TOOLS,
  MARKERS,
  SERIAL_READ,
  decideLevel,
  isKharonTool,
  needsApproval,
  parseLevel,
  rawToolName,
  stepsList,
} from '../src/policy.mjs'

const desc = (level) => `工具说明。${MARKERS[level]}`

test('parseLevel：单标记命中；多标记取最高（保守）', () => {
  assert.equal(parseLevel(desc('L0')), 'L0')
  assert.equal(parseLevel(desc('L3')), 'L3')
  assert.equal(parseLevel(`说明 ${MARKERS.L1} 与 ${MARKERS.L2}`), 'L2')
  assert.equal(parseLevel('没有任何标记'), null)
  assert.equal(parseLevel(undefined), null)
  assert.equal(parseLevel(42), null)
})

test('isKharonTool / rawToolName：只认桥与兜底，不碰别家插件', () => {
  assert.ok(isKharonTool(`${BRIDGE_PREFIX}kharon_run`))
  assert.ok(isKharonTool('kharon_status'))
  assert.equal(isKharonTool('mcp__github__create_issue'), false)
  assert.equal(isKharonTool('read_file'), false)
  assert.equal(isKharonTool(''), false)
  assert.equal(rawToolName(`${BRIDGE_PREFIX}kharon_run`), 'kharon_run')
  assert.equal(rawToolName('kharon_status'), 'kharon_status')
})

test('stepsList：与 server 的 _steps_list 同款（字符串切、数组清洗）', () => {
  assert.deepEqual(stepsList('doctor, build ,,flash'), ['doctor', 'build', 'flash'])
  assert.deepEqual(stepsList(['a', ' b ', '']), ['a', 'b'])
  assert.deepEqual(stepsList(undefined), [])
  assert.deepEqual(stepsList(null), [])
})

test('未标标记 → 保守 L2，且不按 args 降级', async () => {
  const d = await decideLevel({
    name: `${BRIDGE_PREFIX}kharon_serial`,
    args: { action: 'console' }, // 读动作本该 L0
    description: '没有标记的描述',
  })
  assert.equal(d.level, 'L2')
  assert.equal(d.reason, 'unmarked')
})

test('kharon_run：steps ∩ onhw → L2，否则 L1', async () => {
  const onhw = ['flash', 'debug_verify', 'monitor']
  const base = { name: `${BRIDGE_PREFIX}kharon_run`, description: desc('L1') }

  assert.equal((await decideLevel({ ...base, args: { steps: 'build' }, getOnhwSteps: async () => onhw })).level, 'L1')
  assert.equal((await decideLevel({ ...base, args: { steps: ['build', 'flash'] }, getOnhwSteps: async () => onhw })).level, 'L2')
  assert.equal((await decideLevel({ ...base, args: {}, getOnhwSteps: async () => onhw })).level, 'L1')
})

test('kharon_run：拿不到 onhw 清单 → 保守 L2', async () => {
  const d = await decideLevel({
    name: `${BRIDGE_PREFIX}kharon_run`,
    args: { steps: 'build' },
    description: desc('L1'),
    getOnhwSteps: async () => {
      throw new Error('内核不可达')
    },
  })
  assert.equal(d.level, 'L2')
  assert.equal(d.reason, 'onhw-unknown')

  const d2 = await decideLevel({
    name: `${BRIDGE_PREFIX}kharon_run`,
    args: { steps: 'build' },
    description: desc('L1'),
    getOnhwSteps: async () => null,
  })
  assert.equal(d2.level, 'L2')
})

test('kharon_ensure：apply / install_tools → L3，否则 L0', async () => {
  const base = { name: `${BRIDGE_PREFIX}kharon_ensure`, description: desc('L3') }
  assert.equal((await decideLevel({ ...base, args: { board: 'x' } })).level, 'L0')
  assert.equal((await decideLevel({ ...base, args: { apply: true } })).level, 'L3')
  assert.equal((await decideLevel({ ...base, args: { install_tools: true } })).level, 'L3')
})

test('kharon_serial / kharon_debug：读动作 L0，其它 L2', async () => {
  for (const action of SERIAL_READ) {
    const d = await decideLevel({
      name: `${BRIDGE_PREFIX}kharon_serial`,
      args: { action },
      description: desc('L2'),
    })
    assert.equal(d.level, 'L0', `serial ${action} 应为只读`)
  }
  for (const action of ['write', 'monitor', 'capture', 'loop']) {
    const d = await decideLevel({
      name: `${BRIDGE_PREFIX}kharon_serial`,
      args: { action },
      description: desc('L2'),
    })
    assert.equal(d.level, 'L2', `serial ${action} 应为 L2`)
  }
  for (const action of DEBUG_READ) {
    const d = await decideLevel({
      name: `${BRIDGE_PREFIX}kharon_debug`,
      args: { action },
      description: desc('L2'),
    })
    assert.equal(d.level, 'L0', `debug ${action} 应为只读`)
  }
  const w = await decideLevel({
    name: `${BRIDGE_PREFIX}kharon_debug`,
    args: { action: 'control' },
    description: desc('L2'),
  })
  assert.equal(w.level, 'L2')
})

test('其它工具按标记原样；未知工具保守 L2', async () => {
  assert.equal((await decideLevel({ name: `${BRIDGE_PREFIX}kharon_status`, description: desc('L0') })).level, 'L0')
  const unknown = await decideLevel({ name: `${BRIDGE_PREFIX}kharon_future`, description: desc('L0') })
  assert.equal(unknown.level, 'L0', '有标记就按标记（细化规则只覆盖已知工具）')
  const unmarked = await decideLevel({ name: `${BRIDGE_PREFIX}kharon_future`, description: 'x' })
  assert.equal(unmarked.level, 'L2')
})

test('needsApproval：只有 L2/L3 需要人点头', () => {
  assert.equal(needsApproval('L0'), false)
  assert.equal(needsApproval('L1'), false)
  assert.equal(needsApproval('L2'), true)
  assert.equal(needsApproval('L3'), true)
})

test('兜底工具名固定为 2 个（桥在时它们必须下线）', () => {
  assert.deepEqual([...FALLBACK_TOOLS].sort(), ['kharon_projects', 'kharon_status'])
})
