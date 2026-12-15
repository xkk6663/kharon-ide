/**
 * 证据轨 —— run 日志的只读尾巴。
 *
 * 纪律：
 *  ① **只读环形缓冲**：行不来自 props（props 携带上千行会击穿 React）；
 *  ② **贴底才自动滚**：用户往上翻时不能被新行拽回底部；
 *  ③ 通道过滤在前端做，服务端不重复存一份。
 */

import { useLayoutEffect, useRef } from 'react'
import { clearLogs, getLines, useLogVersion } from '../logs'
import type { LogTone } from '../logs'
import { Btn } from '../ui'

const TONE_COLOR: Record<LogTone, string> = {
  normal: 'var(--kharon-fg-secondary)',
  ok: 'var(--kharon-status-ok)',
  warn: 'var(--kharon-status-run)',
  alert: 'var(--kharon-status-fail)',
  dim: 'var(--kharon-fg-muted)',
}

export interface EvidenceTailProps {
  /** all | stdout | stderr | run | serial */
  filter: string
  height?: number
}

export function EvidenceTail({ filter, height = 0 }: EvidenceTailProps) {
  useLogVersion()
  const boxRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const lines = getLines()
  const shown = filter === 'all' ? lines : lines.filter((l) => l.channel === filter)

  useLayoutEffect(() => {
    const el = boxRef.current
    if (el === null || !stickRef.current) return
    el.scrollTop = el.scrollHeight
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: height > 0 ? '0 0 auto' : '1 1 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 22, padding: '0 8px', flex: '0 0 auto' }}>
        <span style={{ fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-muted)' }}>
          证据轨 · {shown.length}{lines.length !== shown.length ? `/${lines.length}` : ''} 行
        </span>
        <span style={{ flex: '1 1 auto' }} />
        <Btn compact onClick={() => clearLogs()} disabled={lines.length === 0}>清空</Btn>
      </div>
      <div
        ref={boxRef}
        onScroll={(e: any) => {
          const el = e.currentTarget as HTMLDivElement
          stickRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12
        }}
        style={{
          flex: '1 1 auto',
          minHeight: height > 0 ? height : 60,
          overflow: 'auto',
          padding: '4px 8px 8px',
          background: 'var(--kharon-bg-code)',
          borderTop: '1px solid var(--kharon-border)',
          fontFamily: 'var(--kharon-font-mono)',
          fontSize: 11,
          lineHeight: 1.45,
        }}
      >
        {shown.length === 0
          ? <div style={{ color: 'var(--kharon-fg-muted)' }}>还没有日志。跑一次闭环或打开串口后会出现在这里。</div>
          : shown.map((line, i) => (
            <div key={`${line.seq}-${i}`} style={{ display: 'flex', gap: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              <span style={{ color: 'var(--kharon-fg-dimmed)', flex: '0 0 auto' }}>{line.t}</span>
              <span style={{ color: TONE_COLOR[line.tone], minWidth: 0 }}>{line.text}</span>
            </div>
          ))}
      </div>
    </div>
  )
}
