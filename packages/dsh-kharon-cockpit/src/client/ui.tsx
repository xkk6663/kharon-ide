/**
 * 面板内的最小 UI 原语（按钮/标签/状态点/分区/空态）。
 *
 * 全部用 `--kharon-*` 令牌的内联样式：client 半没有 CSS 构建管线，
 * 内联样式保证「换主题即生效」，也不会和宿主的类名打架。
 */

import type { CSSProperties, ReactNode } from 'react'

export const TONE: Record<string, string> = {
  ok: 'var(--kharon-status-ok)',
  fail: 'var(--kharon-status-fail)',
  warn: 'var(--kharon-status-run)',
  idle: 'var(--kharon-status-idle)',
  accent: 'var(--kharon-accent)',
}

export const MONO: CSSProperties = {
  fontFamily: 'var(--kharon-font-mono)',
  fontSize: 'var(--kharon-fs-xs)',
}

export function Dot({ tone }: { tone: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: 7,
        height: 7,
        borderRadius: '50%',
        background: TONE[tone] ?? TONE.idle,
        flex: '0 0 auto',
      }}
    />
  )
}

export function Tag({ tone, children }: { tone?: string, children: ReactNode }) {
  const color = tone ? TONE[tone] ?? 'var(--kharon-fg-muted)' : 'var(--kharon-fg-muted)'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '0 5px',
        height: 16,
        borderRadius: 'var(--kharon-radius-sm)',
        border: `1px solid ${tone ? color : 'var(--kharon-border)'}`,
        color,
        fontSize: 10,
        lineHeight: '16px',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  )
}

export function Btn(props: {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  title?: string
  primary?: boolean
  danger?: boolean
  compact?: boolean
  style?: CSSProperties
}) {
  const { primary, danger, disabled, compact } = props
  return (
    <button
      type="button"
      title={props.title}
      disabled={disabled}
      onClick={props.onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        height: compact ? 20 : 24,
        padding: compact ? '0 6px' : '0 9px',
        borderRadius: 'var(--kharon-radius-sm)',
        border: `1px solid ${primary && !disabled ? 'var(--kharon-btn-border)' : 'var(--kharon-border)'}`,
        background: primary && !disabled ? 'var(--kharon-btn-bg)' : 'transparent',
        color: disabled
          ? 'var(--kharon-fg-dimmed)'
          : danger ? 'var(--kharon-status-fail)' : primary ? 'var(--kharon-btn-fg)' : 'var(--kharon-fg-secondary)',
        fontFamily: 'var(--kharon-font-sans)',
        fontSize: 'var(--kharon-fs-xs)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        whiteSpace: 'nowrap',
        ...props.style,
      }}
    >
      {props.children}
    </button>
  )
}

/** 面板内分区：标题 + 右侧动作 + 内容（内容默认不滚动，由调用方决定）。 */
export function Section(props: {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
  grow?: boolean
  pad?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: props.grow ? '1 1 auto' : '0 0 auto',
        minHeight: 0,
        borderTop: '1px solid var(--kharon-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          height: 24,
          padding: '0 8px',
          flex: '0 0 auto',
          background: 'var(--kharon-bg-surface)',
        }}
      >
        <span style={{ fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-muted)' }}>{props.title}</span>
        <span style={{ flex: '1 1 auto' }} />
        {props.actions}
      </div>
      <div
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          padding: props.pad === false ? 0 : '6px 8px',
          overflow: 'auto',
        }}
      >
        {props.children}
      </div>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return (
    <div style={{ padding: '10px 8px', fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-muted)', lineHeight: 1.6 }}>
      {text}
    </div>
  )
}

export function ErrorBar({ text, onRetry }: { text: string, onRetry?: () => void }) {
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 8px',
        borderBottom: '1px solid var(--kharon-border)',
        background: 'var(--kharon-bg-surface)',
        color: 'var(--kharon-status-fail)',
        fontSize: 'var(--kharon-fs-xs)',
        flex: '0 0 auto',
      }}
    >
      <span style={{ flex: '1 1 auto', wordBreak: 'break-word' }}>{text}</span>
      {onRetry ? <Btn compact onClick={onRetry}>重试</Btn> : null}
    </div>
  )
}

export function Bar({ pct, tone }: { pct: number, tone?: string }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0))
  return (
    <div
      style={{
        position: 'relative',
        height: 5,
        flex: '1 1 auto',
        minWidth: 40,
        background: 'var(--kharon-bg-raised)',
        borderRadius: 3,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: '0 auto 0 0',
          width: `${v}%`,
          background: tone ?? (v > 92 ? 'var(--kharon-status-fail)' : v > 75 ? 'var(--kharon-status-run)' : 'var(--kharon-accent)'),
          borderRadius: 3,
        }}
      />
    </div>
  )
}

export function fmtDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—'
  if (sec < 60) return `${sec.toFixed(2)}s`
  return `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s`
}

export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1024 / 1024).toFixed(2)} MiB`
}
