/**
 * 运行页：档位/步骤选择 → 命令预览 → 执行 → 阶段轨 + 证据轨。
 *
 * 「先看命令再执行」不是装饰：`clean` 会真删工作目录，烧录会真动硬件。
 * 预览走 `GET /api/plan`（无副作用），执行才走 `POST /api/run`。
 */

import { useMemo, useState } from 'react'
import { api, messageOf } from '../api'
import type { PlanPreview, ProjectCard, RunSnapshot } from '../types'
import { Btn, Empty, Tag, fmtDur } from '../ui'
import { EvidenceTail } from './EvidenceTail'
import { StageLadder, stepLabelOf } from './StageLadder'

export interface RunPaneProps {
  project: string
  card: ProjectCard | null
  stepsAll: string[]
  defaultSteps: string[]
  run: RunSnapshot
  running: boolean
  busy: boolean
  density: 'narrow' | 'mid' | 'wide'
  onRun(steps: string[], clean: boolean, jobs: number | null): void
  onCancel(): void
}

export function RunPane(props: RunPaneProps) {
  const { project, card, stepsAll, defaultSteps, run, running, busy, density } = props
  const [picked, setPicked] = useState<string[] | null>(null)
  const [clean, setClean] = useState(false)
  const [jobs, setJobs] = useState('')
  const [plan, setPlan] = useState<PlanPreview | null>(null)
  const [planError, setPlanError] = useState<string | null>(null)
  const [planning, setPlanning] = useState(false)
  const [filter, setFilter] = useState('all')
  const [focusStep, setFocusStep] = useState<string | null>(null)

  const availability = card?.steps ?? {}
  const selected = picked ?? defaultSteps.filter((s) => stepsAll.includes(s))
  const labels = card?.step_labels

  const ladder = useMemo(() => {
    if (run.steps.length > 0) return run.steps
    // 还没跑过：把选中的步骤画成 pending，让用户看见「将要发生什么」
    return selected.map((id, index) => ({ id, index, state: 'pending' as const, detail: '', duration_s: 0 }))
  }, [run.steps, selected.join(',')])

  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
    setPicked(next)
    setPlan(null)
  }

  const jobsNum = (() => {
    const n = Number(jobs)
    return Number.isFinite(n) && n > 0 ? n : null
  })()

  const doPreview = async () => {
    if (project === '') return
    setPlanning(true)
    setPlanError(null)
    try {
      setPlan(await api.plan({ project, steps: selected, clean, jobs: jobsNum ?? undefined }))
    }
    catch (error) {
      setPlanError(messageOf(error))
    }
    finally {
      setPlanning(false)
    }
  }

  const doRun = () => {
    if (project === '') return
    setPlan(null)
    props.onRun(selected, clean, jobsNum)
  }

  if (project === '') {
    return <Empty text="先在顶部选一个工程，或在「工程」页里挑一个。" />
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* 档位 + 动作 */}
      <div style={{ padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 6, flex: '0 0 auto' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {stepsAll.map((id) => {
            const on = selected.includes(id)
            const av = availability[id]
            const ok = av?.ok ?? true
            const label = stepLabelOf(id, labels)
            const tip = !ok
              ? `${label} 不可用：${av?.reason ?? '未知原因'}`
              : (av?.warn ?? '') !== ''
                  ? `${label}：${av!.warn}`
                  : (on ? `取消 ${label}` : `选中 ${label}`)
            return (
              <button
                key={id}
                type="button"
                title={tip}
                onClick={() => toggle(id)}
                style={{
                  height: 20,
                  padding: '0 7px',
                  borderRadius: 'var(--kharon-radius-sm)',
                  border: `1px solid ${on ? 'var(--kharon-btn-border)' : 'var(--kharon-border)'}`,
                  background: on ? 'var(--kharon-btn-bg)' : 'transparent',
                  color: on ? 'var(--kharon-fg-primary)' : ok ? 'var(--kharon-fg-secondary)' : 'var(--kharon-fg-dimmed)',
                  fontSize: 'var(--kharon-fs-xs)',
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-secondary)' }}>
            <input type="checkbox" checked={clean} onChange={(e: any) => { setClean(Boolean(e.target.checked)); setPlan(null) }} />
            clean
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-secondary)' }}>
            jobs
            <input
              value={jobs}
              placeholder="自动"
              onChange={(e: any) => { setJobs(String(e.target.value).replace(/[^\d]/g, '')); setPlan(null) }}
              style={{
                width: 42,
                height: 18,
                padding: '0 4px',
                borderRadius: 'var(--kharon-radius-sm)',
                border: '1px solid var(--kharon-border)',
                background: 'var(--kharon-bg-code)',
                color: 'var(--kharon-fg-primary)',
                fontSize: 11,
              }}
            />
          </label>
          <span style={{ flex: '1 1 auto' }} />
          <Btn compact disabled={busy || running || planning || selected.length === 0} onClick={doPreview}>
            预览命令
          </Btn>
          {running
            ? <Btn compact danger onClick={props.onCancel} disabled={busy}>取消 run</Btn>
            : <Btn compact primary disabled={busy || selected.length === 0} onClick={doRun}>运行</Btn>}
        </div>
      </div>

      {planError !== null
        ? <div style={{ padding: '0 8px 6px', color: 'var(--kharon-status-fail)', fontSize: 'var(--kharon-fs-xs)' }}>{planError}</div>
        : null}

      {plan !== null
        ? (
          <div
            style={{
              maxHeight: '38%',
              overflow: 'auto',
              borderTop: '1px solid var(--kharon-border)',
              padding: '4px 8px',
              background: 'var(--kharon-bg-code)',
              flex: '0 0 auto',
            }}
          >
            {plan.warnings.map((w, i) => (
              <div key={`w-${i}`} style={{ color: 'var(--kharon-status-run)', fontSize: 11 }}>⚠ {w}</div>
            ))}
            {plan.plan.map((p) => (
              <div key={p.step} style={{ marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ fontSize: 11, color: 'var(--kharon-fg-primary)' }}>{stepLabelOf(p.step, labels)}</span>
                  {p.blocked ? <Tag tone="fail">会被前置产物挡住</Tag> : null}
                  {!p.spawns ? <Tag>同进程</Tag> : null}
                </div>
                {p.commands.map((argv, i) => (
                  <div key={`c-${i}`} style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-secondary)', wordBreak: 'break-all' }}>
                    $ {argv.join(' ')}
                  </div>
                ))}
                {p.note !== '' ? <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>{p.note}</div> : null}
                {p.effects.map((ef, i) => (
                  <div key={`e-${i}`} style={{ fontSize: 10, color: 'var(--kharon-status-run)' }}>副作用：{ef}</div>
                ))}
              </div>
            ))}
            {plan.plan.length === 0 ? <div style={{ fontSize: 11, color: 'var(--kharon-fg-muted)' }}>没有要执行的步骤。</div> : null}
          </div>
        )
        : null}

      {/* 状态条 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '3px 8px',
          borderTop: '1px solid var(--kharon-border)',
          fontSize: 'var(--kharon-fs-xs)',
          color: 'var(--kharon-fg-muted)',
          flex: '0 0 auto',
        }}
      >
        <span>{run.run === null ? '未开始' : `run ${run.run.slice(0, 12)}`}</span>
        <span>·</span>
        <span style={{ color: run.status === 'failed' ? 'var(--kharon-status-fail)' : run.status === 'ok' ? 'var(--kharon-status-ok)' : 'var(--kharon-fg-muted)' }}>
          {run.status}
        </span>
        {run.endedAt !== null && run.startedAt !== null
          ? <span>· {fmtDur(run.endedAt - run.startedAt)}</span>
          : null}
        {run.overrun > 0 ? <Tag tone="warn">丢弃 {run.overrun}</Tag> : null}
        <span style={{ flex: '1 1 auto' }} />
        <select
          value={filter}
          onChange={(e: any) => setFilter(String(e.target.value))}
          style={{
            height: 18,
            border: '1px solid var(--kharon-border)',
            borderRadius: 'var(--kharon-radius-sm)',
            background: 'transparent',
            color: 'var(--kharon-fg-secondary)',
            fontSize: 10,
          }}
        >
          <option value="all">全部日志</option>
          <option value="stdout">stdout</option>
          <option value="stderr">stderr</option>
          <option value="run">步骤摘要</option>
          <option value="serial">串口</option>
        </select>
      </div>

      <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {ladder.length > 0
          ? (
            <div style={{ flex: '0 0 auto', maxHeight: '46%', overflow: 'auto' }}>
              <StageLadder
                steps={ladder}
                availability={availability}
                labels={labels}
                focusStep={focusStep}
                running={running}
                density={density}
                onFocus={setFocusStep}
                onRunOne={(step) => props.onRun([step], clean, jobsNum)}
              />
            </div>
          )
          : null}
        <EvidenceTail filter={filter} />
      </div>
    </div>
  )
}
