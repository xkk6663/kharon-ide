/**
 * 串口页：常驻监视会话（serialmon）+ 手写通道。
 *
 * 动词语义与内核一致：
 *  - 读行 `GET /api/serial/monitor?after=`（纯读，无副作用）
 *  - 开会话/清空/暂停 `POST /api/serial/monitor`（明确副作用：占住独占资源）
 *  - 写一条 `POST /api/serial`（真往设备写字节）
 *
 * 轮询只在**本页可见**时跑（`active`）；切走就停，避免四个 tab 一起打内核。
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, messageOf } from '../api'
import type { SerialMonitorLine, SerialMonitorSnapshot, SerialPort } from '../types'
import { Btn, Empty, Tag } from '../ui'

const PREF_KEY = 'kharon.serial.pref'
const TAIL_MAX = 800

interface Pref { port?: string, baud?: number }

function readPref(): Pref {
  try {
    const raw = localStorage.getItem(PREF_KEY)
    if (raw === null) return {}
    const o = JSON.parse(raw) as Pref
    const out: Pref = {}
    if (typeof o.port === 'string' && o.port !== '') out.port = o.port
    if (typeof o.baud === 'number' && o.baud > 0) out.baud = o.baud
    return out
  }
  catch {
    return {}
  }
}

function writePref(p: Pref): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p))
  }
  catch {
    /* 宿主禁写：偏好仅本次会话有效 */
  }
}

export interface SerialPaneProps {
  project: string
  ports: SerialPort[]
  defaultBaud: number
  active: boolean
}

export function SerialPane(props: SerialPaneProps) {
  const pref = readPref()
  const [snap, setSnap] = useState<SerialMonitorSnapshot | null>(null)
  const [lines, setLines] = useState<SerialMonitorLine[]>([])
  const [port, setPort] = useState(pref.port ?? '')
  const [baud, setBaud] = useState(String(pref.baud ?? props.defaultBaud ?? 115200))
  const [data, setData] = useState('')
  const [notice, setNotice] = useState<{ tone: 'ok' | 'fail', text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const afterRef = useRef(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  const baudNum = Number(baud) > 0 ? Number(baud) : undefined

  useEffect(() => {
    if (!props.active) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const tick = async () => {
      try {
        const tail = await api.serialMonitor(afterRef.current)
        if (!alive) return
        const { lines: incoming, gap: _gap, ...rest } = tail
        setSnap(rest)
        if (incoming.length > 0) {
          afterRef.current = incoming[incoming.length - 1].seq
          setLines((prev) => {
            const next = prev.concat(incoming)
            return next.length > TAIL_MAX ? next.slice(next.length - TAIL_MAX) : next
          })
        }
      }
      catch (error) {
        if (alive) setNotice({ tone: 'fail', text: messageOf(error) })
      }
      finally {
        if (alive) timer = setTimeout(tick, 800)
      }
    }

    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [props.active, props.project])

  useLayoutEffect(() => {
    const el = boxRef.current
    if (el === null || !stickRef.current) return
    el.scrollTop = el.scrollHeight
  }, [lines])

  const act = async (action: 'open' | 'close' | 'clear' | 'pause' | 'resume') => {
    setBusy(true)
    setNotice(null)
    try {
      writePref({ port: port || undefined, baud: baudNum })
      const out = await api.serialAction(action, {
        project: props.project,
        port: port || undefined,
        baud: baudNum,
      })
      const err = typeof out.error === 'string' ? out.error : ''
      if (err !== '') setNotice({ tone: 'fail', text: err })
      else if (action === 'clear') { setLines([]); afterRef.current = 0 }
      else setNotice({ tone: 'ok', text: `${action} 成功` })
    }
    catch (error) {
      setNotice({ tone: 'fail', text: messageOf(error) })
    }
    finally {
      setBusy(false)
    }
  }

  const send = async () => {
    if (data === '') return
    setBusy(true)
    setNotice(null)
    try {
      const out = await api.serialWrite({
        project: props.project,
        data,
        port: port || undefined,
        baud: baudNum,
      })
      if (out.ok) setNotice({ tone: 'ok', text: `已写 ${out.written}/${out.payload_bytes} 字节${out.via === 'monitor' ? '（走监视会话）' : ''}` })
      else setNotice({ tone: 'fail', text: out.error ?? '写入失败' })
      setData('')
    }
    catch (error) {
      setNotice({ tone: 'fail', text: messageOf(error) })
    }
    finally {
      setBusy(false)
    }
  }

  const active = snap?.active === true
  const stateText = active ? (snap?.state ?? 'live') : '未打开'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px', flexWrap: 'wrap', flex: '0 0 auto' }}>
        <select
          value={port}
          onChange={(e: any) => setPort(String(e.target.value))}
          title="端口（空 = 跟随工程/宿主默认，auto 由内核选）"
          style={{
            flex: '1 1 100px',
            minWidth: 0,
            height: 20,
            border: '1px solid var(--kharon-border)',
            borderRadius: 'var(--kharon-radius-sm)',
            background: 'var(--kharon-bg-code)',
            color: 'var(--kharon-fg-primary)',
            fontSize: 11,
          }}
        >
          <option value="">自动（内核选口）</option>
          {props.ports.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        <input
          value={baud}
          onChange={(e: any) => setBaud(String(e.target.value).replace(/[^\d]/g, ''))}
          style={{
            width: 62,
            height: 20,
            padding: '0 4px',
            border: '1px solid var(--kharon-border)',
            borderRadius: 'var(--kharon-radius-sm)',
            background: 'var(--kharon-bg-code)',
            color: 'var(--kharon-fg-primary)',
            fontSize: 11,
          }}
        />
        {active
          ? <Btn compact disabled={busy} onClick={() => void act('close')}>关闭</Btn>
          : <Btn compact primary disabled={busy || props.project === ''} onClick={() => void act('open')}>打开</Btn>}
        <Btn compact disabled={busy || !active} onClick={() => void act(snap?.paused ? 'resume' : 'pause')}>
          {snap?.paused ? '继续' : '暂停'}
        </Btn>
        <Btn compact disabled={busy || !active} onClick={() => void act('clear')}>清空</Btn>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0 8px 5px', fontSize: 10, color: 'var(--kharon-fg-muted)', flexWrap: 'wrap', flex: '0 0 auto' }}>
        <Tag tone={active ? 'ok' : 'idle'}>{stateText}</Tag>
        {snap?.port ? <span>{snap.port} @ {snap.baud ?? '?'}</span> : null}
        {snap?.backend ? <span>· {snap.backend}</span> : null}
        {snap?.paused ? <Tag tone="warn">已暂停</Tag> : null}
        {(snap?.error ?? snap?.last_error) ? <span style={{ color: 'var(--kharon-status-fail)' }}>{snap?.error ?? snap?.last_error}</span> : null}
      </div>

      {notice !== null
        ? <div style={{ padding: '0 8px 4px', fontSize: 11, color: notice.tone === 'ok' ? 'var(--kharon-status-ok)' : 'var(--kharon-status-fail)' }}>{notice.text}</div>
        : null}

      <div
        ref={boxRef}
        onScroll={(e: any) => {
          const el = e.currentTarget as HTMLDivElement
          stickRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12
        }}
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          overflow: 'auto',
          margin: '0 8px',
          padding: '4px 6px',
          background: 'var(--kharon-bg-code)',
          border: '1px solid var(--kharon-border)',
          borderRadius: 'var(--kharon-radius-sm)',
          fontFamily: 'var(--kharon-font-mono)',
          fontSize: 11,
          lineHeight: 1.45,
        }}
      >
        {lines.length === 0
          ? <Empty text={props.project === '' ? '先选工程。' : '打开串口后，设备说的话会出现在这里。'} />
          : lines.map((l) => (
            <div key={l.seq} style={{ display: 'flex', gap: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              <span style={{ color: 'var(--kharon-fg-dimmed)', flex: '0 0 auto' }}>{l.t}</span>
              <span style={{ color: 'var(--kharon-fg-secondary)' }}>{l.text}</span>
            </div>
          ))}
      </div>

      <div style={{ display: 'flex', gap: 4, padding: '6px 8px', flex: '0 0 auto' }}>
        <input
          value={data}
          placeholder="发一条（回车发送）"
          onChange={(e: any) => setData(String(e.target.value))}
          onKeyDown={(e: any) => { if (e.key === 'Enter') void send() }}
          style={{
            flex: '1 1 auto',
            minWidth: 0,
            height: 22,
            padding: '0 6px',
            border: '1px solid var(--kharon-border)',
            borderRadius: 'var(--kharon-radius-sm)',
            background: 'var(--kharon-bg-code)',
            color: 'var(--kharon-fg-primary)',
            fontFamily: 'var(--kharon-font-mono)',
            fontSize: 11,
          }}
        />
        <Btn compact primary disabled={busy || data === ''} onClick={() => void send()}>发送</Btn>
      </div>
    </div>
  )
}
