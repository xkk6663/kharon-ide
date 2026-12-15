/**
 * 原生工作区树（设置页与设备树页共用）。
 *
 * 抛掉了 IDE 的 `WorkspaceTree` —— 那是独立网页的组件（自带滚动容器、按视口
 * 做响应式、读 `document.documentElement`）。这里只保留「树」这件事，但**布局
 * 与主工作树保持一致**：根信息行 → 分叉杆 → 等宽分支区（一级分支各占一格，
 * 窄栏自动折行），区内是带竖干/横枝的紧凑行，可收起展开、可缩放。
 *
 * 为什么不用递归缩进列表：面板很窄，两层以后行首缩进就把「这是哪条支线」吃掉
 * 了；分区之后每块区域自带一条竖干，一眼能看出归属，且各区域同宽同高。
 */

import { useEffect, useRef, useState } from 'react'
import { api, messageOf } from '../api'
import type { WorkspaceTreeResponse, WorkspaceTreeNode } from '../types'
import { Empty, Tag } from '../ui'

const STATUS_COLOR: Record<string, string> = {
  ok: 'var(--kharon-status-ok)',
  active: 'var(--kharon-accent)',
  overlay: 'var(--kharon-status-run)',
  missing: 'var(--kharon-status-fail)',
  idle: 'var(--kharon-fg-dimmed)',
}

const TRUNK = 'color-mix(in srgb, var(--kharon-accent) 46%, var(--kharon-border-strong))'
const TICK = 'color-mix(in srgb, var(--kharon-accent) 32%, var(--kharon-border-strong))'

const ZOOM_MIN = 0.6
const ZOOM_MAX = 1.6
const ZOOM_STEP = 0.1
/** 区内滚动高度：所有分支区同高，一屏里能同时看到每条支线的开头。 */
const LANE_MAX_H = 300

function clampZoom(v: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(v * 100) / 100))
}

/** 摘要已经写在 badge/subtitle 的层级不再铺 facts，避免行被撑成两行。 */
function showFactsOf(node: WorkspaceTreeNode): boolean {
  const facts = node.facts ?? []
  if (facts.length === 0) return false
  return node.kind !== 'product' && node.kind !== 'target' && node.kind !== 'module'
    && node.kind !== 'vendor' && node.kind !== 'family' && node.kind !== 'projects'
}

export interface WorkspaceTreeViewProps {
  /** 外部已取好的数据；不传则自己取。 */
  data?: WorkspaceTreeResponse | null
  onOpenProject?(name: string): void
  onRefresh?(): void
  /** 拉取一个未下载的 west 模块（按需，只取这一个）。 */
  onPull?(name: string): Promise<void> | void
  /** 装缺失的 Zephyr SDK 工具链（长任务，宿主负责进度）。 */
  onInstall?(): Promise<void> | void
}

export function WorkspaceTreeView(props: WorkspaceTreeViewProps) {
  const [self, setSelf] = useState<WorkspaceTreeResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [openSet, setOpenSet] = useState<Set<string>>(new Set())
  const [zoom, setZoom] = useState(1)
  const seeded = useRef(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const data = props.data === undefined ? self : props.data

  const load = async (refresh = false) => {
    setLoading(true)
    setError('')
    try {
      setSelf(await api.workspaceTree(refresh))
      props.onRefresh?.()
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (props.data !== undefined || self !== null) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.data])

  // 首次拿到数据：分支区 + 各区的第一层全展开（一屏看到「厂商 → 系列」这类支线）。
  useEffect(() => {
    if (data === null || seeded.current) return
    seeded.current = true
    const ids = new Set<string>()
    ;(data.tree ?? []).forEach((n) => {
      if ((n.children ?? []).length > 0) ids.add(n.id)
      ;(n.children ?? []).forEach((c) => { if ((c.children ?? []).length > 0) ids.add(c.id) })
    })
    setOpenSet(ids)
  }, [data])

  const toggle = (id: string) => {
    setOpenSet((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /**
   * Ctrl + 滚轮缩放。普通滚轮不拦：宿主面板和分支区自己的滚动还要用它。
   * 监听挂在树根上（数据到了才挂载），所以依赖 data。
   */
  useEffect(() => {
    const el = wrapRef.current
    if (el === null) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [data])

  /** 适应宽度：缩放后横向溢出时，按内容实际宽度回落到能装下的比例。 */
  const fitWidth = () => {
    const el = wrapRef.current
    if (el === null) return
    setZoom(1)
    requestAnimationFrame(() => {
      const need = Math.max(1, el.scrollWidth)
      if (need <= el.clientWidth) return
      setZoom(clampZoom(el.clientWidth / need))
    })
  }

  if (error !== '') {
    return <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)', padding: 6 }}>{error}</div>
  }
  if (data === null) {
    return <Empty text={loading ? '正在读取工作区树…' : '工作区树为空。'} />
  }

  const lanes = data.tree ?? []

  return (
    <div ref={wrapRef} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {/* 根：路径 + 缩放（宿主里也能放大缩小，跟主工作树一致） */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        <span
          style={{
            flex: '1 1 auto', minWidth: 0, fontSize: 9.5, color: 'var(--kharon-fg-muted)',
            fontFamily: 'var(--kharon-font-mono)', overflow: 'hidden', textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={data.root?.path ?? ''}
        >
          {data.root?.path ?? data.root?.label ?? ''}
          {data.root?.version ? ` · ${data.root.version}` : ''}
        </span>
        <div
          role="group"
          aria-label="缩放"
          title="缩放（Ctrl + 滚轮同样生效）"
          style={{
            display: 'flex', alignItems: 'center', gap: 1, flex: '0 0 auto', height: 18,
            padding: '0 2px', border: '1px solid var(--kharon-border)', borderRadius: 3,
            background: 'var(--kharon-bg-sunken)',
          }}
        >
          <ZoomBtn label="−" title="缩小（Ctrl + 滚轮）" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))} />
          {/* 百分比本身就是「回到 100%」的按钮：窄栏里省掉一个 1:1 按钮 */}
          <span
            role="button"
            title="点击回到 100%"
            onClick={() => setZoom(1)}
            style={{
              minWidth: 30, textAlign: 'center', fontSize: 9.5, lineHeight: '16px',
              cursor: zoom === 1 ? 'default' : 'pointer',
              color: zoom === 1 ? 'var(--kharon-fg-muted)' : 'var(--kharon-fg-primary)',
              fontFamily: 'var(--kharon-font-mono)',
            }}
          >
            {Math.round(zoom * 100)}%
          </span>
          <ZoomBtn label="+" title="放大（Ctrl + 滚轮）" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))} />
          <ZoomBtn label="适应" title="按面板宽度回落到能装下的比例" disabled={zoom === 1} onClick={fitWidth} />
        </div>
      </div>

      {/* 分支区：等宽并排，窄栏自动折行；整块一起缩放 */}
      <div
        style={{
          zoom,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
          gap: 6,
          alignItems: 'stretch',
        }}
      >
        {lanes.map((node) => (
          <Lane
            key={node.id}
            node={node}
            open={openSet.has(node.id)}
            onToggle={() => toggle(node.id)}
            openSet={openSet}
            toggle={toggle}
            onOpenProject={props.onOpenProject}
            onPull={props.onPull}
            onInstall={props.onInstall}
          />
        ))}
      </div>
    </div>
  )
}

function ZoomBtn({ label, title, disabled, onClick }: {
  label: string
  title: string
  disabled?: boolean
  onClick(): void
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        minWidth: 18, height: 16, padding: '0 4px', cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.45 : 1, fontSize: 9, lineHeight: 1,
        color: 'var(--kharon-fg-secondary)', background: 'transparent',
        border: '1px solid var(--kharon-border)', borderRadius: 3,
      }}
    >
      {label}
    </button>
  )
}

// ── 分支区 ────────────────────────────────────────────────────────

function Lane({ node, open, onToggle, openSet, toggle, onOpenProject, onPull, onInstall }: {
  node: WorkspaceTreeNode
  open: boolean
  onToggle(): void
  openSet: Set<string>
  toggle(id: string): void
  onOpenProject?(name: string): void
  onPull?(name: string): Promise<void> | void
  onInstall?(): Promise<void> | void
}) {
  const kids = node.children ?? []
  const tone = STATUS_COLOR[node.status ?? ''] ?? 'var(--kharon-fg-dimmed)'

  return (
    <section
      style={{
        display: 'flex', flexDirection: 'column', minWidth: 0,
        border: `1px solid ${open ? 'color-mix(in srgb, var(--kharon-accent) 32%, var(--kharon-border))' : 'var(--kharon-border)'}`,
        borderRadius: 5,
        background: 'var(--kharon-bg-surface)',
        overflow: 'hidden',
      }}
    >
      <div
        onClick={onToggle}
        role="button"
        aria-expanded={open}
        title={open ? '折叠这条分支' : '展开这条分支'}
        style={{
          display: 'flex', alignItems: 'center', gap: 5, height: 24, padding: '0 6px',
          cursor: 'pointer', userSelect: 'none',
          borderBottom: open ? '1px solid var(--kharon-border)' : 'none',
          background: 'linear-gradient(180deg, color-mix(in srgb, var(--kharon-accent) 8%, transparent), transparent)',
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: tone, flex: '0 0 auto' }} />
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--kharon-fg-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {node.label}
        </span>
        {node.badge !== '' ? <Tag>{node.badge}</Tag> : null}
        <span style={{ flex: '1 1 auto' }} />
        <span style={{ fontSize: 9, color: 'var(--kharon-fg-faint)', fontFamily: 'var(--kharon-font-mono)' }}>
          {kids.length} 支
        </span>
        <span style={{ width: 7, fontSize: 8, color: 'var(--kharon-fg-dimmed)' }}>{open ? '▾' : '▸'}</span>
      </div>
      {open
        ? (
          <div style={{ position: 'relative', maxHeight: LANE_MAX_H, overflow: 'auto', padding: '3px 4px 5px 0' }}>
            {/* 区内竖干 */}
            <span style={{ position: 'absolute', left: 7, top: 0, bottom: 6, width: 1, background: TRUNK }} />
            {kids.map((k) => (
              <Row
                key={k.id}
                node={k}
                openSet={openSet}
                toggle={toggle}
                onOpenProject={onOpenProject}
                onPull={onPull}
                onInstall={onInstall}
              />
            ))}
          </div>
        )
        : null}
    </section>
  )
}

// ── 分支行 ────────────────────────────────────────────────────────

function Row({ node, openSet, toggle, onOpenProject, onPull, onInstall }: {
  node: WorkspaceTreeNode
  openSet: Set<string>
  toggle(id: string): void
  onOpenProject?(name: string): void
  onPull?(name: string): Promise<void> | void
  onInstall?(): Promise<void> | void
}) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const kids = node.children ?? []
  const hasKids = kids.length > 0
  const open = openSet.has(node.id)
  const tone = STATUS_COLOR[node.status ?? ''] ?? 'var(--kharon-fg-dimmed)'
  const project = node.project?.name
  // ★ 未拉取的**单模块**节点才给「拉取」：动作来自后端 actions.pull（按需取，不跑全量）。
  const pullName = node.kind === 'module' && !hasKids && node.status === 'missing'
    ? (typeof node.actions?.pull === 'string' ? node.actions.pull : '')
    : ''
  // SDK 缺失时给「安装」（长任务，宿主用 pkg/job 跟踪）。
  const canInstall = node.kind === 'tool' && node.status === 'missing'
    && node.id.endsWith('tool-sdk') && Boolean(onInstall)

  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true)
    setNote('')
    try {
      await fn()
    }
    catch (err) {
      setNote(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ position: 'relative' }}>
      {/* 横枝：从竖干接到这一行 */}
      <span style={{ position: 'absolute', left: 7, top: 10, width: 6, height: 1, background: TICK }} />
      <div
        onClick={() => { if (hasKids) toggle(node.id); if (project && onOpenProject) onOpenProject(project) }}
        style={{
          display: 'flex', alignItems: 'center', gap: 3, height: 20, marginLeft: 13,
          paddingRight: 2, cursor: hasKids || project ? 'pointer' : 'default',
        }}
      >
        <span style={{ width: 7, flex: '0 0 auto', fontSize: 8, color: 'var(--kharon-fg-dimmed)' }}>
          {hasKids ? (open ? '▾' : '▸') : ''}
        </span>
        <span style={{ width: 5, height: 5, borderRadius: '50%', flex: '0 0 auto', background: tone }} />
        <span
          style={{
            fontSize: 'var(--kharon-fs-xs)', minWidth: 0, flex: '0 1 auto',
            color: project ? 'var(--kharon-status-ok)' : 'var(--kharon-fg-secondary)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
          title={node.facts?.length
            ? `${node.label}\n${node.facts.map((f) => `${f.label}: ${f.value}`).join('\n')}`
            : node.label}
        >
          {node.label}
        </span>
        {node.badge !== '' ? <Tag>{node.badge}</Tag> : null}
        <span style={{ flex: '1 1 auto' }} />
        {pullName !== '' && onPull
          ? (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => { e.stopPropagation(); void run(() => onPull(pullName)) }}
              style={{
                fontSize: 9, lineHeight: 1.4, padding: '0 4px', cursor: busy ? 'default' : 'pointer',
                color: 'var(--kharon-accent)', background: 'transparent',
                border: '1px solid var(--kharon-accent)', borderRadius: 3,
              }}
            >
              {busy ? '拉取中…' : '拉取'}
            </button>
          )
          : null}
        {canInstall
          ? (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => { e.stopPropagation(); void run(() => onInstall!()) }}
              style={{
                fontSize: 9, lineHeight: 1.4, padding: '0 4px', cursor: busy ? 'default' : 'pointer',
                color: 'var(--kharon-status-run)', background: 'transparent',
                border: '1px solid var(--kharon-status-run)', borderRadius: 3,
              }}
            >
              {busy ? '安装中…' : '安装'}
            </button>
          )
          : null}
        {node.subtitle !== '' && !hasKids
          ? (
            <span style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 9, color: 'var(--kharon-fg-muted)', maxWidth: '46%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {node.subtitle}
            </span>
          )
          : null}
      </div>
      {note !== ''
        ? <div style={{ marginLeft: 32, fontSize: 9, color: 'var(--kharon-status-fail)' }}>{note}</div>
        : null}
      {!hasKids && showFactsOf(node)
        ? (
          // 叶子（工具/适配包/内核）：facts 压成一行，超长省略；悬停看全量。
          <div
            title={(node.facts ?? []).map((f) => `${f.label}: ${f.value}`).join('\n')}
            style={{
              margin: '0 4px 2px 32px', overflow: 'hidden', fontSize: 9, lineHeight: 1.5,
              fontFamily: 'var(--kharon-font-mono)', color: 'var(--kharon-fg-muted)',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}
          >
            {(node.facts ?? []).map((f) => `${f.label} ${f.value}`).join(' · ')}
          </div>
        )
        : null}
      {open && hasKids && showFactsOf(node)
        ? (
          <div style={{ marginLeft: 32, paddingBottom: 2 }}>
            {(node.facts ?? []).map((f) => (
              <div key={f.label} style={{ display: 'flex', gap: 5, fontFamily: 'var(--kharon-font-mono)', fontSize: 9, lineHeight: 1.45 }}>
                <span style={{ color: 'var(--kharon-fg-muted)', width: 62, flex: '0 0 auto' }}>{f.label}</span>
                <span style={{ color: 'var(--kharon-fg-secondary)', minWidth: 0, wordBreak: 'break-all' }}>{f.value}</span>
              </div>
            ))}
          </div>
        )
        : null}
      {open && hasKids
        ? (
          <div style={{ position: 'relative', marginLeft: 13 }}>
            <span style={{ position: 'absolute', left: 7, top: 0, bottom: 4, width: 1, background: TRUNK, opacity: 0.6 }} />
            {kids.map((k) => (
              <Row
                key={k.id}
                node={k}
                openSet={openSet}
                toggle={toggle}
                onOpenProject={onOpenProject}
                onPull={onPull}
                onInstall={onInstall}
              />
            ))}
          </div>
        )
        : null}
    </div>
  )
}
