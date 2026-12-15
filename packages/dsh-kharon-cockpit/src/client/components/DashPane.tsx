/**
 * 设备树页（dash）：内存旭日 / 设备树 / Kconfig / 工作区树。
 *
 * 四个子页都是**懒加载**：kconfig 七百多项 + devicetree 一百多节点 + footprint
 * 最多八百节点，一次全取会把首屏拖死。切到哪个子页才取哪个。
 *
 * 数据只读；写操作（拉模块）只在设置页的树里，窄栏不放写入口。
 */

import { useEffect, useMemo, useState } from 'react'
import { api, messageOf } from '../api'
import type {
  DevicetreeResponse,
  FootprintResponse,
  KconfigResponse,
  ProjectCard,
  WorkspaceTreeResponse,
} from '../types'
import { Bar, Btn, Empty, Section, Tag } from '../ui'
import { Sunburst, human } from './Sunburst'
import { WorkspaceTreeView } from './WorkspaceTreeView'

type Sub = 'mem' | 'dts' | 'kconfig' | 'ws'

export interface DashPaneProps {
  project: string
  card: ProjectCard | null
  active: boolean
  onOpenProject(name: string): void
}

const SUBS: Array<{ id: Sub, label: string }> = [
  { id: 'mem', label: '内存' },
  { id: 'dts', label: '设备树' },
  { id: 'kconfig', label: 'Kconfig' },
  { id: 'ws', label: '工作区' },
]

export function DashPane(props: DashPaneProps) {
  const [sub, setSub] = useState<Sub>('mem')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 3, padding: '6px 8px', flex: '0 0 auto' }}>
        {SUBS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSub(s.id)}
            style={{
              height: 20,
              padding: '0 8px',
              borderRadius: 'var(--kharon-radius-sm)',
              border: `1px solid ${sub === s.id ? 'var(--kharon-btn-border)' : 'var(--kharon-border)'}`,
              background: sub === s.id ? 'var(--kharon-btn-bg)' : 'transparent',
              color: sub === s.id ? 'var(--kharon-fg-primary)' : 'var(--kharon-fg-secondary)',
              fontSize: 'var(--kharon-fs-xs)',
              cursor: 'pointer',
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
        {sub === 'mem' ? <MemoryView project={props.project} card={props.card} active={props.active} /> : null}
        {sub === 'dts' ? <DevicetreeView project={props.project} active={props.active} /> : null}
        {sub === 'kconfig' ? <KconfigView project={props.project} active={props.active} /> : null}
        {sub === 'ws' ? <WorkspaceView active={props.active} onOpenProject={props.onOpenProject} /> : null}
      </div>
    </div>
  )
}

// ── 内存 ──────────────────────────────────────────────────────────

function MemoryView({ project, card, active }: { project: string, card: ProjectCard | null, active: boolean }) {
  const [target, setTarget] = useState<'rom' | 'ram'>('rom')
  const [depth, setDepth] = useState(3)
  const [data, setData] = useState<FootprintResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    if (project === '') return
    setBusy(true)
    setError('')
    try {
      setData(await api.footprint(project, depth))
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!active || project === '' || data !== null) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, project])

  if (project === '') return <Empty text="先选工程。" />

  const measured = card?.chip_info?.measured ?? {}
  const declared = card?.chip_info?.memory ?? {}
  const root = data?.targets?.[target]?.root
  const regions = Object.keys(measured)

  return (
    <div style={{ padding: '0 8px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 0', flexWrap: 'wrap' }}>
        <Btn compact disabled={busy || project === ''} onClick={() => void load()}>{busy ? '读取…' : '刷新'}</Btn>
        <select
          value={target}
          onChange={(e: any) => setTarget(String(e.target.value) === 'ram' ? 'ram' : 'rom')}
          style={{ height: 20, border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 11 }}
        >
          <option value="rom">ROM（Flash）</option>
          <option value="ram">RAM</option>
        </select>
        <select
          value={String(depth)}
          onChange={(e: any) => { setDepth(Number(e.target.value)); setData(null) }}
          style={{ height: 20, border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 11 }}
        >
          {[2, 3, 4, 5].map((d) => <option key={d} value={String(d)}>{`${d} 层`}</option>)}
        </select>
        {data?.targets?.[target]?.total !== undefined ? <Tag>{human(data.targets[target].total ?? 0)}</Tag> : null}
        {data?.targets?.[target]?.truncated ? <Tag tone="warn">已截断</Tag> : null}
      </div>

      {error !== '' ? <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)', paddingBottom: 4 }}>{error}</div> : null}

      {root !== undefined
        ? <Sunburst root={root} maxDepth={depth} size={220} />
        : <Empty text={busy ? '正在读取 footprint…' : '没有 footprint 数据（先编译一次，`size_report` 才会产出）。'} />}

      {regions.length > 0
        ? (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', marginBottom: 3 }}>
              分区占用{card?.chip_info?.measured ? '' : '（未测量）'}
            </div>
            {regions.map((name) => {
              const r = measured[name]
              return (
                <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 6, height: 20 }}>
                  <span
                    title={name}
                    style={{
                      width: 78,
                      flex: '0 0 auto',
                      fontFamily: 'var(--kharon-font-mono)',
                      fontSize: 10,
                      color: 'var(--kharon-fg-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {name}
                  </span>
                  <Bar pct={r.pct} />
                  <span
                    style={{
                      width: 92,
                      flex: '0 0 auto',
                      textAlign: 'right',
                      fontFamily: 'var(--kharon-font-mono)',
                      fontSize: 10,
                      color: 'var(--kharon-fg-muted)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {`${r.pct.toFixed(2)}% · ${human(r.used)}`}
                  </span>
                </div>
              )
            })}
          </div>
        )
        : Object.keys(declared).length > 0
          ? (
            <div style={{ marginTop: 8, fontSize: 10, color: 'var(--kharon-fg-muted)' }}>
              芯片声明分区：{Object.entries(declared).map(([k, v]) => `${k} ${human(v.length)}@0x${v.origin.toString(16)}`).join(' · ')}
            </div>
          )
          : null}
    </div>
  )
}

// ── 设备树 ────────────────────────────────────────────────────────

function DevicetreeView({ project, active }: { project: string, active: boolean }) {
  const [data, setData] = useState<DevicetreeResponse | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    if (project === '') return
    setBusy(true)
    setError('')
    try {
      setData(await api.devicetree(project))
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!active || project === '' || data !== null) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, project])

  const nodes = useMemo(() => {
    const list = data?.nodes ?? []
    const key = q.trim().toLowerCase()
    if (key === '') return list
    return list.filter((n) =>
      n.path.toLowerCase().includes(key)
      || n.name.toLowerCase().includes(key)
      || n.props.some((p) => p.name.includes(key) || String(p.value).toLowerCase().includes(key)))
  }, [data, q])

  if (project === '') return <Empty text="先选工程。" />

  return (
    <div style={{ padding: '0 8px 8px' }}>
      <div style={{ display: 'flex', gap: 4, padding: '4px 0' }}>
        <input
          value={q}
          placeholder="过滤节点 / 属性"
          onChange={(e: any) => setQ(String(e.target.value))}
          style={{ flex: '1 1 auto', minWidth: 0, height: 20, padding: '0 5px', border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 11 }}
        />
        <Btn compact disabled={busy} onClick={() => void load()}>{busy ? '读取…' : '刷新'}</Btn>
      </div>
      {error !== '' ? <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)' }}>{error}</div> : null}
      <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', paddingBottom: 3 }}>
        {data === null ? '尚未读取' : `${nodes.length}/${data.count} 节点`}
        {data?.path ? ` · ${data.path}` : ''}
      </div>
      {nodes.slice(0, 400).map((n) => {
        const open = openPath === n.path
        return (
          <div key={n.path} style={{ borderBottom: '1px solid var(--kharon-border)' }}>
            <div
              onClick={() => setOpenPath(open ? null : n.path)}
              style={{ display: 'flex', alignItems: 'center', gap: 5, height: 20, cursor: 'pointer' }}
            >
              <span style={{ color: 'var(--kharon-fg-dimmed)', width: 8 }}>{open ? '▾' : '▸'}</span>
              <span style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 10, color: 'var(--kharon-fg-primary)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {n.path}
              </span>
              <span style={{ flex: '1 1 auto' }} />
              {n.source !== '' ? <Tag>{n.source}</Tag> : null}
            </div>
            {open
              ? (
                <div style={{ padding: '2px 0 5px 13px' }}>
                  {n.props.length === 0
                    ? <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)' }}>无属性</div>
                    : n.props.map((p) => (
                      <div key={p.name} style={{ display: 'flex', gap: 5, fontFamily: 'var(--kharon-font-mono)', fontSize: 10 }}>
                        <span style={{ color: 'var(--kharon-fg-secondary)' }}>{p.name}</span>
                        <span style={{ color: 'var(--kharon-fg-muted)', minWidth: 0, wordBreak: 'break-all' }}>{String(p.value)}</span>
                      </div>
                    ))}
                </div>
              )
              : null}
          </div>
        )
      })}
    </div>
  )
}

// ── Kconfig ───────────────────────────────────────────────────────

function KconfigView({ project, active }: { project: string, active: boolean }) {
  const [data, setData] = useState<KconfigResponse | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [onlyOn, setOnlyOn] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    if (project === '') return
    setBusy(true)
    setError('')
    try {
      setData(await api.kconfig(project))
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!active || project === '' || data !== null) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, project])

  const groups = useMemo(() => {
    const key = q.trim().toLowerCase()
    const all = data?.groups ?? []
    return all
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => {
          if (onlyOn && !it.enabled) return false
          if (key === '') return true
          return it.name.toLowerCase().includes(key) || String(it.value).toLowerCase().includes(key)
        }),
      }))
      .filter((g) => g.items.length > 0)
  }, [data, q, onlyOn])

  if (project === '') return <Empty text="先选工程。" />

  return (
    <div style={{ padding: '0 8px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 0', flexWrap: 'wrap' }}>
        <input
          value={q}
          placeholder="过滤 CONFIG_*"
          onChange={(e: any) => setQ(String(e.target.value))}
          style={{ flex: '1 1 90px', minWidth: 0, height: 20, padding: '0 5px', border: '1px solid var(--kharon-border)', borderRadius: 'var(--kharon-radius-sm)', background: 'var(--kharon-bg-code)', color: 'var(--kharon-fg-primary)', fontSize: 11 }}
        />
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, color: 'var(--kharon-fg-secondary)' }}>
          <input type="checkbox" checked={onlyOn} onChange={(e: any) => setOnlyOn(Boolean(e.target.checked))} />
          只看启用
        </label>
        <Btn compact disabled={busy} onClick={() => void load()}>{busy ? '读取…' : '刷新'}</Btn>
      </div>
      {error !== '' ? <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)' }}>{error}</div> : null}
      <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', paddingBottom: 3 }}>
        {data === null ? '尚未读取' : `${data.enabled}/${data.count} 已启用${data.path ? ` · ${data.path}` : ''}`}
      </div>
      {groups.map((g) => (
        <div key={g.name} style={{ marginBottom: 4 }}>
          <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', background: 'var(--kharon-bg-surface)', padding: '2px 4px' }}>
            {g.short || g.name} · {g.items.length}
          </div>
          {g.items.slice(0, 300).map((it) => (
            <div key={it.name} style={{ display: 'flex', gap: 5, fontFamily: 'var(--kharon-font-mono)', fontSize: 10, lineHeight: 1.5 }}>
              <span style={{ color: it.enabled ? 'var(--kharon-fg-primary)' : 'var(--kharon-fg-dimmed)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {it.name}
              </span>
              <span style={{ flex: '1 1 auto' }} />
              <span style={{ color: 'var(--kharon-fg-muted)' }}>{it.value}</span>
            </div>
          ))}
        </div>
      ))}
      {data !== null && groups.length === 0 ? <Empty text="没有匹配的配置。" /> : null}
    </div>
  )
}

// ── 工作区树 ──────────────────────────────────────────────────────

function WorkspaceView({ active, onOpenProject }: { active: boolean, onOpenProject(name: string): void }) {
  const [data, setData] = useState<WorkspaceTreeResponse | null>(null)
  const [error, setError] = useState('')
  const [toolNote, setToolNote] = useState('')

  const load = async (refresh = false) => {
    setError('')
    try {
      setData(await api.workspaceTree(refresh))
    }
    catch (err) {
      setError(messageOf(err))
    }
  }

  useEffect(() => {
    if (!active || data !== null) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // 按需拉一个模块：只取这一个（import 项目后端会自动改走钉定 commit），完事刷树。
  const pull = async (name: string) => {
    const res = await api.pullModule(name)
    if (!res.ok) throw new Error(res.error || `拉取 ${name} 失败`)
    await load(true)
  }

  // 装 SDK 是长任务（202 + 轮询）：进度用 pkg/job 跟，结束刷树。
  const install = async () => {
    const snap = await api.installToolchain({})
    setToolNote(`安装中（job ${snap.id}）…`)
    for (let i = 0; i < 400; i += 1) {
      await new Promise((r) => setTimeout(r, 3000))
      const cur = await api.pkgJob(snap.id)
      if (cur.state === 'ok' || cur.state === 'failed') {
        setToolNote(cur.state === 'ok' ? 'SDK 安装完成' : `安装失败：${cur.error || cur.stage || '未知原因'}`)
        await load(true)
        return
      }
    }
    setToolNote('安装仍在后台进行，稍后点「刷新」查看')
  }

  return (
    <div style={{ padding: '0 8px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 0' }}>
        <span style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', flex: '1 1 auto' }}>
          {data?.root ? `${data.root.label} · ${data.root.version ?? ''}` : '工作区'}
        </span>
        <Btn compact onClick={() => void load(true)}>刷新</Btn>
      </div>
      {error !== '' ? <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)' }}>{error}</div> : null}
      {toolNote !== ''
        ? <div style={{ fontSize: 10, color: 'var(--kharon-fg-muted)', padding: '2px 0' }}>{toolNote}</div>
        : null}
      <WorkspaceTreeView data={data} onOpenProject={onOpenProject} onPull={pull} onInstall={install} />
    </div>
  )
}
