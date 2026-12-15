/**
 * 证据轨的环形缓冲。
 *
 * ★ 日志**不进** React 状态：`proc/*` 动辄上万行，逐行 setState 会把窄栏拖死。
 *   这里只做三件事：追加、限长、按 ~80ms 节流通知「有新行了」；
 *   `EvidenceTail` 订阅的是**版本号**，渲染时直接从模块读数组。
 */

import { useSyncExternalStore } from 'react'
import type { ElabEvent } from './types'

export type LogTone = 'normal' | 'ok' | 'warn' | 'alert' | 'dim'

export interface LogLine {
  seq: number
  t: string
  text: string
  tone: LogTone
  channel: string
}

export const TAIL_CAPACITY = 1500

const lines: LogLine[] = []
let version = 0
let dirty = false
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function emit(): void {
  dirty = false
  version += 1
  for (const l of listeners) l()
}

function notify(): void {
  if (dirty) return
  dirty = true
  if (timer !== undefined) return
  timer = setTimeout(() => {
    timer = undefined
    if (dirty) emit()
  }, 80)
}

function clock(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '--:--:--'
  const d = new Date(ts * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function toneOf(text: string): LogTone {
  const low = text.toLowerCase()
  if (low.includes('hardfault') || low.includes('hard fault') || low.includes('panic')) return 'alert'
  if (low.includes(' error') || low.includes('failed') || low.includes('✗') || low.startsWith('error')) return 'alert'
  if (low.includes('warning') || low.includes('warn') || low.includes('⚠')) return 'warn'
  return 'normal'
}

function push(line: LogLine): void {
  lines.push(line)
  if (lines.length > TAIL_CAPACITY) lines.splice(0, lines.length - TAIL_CAPACITY)
  notify()
}

function pushText(seq: number, ts: number, text: string, channel: string, tone?: LogTone): void {
  if (text === '') return
  push({ seq, t: clock(ts), text, tone: tone ?? toneOf(text), channel })
}

/** 一条事件 → 日志行（通道/步骤行文案属于**呈现**，不写回归约）。 */
export function ingest(event: ElabEvent): void {
  const topic = String(event.topic || '')
  const seq = Number(event.seq || 0)
  const ts = Number(event.ts || 0)

  if (topic === 'proc/stdout-batch') {
    const batch = (event.lines as string[] | undefined) || []
    for (const text of batch) pushText(seq, ts, String(text), 'stdout')
    return
  }
  switch (topic) {
    case 'proc/stdout':
      pushText(seq, ts, String(event.line ?? event.text ?? ''), 'stdout')
      return
    case 'proc/stderr':
      pushText(seq, ts, String(event.line ?? event.text ?? ''), 'stderr', 'alert')
      return
    case 'proc/exit':
      pushText(seq, ts, `进程退出 rc=${String(event.rc ?? '?')}`, 'proc', Number(event.rc) === 0 ? 'dim' : 'alert')
      return
    case 'serial/line':
      pushText(seq, ts, String(event.line ?? event.text ?? ''), 'serial')
      return
    case 'serial/closed-loop':
      pushText(seq, ts, `闭环判定：${String(event.verdict || '?')}（${String(event.rule || '')}）`, 'serial',
        String(event.verdict) === 'ok' ? 'ok' : 'warn')
      return
    case 'run/step-enter':
      pushText(seq, ts, `▶ ${String(event.step || '?')}`, 'run', 'dim')
      return
    case 'run/step-exit':
      pushText(seq, ts,
        `${event.ok ? '✓' : '✗'} ${String(event.step || '?')} · ${String(event.detail || '')}`,
        'run', event.ok ? 'ok' : 'alert')
      return
    case 'run/end':
      pushText(seq, ts, `run 结束 · ${String(event.verdict || (event.ok ? 'ok' : 'failed'))}`, 'run',
        event.ok ? 'ok' : 'alert')
      return
    case 'run/cancel':
      pushText(seq, ts, 'run 已取消', 'run', 'warn')
      return
    case 'stream/overrun':
      pushText(seq, ts,
        `⚠ 服务端背压丢弃 ${String(event.dropped ?? '?')} 条（${String(event.topic_scope || '*')}）`,
        'run', 'warn')
      return
    case 'stream/closed':
      pushText(seq, ts, `流已关闭 · ${String(event.reason || 'unknown')}`, 'run', 'dim')
      return
    default:
      return
  }
}

export function getLines(): readonly LogLine[] {
  return lines
}

export function clearLogs(): void {
  if (lines.length === 0) return
  lines.length = 0
  emit()
}

export function useLogVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version,
    () => version,
  )
}
