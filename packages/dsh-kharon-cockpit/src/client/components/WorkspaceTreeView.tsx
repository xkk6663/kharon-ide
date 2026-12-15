/**
 * 原生工作区树（设置页与设备树页共用）。
 *
 * 抛掉了 IDE 的 `WorkspaceTree` —— 那是独立网页的组件（自带滚动容器、按视口
 * 做响应式、读 `document.documentElement`）。这里只保留「树」这件事：
 * 递归渲染节点、点开/收起、点工程回填。
 */

import { useEffect, useState } from 'react'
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

export interface WorkspaceTreeViewProps {
  /** 外部已取好的数据；不传则自己取。 */
  data?: WorkspaceTreeResponse | null
  onOpenProject?(name: string): void
  onRefresh?(): void
}

export function WorkspaceTreeView(props: WorkspaceTreeViewProps) {
  const [self, setSelf] = useState<WorkspaceTreeResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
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

  if (error !== '') {
    return <div style={{ fontSize: 11, color: 'var(--kharon-status-fail)', padding: 6 }}>{error}</div>
  }
  if (data === null) {
    return <Empty text={loading ? '正在读取工作区树…' : '工作区树为空。'} />
  }

  return (
    <div>
      {data.root
        ? (
          <div style={{ padding: '2px 0 4px', fontSize: 10, color: 'var(--kharon-fg-muted)', fontFamily: 'var(--kharon-font-mono)' }}>
            {data.root.path}
            {data.root.version ? ` · ${data.root.version}` : ''}
            {data.root.revision ? ` @${data.root.revision.slice(0, 8)}` : ''}
          </div>
        )
        : null}
      {(data.tree ?? []).map((node) => (
        <NodeRow key={node.id} node={node} depth={0} onOpenProject={props.onOpenProject} />
      ))}
    </div>
  )
}

function NodeRow({ node, depth, onOpenProject }: {
  node: WorkspaceTreeNode
  depth: number
  onOpenProject?(name: string): void
}) {
  const [open, setOpen] = useState(depth < 1)
  const kids = node.children ?? []
  const hasKids = kids.length > 0
  const tone = STATUS_COLOR[node.status ?? ''] ?? 'var(--kharon-fg-dimmed)'
  const project = node.project?.name

  return (
    <div>
      <div
        onClick={() => { if (hasKids) setOpen(!open); if (project && onOpenProject) onOpenProject(project) }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          height: 20,
          paddingLeft: 4 + depth * 10,
          cursor: hasKids || project ? 'pointer' : 'default',
        }}
      >
        <span style={{ width: 8, color: 'var(--kharon-fg-dimmed)' }}>{hasKids ? (open ? '▾' : '▸') : ''}</span>
        <span
          aria-hidden="true"
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            flex: '0 0 auto',
            background: tone,
          }}
        />
        <span
          style={{
            fontSize: 'var(--kharon-fs-xs)',
            color: project ? 'var(--kharon-fg-primary)' : 'var(--kharon-fg-secondary)',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {node.label}
        </span>
        {node.badge !== '' ? <Tag>{node.badge}</Tag> : null}
        <span style={{ flex: '1 1 auto' }} />
        {node.subtitle !== '' ? (
          <span style={{ fontFamily: 'var(--kharon-font-mono)', fontSize: 9, color: 'var(--kharon-fg-muted)', maxWidth: '52%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {node.subtitle}
          </span>
        ) : null}
      </div>
      {open && hasKids ? kids.map((k) => <NodeRow key={k.id} node={k} depth={depth + 1} onOpenProject={onOpenProject} />) : null}
      {open && (node.facts ?? []).length > 0
        ? (
          <div style={{ paddingLeft: 20 + depth * 10, paddingBottom: 3 }}>
            {(node.facts ?? []).map((f) => (
              <div key={f.label} style={{ display: 'flex', gap: 5, fontFamily: 'var(--kharon-font-mono)', fontSize: 9, lineHeight: 1.5 }}>
                <span style={{ color: 'var(--kharon-fg-muted)', width: 68, flex: '0 0 auto' }}>{f.label}</span>
                <span style={{ color: 'var(--kharon-fg-secondary)', minWidth: 0, wordBreak: 'break-all' }}>{f.value}</span>
              </div>
            ))}
          </div>
        )
        : null}
    </div>
  )
}
