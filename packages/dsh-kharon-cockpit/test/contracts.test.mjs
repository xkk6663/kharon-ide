import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOOL_SPECS, findSpec } from '../src/contracts.mjs'
import { MARKERS, parseLevel } from '../src/policy.mjs'

test('工具数量 ≤12（门面化纪律，超了就把两个动作合成一个 action）', () => {
  assert.ok(TOOL_SPECS.length > 0)
  assert.ok(TOOL_SPECS.length <= 12, `工具数 ${TOOL_SPECS.length} 超过上限 12`)
})

test('兜底契约只有 2 条（桥在时它们必须下线，见 bridge.mjs）', () => {
  assert.deepEqual(TOOL_SPECS.map((t) => t.name).sort(), ['kharon_projects', 'kharon_status'])
})

test('兜底描述带写级标记，且必须解析成只读', () => {
  for (const spec of TOOL_SPECS) {
    assert.equal(parseLevel(spec.description), 'L0', `${spec.name} 应为【只读】`)
    assert.ok(spec.description.includes(MARKERS.L0))
  }
})

test('名字唯一、小写、kharon_ 前缀（与 MCP 7 工具命名同族）', () => {
  const names = TOOL_SPECS.map((t) => t.name)
  assert.equal(new Set(names).size, names.length, '存在重名工具')
  for (const name of names) {
    assert.match(name, /^kharon_[a-z][a-z0-9_]*$/, `非法工具名：${name}`)
  }
})

test('每个工具都有可读描述与可执行体', () => {
  for (const spec of TOOL_SPECS) {
    assert.ok(spec.description.length >= 20, `${spec.name} 描述太短，agent 无法判断何时用`)
    assert.equal(typeof spec.run, 'function', `${spec.name} 缺 run`)
    assert.equal(typeof spec.parameters, 'object')
  }
})

test('findSpec 大小写敏感，不做模糊匹配', () => {
  assert.ok(findSpec('kharon_status'))
  assert.equal(findSpec('KHARON_STATUS'), undefined)
  assert.equal(findSpec('kharon_run'), undefined) // M1 才注册，M0 不该假装有
})

test('缺 ICD 时工具回 ok:false 而不是抛（不中断 agent 轮次）', async () => {
  const spec = findSpec('kharon_status')
  const brokenClient = {
    async status() {
      const err = new Error('连不上')
      err.toJSON = () => ({ ok: false, code: 'unreachable', message: '连不上' })
      throw err
    },
  }
  const out = await spec.run(brokenClient)
  assert.equal(out.ok, false)
  assert.equal(out.code, 'unreachable')
})
