import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installGate } from '../src/gate.mjs'
import { MARKERS } from '../src/policy.mjs'

function fakeCtx() {
  const listeners = {}
  const guards = []
  return {
    on(event, fn) {
      ;(listeners[event] ||= []).push(fn)
      return () => {
        listeners[event] = listeners[event].filter((f) => f !== fn)
      }
    },
    tools: {
      guard(fn) {
        guards.push(fn)
        return () => {
          guards.splice(guards.indexOf(fn), 1)
        }
      },
    },
    listeners,
    guards,
  }
}

const allow = async () => ({ kind: 'allow' })
const execOf = (name, args = {}, description = `说明。${MARKERS.L0}`) => ({
  name,
  arguments: args,
  definition: { description },
  token: Symbol(name),
  callId: `call-${name}`,
})

function setup(deps = {}) {
  const ctx = fakeCtx()
  const state = deps.state || {}
  const off = installGate(ctx, { state, ...deps })
  return {
    ctx,
    state,
    off,
    pre: ctx.listeners['tools/pre-execute'][0],
    guard: ctx.guards[0],
    result: ctx.listeners['tools/result'][0],
  }
}

test('别家插件的工具一律放行（只管自己贡献的工具面）', async () => {
  const { pre } = setup()
  const out = await pre(execOf('mcp__github__create_issue'), allow)
  assert.deepEqual(out, { kind: 'allow' })
})

test('L0 只读工具放行', async () => {
  const { pre } = setup()
  const out = await pre(execOf('mcp__kharon__kharon_status'), allow)
  assert.deepEqual(out, { kind: 'allow' })
})

test('L2 → ask，且 displayReason 双语写明「动硬件」', async () => {
  const { pre } = setup()
  const out = await pre(
    execOf('mcp__kharon__kharon_serial', { action: 'write' }, `说明。${MARKERS.L2}`),
    allow,
  )
  assert.equal(out.kind, 'ask')
  assert.match(out.reason, /L2/)
  assert.match(out.displayReason.zh, /硬件/)
  assert.match(out.displayReason.en, /hardware/)
})

test('L3 → ask，且文案写明改工作区/装工具', async () => {
  const { pre } = setup()
  const out = await pre(
    execOf('mcp__kharon__kharon_ensure', { apply: true }, `说明。${MARKERS.L3}`),
    allow,
  )
  assert.equal(out.kind, 'ask')
  assert.match(out.displayReason.zh, /工作区|工具/)
})

test('描述缺标记 → 保守弹卡（不是放行）', async () => {
  const { pre } = setup()
  const out = await pre(execOf('mcp__kharon__kharon_status', {}, '没有任何标记'), allow)
  assert.equal(out.kind, 'ask')
})

test('按需托管失败 → deny（别让 MCP 回一句「不可达」）', async () => {
  const { pre } = setup({
    ensureKernel: async () => {
      throw new Error('找不到 kharon 的 Python 解释器')
    },
  })
  const out = await pre(execOf('mcp__kharon__kharon_status'), allow)
  assert.equal(out.kind, 'deny')
  assert.match(out.reason, /未就绪/)
  assert.match(out.reason, /Python/)
})

test('按需托管成功才会继续判级', async () => {
  let called = 0
  const { pre } = setup({
    ensureKernel: async () => {
      called += 1
    },
  })
  await pre(execOf('mcp__kharon__kharon_status'), allow)
  assert.equal(called, 1)
})

test('冗余保险：芯片环境 fail 时 L2/L3 的 kharon_run 直接拒（连审批卡都不弹）', async () => {
  let checked = 0
  const { pre } = setup({
    getOnhwSteps: async () => ['flash'],
    checkEnv: async (args) => {
      checked += 1
      assert.equal(args.project, 'blink')
      return { reason: '芯片环境未就绪（STM32F4）：缺 arm-zephyr-eabi-gcc' }
    },
  })
  const out = await pre(
    execOf('mcp__kharon__kharon_run', { project: 'blink', steps: ['flash'] }, `说明。${MARKERS.L2}`),
    allow,
  )
  assert.equal(out.kind, 'deny')
  assert.match(out.reason, /STM32F4/)
  assert.match(out.displayReason.zh, /Kharon 开发环境/)
  assert.match(out.displayReason.en, /Settings/)
  assert.equal(checked, 1)
})

test('冗余保险只管 onhw 闭环：build（L1）不查环境', async () => {
  let checked = 0
  const { pre } = setup({
    getOnhwSteps: async () => ['flash'],
    checkEnv: async () => {
      checked += 1
      return { reason: '不该被调用' }
    },
  })
  const out = await pre(
    execOf('mcp__kharon__kharon_run', { project: 'blink', steps: ['build'] }, `说明。${MARKERS.L0}`),
    allow,
  )
  assert.equal(out.kind, 'allow')
  assert.equal(checked, 0)
})

test('环境判定自己出错 → 放行（不拿 UI 数据接口抖动作理由）', async () => {
  const { pre } = setup({
    getOnhwSteps: async () => ['flash'],
    checkEnv: async () => {
      throw new Error('树接口 500')
    },
  })
  const out = await pre(
    execOf('mcp__kharon__kharon_run', { project: 'blink', steps: ['flash'] }, `说明。${MARKERS.L2}`),
    allow,
  )
  assert.equal(out.kind, 'ask')
})

test('guard：denyReason 非空时只拒自己的工具', () => {
  const { guard } = setup({ state: { denyReason: 'kharon 环境不可用' } })
  assert.equal(guard(execOf('mcp__kharon__kharon_status')), 'kharon 环境不可用')
  assert.equal(guard(execOf('read_file')), undefined)
})

test('guard：没有 denyReason 时一律 undefined', () => {
  const { guard } = setup()
  assert.equal(guard(execOf('mcp__kharon__kharon_status')), undefined)
})

test('tools/result 审计一行：含写级与结果，不含参数', async () => {
  const lines = []
  const { pre, result } = setup({ audit: (line) => lines.push(line) })
  const exec = execOf('mcp__kharon__kharon_serial', { action: 'write', data: '秘密内容' }, `说明。${MARKERS.L2}`)
  await pre(exec, allow)
  result(exec, { isError: false })
  assert.equal(lines.length, 1)
  assert.equal(lines[0].tool, 'mcp__kharon__kharon_serial')
  assert.equal(lines[0].level, 'L2')
  assert.equal(lines[0].outcome, 'ok')
  assert.ok(!JSON.stringify(lines[0]).includes('秘密内容'), '审计不得记录参数')
})

test('审计失败不影响工具结果（异常被吞）', async () => {
  const warns = []
  const { pre, result } = setup({
    audit: () => {
      throw new Error('磁盘满')
    },
    logger: { warn: (m) => warns.push(m) },
  })
  const exec = execOf('mcp__kharon__kharon_status')
  await pre(exec, allow)
  result(exec, { isError: true })
  assert.equal(warns.length, 1)
  assert.match(warns[0], /审计/)
})

test('审计只记自己的工具', () => {
  const lines = []
  const { result } = setup({ audit: (line) => lines.push(line) })
  result(execOf('mcp__github__create_issue'), { isError: false })
  assert.equal(lines.length, 0)
})

test('卸载后三个钩子都摘掉', async () => {
  const { ctx, off } = setup()
  off()
  assert.equal(ctx.listeners['tools/pre-execute'].length, 0)
  assert.equal(ctx.listeners['tools/result'].length, 0)
  assert.equal(ctx.guards.length, 0)
})
