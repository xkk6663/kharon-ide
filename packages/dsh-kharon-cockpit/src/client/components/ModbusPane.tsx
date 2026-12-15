/**
 * Modbus 页：主站引擎（open → start 轮询 → 点表实时值）+ 单次读写。
 *
 * 写操作在内核侧**必须** `confirm=true`（面板先二次点击确认）；
 * 广播写不做入口 —— 那是 agent 才该显式发起的动作。
 */

import { useEffect, useState } from 'react'
import { api, messageOf } from '../api'
import type { ModbusPointLive, ModbusStateResponse } from '../types'
import { Btn, Empty, Section, Tag } from '../ui'

export interface ModbusPaneProps {
  project: string
  ports: Array<{ name: string }>
  defaultBaud: number
  active: boolean
}

export function ModbusPane(props: ModbusPaneProps) {
  const [state, setState] = useState<ModbusStateResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [port, setPort] = useState('')
  const [baud, setBaud] = useState(String(props.defaultBaud || 115200))
  const [unit, setUnit] = useState('1')

  const [rfc, setRfc] = useState('3')
  const [raddr, setRaddr] = useState('0')
  const [rcount, setRcount] = useState('1')
  const [readOut, setReadOut] = useState('')

  const [wfc, setWfc] = useState('6')
  const [waddr, setWaddr] = useState('0')
  const [wvalue, setWvalue] = useState('0')
  const [writeOut, setWriteOut] = useState('')
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!props.active || props.project === '') return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      try {
        const next = await api.modbusState(props.project)
        if (alive) setState(next)
      }
      catch (err) {
        if (alive) setError(messageOf(err))
      }
      finally {
        if (alive) timer = setTimeout(tick, 1200)
      }
    }
    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [props.active, props.project])

  const engine = state?.engine
  const active = engine?.active === true
  const points = engine?.points ?? state?.map?.points?.map((def) => ({
    name: def.name,
    def,
    raw: null,
    value: null,
    unit: def.unit ?? '',
    ts: 0,
    error: '',
  } as ModbusPointLive)) ?? []

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      if (props.project !== '') setState(await api.modbusState(props.project))
      setReadOut(label)
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
      setArmed(false)
    }
  }

  const open = () => run('', () => api.modbusOpen({
    project: props.project,
    port: port || undefined,
    baud: Number(baud) > 0 ? Number(baud) : undefined,
    unit_id: Number(unit) > 0 ? Number(unit) : undefined,
    probe: true,
  }))

  const doRead = () => run('', async () => {
    const r = await api.modbusRead({
      fc: Number(rfc),
      address: Number(raddr),
      count: Number(rcount),
      unit_id: Number(unit) > 0 ? Number(unit) : undefined,
    })
    setReadOut(r.ok ? `读回：${JSON.stringify(r.values ?? [])}` : `失败：${typeof r.error === 'string' ? r.error : r.error?.detail ?? '未知'}`)
  })

  const doWrite = () => {
    if (!armed) {
      setArmed(true)
      setTimeout(() => setArmed(false), 3000)
      return
    }
    void run('', async () => {
      const r = await api.modbusWrite({
        fc: Number(wfc),
        address: Number(waddr),
        value: Number(wvalue),
        unit_id: Number(unit) > 0 ? Number(unit) : undefined,
      })
      setWriteOut(r.ok ? '写入成功' : `失败：${typeof r.error === 'string' ? r.error : r.error?.detail ?? '未知'}`)
    })
  }

  if (props.project === '') return <Empty text="先选工程（点表的项目级声明在 projects/*.modbus.json）。" />

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px', flexWrap: 'wrap', flex: '0 0 auto' }}>
        <Tag tone={active ? 'ok' : 'idle'}>{active ? (engine?.polling ? '轮询中' : '已连接') : '未连接'}</Tag>
        {engine?.session ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>{engine.session.port}@{engine.session.baud}</span> : null}
        {engine?.stats
          ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>ok {engine.stats.ok} · 超时 {engine.stats.timeout} · 异常 {engine.stats.exception}</span>
          : null}
        <span style={{ flex: '1 1 auto' }} />
        {active
          ? (
            <>
              <Btn compact disabled={busy} onClick={() => void run('', () => api.modbusStart())}>开始轮询</Btn>
              <Btn compact disabled={busy} onClick={() => void run('', () => api.modbusStop())}>停止</Btn>
              <Btn compact danger disabled={busy} onClick={() => void run('', () => api.modbusClose())}>断开</Btn>
            </>
          )
          : (
            <>
              <select
                value={port}
                onChange={(e: any) => setPort(String(e.target.value))}
                style={{ height: 20, border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 11 }}
              >
                <option value="">自动选口</option>
                {props.ports.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
              <input
                value={baud}
                onChange={(e: any) => setBaud(String(e.target.value).replace(/[^\d]/g, ''))}
                style={{ width: 58, height: 20, padding: '0 4px', border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 10 }}
              />
              <input
                value={unit}
                onChange={(e: any) => setUnit(String(e.target.value).replace(/[^\d]/g, ''))}
                title="从站地址"
                style={{ width: 34, height: 20, padding: '0 4px', border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 10 }}
              />
              <Btn compact primary disabled={busy} onClick={() => void open()}>连接</Btn>
            </>
          )}
      </div>

      {error !== ''
        ? <div style={{ padding: '0 8px 4px', fontSize: 11, color: 'var(--kharon-status-fail)' }}>{error}</div>
        : null}

      <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
        <Section title={`点表（${points.length}）`} pad={false}>
          {points.length === 0
            ? <Empty text="工程没有声明点表（projects/*.modbus.json）。" />
            : points.map((p) => (
              <div key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '1px 8px', fontFamily: 'var(--kharon-font-mono)', fontSize: 10 }}>
                <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--kharon-fg-secondary)' }}>
                  {p.name}
                </span>
                <span style={{ color: p.error !== '' ? 'var(--kharon-status-fail)' : 'var(--kharon-fg-primary)' }}>
                  {p.error !== '' ? p.error : p.value === null ? '—' : `${p.value}${p.unit ? ` ${p.unit}` : ''}`}
                </span>
                <span style={{ color: 'var(--kharon-fg-dimmed)' }}>FC{p.def.fc}@{p.def.address}</span>
              </div>
            ))}
        </Section>

        <Section title="单次读" pad={false}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '3px 8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>FC</span>
            <NumInput value={rfc} onChange={setRfc} width={32} />
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>地址</span>
            <NumInput value={raddr} onChange={setRaddr} width={52} />
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>数量</span>
            <NumInput value={rcount} onChange={setRcount} width={36} />
            <Btn compact disabled={busy || !active} onClick={doRead}>读</Btn>
            {readOut !== '' ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-secondary)' }}>{readOut}</span> : null}
          </div>
        </Section>

        <Section title="单次写（需二次确认）" pad={false}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '3px 8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>FC</span>
            <NumInput value={wfc} onChange={setWfc} width={32} />
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>地址</span>
            <NumInput value={waddr} onChange={setWaddr} width={52} />
            <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>值</span>
            <NumInput value={wvalue} onChange={setWvalue} width={52} />
            <Btn compact danger={armed} disabled={busy || !active} onClick={doWrite}>{armed ? '确认写？' : '写'}</Btn>
            {writeOut !== '' ? <span style={{ fontSize: 10, color: 'var(--kharon-fg-secondary)' }}>{writeOut}</span> : null}
          </div>
        </Section>
      </div>
    </div>
  )
}

function NumInput({ value, onChange, width }: { value: string, onChange: (v: string) => void, width: number }) {
  return (
    <input
      value={value}
      onChange={(e: any) => onChange(String(e.target.value).replace(/[^\d]/g, ''))}
      style={{
        width,
        height: 18,
        padding: '0 4px',
        border: '1px solid var(--kharon-border)',
        borderRadius: 'var(--kharon-radius-sm)',
        background: 'var(--kharon-bg-code)',
        color: 'var(--kharon-fg-primary)',
        fontFamily: 'var(--kharon-font-mono)',
        fontSize: 10,
      }}
    />
  )
}
