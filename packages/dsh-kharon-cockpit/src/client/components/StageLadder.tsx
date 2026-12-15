/**
 * 阶段轨 —— 步骤状态机的一维投影。
 *
 * 设计约束（与 elab 的驾驶舱同构）：
 *  ① **组件不推导状态**：`StepView.state` 直接来自 `run-store` 的归约，
 *     七态 pending / running / ok / failed / inconclusive / skipped / cancelled；
 *  ② **点行 = 聚焦证据轨，点 ▶ = 只跑这一步**（防误触烧录）；
 *  ③ **可用性只有一个来源**：`project.steps[id].ok/reason`（内核算好）。
 *     置灰时必须能看到原因，不让用户点了才知道失败。
 */

import type { StepState, StepView } from '../types'
import { Btn, fmtDur } from '../ui'

const STATE_TONE: Record<StepState, { dot: string, text: string, label: string }> = {
  pending: { dot: 'var(--kharon-status-idle)', text: 'var(--kharon-fg-muted)', label: '待跑' },
  running: { dot: 'var(--kharon-accent)', text: 'var(--kharon-fg-primary)', label: '运行中' },
  ok: { dot: 'var(--kharon-status-ok)', text: 'var(--kharon-fg-primary)', label: '成功' },
  failed: { dot: 'var(--kharon-status-fail)', text: 'var(--kharon-status-fail)', label: '失败' },
  inconclusive: { dot: 'var(--kharon-status-run)', text: 'var(--kharon-status-run)', label: '未验证' },
  skipped: { dot: 'var(--kharon-fg-dimmed)', text: 'var(--kharon-fg-dimmed)', label: '未执行' },
  cancelled: { dot: 'var(--kharon-status-run)', text: 'var(--kharon-status-run)', label: '已取消' },
}

const DOT: Record<StepState, string> = {
  pending: '○',
  running: '◐',
  ok: '●',
  failed: '✕',
  inconclusive: '?',
  skipped: '–',
  cancelled: '○',
}

const FALLBACK_LABEL: Record<string, string> = {
  doctor: '体检',
  doctor_deep: '深度体检',
  build: '编译',
  report: '用量报告',
  flash: '烧录',
  debug_verify: '调试校验',
  monitor: '串口闭环',
}

export function stepLabelOf(id: string, labels?: Record<string, string>): string {
  if (labels && typeof labels[id] === 'string' && labels[id] !== '') return labels[id]
  if (FALLBACK_LABEL[id]) return FALLBACK_LABEL[id]
  return id.startsWith('tool:') ? `工具·${id.slice(5)}` : id
}

export interface StageLadderProps {
  steps: StepView[]
  availability: Record<string, { ok: boolean, reason: string }>
  labels?: Record<string, string>
  focusStep: string | null
  running: boolean
  density: 'narrow' | 'mid' | 'wide'
  onFocus(step: string): void
  onRunOne(step: string): void
}

export function StageLadder(props: StageLadderProps) {
  const { steps, availability, labels, focusStep, running, density } = props
  if (steps.length === 0) return null
  return (
    <div role="list" aria-label="流水线状态">
      {steps.map((step) => {
        const tone = STATE_TONE[step.state] ?? STATE_TONE.pending
        const available = availability[step.id]
        const ok = available?.ok ?? true
        const disabled = running || !ok
        const label = stepLabelOf(step.id, labels)
        const showDetail = density !== 'narrow' && step.detail !== ''
        return (
          <div
            key={step.id}
            role="listitem"
            title={available && !ok
              ? `不可用：${available.reason || '未知原因'}`
              : (available?.warn ?? '') !== '' ? available!.warn : (step.detail || label)}
            onClick={() => props.onFocus(step.id)}
            style={{
              cursor: 'pointer',
              background: focusStep === step.id ? 'var(--kharon-bg-raised)' : 'transparent',
              borderBottom: '1px solid var(--kharon-border)',
              opacity: step.state === 'skipped' ? 0.55 : 1,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 26, padding: '0 8px' }}>
              <span style={{ color: tone.dot, width: 12, textAlign: 'center' }}>{DOT[step.state] ?? '○'}</span>
              <span
                style={{
                  flex: '1 1 auto',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: 'var(--kharon-fs-sm)',
                  color: tone.text,
                  fontWeight: step.state === 'running' ? 600 : 400,
                }}
              >
                {label}
              </span>
              <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', whiteSpace: 'nowrap' }}>{tone.label}</span>
              {step.duration_s > 0
                ? <span style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-muted)' }}>{fmtDur(step.duration_s)}</span>
                : null}
              <Btn
                compact
                disabled={disabled}
                title={ok ? `只跑这一步：${label}` : `不可用：${available?.reason ?? '未知原因'}`}
                onClick={() => props.onRunOne(step.id)}
                style={{ width: 20, padding: 0 }}
              >
                ▶
              </Btn>
            </div>
            {showDetail
              ? (
                <div
                  style={{
                    padding: '0 8px 5px 26px',
                    fontFamily: 'var(--kharon-font-mono)',
                    fontSize: 11,
                    lineHeight: 1.5,
                    color: 'var(--kharon-fg-secondary)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {step.detail}
                </div>
              )
              : null}
          </div>
        )
      })}
    </div>
  )
}
