/**
 * 右栏 pane —— Kharon 驾驶舱的**原生侧栏**形态（照 `dsh-elab-cockpit` 的 dsh-web 适配器写的）。
 *
 * 边界（这次是硬边界）：
 *   - **不内嵌独立网页**：没有 iframe、没有 kharon-ide 的 `cockpit/web` 产物。
 *     独立网页假设自己拥有 `<html>/<body>`、按**视口**响应式、请求同源 `/api/*` ——
 *     这三条在右栏里全错。侧栏就该是「原生 React 组件 + 宿主令牌」。
 *   - **数据只走宿主**：每个请求都是 `/kharon/api/*`（`runtime.ts` 补 `sessionId`）。
 *   - **一个 pane 六个页**：工程 / 运行 / 串口 / 调试 / Modbus / 设备树。
 *     主工作区树只住设置页（`KharonSettings`），这里只给只读投影。
 *
 * 数据流（单向）：
 *   caps + projects（轮询） → 工程卡 / 步骤可用性
 *   runs/active（轮询）     → 认领 agent 起的 run → EventStream → run-store + logs
 *   各页自己的轮询只在**本页可见**时跑（串口/调试/Modbus）。
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { api, messageOf } from './api'
import { EventStream } from './event-stream'
import { ingest } from './logs'
import { ROOT_CLASS, setActiveRoot } from './runtime'
import { applyClosed, applyEvent, resetRun, useRun } from './run-store'
import { currentScheme, ensureThemeStyle } from './theme'
import type { Capabilities, ProjectCard, ProjectsResponse } from './types'
import { Btn, Dot, Tag } from './ui'
import { ChipPane } from './components/ChipPane'
import { DashPane } from './components/DashPane'
import { DebugPane } from './components/DebugPane'
import { ModbusPane } from './components/ModbusPane'
import { ProjectPane } from './components/ProjectPane'
import { RunPane } from './components/RunPane'
import { SerialPane } from './components/SerialPane'

const PROJECT_KEY = 'kharon.project'

type PaneTab = 'project' | 'chip' | 'run' | 'serial' | 'debug' | 'modbus' | 'dash'

const TABS: Array<{ id: PaneTab, label: string }> = [
  { id: 'project', label: '工程' },
  { id: 'chip', label: '接入' },
  { id: 'run', label: '运行' },
  { id: 'serial', label: '串口' },
  { id: 'debug', label: '调试' },
  { id: 'modbus', label: 'Modbus' },
  { id: 'dash', label: '设备树' },
]

export interface KharonPaneProps {
  /** 槽位 `inject(sessionId)` 注入；决定面板请求打到哪台内核实例。 */
  sessionId?: string
  /** 面板是否可见（不可见时断开 SSE 与轮询）。 */
  visible?: boolean
  [key: string]: unknown
}

/** 宽度三档（窄栏/中栏/宽栏）。阈值来自 elab 侧栏实测值。 */
function tierOf(width: number): 'narrow' | 'mid' | 'wide' {
  if (width < 420) return 'narrow'
  if (width < 700) return 'mid'
  return 'wide'
}

function readProject(): string {
  try {
    return localStorage.getItem(PROJECT_KEY) ?? ''
  }
  catch {
    return ''
  }
}

function writeProject(name: string): void {
  try {
    localStorage.setItem(PROJECT_KEY, name)
  }
  catch {
    /* 宿主禁写：仅本次会话有效 */
  }
}

export function KharonPane(props: KharonPaneProps) {
  const { sessionId, visible = true } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const streamRef = useRef<EventStream | null>(null)
  const claimedRef = useRef<string>('')
  const run = useRun()

  const [tab, setTab] = useState<PaneTab>('run')
  const [width, setWidth] = useState(0)
  const [caps, setCaps] = useState<Capabilities | null>(null)
  const [projects, setProjects] = useState<ProjectCard[]>([])
  const [project, setProject] = useState(readProject())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [runId, setRunId] = useState<string | null>(null)
  const [scheme, setScheme] = useState<'light' | 'dark'>(currentScheme())

  // 挂载即成为「当前面板」：宿主元素钩子与主题令牌都落在它身上。
  useLayoutEffect(() => {
    const el = rootRef.current
    if (el === null) return
    setActiveRoot(el)
    ;(globalThis as unknown as { __kharonSessionId?: () => string | undefined }).__kharonSessionId = () => sessionId
    return () => setActiveRoot(null)
  }, [sessionId])

  useLayoutEffect(() => {
    ensureThemeStyle()
    setScheme(currentScheme())
  }, [])

  // 宿主换主题：只读 `html[data-theme]`，不碰系统偏好（DSH 主题可独立于系统）。
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const ob = new MutationObserver(() => setScheme(currentScheme()))
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-color-scheme', 'class'] })
    return () => ob.disconnect()
  }, [])

  // 容器宽度：按**面板**宽度分档，不按窗口。
  useEffect(() => {
    const el = rootRef.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(Math.round(entry.contentRect.width))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const loadProjects = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res: ProjectsResponse = await api.projects()
      setProjects(res.projects ?? [])
      setProject((prev) => {
        if (prev !== '' && (res.projects ?? []).some((p) => p.name === prev)) return prev
        const first = res.projects?.[0]?.name ?? ''
        writeProject(first)
        return first
      })
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setLoading(false)
    }
  }, [])

  // 首屏：caps + projects；之后轮询 active runs 认领 agent 起的 run。
  useEffect(() => {
    let alive = true
    void api.capabilities().then((c) => { if (alive) setCaps(c) }).catch((err) => { if (alive) setError(messageOf(err)) })
    void loadProjects()
    return () => { alive = false }
  }, [loadProjects])

  useEffect(() => {
    if (!visible) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      try {
        const { active } = await api.runsActive()
        if (!alive) return
        const mine = active.find((a) => a.project === project) ?? active[0]
        if (mine && mine.run !== claimedRef.current) {
          claimedRef.current = mine.run
          resetRun()
          setRunId(mine.run)
        }
      }
      catch {
        /* 内核暂时不可达：保持当前界面，不弹错 */
      }
      finally {
        if (alive) timer = setTimeout(tick, 2500)
      }
    }
    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [visible, project])

  // SSE：run 变化即换流；不可见就断开（内核 SSE 连接数是有限信号量）。
  useEffect(() => {
    if (runId === null) return
    const stream = new EventStream({ run: runId }, {
      onEvent: (event) => {
        applyEvent(event)
        ingest(event)
      },
      onClosed: (reason) => {
        applyClosed(reason)
      },
    })
    streamRef.current = stream
    return () => {
      stream.dispose()
      streamRef.current = null
    }
  }, [runId])

  useEffect(() => {
    streamRef.current?.setVisible(visible)
  }, [visible, runId])

  const selectProject = (name: string) => {
    setProject(name)
    writeProject(name)
    if (run.project !== name && run.status === 'idle') setRunId(null)
  }

  /** 接入页交付了一个新工程：立刻刷新工程列表并选中它（用户下一步就是「运行」）。 */
  const onChipProjectCreated = useCallback((name: string) => {
    setProject(name)
    writeProject(name)
    void loadProjects()
  }, [loadProjects])

  const card = useMemo(() => projects.find((p) => p.name === project) ?? null, [projects, project])

  const stepsAll = caps?.steps?.all ?? ['doctor', 'build', 'flash', 'monitor']
  const defaultSteps = caps?.steps?.default ?? ['doctor', 'build']

  const startRun = async (steps: string[], clean: boolean, jobs: number | null) => {
    if (project === '') return
    setBusy(true)
    setError('')
    try {
      resetRun()
      const started = await api.startRun({
        project,
        steps,
        clean,
        jobs: jobs ?? undefined,
      })
      claimedRef.current = started.run
      setRunId(started.run)
      setTab('run')
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  const cancelRun = async () => {
    if (run.run === null) return
    setBusy(true)
    setError('')
    try {
      await api.cancelRun(run.run)
    }
    catch (err) {
      setError(messageOf(err))
    }
    finally {
      setBusy(false)
    }
  }

  const running = run.status === 'running'
  const tier = tierOf(width)
  const kernelOk = caps !== null

  return (
    <div
      ref={rootRef}
      className={`${ROOT_CLASS} kharon-root`}
      data-kharon-scheme={scheme}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        background: 'var(--kharon-bg-canvas)',
        color: 'var(--kharon-fg-primary)',
        fontFamily: 'var(--kharon-font-sans)',
        fontSize: 'var(--kharon-fs-sm)',
        containerType: 'size',
      } as CSSProperties}
    >
      {/* 顶栏：工程 + 内核态 + run 态 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '5px 8px',
          flex: '0 0 auto',
          borderBottom: '1px solid var(--kharon-border)',
          background: 'var(--kharon-bg-surface)',
        }}
      >
        <Dot tone={kernelOk ? 'ok' : 'fail'} />
        <select
          value={project}
          onChange={(e: any) => selectProject(String(e.target.value))}
          title="当前工程（空 = 内核没有登记任何工程）"
          style={{
            flex: '1 1 auto',
            minWidth: 0,
            height: 22,
            padding: '0 4px',
            border: '1px solid var(--kharon-border)',
            borderRadius: 'var(--kharon-radius-sm)',
            background: 'var(--kharon-bg-code)',
            color: 'var(--kharon-fg-primary)',
            fontFamily: 'var(--kharon-font-sans)',
            fontSize: 'var(--kharon-fs-xs)',
          }}
        >
          {projects.length === 0 ? <option value="">（无工程）</option> : null}
          {projects.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        {running ? <Tag tone="warn">运行中</Tag> : null}
        <Btn compact disabled={loading} onClick={() => void loadProjects()}>{loading ? '…' : '刷新'}</Btn>
      </div>

      {/* 页签 */}
      <div
        style={{
          display: 'flex',
          gap: 0,
          flex: '0 0 auto',
          borderBottom: '1px solid var(--kharon-border)',
          overflowX: 'auto',
        }}
      >
        {TABS.map((t) => {
          const on = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                height: 24,
                padding: '0 9px',
                border: 'none',
                borderBottom: `2px solid ${on ? 'var(--kharon-accent)' : 'transparent'}`,
                background: 'transparent',
                color: on ? 'var(--kharon-fg-primary)' : 'var(--kharon-fg-muted)',
                fontSize: 'var(--kharon-fs-xs)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {error !== ''
        ? (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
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

      <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {tab === 'project'
          ? (
            <ProjectPane
              projects={projects}
              selected={project}
              loading={loading}
              onSelect={selectProject}
              onRefresh={() => void loadProjects()}
              onOpenRun={() => setTab('run')}
            />
          )
          : null}
        {tab === 'chip'
          ? <ChipPane active={visible && tab === 'chip'} onProjectCreated={onChipProjectCreated} />
          : null}
        {tab === 'run'
          ? (
            <RunPane
              project={project}
              card={card}
              stepsAll={stepsAll}
              defaultSteps={defaultSteps}
              run={run}
              running={running}
              busy={busy}
              density={tier}
              onRun={(steps, clean, jobs) => void startRun(steps, clean, jobs)}
              onCancel={() => void cancelRun()}
            />
          )
          : null}
        {tab === 'serial'
          ? (
            <SerialPane
              project={project}
              ports={caps?.serial?.ports ?? []}
              defaultBaud={card?.serial?.baud ?? caps?.serial?.host_baud ?? 115200}
              active={visible && tab === 'serial'}
            />
          )
          : null}
        {tab === 'debug'
          ? <DebugPane project={project} active={visible && tab === 'debug'} />
          : null}
        {tab === 'modbus'
          ? (
            <ModbusPane
              project={project}
              ports={caps?.serial?.ports ?? []}
              defaultBaud={card?.serial?.baud ?? caps?.serial?.host_baud ?? 115200}
              active={visible && tab === 'modbus'}
            />
          )
          : null}
        {tab === 'dash'
          ? <DashPane project={project} card={card} active={visible && tab === 'dash'} onOpenProject={selectProject} />
          : null}
      </div>
    </div>
  )
}

export default KharonPane
