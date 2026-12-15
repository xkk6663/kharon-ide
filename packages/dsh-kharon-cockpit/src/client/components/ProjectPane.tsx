/**
 * 工程页：内核识别到的工程卡（应用 / 芯片 / target / 可用步骤）。
 *
 * 只读 + 选一个当「当前工程」。真正的动作都在运行/串口/调试页 ——
 * 这一页只回答「我要动的是哪个」。
 */

import { useMemo, useState } from 'react'
import type { ProjectCard } from '../types'
import { Btn, Empty, Tag } from '../ui'

export interface ProjectPaneProps {
  projects: ProjectCard[]
  selected: string
  loading: boolean
  onSelect(name: string): void
  onRefresh(): void
  onOpenRun(): void
}

export function ProjectPane(props: ProjectPaneProps) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const key = q.trim().toLowerCase()
    if (key === '') return props.projects
    return props.projects.filter((p) =>
      p.name.toLowerCase().includes(key)
      || String(p.chip).toLowerCase().includes(key)
      || String(p.target ?? '').toLowerCase().includes(key))
  }, [props.projects, q])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 6, padding: '6px 8px', flex: '0 0 auto' }}>
        <input
          value={q}
          placeholder="过滤工程 / 芯片 / target"
          onChange={(e: any) => setQ(String(e.target.value))}
          style={{
            flex: '1 1 auto',
            height: 22,
            padding: '0 6px',
            borderRadius: 'var(--kharon-radius-sm)',
            border: '1px solid var(--kharon-border)',
            background: 'var(--kharon-bg-code)',
            color: 'var(--kharon-fg-primary)',
            fontSize: 'var(--kharon-fs-xs)',
          }}
        />
        <Btn compact disabled={props.loading} onClick={props.onRefresh}>{props.loading ? '读取…' : '刷新'}</Btn>
      </div>
      <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
        {list.length === 0
          ? <Empty text={props.loading ? '正在读取工程卡…' : '内核没有返回工程。先在 kharon 工作区里 `kharon adapt --write` 登记一个。'} />
          : list.map((p) => {
            const on = p.name === props.selected
            const built = p.derived?.built === true
            const stepCount = Object.keys(p.steps ?? {}).length
            const okCount = Object.values(p.steps ?? {}).filter((s) => s.ok).length
            return (
              <div
                key={p.name}
                onClick={() => props.onSelect(p.name)}
                style={{
                  cursor: 'pointer',
                  padding: '6px 8px',
                  borderBottom: '1px solid var(--kharon-border)',
                  background: on ? 'var(--kharon-bg-raised)' : 'transparent',
                  borderLeft: `2px solid ${on ? 'var(--kharon-accent)' : 'transparent'}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 'var(--kharon-fs-sm)', color: 'var(--kharon-fg-primary)', fontWeight: on ? 600 : 400 }}>
                    {p.name}
                  </span>
                  {built ? <Tag tone="ok">已构建</Tag> : <Tag>未构建</Tag>}
                  {p.target ? <Tag>{p.target}</Tag> : null}
                </div>
                <div style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-muted)', marginTop: 2 }}>
                  {p.chip}{p.chip_info?.core_name ? ` · ${p.chip_info.core_name}` : ''} · 步骤 {okCount}/{stepCount}
                </div>
                {on && stepCount > 0
                  ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
                      {Object.entries(p.steps ?? {}).map(([id, v]) => (
                        <Tag key={id} tone={v.ok ? 'ok' : 'idle'}>{id}{v.ok ? '' : ' ✕'}</Tag>
                      ))}
                    </div>
                  )
                  : null}
                {on
                  ? (
                    <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                      <Btn compact primary onClick={props.onOpenRun}>去运行</Btn>
                    </div>
                  )
                  : null}
              </div>
            )
          })}
      </div>
    </div>
  )
}
