/**
 * 「接入」页：**输入芯片型号 → 点一次 → 拿到一个能编译的最小工程**。
 *
 * 这一页只做三件事（全部事实来自内核，前端不算业务）：
 *   ① 解析：`GET /api/chip/resolve` 把料号换成 board 候选（带排序理由，可人工改选）；
 *   ② 接入：`POST /api/chip/onboard` → 202 + job（建工程 / 拉环境 / 构建 / 断言）；
 *   ③ 进度：`GET /api/chip/job` 500ms 轮询 stage + 日志尾 + 断言表。
 *
 * ★ 为什么不在前端拼"推荐规则"：候选排序是内核的确定性事实（`config/chip_aliases.yaml`
 *   + 已适配板级包），前端只渲染。这里再抄一份，就会变成第二套真相。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, messageOf } from '../api'
import type { ChipJobSnapshot, ChipResolveResponse } from '../types'
import { Btn, Dot, Empty, Tag } from '../ui'

export interface ChipPaneProps {
  /** 面板可见时才轮询（不可见就停，别在后台打内核）。 */
  active: boolean
  /** 接入成功：把新工程名交给外层刷新工程列表并选中。 */
  onProjectCreated(name: string): void
}

const POLL_MS = 500

const inputStyle = {
  height: 22,
  padding: '0 6px',
  borderRadius: 'var(--kharon-radius-sm)',
  border: '1px solid var(--kharon-border)',
  background: 'var(--kharon-bg-code)',
  color: 'var(--kharon-fg-primary)',
  fontSize: 'var(--kharon-fs-xs)',
  minWidth: 0,
}

export function ChipPane(props: ChipPaneProps) {
  const { active, onProjectCreated } = props
  const [model, setModel] = useState('')
  const [resolved, setResolved] = useState<ChipResolveResponse | null>(null)
  const [board, setBoard] = useState('')
  const [name, setName] = useState('')
  const [installTools, setInstallTools] = useState(true)
  const [doBuild, setDoBuild] = useState(true)
  const [jobId, setJobId] = useState('')
  const [job, setJob] = useState<ChipJobSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const doneRef = useRef(false)

  const resolve = useCallback(async () => {
    const m = model.trim()
    if (m === '') {
      setError('先填一个芯片型号（如 STM32F401RET6 / nRF52840 / ESP32-S3）')
      return
    }
    setBusy(true)
    setError('')
    setJob(null)
    setJobId('')
    try {
      const rv = await api.chipResolve(m)
      setResolved(rv)
      setBoard(rv.best?.board ?? '')
      if (!rv.known) setError(rv.suggestion ?? '这个型号解析不到 board')
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }, [model])

  const start = useCallback(async () => {
    const m = model.trim()
    if (m === '') return
    setBusy(true)
    setError('')
    doneRef.current = false
    try {
      const started = await api.chipOnboard({
        model: m,
        name: name.trim() === '' ? undefined : name.trim(),
        board: board === '' ? undefined : board,
        installTools,
        build: doBuild,
      })
      setJobId(String(started.id))
      setJob(null)
    }
    catch (err) {
      setBusy(false)
      setError(messageOf(err))
    }
  }, [model, name, board, installTools, doBuild])

  // 轮询：终态（ok/failed）后停表，并把新工程交给外层选中。
  useEffect(() => {
    if (jobId === '' || !active) return
    let alive = true
    const tick = async () => {
      try {
        const snap = await api.chipJob(jobId)
        if (!alive) return
        setJob(snap)
        if (snap.state === 'ok' || snap.state === 'failed') {
          doneRef.current = true
          setBusy(false)
          if (snap.state === 'failed') setError(snap.error ?? '接入失败')
          const created = snap.result?.project
          if (snap.state === 'ok' && typeof created === 'string' && created !== '') {
            onProjectCreated(created)
          }
        }
      }
      catch (err) {
        if (!alive) return
        doneRef.current = true
        setBusy(false)
        setError(messageOf(err))
      }
    }
    void tick()
    const id = window.setInterval(() => {
      if (!doneRef.current) void tick()
    }, POLL_MS)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [jobId, active, onProjectCreated])

  const result = job?.result ?? null
  const ver = result?.verify ?? null
  const logs = job?.log ?? []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* 输入行 */}
      <div style={{ display: 'flex', gap: 6, padding: '6px 8px', flex: '0 0 auto' }}>
        <input
          value={model}
          placeholder="芯片型号：STM32F401RET6 / nRF52840 / ESP32-S3"
          onChange={(e: any) => setModel(String(e.target.value))}
          onKeyDown={(e: any) => { if (e.key === 'Enter') void resolve() }}
          style={{ ...inputStyle, flex: '1 1 auto' }}
        />
        <Btn compact disabled={busy} onClick={() => void resolve()}>{busy ? '解析…' : '解析'}</Btn>
      </div>

      {error !== ''
        ? (
          <div
            role="alert"
            style={{
              display: 'flex',
              gap: 6,
              alignItems: 'center',
              padding: '3px 8px',
              flex: '0 0 auto',
              borderBottom: '1px solid var(--kharon-border)',
              color: 'var(--kharon-status-fail)',
              fontSize: 'var(--kharon-fs-xs)',
            }}
          >
            <span style={{ flex: '1 1 auto', wordBreak: 'break-word' }}>{error}</span>
            <Btn compact onClick={() => setError('')}>×</Btn>
          </div>
        )
        : null}

      <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
        {resolved === null
          ? (
            <Empty text={'输入型号后点「解析」：内核会按料号规则归一到 SoC，再从 board.yml 的 soc 事实反查候选板。\n整个过程只读，不写盘。'} />
          )
          : (
            <div style={{ padding: '6px 8px' }}>
              <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                <Tag tone={resolved.known ? 'ok' : 'fail'}>{resolved.known ? '已识别' : '未识别'}</Tag>
                <Tag>{resolved.soc || '无 SoC'}</Tag>
                <Tag>{resolved.vendor || '通用归一'}</Tag>
                <span style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-muted)' }}>
                  {resolved.boards.length}/{resolved.board_count} 候选
                </span>
              </div>
              {resolved.notes.map((n) => (
                <div key={n} style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', lineHeight: 1.6 }}>· {n}</div>
              ))}

              <div style={{ marginTop: 6 }}>
                {resolved.boards.map((c) => {
                  const on = c.board === board
                  return (
                    <div
                      key={c.board}
                      onClick={() => setBoard(c.board)}
                      style={{
                        cursor: 'pointer',
                        padding: '4px 6px',
                        borderBottom: '1px solid var(--kharon-border)',
                        borderLeft: `2px solid ${on ? 'var(--kharon-accent)' : 'transparent'}`,
                        background: on ? 'var(--kharon-bg-raised)' : 'transparent',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Dot tone={on ? 'accent' : 'idle'} />
                        <span style={{ fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-primary)', fontWeight: on ? 600 : 400 }}>
                          {c.board}
                        </span>
                        {c.adapted ? <Tag tone="ok">已适配</Tag> : null}
                        <Tag>{c.soc}</Tag>
                        <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>
                          {c.runner || '无 runner'} · flash {c.flash_kb}KB / ram {c.ram_kb}KB
                        </span>
                      </div>
                      {on
                        ? (
                          <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', marginTop: 2 }}>
                            {c.reasons.slice(0, 3).join('；') || '无额外理由'}
                          </div>
                        )
                        : null}
                    </div>
                  )
                })}
              </div>

              {/* 参数 */}
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                <input
                  value={name}
                  placeholder="工程名（可空，默认由型号推导）"
                  onChange={(e: any) => setName(String(e.target.value))}
                  style={{ ...inputStyle, flex: '1 1 140px' }}
                />
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 10, color: 'var(--kharon-fg-secondary)' }}>
                  <input type="checkbox" checked={installTools} onChange={(e: any) => setInstallTools(Boolean(e.target.checked))} />
                  缺环境就拉
                </label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 10, color: 'var(--kharon-fg-secondary)' }}>
                  <input type="checkbox" checked={doBuild} onChange={(e: any) => setDoBuild(Boolean(e.target.checked))} />
                  构建并断言
                </label>
                <Btn
                  compact
                  primary
                  disabled={busy || board === '' || !resolved.known}
                  onClick={() => void start()}
                >
                  {busy ? '接入中…' : '一键接入'}
                </Btn>
              </div>
            </div>
          )}
      </div>

      {/* 任务进度 */}
      {job !== null
        ? (
          <div style={{ flex: '0 0 auto', borderTop: '1px solid var(--kharon-border)', maxHeight: '45%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 8px', flex: '0 0 auto' }}>
              <Dot tone={job.state === 'ok' ? 'ok' : job.state === 'failed' ? 'fail' : 'warn'} />
              <span style={{ fontSize: 'var(--kharon-fs-xs)', color: 'var(--kharon-fg-primary)' }}>
                {job.state === 'ok' ? '完成' : job.state === 'failed' ? '失败' : job.stage}
              </span>
              <span style={{ flex: '1 1 auto' }} />
              {result?.project ? <Tag tone="ok">{result.project}</Tag> : null}
              {ver ? <Tag tone={ver.ok ? 'ok' : 'fail'}>{ver.ok ? '断言全过' : '断言未过'}</Tag> : null}
            </div>
            {ver
              ? (
                <div style={{ padding: '0 8px 4px', flex: '0 0 auto' }}>
                  {ver.checks.map((c) => (
                    <div key={c.name} style={{ display: 'flex', gap: 5, fontSize: 10, color: c.ok ? 'var(--kharon-fg-secondary)' : 'var(--kharon-status-fail)' }}>
                      <span style={{ width: 10 }}>{c.ok ? '✓' : '✗'}</span>
                      <span style={{ fontFamily: 'var(--kharon-font-mono)', minWidth: 128 }}>{c.name}</span>
                      <span style={{ flex: '1 1 auto', wordBreak: 'break-word' }}>{c.detail}</span>
                    </div>
                  ))}
                </div>
              )
              : null}
            <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto', padding: '0 8px 6px' }}>
              {logs.slice(-40).map((line, i) => (
                <div
                  key={`${i}-${line.slice(0, 12)}`}
                  style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                >
                  {line}
                </div>
              ))}
            </div>
          </div>
        )
        : null}
    </div>
  )
}
