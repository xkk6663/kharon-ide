/**
 * run 域：事件 → 快照的**纯归约** + 模块级单例桥。
 *
 * 三条不可动摇的性质（与 kharon 内核契约同源）：
 *  ① `reduce(snapshot, event)` 是纯函数 → 同一事件流可回放出任意时刻的界面；
 *  ② **事件是唯一写入口** → 面板不可能与内核状态漂移；
 *  ③ 快照不可变、无变化时返回**同一引用** → uSES 不会白重渲染。
 *
 * 日志不进本 store：`proc/*` 动辄上万行，走 `logs.ts` 的环形缓冲。
 */

import { useSyncExternalStore } from 'react'
import type { ElabEvent, RunSnapshot, StepResult, StepState, StepView } from './types'

export const IDLE: RunSnapshot = {
  run: null,
  project: '',
  steps: [],
  actor: null,
  status: 'idle',
  startedAt: null,
  endedAt: null,
  lastSeq: 0,
  currentStep: null,
  overrun: 0,
  overrunScope: '',
  lastBuild: null,
}

function patch(s: RunSnapshot, p: Partial<RunSnapshot>): RunSnapshot {
  return { ...s, ...p }
}

function setStep(s: RunSnapshot, id: string, p: Partial<StepView>): RunSnapshot {
  let hit = false
  const steps = s.steps.map((v) => {
    if (v.id !== id) return v
    hit = true
    return { ...v, ...p }
  })
  return hit ? patch(s, { steps }) : s
}

/**
 * 纯归约。未识别的 topic 原样返回 `s`（前向兼容 + 不白重渲染）。
 */
export function reduce(s: RunSnapshot, e: ElabEvent): RunSnapshot {
  const topic = String(e.topic || '')
  const seq = Number(e.seq || 0)

  if (topic.startsWith('proc/') || topic.startsWith('serial/') || topic.startsWith('debug/')) {
    return seq > s.lastSeq ? patch(s, { lastSeq: seq }) : s
  }

  switch (topic) {
    case 'run/start': {
      const declared = (e.steps as string[] | undefined) || []
      return {
        ...IDLE,
        run: String(e.run),
        project: String(e.project || ''),
        actor: String(e.actor || 'agent'),
        status: 'running',
        startedAt: Number(e.ts) || null,
        lastSeq: seq,
        steps: declared.map((id, index) => ({
          id,
          index,
          state: 'pending' as StepState,
          detail: '',
          duration_s: 0,
        })),
      }
    }

    case 'run/step-enter':
      return patch(setStep(s, String(e.step || ''), { state: 'running' }), {
        currentStep: String(e.step || ''),
        lastSeq: seq,
      })

    case 'run/step-exit': {
      const id = String(e.step || '')
      const ok = Boolean(e.ok)
      const result = e as unknown as StepResult
      // 三态：ok=false 才是 failed；ok=true 但 verdict=inconclusive 是「未验证」。
      // 把后者画成绿色，正是「没接串口却显示闭环通过」的界面成因。
      const state: StepState = ok
        ? (String(e.verdict || '') === 'inconclusive' ? 'inconclusive' : 'ok')
        : 'failed'
      const next = setStep(s, id, {
        state,
        detail: String(e.detail || ''),
        duration_s: Number(e.duration_s || 0),
        result,
      })
      return patch(next, {
        currentStep: next.currentStep === id ? null : next.currentStep,
        lastSeq: seq,
        lastBuild: id === 'build' ? result : next.lastBuild,
      })
    }

    case 'run/end': {
      const verdict = String(e.verdict || '')
      return patch(s, {
        status: verdict === 'inconclusive' ? 'inconclusive'
          : verdict === 'failed' ? 'failed'
            : e.ok ? 'ok' : 'failed',
        endedAt: Number(e.ts) || null,
        lastSeq: seq,
        currentStep: null,
        steps: s.steps.map((v) => (v.state === 'pending' ? { ...v, state: 'skipped' as StepState } : v)),
      })
    }

    case 'run/cancel':
      return patch(s, {
        status: 'cancelled',
        endedAt: Number(e.ts) || null,
        lastSeq: seq,
        currentStep: null,
        steps: s.steps.map((v) =>
          v.state === 'running' || v.state === 'pending' ? { ...v, state: 'cancelled' as StepState } : v),
      })

    // 服务端因背压丢弃事件：必须归约，否则「静默丢事件」本身在界面上不存在。
    case 'stream/overrun':
      return patch(s, {
        lastSeq: seq > s.lastSeq ? seq : s.lastSeq,
        overrun: Math.max(s.overrun, Number(e.dropped || 0)),
        overrunScope: String(e.topic_scope || '') || s.overrunScope,
      })

    default:
      return s
  }
}

/**
 * 流已关闭但状态仍是 running → 收尾事件缺失（子进程被硬杀/写盘失败）。
 * 宁可显式判失败，也不留一个「永远在跑」的假界面。
 */
export function markStreamClosed(s: RunSnapshot, reason: string): RunSnapshot {
  if (s.status !== 'running') return s
  return patch(s, {
    status: 'failed',
    endedAt: Date.now() / 1000,
    currentStep: null,
    steps: s.steps.map((v) =>
      v.state === 'running' || v.state === 'pending'
        ? { ...v, state: 'failed' as StepState, detail: v.detail || `流已关闭（${reason}），未见收尾事件` }
        : v),
  })
}

// ── 单例桥 ────────────────────────────────────────────────────────

let snapshot: RunSnapshot = IDLE
const listeners = new Set<() => void>()

function emit(): void {
  for (const l of listeners) l()
}

export function applyEvent(e: ElabEvent): void {
  const next = reduce(snapshot, e)
  if (next === snapshot) return
  snapshot = next
  emit()
}

export function resetRun(): void {
  if (snapshot === IDLE) return
  snapshot = IDLE
  emit()
}

export function applyClosed(reason: string): void {
  const next = markStreamClosed(snapshot, reason)
  if (next === snapshot) return
  snapshot = next
  emit()
}

export function getRunSnapshot(): RunSnapshot {
  return snapshot
}

export function useRun(): RunSnapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getRunSnapshot,
    getRunSnapshot,
  )
}
