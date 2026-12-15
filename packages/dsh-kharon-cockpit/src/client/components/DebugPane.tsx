/**
 * 调试页：GDB 会话的窄栏形态（会话 → 控制 → 寄存器/调用栈/断点）。
 *
 * 只读与副作用严格分开：
 *  - `GET /api/debug/session|registers|stack|breakpoints` 纯读；
 *  - `POST /api/debug/control` 会真让目标停下来（`reset` 还必须 `confirm=true`，
 *    这里做成**二次点击确认**，不弹 `window.confirm` —— 宿主里它会阻塞整页）。
 *
 * 会话是内核侧单例：面板只是它的观察者，所以状态一律以 `GET session` 为准，
 * 不用本地乐观状态。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, messageOf } from '../api'
import type {
  DebugBreakpoint,
  DebugRegGroup,
  DebugSessionSnapshot,
  DebugStackFrame,
} from '../types'
import { Btn, Empty, Section, Tag } from '../ui'

export interface DebugPaneProps {
  project: string
  active: boolean
}

export function DebugPane(props: DebugPaneProps) {
  const [session, setSession] = useState<DebugSessionSnapshot | null>(null)
  const [allowWrite, setAllowWrite] = useState(false)
  const [regs, setRegs] = useState<DebugRegGroup[]>([])
  const [stack, setStack] = useState<DebugStackFrame[]>([])
  const [bps, setBps] = useState<DebugBreakpoint[]>([])
  const [bpLoc, setBpLoc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [armed, setArmed] = useState(false)
  const stopSeqRef = useRef<number>(-1)

  const sid = session?.id

  const loadSession = useCallback(async () => {
    try {
      const res = await api.debugSession()
      const s = res.session
      setSession(s)
      setAllowWrite(Boolean(res.allow_write))
      if (s === null) {
        setRegs([])
        setStack([])
        setBps([])
        return
      }
      if (s.state === 'stopped' && s.stop !== null) {
        const stopSeq = Number((s.stop as unknown as { seq?: number }).seq ?? -1)
        if (stopSeq !== stopSeqRef.current) {
          stopSeqRef.current = stopSeq
          void refreshViews(s.id)
        }
      }
    }
    catch (err) {
      setSession(null)
      setError(messageOf(err))
    }
  }, [])

  const refreshViews = async (sessionId: string) => {
    const jobs: Array<Promise<void>> = [
      api.debugRegisters(sessionId, 'core').then((r) => setRegs(r.groups ?? [])).catch(() => {}),
      api.debugStack(sessionId).then((r) => setStack(r.frames ?? [])).catch(() => {}),
      api.debugBreakpoints(sessionId).then((r) => setBps(r.breakpoints ?? [])).catch(() => {}),
    ]
    await Promise.all(jobs)
  }

  useEffect(() => {
    if (!props.active) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      if (alive) await loadSession()
      if (alive) timer = setTimeout(tick, 1500)
    }
    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [props.active, loadSession])

  const open = async () => {
    if (props.project === '') return
    setBusy(true)
    setError('')
    try {
      const res = await api.debugOpen(props.project, false)
      setSession(res.session)
      await loadSession()
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  const close = async () => {
    setBusy(true)
    setError('')
    try {
      await api.debugClose(sid)
      stopSeqRef.current = -1
      await loadSession()
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  const control = async (action: string, confirm = false) => {
    setBusy(true)
    setError('')
    try {
      await api.debugControl({ action, confirm, debugSession: sid })
      await loadSession()
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
      setArmed(false)
    }
  }

  const addBreakpoint = async () => {
    const loc = bpLoc.trim()
    if (loc === '') return
    setError('')
    try {
      const r = await api.debugBreakpointOp('add', { kind: loc.includes(':') ? 'source' : 'func', location: loc, debugSession: sid })
      setBps(r.breakpoints ?? [])
      setBpLoc('')
    }
    catch (err) {
      setError(messageOf(err))
    }
  }

  const toggleBreakpoint = async (bp: DebugBreakpoint) => {
    try {
      const r = await api.debugBreakpointOp('toggle', { id: bp.id, enabled: !bp.enabled, debugSession: sid })
      setBps(r.breakpoints ?? [])
    }
    catch (err) {
      setError(messageOf(err))
    }
  }

  const removeBreakpoint = async (bp: DebugBreakpoint) => {
    try {
      const r = await api.debugBreakpointOp('remove', { id: bp.id, debugSession: sid })
      setBps(r.breakpoints ?? [])
    }
    catch (err) {
      setError(messageOf(err))
    }
  }

  const stopped = session !== null && session.state === 'stopped'
  const running = session !== null && session.state === 'running'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px', flexWrap: 'wrap', flex: '0 0 auto' }}>
        {session === null
          ? <Btn compact primary disabled={busy || props.project === ''} onClick={() => void open()}>启动调试会话</Btn>
          : <Btn compact danger disabled={busy} onClick={() => void close()}>关闭会话</Btn>}
        <Tag tone={session === null ? 'idle' : session.state === 'stopped' ? 'warn' : session.state === 'error' ? 'fail' : 'ok'}>
          {session === null ? '无会话' : session.state}
        </Tag>
        {session !== null ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>{session.chip}</span> : null}
        {session !== null && session.lease_remaining_s !== undefined
          ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>租约 {Math.round(session.lease_remaining_s)}s</span>
          : null}
        {!allowWrite && session !== null ? <Tag tone="warn">只读</Tag> : null}
      </div>

      {error !== ''
        ? <div style={{ padding: '0 8px 4px', fontSize: 11, color: 'var(--kharon-status-fail)' }}>{error}</div>
        : null}

      {session === null
        ? <Empty text={props.project === '' ? '先选工程。' : '打开调试会话后可以看到寄存器、调用栈与断点。'} />
        : (
          <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', gap: 3, padding: '0 8px 6px', flexWrap: 'wrap', flex: '0 0 auto' }}>
              <Btn compact disabled={busy || !stopped} onClick={() => void control('continue')}>继续</Btn>
              <Btn compact disabled={busy || !running} onClick={() => void control('pause')}>暂停</Btn>
              <Btn compact disabled={busy || !stopped} onClick={() => void control('step_over')}>单步</Btn>
              <Btn compact disabled={busy || !stopped} onClick={() => void control('step_in')}>步入</Btn>
              <Btn compact disabled={busy || !stopped} onClick={() => void control('step_out')}>步出</Btn>
              <Btn
                compact
                danger={armed}
                disabled={busy}
                title="复位目标（会真复位芯片，需点两次）"
                onClick={() => {
                  if (!armed) {
                    setArmed(true)
                    setTimeout(() => setArmed(false), 3000)
                    return
                  }
                  void control('reset', true)
                }}
              >
                {armed ? '确认复位？' : '复位'}
              </Btn>
            </div>

            {session.stop !== null
              ? (
                <div style={{ padding: '0 8px 6px', fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-secondary)', flex: '0 0 auto' }}>
                  {session.stop.reason}
                  {session.stop.func ? ` @ ${session.stop.func}` : ''}
                  {session.stop.file ? ` (${session.stop.file}:${session.stop.line ?? '?'})` : ''}
                  {session.stop.addr ? ` [${session.stop.addr}]` : ''}
                </div>
              )
              : null}

            <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
              <Section
                title="调用栈"
                actions={<Btn compact onClick={() => void refreshViews(session.id)}>刷新</Btn>}
                pad={false}
              >
                {stack.length === 0
                  ? <Empty text="没有栈帧（目标在跑或在启动）。" />
                  : stack.slice(0, 24).map((f) => (
                    <div
                      key={`${f.level}-${f.addr}`}
                      style={{
                        display: 'flex',
                        gap: 6,
                        padding: '1px 8px',
                        fontFamily: 'var(--kharon-font-mono)',
                        fontSize: 10,
                        background: f.pc ? 'var(--kharon-bg-raised)' : 'transparent',
                        color: f.pc ? 'var(--kharon-fg-primary)' : 'var(--kharon-fg-secondary)',
                      }}
                    >
                      <span style={{ width: 16, color: 'var(--kharon-fg-dimmed)' }}>#{f.level}</span>
                      <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {f.func || '?'}
                      </span>
                      <span style={{ color: 'var(--kharon-fg-muted)' }}>{f.file}:{f.line ?? '?'}</span>
                    </div>
                  ))}
              </Section>

              <Section title={`寄存器（${regs.reduce((n, g) => n + g.regs.length, 0)}）`} pad={false}>
                {regs.length === 0
                  ? <Empty text="停在断点后可见。" />
                  : regs.map((g) => (
                    <div key={g.name}>
                      <div style={{ padding: '2px 8px', fontSize: 10, color: 'var(--kharon-fg-muted)', background: 'var(--kharon-bg-surface)' }}>{g.label || g.name}</div>
                      {g.regs.map((r) => (
                        <div key={`${g.name}-${r.name}`} style={{ display: 'flex', gap: 6, padding: '0 8px', fontFamily: 'var(--kharon-font-mono)', fontSize: 10 }}>
                          <span style={{ width: 46, color: r.pc ? 'var(--kharon-accent)' : 'var(--kharon-fg-muted)' }}>{r.name}</span>
                          <span style={{ flex: '1 1 auto', color: 'var(--kharon-fg-primary)' }}>{r.hex}</span>
                          <span style={{ color: 'var(--kharon-fg-secondary)' }}>{r.natural}</span>
                        </div>
                      ))}
                    </div>
                  ))}
              </Section>

              <Section
                title={`断点（${bps.length}）`}
                actions={(
                  <div style={{ display: 'flex', gap: 3 }}>
                    <input
                      value={bpLoc}
                      placeholder="函数 / file:line"
                      onChange={(e: any) => setBpLoc(String(e.target.value))}
                      onKeyDown={(e: any) => { if (e.key === 'Enter') void addBreakpoint() }}
                      style={{
                        width: 98,
                        height: 18,
                        padding: '0 4px',
                        border: '1px solid var(--kharon-border)',
                        borderRadius: 'var(--kharon-radius-sm)',
                        background: 'var(--kharon-bg-code)',
                        color: 'var(--kharon-fg-primary)',
                        fontSize: 10,
                      }}
                    />
                    <Btn compact onClick={() => void addBreakpoint()} disabled={bpLoc.trim() === ''}>添加</Btn>
                  </div>
                )}
                pad={false}
              >
                {bps.length === 0
                  ? <Empty text="还没有断点。" />
                  : bps.map((bp) => (
                    <div key={bp.id} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '1px 8px', fontFamily: 'var(--kharon-font-mono)', fontSize: 10 }}>
                      <button
                        type="button"
                        title={bp.enabled ? '停用' : '启用'}
                        onClick={() => void toggleBreakpoint(bp)}
                        style={{
                          width: 14,
                          height: 14,
                          padding: 0,
                          borderRadius: '50%',
                          border: `1px solid ${bp.enabled ? 'var(--kharon-status-fail)' : 'var(--kharon-border)'}`,
                          background: bp.enabled ? 'var(--kharon-status-fail)' : 'transparent',
                          cursor: 'pointer',
                          flex: '0 0 auto',
                        }}
                      />
                      <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--kharon-fg-secondary)' }}>
                        {bp.location}{bp.condition ? ` if ${bp.condition}` : ''}
                      </span>
                      <Btn compact onClick={() => void removeBreakpoint(bp)}>删</Btn>
                    </div>
                  ))}
              </Section>
            </div>
          </div>
        )}
    </div>
  )
}
