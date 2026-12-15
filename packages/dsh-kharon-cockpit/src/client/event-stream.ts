/**
 * `/kharon/api/events` 的 SSE 客户端（自管游标 + 退避重连）。
 *
 * 三条来自内核实测的事实，一条都不能丢：
 *  ① 服务端发 `id: <seq>` + `event: <topic>`；首帧起点用 `from=`，
 *     重连时用**我们自己记的** `lastSeq`（新 EventSource 不带浏览器记的 Last-Event-ID）。
 *  ② run 结束的**唯一**信号是 `event: stream/closed`，不是 `onerror`。
 *     在 onerror 里关会把「网络抖动」误判成「跑完了」，日志从此接不上。
 *  ③ 高频行被服务端合并成 `proc/stdout-batch`，本层不再节流。
 *
 * 面板特有：**可见性驱动** —— 不可见就断开。内核 SSE 连接数是有限信号量，
 * 隐藏的面板占着一条会挤掉真在看的消费者。
 */

import { withSession } from './runtime'
import type { ElabEvent } from './types'

/** 内核发帧用到的全部 topic（`contracts/events.schema.json` 的镜像）。 */
export const KNOWN_TOPICS = [
  'run/start',
  'run/step-enter',
  'run/step-exit',
  'run/end',
  'run/cancel',
  'proc/stdout',
  'proc/stderr',
  'proc/stdout-batch',
  'proc/exit',
  'serial/open',
  'serial/line',
  'serial/close',
  'serial/error',
  'serial/closed-loop',
  'debug/opened',
  'debug/state',
  'debug/stop',
  'debug/breakpoint',
  'debug/output',
  'debug/error',
  'debug/closed',
  'stream/overrun',
] as const

export type StreamState = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export interface StreamSink {
  onEvent(event: ElabEvent): void
  onClosed(reason: string): void
}

export interface StreamOptions {
  run: string | null
  maxBackoffMs?: number
  maxRetries?: number
}

export class EventStream {
  private es: EventSource | undefined
  private state: StreamState = 'idle'
  private lastSeq = 0
  private retries = 0
  private visible = true
  private disposed = false
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private run: string | null
  private readonly maxBackoffMs: number
  private readonly maxRetries: number
  private readonly sink: StreamSink

  constructor(opts: StreamOptions, sink: StreamSink) {
    this.run = opts.run
    this.maxBackoffMs = opts.maxBackoffMs ?? 15_000
    this.maxRetries = opts.maxRetries ?? 6
    this.sink = sink
    if (this.run !== null) this.connect()
  }

  getState(): { state: StreamState, lastSeq: number } {
    return { state: this.state, lastSeq: this.lastSeq }
  }

  switchRun(run: string | null): void {
    if (this.run === run) return
    this.run = run
    this.lastSeq = 0
    this.retries = 0
    this.disconnect()
    if (run !== null && this.visible) this.connect()
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return
    this.visible = visible
    if (!visible) {
      this.disconnect()
      this.state = 'idle'
      return
    }
    if (this.run !== null && this.es === undefined) this.connect()
  }

  dispose(): void {
    this.disposed = true
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer)
    this.disconnect()
  }

  private connect(): void {
    if (this.disposed || this.run === null) return
    this.disconnect()
    this.state = 'connecting'
    const q = new URLSearchParams({ run: this.run, from: String(this.lastSeq) })
    const es = new EventSource(withSession(`/kharon/api/events?${q.toString()}`))
    this.es = es

    es.onopen = () => {
      this.state = 'open'
      this.retries = 0
    }
    es.onmessage = (ev: MessageEvent<string>) => this.ingestRaw(ev.data)

    for (const topic of KNOWN_TOPICS) {
      es.addEventListener(topic, (ev) => this.ingestRaw((ev as MessageEvent<string>).data))
    }
    es.addEventListener('stream/closed', (ev) => {
      const data = safeJson((ev as MessageEvent<string>).data)
      this.state = 'closed'
      this.disconnect()
      this.sink.onClosed(String(data?.reason ?? 'unknown'))
    })
    es.onerror = () => {
      if (this.state === 'closed' || this.disposed) return
      this.state = 'error'
      this.scheduleReconnect()
    }
  }

  private ingestRaw(raw: string): void {
    const e = safeJson(raw) as ElabEvent | null
    if (e === null) return
    const seq = Number(e.seq ?? 0)
    // 去重 + 单调推进：重连时可能重叠一小段
    if (Number.isFinite(seq) && seq > 0) {
      if (seq <= this.lastSeq) return
      this.lastSeq = seq
    }
    this.sink.onEvent(e)
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.visible) return
    if (this.retries >= this.maxRetries) return
    this.retries += 1
    const delay = Math.min(500 * 2 ** (this.retries - 1), this.maxBackoffMs)
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      this.connect()
    }, delay)
  }

  private disconnect(): void {
    if (this.es === undefined) return
    this.es.close()
    this.es = undefined
  }
}

function safeJson(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>
  }
  catch {
    return null
  }
}
