import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chipOfProject, evaluateEnv } from '../src/env.mjs'

/** 一棵最小工作区树：一颗健康芯片 + 一颗缺 gcc 的芯片 + 未归属工程。 */
function makeTree() {
  return [
    {
      id: 'vendor:st',
      label: 'ST',
      kind: 'vendor',
      children: [
        {
          id: 'chip:st:stm32f4',
          label: 'STM32F4',
          kind: 'part',
          facts: [{ label: '版本', value: '3.7.0' }],
          children: [
            {
              id: 'chip:st:stm32f4:packs',
              label: '适配包',
              children: [{ id: 'chip:st:stm32f4:packs:zephyr-stm32', label: 'zephyr-stm32' }],
            },
            {
              id: 'chip:st:stm32f4:env',
              label: '环境',
              badge: '2 个 HAL',
              children: [
                {
                  id: 'chip:st:stm32f4:env:hal',
                  label: 'HAL',
                  kind: 'group',
                  children: [
                    { id: 'chip:st:stm32f4:env:hal:stm32f4', label: 'HAL STM32F4', kind: 'module', status: 'ok' },
                  ],
                },
              ],
            },
            {
              id: 'chip:st:stm32f4:toolchain',
              label: '工具链',
              children: [
                { id: 'chip:st:stm32f4:toolchain:gcc', label: 'arm-zephyr-eabi-gcc', status: 'ok' },
                { id: 'chip:st:stm32f4:toolchain:ocd', label: 'openocd', status: 'ok' },
              ],
            },
            {
              id: 'chip:st:stm32f4:projects',
              label: '工程',
              children: [
                { id: 'proj:blink', label: 'blink', kind: 'project', project: { name: 'blink', target: 'stm32f4_disco' } },
              ],
            },
          ],
        },
        {
          id: 'chip:st:broken',
          label: 'STM32H7',
          kind: 'part',
          children: [
            { id: 'chip:st:broken:packs', label: '适配包', children: [] },
            {
              id: 'chip:st:broken:toolchain',
              label: '工具链',
              children: [{ id: 'chip:st:broken:toolchain:gcc', label: 'arm-zephyr-eabi-gcc', status: 'missing' }],
            },
            {
              id: 'chip:st:broken:projects',
              label: '工程',
              children: [{ id: 'proj:h7', label: 'h7demo', project: { name: 'h7demo' } }],
            },
          ],
        },
      ],
    },
    {
      id: 'vendor:unassigned',
      label: '未归属',
      kind: 'vendor',
      children: [
        { id: 'proj:mystery', label: 'mystery', kind: 'project', project: { name: 'mystery' } },
      ],
    },
  ]
}

test('健康芯片：determined 且 ok', () => {
  const verdict = evaluateEnv(makeTree(), { project: 'blink' })
  assert.equal(verdict.determined, true)
  assert.equal(verdict.ok, true)
  assert.equal(verdict.chip, 'STM32F4')
})

test('缺工具链 / 适配包：逐项列出缺什么（不是只说 fail）', () => {
  const verdict = evaluateEnv(makeTree(), { project: 'h7demo' })
  assert.equal(verdict.determined, true)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.chip, 'STM32H7')
  assert.ok(verdict.missing.includes('arm-zephyr-eabi-gcc'))
  assert.ok(verdict.missing.includes('适配包未安装'))
})

test('未归属芯片下的工程：判定为缺芯片描述 / 适配包', () => {
  const verdict = evaluateEnv(makeTree(), { project: 'mystery' })
  assert.equal(verdict.determined, true)
  assert.equal(verdict.ok, false)
  assert.ok(verdict.missing.includes('芯片描述 / 适配包'))
})

test('树里没有该工程 / target 不匹配：fail-open（不据此拒绝）', () => {
  assert.deepEqual(evaluateEnv(makeTree(), { project: 'nope' }), { determined: false, ok: true })
  assert.deepEqual(
    evaluateEnv(makeTree(), { project: 'blink', target: 'other_board' }),
    { determined: false, ok: true },
  )
  assert.deepEqual(evaluateEnv([], { project: 'blink' }), { determined: false, ok: true })
})

test('chipOfProject：按工程名 + target 找芯片祖先', () => {
  const hit = chipOfProject(makeTree(), 'blink', 'stm32f4_disco')
  assert.equal(hit.chip.id, 'chip:st:stm32f4')
  assert.equal(hit.unassigned, false)
  assert.equal(chipOfProject(makeTree(), 'blink', '').chip.id, 'chip:st:stm32f4')
  assert.equal(chipOfProject(makeTree(), ''), null)
})
