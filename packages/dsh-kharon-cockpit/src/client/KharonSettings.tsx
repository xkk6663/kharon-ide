/**
 * 设置分区：Kharon 开发环境（`settings.section`，§3.6）。
 *
 * 四块内容：
 *   ⓪ 环境准备 —— 内核 / Python / 工作区 / 环境包四行状态 + 只读计划 + 一键补齐（首次打开用）；
 *   ① 环境总览 —— 双根 / 内核 / SDK / 主机工具 / 串口 / 活跃 run；
 *   ② 芯片依赖矩阵 —— 树的另一种投影（同一份 `facts`，不另算一遍）；
 *   ③ 主工作区树 —— **唯一入口**（右栏 pane 不提供树）；
 *   ④ 工具能力页 —— A 统计 / B 清单 / C server / D 热插拔（§3.8）。
 *
 * 数据纪律：
 *   - 只打宿主 `/kharon/api/*`（`runtime.ts` 会补 `sessionId`），不直连 `:8334`；
 *   - 树与矩阵同源：矩阵从 `/api/workspace/tree` 的芯片节点派生，**不新增端点**；
 *   - 深检不新增端点：走现有 `POST /api/run` + `steps:['doctor_deep']`；
 *   - 工具面读写 `/kharon/api/toolface`（插件本地 exact 路由，agent 没有入口）；
 *   - 环境准备读写 `/kharon/api/bootstrap`（插件本地端点，不转发内核；`start` 是 L2，需 confirm）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { WorkspaceTreeView } from './components/WorkspaceTreeView'
import { ROOT_CLASS, withSession } from './runtime'
import { currentScheme } from './theme'
import './settings.css'

// ── 契约形状（内核 / 宿主返回的稳定子集，字段缺失一律当空） ──────────────

interface Fact { label: string, value: string }

interface TreeNode {
  id: string
  label: string
  kind: string
  subtitle?: string
  badge?: string
  status?: string
  facts?: Fact[]
  children?: TreeNode[]
  project?: { name: string, target?: string }
}

interface TreeBody {
  root?: {
    label?: string
    path?: string
    ide_root?: string
    version?: string
    revision?: string
  }
  environment?: Record<string, string>
  stats?: Record<string, number>
  tree?: TreeNode[]
}

interface CapBody {
  cockpit?: { version?: string, schema_version?: string, dist_ready?: boolean }
  python?: string | null
  root?: string | null
  serial?: { available?: boolean, backend?: string, ports?: Array<{ name?: string }> }
  active_runs?: Array<Record<string, unknown>>
}

interface ToolParam { name: string, type: string, required: boolean }

interface ToolRow {
  name: string
  raw: string
  group: string
  description: string
  level: string | null
  levelLabel: string
  marked: boolean
  params: ToolParam[]
}

interface FaceServer {
  name: string
  configured: boolean
  state: string
  toolCount: number | null
  lastError: string
  transport: string
}

interface FaceBody {
  ok?: boolean
  at?: string
  bridge?: { mode?: string, name?: string, error?: string } | null
  bridgeOnline?: boolean
  fallback?: boolean
  dualFace?: boolean
  counts?: {
    total?: number
    bridged?: number
    nativeFallback?: number
    other?: number
    servers?: number
    failedServers?: number
  }
  levels?: { L0?: number, L1?: number, L2?: number, L3?: number, unknown?: number }
  groups?: Array<{ id: string, label: string, tools: ToolRow[] }>
  servers?: FaceServer[]
  serversError?: string | null
  toolsError?: string | null
  entry?: { transport?: string, command?: string, args?: string[], envKeys?: string[], toolLoading?: string } | null
  restrict?: { deny?: string[] }
  audit?: Array<Record<string, unknown>>
}

interface ChipRow {
  id: string
  label: string
  vendor: string
  core: string
  /** 板级 target（`vendor/board[/core]`）：按需拉取要拿它算模块。 */
  target: string
  status: 'ok' | 'warn' | 'fail'
  packsText: string
  envText: string
  toolText: string
  westText: string
  projects: number
  missing: number
}

interface ProjectRef { name: string, target: string }

// ── 环境准备（`/kharon/api/bootstrap`，插件本地端点，不转发内核） ──────────

interface BootRow { id: string, label: string, ok: boolean, detail: string, fix?: string }

interface BootPacks {
  total?: number
  ready?: number
  needDownload?: number
  downloadMB?: number
  pendingMB?: number
  manual?: string[]
}

interface BootPlan {
  lines?: string[]
  lineCount?: number
  code?: number | null
  timedOut?: boolean
  channel?: string
  packs?: BootPacks
  steps?: Record<string, { ready?: boolean, detail?: string }>
}

interface BootJob {
  id?: string
  status?: string
  code?: number | null
  lines?: string[]
  lineCount?: number
  endedAt?: string | null
}

interface BootBody {
  ok?: boolean
  at?: string
  code?: string
  level?: string
  message?: string
  hint?: string
  command?: string
  status?: { ok?: boolean, rows?: BootRow[] }
  plan?: BootPlan
  job?: BootJob
}

/** 手工等价命令：面板失败时原样给人复制（与服务端 `MANUAL_COMMAND` 一致）。 */
const BOOT_COMMAND = 'cd kharon-ide && kharon.cmd bootstrap --full'

// ── 平台版本（`/kharon/api/platform`，同样不转发内核） ─────────────────

interface PlatformTag {
  tag: string
  sha: string
  rc?: boolean
  lts?: boolean
  verified?: boolean
}

interface PlatformVerified {
  label?: string
  commit?: string
  verified?: boolean
  version?: string
  note?: string
}

interface PlatformVersions {
  ok?: boolean
  at?: string
  code?: string
  message?: string
  hint?: string
  command?: string
  verified?: PlatformVerified
  tags?: PlatformTag[]
  stale?: boolean
  cache?: string
  /** 网络失败时的排查提示（代理 / git http.proxy），由内核给。 */
  hint?: string
}

interface PlatformPlan {
  ok?: boolean
  ref?: string
  sha?: string
  tag?: string
  verified?: boolean
  needAccept?: boolean
  error?: string
  closure?: string
  scope?: string
  chips?: string[]
  changes?: string[]
  files?: string[]
  modules?: { updated?: number, dropped?: string[] }
  sdk?: { packId?: string, sdkVersion?: string }
  overrides?: Array<{ name: string, local: string, upstream: string }>
  checkout?: string
  hint?: string
}

interface PlatformBody {
  ok?: boolean
  at?: string
  code?: string
  message?: string
  hint?: string
  command?: string
  plan?: PlatformPlan
  job?: BootJob
}

const PLATFORM_COMMAND = 'cd kharon-ide && kharon.cmd platform use <tag>'

/** 示例工作区的等价命令（与服务端 `examples.mjs` 的 `MANUAL_COMMAND` 一致）。 */
const EX_COMMAND = 'cd kharon-ide && kharon.cmd examples --init'

interface ExExample { product: string, app: string, chip: string, path: string }

interface ExRow { path: string, kind: string, exists: boolean }

interface ExBody {
  ok?: boolean
  at?: string
  mode?: string
  code?: string | null
  message?: string
  hint?: string
  command?: string
  target?: string
  template?: { dir?: string, ok?: boolean }
  examples?: ExExample[]
  rows?: ExRow[]
  counts?: { files?: number, new?: number, existing?: number }
  created?: number
  skipped?: number
  reload?: { attempted?: boolean, ok?: boolean, reason?: string }
}

type Notice = { tone: 'ok' | 'fail', text: string } | null

// ── 工作区登记簿（切换整个工作区） ──────────────────────────────────

interface WsEntry {
  name: string
  path: string
  active?: boolean
  exists: boolean
  west: boolean
  apps: number
  products: number
}

interface WsCandidate extends WsEntry {
  registered: boolean
  registeredName?: string
}

interface WsDiscover {
  ok?: boolean
  candidates?: WsCandidate[]
  hint?: string
}

interface WsBody {
  ok?: boolean
  active?: string
  source?: string
  root?: string
  workspaces?: WsEntry[]
  entry?: WsEntry
  created?: number
  skipped?: number
  examples?: string[]
  restartRequired?: boolean
  hint?: string
  url?: string
  port?: number
  reused?: boolean
  pid?: number
}

// ── 纯函数：取数 / 派生 ─────────────────────────────────────────────

function msgOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } })
  const text = await res.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    }
    catch {
      body = null
    }
  }
  if (!res.ok) {
    const record = body && typeof body === 'object' ? body as Record<string, unknown> : {}
    const detail = record.message || record.error || `HTTP ${res.status}`
    throw new Error(String(detail))
  }
  return body as T
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    }
    catch {
      parsed = null
    }
  }
  if (!res.ok) {
    const record = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
    throw new Error(String(record.message || record.error || `HTTP ${res.status}`))
  }
  return parsed as T
}

function flatten(nodes: TreeNode[] | undefined): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (list: TreeNode[] | undefined) => {
    for (const node of list || []) {
      out.push(node)
      walk(node.children)
    }
  }
  walk(nodes)
  return out
}

function factsOf(node: TreeNode | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of node?.facts || []) out[f.label] = f.value
  return out
}

function childOf(node: TreeNode, suffix: string): TreeNode | null {
  return (node.children || []).find((c) => c.id === `${node.id}:${suffix}`) || null
}

function versionOf(node: TreeNode | null | undefined): string {
  const v = factsOf(node)['版本']
  return v && v !== '—' ? v : ''
}

function compactVersion(text: string | undefined): string {
  const value = String(text || '')
  const m = value.match(/\d+\.\d+(?:\.\d+)?/)
  return m ? m[0] : value || '—'
}

function clip(text: string, max: number): string {
  const t = String(text || '')
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** 每颗芯片一行：行里的列全部从该芯片节点的子组派生（同一份 facts）。 */
function chipRows(tree: TreeNode[] | undefined): ChipRow[] {
  const all = flatten(tree)
  const sharedModules = all.find((n) => n.id === 'shared:modules')
  const modules = sharedModules ? flatten(sharedModules.children).filter((n) => n.kind === 'module') : []
  const unpulled = modules.filter((n) => n.status === 'missing').length

  return all.filter((n) => n.kind === 'part' || n.kind === 'chip').map((chip) => {
    const facts = factsOf(chip)
    const packs = childOf(chip, 'packs')
    const env = childOf(chip, 'env')
    const tools = childOf(chip, 'toolchain')
    const projects = childOf(chip, 'projects')
    const envMissing = flatten(env?.children).filter((n) => n.status === 'missing')
    const toolMissing = flatten(tools?.children).filter((n) => n.status === 'missing')
    const packKids = packs?.children || []
    const fail = envMissing.length > 0 || toolMissing.length > 0 || packKids.length === 0
    const status: ChipRow['status'] = fail ? 'fail' : unpulled > 0 ? 'warn' : 'ok'

    const packText = packKids.length > 0
      ? packKids.map((k) => {
        const v = versionOf(k)
        return v ? `${k.label} ${v}` : k.label
      }).join(' · ')
      : '—'

    const toolKids = tools?.children || []
    const gcc = toolKids.find((k) => /gcc/i.test(k.label))
    const openocd = toolKids.find((k) => /openocd/i.test(k.label))
    const toolText = toolKids.length > 0
      ? [gcc ? `gcc ${versionOf(gcc) || '—'}` : '', openocd ? `ocd ${versionOf(openocd) || '—'}` : '']
        .filter(Boolean).join(' · ')
      : '—'

    const hal = flatten(env?.children).find((n) => n.kind === 'group' && n.id.endsWith(':hal'))
    const westText = hal?.badge || '—'

    return {
      id: chip.id,
      label: chip.label,
      vendor: facts['厂商'] || '—',
      core: facts['内核'] || '—',
      target: chip.target || '',
      status,
      packsText: packText,
      envText: env ? `${env.badge || '环境'}${envMissing.length ? ` · 缺 ${envMissing.length}` : ''}` : '—',
      toolText,
      westText,
      projects: (projects?.children || []).length,
      missing: envMissing.length + toolMissing.length,
    }
  })
}

/** 某个工程属于哪颗芯片（深检结果按芯片回填到矩阵列）。 */
function chipIdOfProject(tree: TreeNode[] | undefined, projectName: string): string | null {
  if (!projectName) return null
  for (const chip of flatten(tree).filter((n) => n.kind === 'part' || n.kind === 'chip')) {
    const hit = flatten(chip.children).some((n) => n.project && n.project.name === projectName)
    if (hit) return chip.id
  }
  return null
}

function collectProjects(tree: TreeNode[] | undefined): ProjectRef[] {
  const seen = new Set<string>()
  const out: ProjectRef[] = []
  for (const node of flatten(tree)) {
    const project = node.project
    if (!project || !project.name || seen.has(project.name)) continue
    seen.add(project.name)
    out.push({ name: project.name, target: project.target || '' })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function levelTone(level: string | null): string {
  if (level === 'L0') return 'ok'
  if (level === 'L1') return 'accent'
  if (level === 'L2') return 'warn'
  if (level === 'L3') return 'fail'
  return ''
}

function paramTitle(params: ToolParam[]): string {
  if (!params || params.length === 0) return '无参数'
  return params.map((p) => `${p.required ? '* ' : ''}${p.name}: ${p.type}`).join('\n')
}

function deepLabel(deep: { status: string } | null): { text: string, tone: string } {
  if (!deep) return { text: '未跑', tone: '' }
  if (deep.status === 'running') return { text: '运行中', tone: 'warn' }
  if (deep.status === 'ok') return { text: '通过', tone: 'ok' }
  if (deep.status === 'timeout') return { text: '超时（内核忙）', tone: 'warn' }
  return { text: `未通过（${deep.status}）`, tone: 'fail' }
}

function formatAudit(line: Record<string, unknown>): string {
  if (typeof line.raw === 'string') return line.raw
  const at = typeof line.at === 'string' ? line.at.slice(11, 19) : '--:--:--'
  return `${at}  ${String(line.action || '?')}  ${String(line.target || '')}  → ${String(line.result || '?')}`
}

// ── 组件 ───────────────────────────────────────────────────────────

function Badge({ tone, children }: { tone?: string, children?: ReactNode }) {
  return <span className="ks-badge" data-tone={tone || undefined}>{children}</span>
}

export interface KharonSettingsProps {
  /** 设置壳提供的离开动作（本页暂时没有「跳出去」的流程，保留契约）。 */
  close?: () => void
}

export function KharonSettings(_props: KharonSettingsProps) {
  const scheme = currentScheme()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cap, setCap] = useState<CapBody | null>(null)
  const [tree, setTree] = useState<TreeBody | null>(null)
  const [face, setFace] = useState<FaceBody | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState('')
  const [selectedChip, setSelectedChip] = useState('')
  const [projectName, setProjectName] = useState('')
  const [deny, setDeny] = useState<string[]>([])
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [deep, setDeep] = useState<{ run: string, status: string } | null>(null)
  const pollCount = useRef(0)

  // ── 环境准备（首次打开） ─────────────────────────────────────────
  const [boot, setBoot] = useState<BootBody | null>(null)
  const [bootBusy, setBootBusy] = useState('')
  const [bootConfirm, setBootConfirm] = useState(false)
  const [bootShowPlan, setBootShowPlan] = useState(false)
  const [bootJob, setBootJob] = useState<BootJob | null>(null)
  const [bootFail, setBootFail] = useState('')
  const [bootNotice, setBootNotice] = useState<Notice>(null)
  const [bootCopied, setBootCopied] = useState(false)

  // 平台版本下拉：版本列表 / 预览 / 切版 job
  const [plat, setPlat] = useState<PlatformVersions | null>(null)
  const [platBusy, setPlatBusy] = useState('')
  const [platRef, setPlatRef] = useState('')
  const [platMode, setPlatMode] = useState<'chip' | 'full'>('full')
  const [platChip, setPlatChip] = useState('')
  const [platPreview, setPlatPreview] = useState<PlatformBody | null>(null)
  const [platAccept, setPlatAccept] = useState(false)
  const [platConfirm, setPlatConfirm] = useState(false)
  const [platJob, setPlatJob] = useState<BootJob | null>(null)
  const [platFail, setPlatFail] = useState('')
  const [platNotice, setPlatNotice] = useState<Notice>(null)
  const [platCopied, setPlatCopied] = useState(false)
  const bootLogRef = useRef<HTMLDivElement | null>(null)

  // ── 示例工作区（`/kharon/api/examples`，同样不转发内核） ──────────
  const [ex, setEx] = useState<ExBody | null>(null)
  const [exBusy, setExBusy] = useState('')
  const [exConfirm, setExConfirm] = useState(false)
  const [exFail, setExFail] = useState('')
  const [exNotice, setExNotice] = useState<Notice>(null)

  // ── 工作区登记簿（切换整个工作区；`/kharon/api/workspaces` 转发内核） ────
  const [ws, setWs] = useState<WsBody | null>(null)
  const [wsPath, setWsPath] = useState('')
  const [wsBusy, setWsBusy] = useState('')
  const [wsFail, setWsFail] = useState('')
  const [wsNotice, setWsNotice] = useState<Notice>(null)
  const [wsConfirm, setWsConfirm] = useState(false)
  const [wsCandidates, setWsCandidates] = useState<WsCandidate[]>([])
  const [wsPkg, setWsPkg] = useState('')
  const [wsLaunchUrl, setWsLaunchUrl] = useState('')

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError('')
    const [capResult, treeResult, faceResult] = await Promise.allSettled([
      getJson<CapBody>('/kharon/api/capabilities'),
      getJson<TreeBody>(`/kharon/api/workspace/tree${refresh ? '?refresh=1' : ''}`),
      getJson<FaceBody>('/kharon/api/toolface'),
    ])
    const problems: string[] = []
    if (capResult.status === 'fulfilled') setCap(capResult.value)
    else problems.push(`内核能力：${msgOf(capResult.reason)}`)
    if (treeResult.status === 'fulfilled') setTree(treeResult.value)
    else problems.push(`工作区树：${msgOf(treeResult.reason)}`)
    if (faceResult.status === 'fulfilled') setFace(faceResult.value)
    else problems.push(`工具能力页：${msgOf(faceResult.reason)}`)
    setError(problems.join('\n'))
    setLoading(false)
    return faceResult
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  // ── 环境准备：打开时自动拉一次只读计划（`--dry-run`，不联网不写盘） ──────
  const loadBoot = useCallback(async () => {
    setBootBusy('plan')
    try {
      const body = await getJson<BootBody>(withSession('/kharon/api/bootstrap'))
      setBoot(body)
      if (body.ok) setBootFail('')
      return body
    }
    catch (error) {
      setBoot(null)
      setBootFail(`环境计划读取失败：${msgOf(error)}`)
      return null
    }
    finally {
      setBootBusy('')
    }
  }, [])

  useEffect(() => {
    void loadBoot()
  }, [loadBoot])

  // ── 平台版本：默认只读缓存（面板打开不为了列表等 ls-remote） ────────────
  const loadPlat = useCallback(async (refresh = false) => {
    setPlatBusy(refresh ? 'refresh' : 'versions')
    setPlatFail('')
    try {
      const query = refresh ? '?refresh=1' : ''
      const body = await getJson<PlatformVersions>(withSession(`/kharon/api/platform${query}`))
      setPlat(body)
      if (body.ok && body.verified?.commit) {
        setPlatRef((prev) => prev || body.verified?.commit || '')
      }
      return body
    }
    catch (error) {
      setPlatFail(`版本列表读取失败：${msgOf(error)}`)
      return null
    }
    finally {
      setPlatBusy('')
    }
  }, [])

  useEffect(() => {
    void loadPlat(false)
  }, [loadPlat])

  /** 影响预览：`platform use <ref> --dry-run`（零写盘、零网络）。 */
  const previewPlat = useCallback(async (ref: string, mode: string, chip: string) => {
    if (ref === '') return
    setPlatBusy('preview')
    setPlatPreview(null)
    try {
      const params = new URLSearchParams({ ref })
      if (mode === 'full') params.set('mode', 'full')
      else if (chip !== '') params.set('chip', chip)
      const body = await getJson<PlatformBody>(
        withSession(`/kharon/api/platform?${params.toString()}`),
      )
      setPlatPreview(body)
      setPlatAccept(false)
    }
    catch (error) {
      setPlatFail(`预览失败：${msgOf(error)}`)
    }
    finally {
      setPlatBusy('')
    }
  }, [])

  // 选中即预览（`--dry-run`：不写盘、不联网，只算影响）
  useEffect(() => {
    if (platRef === '') return
    if (platMode === 'chip' && platChip === '') return
    void previewPlat(platRef, platMode, platChip)
  }, [platRef, platMode, platChip, previewPlat])

  /** 切版：POST 必须带 `confirm:true`（L2）；未实测版本还要 `acceptUnverified`。 */
  const startPlat = useCallback(async () => {
    setPlatConfirm(false)
    setPlatBusy('start')
    setPlatNotice(null)
    setPlatFail('')
    try {
      const res = await fetch(withSession('/kharon/api/platform'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: platRef,
          mode: platMode,
          chip: platMode === 'chip' ? platChip : '',
          confirm: true,
          acceptUnverified: platAccept === true,
        }),
      })
      const raw = await res.text()
      let body: PlatformBody | null = null
      if (raw) {
        try {
          body = JSON.parse(raw)
        }
        catch {
          body = null
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join('；')
        setPlatFail(detail || `启动失败（HTTP ${res.status}）`)
        return
      }
      setPlatJob(body.job || null)
      setPlatNotice({ tone: 'ok', text: `已开始切版：job ${body.job?.id || '?'}（git checkout 期间别关页面）` })
    }
    catch (error) {
      setPlatFail(`启动失败：${msgOf(error)}`)
    }
    finally {
      setPlatBusy('')
    }
  }, [platRef, platMode, platChip, platAccept])

  const platJobId = platJob?.id || ''
  const platRunning = platJob?.status === 'running'

  // 切版进度轮询：1s 一拍；完成（ok/failed）后重拉环境计划与版本列表。
  useEffect(() => {
    if (!platRunning || platJobId === '') return
    let alive = true
    const timer = setInterval(() => {
      void (async () => {
        try {
          const body = await getJson<PlatformBody>(
            withSession(`/kharon/api/platform?job=${encodeURIComponent(platJobId)}`),
          )
          if (!alive || !body.job) return
          setPlatJob(body.job)
          if (body.job.status && body.job.status !== 'running') {
            if (body.job.status === 'ok') {
              setPlatNotice({ tone: 'ok', text: '版本已切换：点「一键准备」拉取模块与环境包' })
              setPlatFail('')
              setPlatPreview(null)
            }
            else {
              setPlatNotice({ tone: 'fail', text: `切版未完成（${body.job.status}，退出码 ${body.job.code ?? '?'}）` })
            }
            void loadBoot()
            void loadPlat(false)
          }
        }
        catch {
          /* 内核对忙：下一拍再试 */
        }
      })()
    }, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [platJobId, platRunning, loadBoot, loadPlat])

  // ── 示例工作区：打开时先做一次只读体检（`GET` 不写盘） ─────────────────
  const loadEx = useCallback(async () => {
    setExBusy('check')
    try {
      const body = await getJson<ExBody>(withSession('/kharon/api/examples'))
      setEx(body)
      if (body.ok !== false) setExFail('')
      return body
    }
    catch (error) {
      setEx(null)
      setExFail(`示例骨架体检失败：${msgOf(error)}`)
      return null
    }
    finally {
      setExBusy('')
    }
  }, [])

  useEffect(() => {
    void loadEx()
  }, [loadEx])

  // ── 工作区登记簿：列表 / 切换 / 导入示例到任意路径 ──────────────────────
  const loadWs = useCallback(async () => {
    try {
      const body = await getJson<WsBody>(withSession('/kharon/api/workspaces'))
      setWs(body)
      setWsPath((prev) => prev || body.active || body.root || '')
      setWsFail('')
      return body
    }
    catch (error) {
      setWsFail(`读工作区登记簿失败：${msgOf(error)}`)
      return null
    }
  }, [])

  useEffect(() => {
    void loadWs()
  }, [loadWs])

  const wsUse = useCallback(async (target: string) => {
    setWsBusy(`use:${target}`)
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces/active'), { target })
      setWsNotice({ tone: 'ok', text: `已切换指针 → ${r.active || target}。${r.hint || ''}` })
      await loadWs()
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [loadWs])

  const wsAdd = useCallback(async (use: boolean) => {
    const path = wsPath.trim()
    if (path === '') {
      setWsFail('先填/选一个工作区目录（绝对路径）')
      return
    }
    setWsBusy(use ? 'add:use' : 'add')
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces'), { path, use })
      setWsNotice({
        tone: 'ok',
        text: `已登记 ${r.entry?.name || ''} → ${r.entry?.path || path}`
          + `${use ? '，并设为当前工作区' : ''}。${r.hint || ''}`,
      })
      await loadWs()
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [wsPath, loadWs])

  const wsInit = useCallback(async () => {
    const path = wsPath.trim()
    if (path === '') {
      setWsFail('先填/选一个目录，示例会写到这个目录')
      return
    }
    setWsBusy('init')
    setWsFail('')
    setWsNotice(null)
    setWsConfirm(false)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces/init'), { path, use: true })
      setWsNotice({
        tone: 'ok',
        text: `已写入 ${r.created ?? 0} 个文件（跳过 ${r.skipped ?? 0} 个已存在）到 ${path}`
          + `${r.examples?.length ? `；示例：${r.examples.join(' / ')}` : ''}。${r.hint || ''}`,
      })
      await loadWs()
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [wsPath, loadWs])

  const wsBrowse = useCallback(async () => {
    setWsFail('')
    try {
      const r = await postJson<{ path?: string, cancelled?: boolean }>(
        withSession('/kharon/api/pick-folder'), { initial: wsPath })
      if (r.path) setWsPath(r.path)
    }
    catch (error) {
      setWsFail(`打不开系统目录选择框（${msgOf(error)}）—— 请手工输入绝对路径`)
    }
  }, [wsPath])

  const wsDiscover = useCallback(async () => {
    setWsBusy('scan')
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await getJson<WsDiscover>(withSession('/kharon/api/workspaces/discover?depth=3'))
      const list = r.candidates || []
      setWsCandidates(list)
      if (list.length === 0) setWsNotice({ tone: 'ok', text: r.hint || '附近没发现带 .west/config 的工作区' })
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [])

  const wsAddCandidate = useCallback(async (path: string) => {
    setWsBusy(`add:${path}`)
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces'), { path, use: true })
      setWsNotice({ tone: 'ok', text: `已登记 ${r.entry?.name || ''} → ${path}，并设为当前工作区。${r.hint || ''}` })
      await loadWs()
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [loadWs])

  const wsPull = useCallback(async () => {
    const src = wsPkg.trim()
    if (src === '') {
      setWsFail('填一个 zip / 已解压目录的绝对路径')
      return
    }
    setWsBusy('pull')
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces/pull'), { src, use: true })
      setWsNotice({
        tone: 'ok',
        text: `已拉入到 ${r.target || ''}（新写 ${r.created ?? 0} · 跳过 ${r.skipped ?? 0}）`
          + `${r.entry ? `，登记为 ${r.entry.name}` : ''}。${r.hint || ''}`,
      })
      await loadWs()
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [wsPkg, loadWs])

  const wsLaunch = useCallback(async () => {
    const target = ws?.active || wsPath.trim()
    if (target === '') {
      setWsFail('当前还没有活动工作区：先登记/切换一个')
      return
    }
    setWsBusy('launch')
    setWsFail('')
    setWsNotice(null)
    try {
      const r = await postJson<WsBody>(withSession('/kharon/api/workspaces/launch'), { target })
      setWsLaunchUrl(r.url || '')
      setWsNotice({
        tone: 'ok',
        text: `已在新端口打开：${r.url || ''}（${r.reused ? '复用已有实例' : `新实例 pid ${r.pid}`}）`,
      })
      if (r.url) window.open(r.url, '_blank', 'noopener')
    }
    catch (error) {
      setWsFail(msgOf(error))
    }
    finally {
      setWsBusy('')
    }
  }, [ws?.active, wsPath])

  /**
   * 写入示例：POST 必须带 `confirm:true`（L2：往工作区写源码文件）。
   * 宿主写完会停掉它托管的那台内核，好让新工程立刻出现在工程列表里（`reload` 默认开）。
   */
  const startExamples = useCallback(async () => {
    setExConfirm(false)
    setExBusy('init')
    setExNotice(null)
    setExFail('')
    try {
      const res = await fetch(withSession('/kharon/api/examples'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      const raw = await res.text()
      let body: ExBody | null = null
      if (raw) {
        try {
          body = JSON.parse(raw)
        }
        catch {
          body = null
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join('；')
        setExFail(detail || `写入失败（HTTP ${res.status}）`)
        return
      }
      setEx(body)
      const reloadText = body.reload?.attempted
        ? (body.reload.ok ? '已重载内核（工程列表已更新）' : '内核重载未完成，刷新面板即可')
        : ''
      setExNotice({
        tone: 'ok',
        text: `写入 ${body.created ?? 0} 个 · 跳过 ${body.skipped ?? 0} 个${reloadText ? ` · ${reloadText}` : ''}`,
      })
      void load(true)
    }
    catch (error) {
      setExFail(`写入失败：${msgOf(error)}`)
    }
    finally {
      setExBusy('')
    }
  }, [load])

  /** 一键准备：POST 必须带 `confirm:true`（L2），闸在宿主侧，缺了就是 400。 */
  const startBoot = useCallback(async () => {
    setBootConfirm(false)
    setBootBusy('start')
    setBootNotice(null)
    setBootFail('')
    try {
      const res = await fetch(withSession('/kharon/api/bootstrap'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      const raw = await res.text()
      let body: BootBody | null = null
      if (raw) {
        try {
          body = JSON.parse(raw)
        }
        catch {
          body = null
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join('；')
        setBootFail(detail || `启动失败（HTTP ${res.status}）`)
        return
      }
      setBootJob(body.job || null)
      setBootNotice({ tone: 'ok', text: `已开始：job ${body.job?.id || '?'}（下载期间别关这个页面）` })
    }
    catch (error) {
      setBootFail(`启动失败：${msgOf(error)}`)
    }
    finally {
      setBootBusy('')
    }
  }, [])

  const bootJobId = bootJob?.id || ''
  const bootRunning = bootJob?.status === 'running'

  // 进度轮询：1s 一拍读尾部；结束（ok / failed / cancelled）后自动重拉计划。
  useEffect(() => {
    if (!bootRunning || bootJobId === '') return
    let alive = true
    const timer = setInterval(() => {
      void (async () => {
        try {
          const body = await getJson<BootBody>(
            withSession(`/kharon/api/bootstrap?job=${encodeURIComponent(bootJobId)}`),
          )
          if (!alive || !body.job) return
          setBootJob(body.job)
          if (body.job.status && body.job.status !== 'running') {
            if (body.job.status === 'ok') {
              setBootNotice({ tone: 'ok', text: '环境准备完成：已重新读取计划' })
              setBootFail('')
            }
            else {
              setBootNotice({ tone: 'fail', text: `环境准备未完成（${body.job.status}，退出码 ${body.job.code ?? '?'}）` })
            }
            void loadBoot()
          }
        }
        catch {
          /* 内核对忙 / 暂时不可达：下一拍再试 */
        }
      })()
    }, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [bootJobId, bootRunning, loadBoot])

  // 进度框跟随尾部滚动（`ks-audit` 自带 max-height + overflow）。
  useEffect(() => {
    const el = bootLogRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [bootJob?.lineCount])

  const copyCommand = useCallback(async (text: string, done?: (value: boolean) => void) => {
    const mark = done || setBootCopied
    try {
      const nav = (globalThis as any).navigator
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(text)
        mark(true)
        setTimeout(() => mark(false), 1500)
        return
      }
    }
    catch {
      /* 剪贴板被拒：命令就在旁边，手动选也一样 */
    }
    mark(false)
  }, [])

  // 工具面的 deny 勾选跟随快照（动作完成后重拉会覆盖本地临时状态）。
  useEffect(() => {
    const next = Array.isArray(face?.restrict?.deny) ? face.restrict.deny : []
    setDeny(next)
  }, [face?.at])

  const chips = useMemo(() => chipRows(tree?.tree), [tree])

  // 按需模式默认选第一块带 target 的芯片（没有目标板时让用户自己选/切全量）
  useEffect(() => {
    if (platChip !== '') return
    const first = chips.find((chip) => chip.target !== '')?.target || ''
    if (first !== '') setPlatChip(first)
  }, [chips, platChip])
  const projects = useMemo(() => collectProjects(tree?.tree), [tree])
  const deepProjectChip = useMemo(() => chipIdOfProject(tree?.tree, projectName), [tree, projectName])

  useEffect(() => {
    if (!projectName && projects.length > 0) setProjectName(projects[0].name)
  }, [projects, projectName])

  const runFace = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    setBusy(action)
    setNotice(null)
    try {
      const res = await fetch('/kharon/api/toolface', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      })
      const raw = await res.text()
      let body: Record<string, any> | null = null
      if (raw) {
        try {
          body = JSON.parse(raw)
        }
        catch {
          body = null
        }
      }
      if (!res.ok || !body || body.ok === false) {
        throw new Error(String(body?.message || `HTTP ${res.status}`))
      }
      const fresh = await getJson<FaceBody>('/kharon/api/toolface')
      setFace(fresh)
      setNotice({ tone: 'ok', text: `${action} 完成` })
      return body
    }
    catch (error) {
      setNotice({ tone: 'fail', text: `${action} 失败：${msgOf(error)}` })
      return null
    }
    finally {
      setBusy('')
    }
  }, [])

  const probe = useCallback(async () => {
    const body = await runFace('probe')
    if (!body) return
    const result = body.result || {}
    setNotice({
      tone: result.ok ? 'ok' : 'fail',
      text: `探测：${result.ok ? 'OK' : '失败'} · ${(result.toolNames || []).length} 个工具 · ${result.durationMs ?? '—'}ms`,
    })
  }, [runFace])

  const runDeep = useCallback(async () => {
    if (!projectName) {
      setNotice({ tone: 'fail', text: '先在下面的树里点一个工程，再跑深检' })
      return
    }
    setBusy('deep')
    setNotice(null)
    try {
      const res = await fetch('/kharon/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: projectName, steps: ['doctor_deep'], actor: 'human' }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(String(body?.message || body?.error || `HTTP ${res.status}`))
      setDeep({ run: String(body.run || ''), status: 'running' })
      pollCount.current = 0
      setNotice({ tone: 'ok', text: `深检已提交：run ${body.run}（项目 ${body.project || projectName}）` })
    }
    catch (error) {
      setNotice({ tone: 'fail', text: `深检提交失败：${msgOf(error)}` })
    }
    finally {
      setBusy('')
    }
  }, [projectName])

  // 深检是 run 步骤：提交后轮询 /api/runs 直到收尾（不新增端点、不做第二套推送）。
  useEffect(() => {
    if (!deep || deep.status !== 'running' || !deep.run) return
    let alive = true
    const timer = setInterval(() => {
      pollCount.current += 1
      if (pollCount.current > 100) {
        clearInterval(timer)
        if (alive) setDeep({ run: deep.run, status: 'timeout' })
        return
      }
      void (async () => {
        try {
          const body = await getJson<{ runs?: Array<Record<string, any>> }>('/kharon/api/runs')
          const hit = (body?.runs || []).find((r) => r.run === deep.run || r.id === deep.run)
          if (alive && hit && typeof hit.status === 'string' && hit.status !== 'running') {
            setDeep({ run: deep.run, status: hit.status })
          }
        }
        catch {
          /* 内核忙 / 暂时不可达：下一拍再试 */
        }
      })()
    }, 3000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [deep])

  const toggleDeny = (name: string) => {
    setDeny((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]))
  }

  const rootInfo = tree?.root || {}
  const env = tree?.environment || {}
  const capInfo = cap?.cockpit || {}
  const serial = cap?.serial || {}
  const overview = [
    { label: 'IDE 根', value: rootInfo.ide_root || '—' },
    // 标签用通用词汇：宿主只认识"工作区根/内核/SDK"这几个位置，
    // 具体是哪个生态由内核与 provider 决定（分层解耦 D4）。
    { label: '工作区根', value: rootInfo.path || '—' },
    {
      label: '内核版本',
      value: rootInfo.version
        ? `v${rootInfo.version} · rev ${String(rootInfo.revision || '').slice(0, 12) || '—'}`
        : '版本未知',
    },
    {
      label: '驾驶舱内核',
      value: capInfo.version ? `${capInfo.version} · schema ${capInfo.schema_version || '—'}` : '未连接',
    },
    { label: '工具链 SDK', value: compactVersion(env.sdk_version) },
    { label: 'west', value: compactVersion(env.west) },
    { label: 'CMake', value: compactVersion(env.cmake) },
    { label: 'Ninja', value: compactVersion(env.ninja) },
    { label: 'Python', value: compactVersion(env.python || cap?.python || '') },
    { label: 'OpenOCD', value: compactVersion(env.openocd) },
    { label: 'ccache', value: compactVersion(env.ccache) },
    {
      label: '串口',
      value: serial.available === false
        ? '不可用'
        : `${serial.backend || 'unknown'} · ${(serial.ports || []).length} 口`,
    },
    { label: '活跃 run', value: String((cap?.active_runs || []).length) },
  ]

  const counts = face?.counts || {}
  const levels = face?.levels || {}
  const groups = face?.groups || []
  const bridged = (groups.find((g) => g.id === 'mcp-kharon')?.tools || [])
  const deepState = deepLabel(deep)
  const deepCell = deepState.text
  const serverRows: FaceServer[] = face?.servers && face.servers.length > 0 ? face.servers : [{
    name: 'kharon',
    configured: false,
    state: face?.bridgeOnline ? 'connected' : 'not-registered',
    toolCount: counts.bridged ?? null,
    lastError: '',
    transport: face?.entry?.transport || '',
  }]

  // ── 环境准备的派生值（四行状态 / 计划 / 失败尾部） ────────────────
  const bootKnown = Boolean(boot)
  const bootRows: BootRow[] = boot?.status?.rows && boot.status.rows.length > 0
    ? boot.status.rows
    : [
      { id: 'kernel', label: '内核', ok: false, detail: bootBusy === 'plan' ? '检查中…' : '—' },
      { id: 'python', label: 'Python', ok: false, detail: '—' },
      { id: 'workspace', label: '工作区', ok: false, detail: '—' },
      { id: 'packs', label: '环境包', ok: false, detail: '—' },
    ]
  const bootReady = bootRows.every((row) => row.ok)
  const bootPacks = boot?.plan?.packs || {}
  const bootPlanLines = boot?.plan?.lines || []
  const bootCommand = boot?.command || BOOT_COMMAND
  const bootPackMB = Number(bootPacks.pendingMB || 0)
  const bootSizeText = bootPackMB > 0 ? `约 ${bootPackMB} MB（本次待下载）` : '全量约 1.4 GB（已就绪的会跳过）'
  const bootFailLines = bootJob && bootJob.status !== 'running' && bootJob.status !== 'ok'
    ? (bootJob.lines || []).slice(-5)
    : []
  const bootBadge = bootRunning
    ? { tone: 'warn', text: '准备中' }
    : !bootKnown
      ? { tone: '', text: bootBusy === 'plan' ? '检查中' : '未检查' }
      : bootReady
        ? { tone: 'ok', text: '环境就绪' }
        : { tone: 'warn', text: '待补齐' }

  // ── 平台版本的派生值 ────────────────────────────────────────────
  // 面板只列正式版：RC 折叠（要 RC 走 CLI `platform versions --rc`）
  const platTags = (plat?.tags || []).filter((tag) => !tag.rc)
  const platPlan = platPreview?.plan || null
  const platChanges = platPlan?.changes || []
  const platNeedAccept = platPlan?.needAccept === true
  const platCanApply = platRef !== '' && Boolean(platPreview?.plan)
    && platBusy === '' && !platRunning
    && (platMode === 'full' || platChip !== '')
    && (!platNeedAccept || platAccept)
  const platFailLines = platJob && platJob.status !== 'running' && platJob.status !== 'ok'
    ? (platJob.lines || []).slice(-5)
    : []
  const platCommand = `cd kharon-ide && kharon.cmd platform use ${platRef || '<tag>'}`

  // ── 示例工作区的派生值 ──────────────────────────────────────────
  const exExamples = ex?.examples || []
  const exCounts = ex?.counts || {}
  const exTotal = Number(exCounts.files || 0)
  const exNew = Number(exCounts.new || 0)
  const exExisting = Number(exCounts.existing || 0)
  const exReady = ex?.ok === true && exTotal > 0 && exNew === 0
  const exBadge = exBusy === 'check'
    ? { tone: '', text: '检查中' }
    : !ex
      ? { tone: '', text: '未检查' }
      : ex.ok !== true
        ? { tone: 'fail', text: '骨架缺失' }
        : exReady
          ? { tone: 'ok', text: '已落盘' }
          : { tone: 'warn', text: `待写 ${exNew}` }
  const exCommand = ex?.command || EX_COMMAND

  return (
    <div
      className={`${ROOT_CLASS} kharon-root kharon-settings`}
      data-kharon-scheme={scheme}
    >
      {error ? <div className="ks-error">{error}</div> : null}

      {/* ⓪ 环境准备：首次打开用一次（只读计划 + 一键补齐，不转发内核） */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">环境准备</div>
            <div className="ks-card-sub">
              首次打开先看这里：内核 / Python / 工作区 / 环境包四行状态，缺什么补什么（会下载 ~1.4 GB 并写本机 kharon.local.yaml）
            </div>
          </div>
          <div className="ks-spacer" />
          <Badge tone={bootBadge.tone}>{bootBadge.text}</Badge>
          <button
            className="ks-btn"
            type="button"
            disabled={bootBusy !== '' || bootRunning}
            onClick={() => { void loadBoot() }}
          >
            {bootBusy === 'plan' ? '检查中…' : '重新检查'}
          </button>
          <button
            className="ks-btn"
            type="button"
            onClick={() => setBootShowPlan((open) => !open)}
          >
            {bootShowPlan ? '收起计划' : '查看计划'}
          </button>
          <button
            className="ks-btn"
            type="button"
            data-variant="primary"
            disabled={bootBusy !== '' || bootRunning || boot?.ok !== true}
            onClick={() => setBootConfirm(true)}
          >
            {bootRunning ? '准备中…' : '一键准备'}
          </button>
        </div>
        <div className="ks-card-body">
          <div className="ks-facts">
            {bootRows.map((row) => (
              <div className="ks-fact" key={row.id} title={row.detail}>
                <div className="ks-fact-label">{row.label}</div>
                <div className="ks-fact-value">
                  {row.ok
                    ? <Badge tone="ok">就绪</Badge>
                    : bootKnown ? <Badge tone="fail">缺失</Badge> : <Badge>—</Badge>}
                  {` ${row.detail}`}
                </div>
                {/* 自检的第三行：这一项缺了该跑什么命令（只缺的时候显示） */}
                {!row.ok && row.fix ? (
                  <div className="ks-fact-sub ks-mono">{`→ ${row.fix}`}</div>
                ) : null}
              </div>
            ))}
          </div>

          {/* 平台版本：官方 tag 下拉 + 影响预览 + 未实测确认（写级 L2） */}
          <div className="ks-fact" style={{ marginTop: 10 }}>
            <div className="ks-fact-label">Zephyr 版本</div>
            <div className="ks-fact-value" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="ks-select"
                value={platRef}
                disabled={platBusy !== '' || platRunning}
                onChange={(event) => setPlatRef(event.target.value)}
              >
                {plat?.verified?.commit ? (
                  <option value={plat.verified.commit}>
                    {`${plat.verified.label || '作者实测基线'}${plat.verified.version ? ` · ${plat.verified.version}` : ''}`}
                  </option>
                ) : null}
                {platTags.map((tag) => (
                  <option key={tag.tag} value={tag.tag}>
                    {`${tag.tag}${tag.lts ? ' · LTS' : ''}${tag.verified ? ' · 作者实测' : ''}`}
                  </option>
                ))}
              </select>
              <select
                className="ks-select"
                value={platMode}
                disabled={platBusy !== '' || platRunning}
                onChange={(event) => setPlatMode(event.target.value === 'full' ? 'full' : 'chip')}
              >
                <option value="full">全量（默认，约 1.1 GB）</option>
                <option value="chip">按需（只拉该芯片）</option>
              </select>
              {platMode === 'chip' ? (
                <select
                  className="ks-select"
                  value={platChip}
                  disabled={platBusy !== '' || platRunning}
                  onChange={(event) => setPlatChip(event.target.value)}
                >
                  {chips.filter((chip) => chip.target !== '').length === 0 ? (
                    <option value="">（还没有芯片包：先装芯片包或切全量）</option>
                  ) : null}
                  {chips.filter((chip) => chip.target !== '').map((chip) => (
                    <option key={chip.id} value={chip.target}>
                      {`${chip.label} · ${chip.target}`}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                className="ks-btn"
                type="button"
                disabled={platBusy !== '' || platRunning}
                onClick={() => { void loadPlat(true) }}
              >
                {platBusy === 'refresh' ? '刷新中…' : '刷新列表'}
              </button>
              <button
                className="ks-btn"
                type="button"
                disabled={platBusy !== '' || platRef === ''}
                onClick={() => { void previewPlat(platRef, platMode, platChip) }}
              >
                {platBusy === 'preview' ? '预览中…' : '预览影响'}
              </button>
              {plat?.stale ? <Badge tone="warn">缓存过期</Badge> : null}
            </div>
            <div className="ks-fact-sub">
              {plat?.stale
                ? '只有本地缓存：点「刷新列表」联网取官方 tag（RC 已折叠，LTS 有标记）'
                : `官方 tag ${platTags.length} 个 · 首项是作者实测基线；默认全量（跟 Zephyr 教程一致），按需只拉该芯片必需模块`}
            </div>
            {plat?.hint ? <div className="ks-fact-sub">{plat.hint}</div> : null}
          </div>

          {platPlan?.hint ? (
            <div className="ks-fact-sub" style={{ marginTop: 6 }}>{platPlan.hint}</div>
          ) : null}

          {platPlan ? (
            <div className="ks-audit" style={{ marginTop: 10, maxHeight: 220 }}>
              <div className="ks-audit-line">
                {`目标 ${platPlan.tag || '(commit)'} ${String(platPlan.sha || '').slice(0, 12)}`
                  + ` · ${platPlan.verified ? '作者实测' : '作者未实测'}`
                  + ` · ${platPlan.scope === 'full'
                    ? '全量'
                    : `按需 ${(platPlan.chips || []).join(', ') || '（未选芯片）'}`}`
                  + ` · 闭包 ${platPlan.closure || '—'}`
                  + ` · 模块 ${platPlan.modules?.updated ?? 0} 条`}
              </div>
              {platChanges.map((line, index) => (
                <div className="ks-audit-line" key={`${index}-${line}`}>{`- ${line}`}</div>
              ))}
              <div className="ks-audit-line">
                {platPlan.sdk?.sdkVersion
                  ? `SDK ${platPlan.sdk.packId} / ${platPlan.sdk.sdkVersion}`
                  : 'SDK 无兼容映射：装完需要人工安装'}
              </div>
            </div>
          ) : null}

          {platNeedAccept ? (
            <label className="ks-check" style={{ marginTop: 8, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={platAccept}
                onChange={(event) => setPlatAccept(event.target.checked)}
              />
              <span>作者未实测这个版本，自行承担兼容风险</span>
            </label>
          ) : null}

          <div className="ks-actions" style={{ marginTop: 8 }}>
            <button
              className="ks-btn"
              type="button"
              data-variant="danger"
              disabled={!platCanApply}
              onClick={() => setPlatConfirm(true)}
            >
              {platRunning ? '切换中…' : '切到该版本（L2）'}
            </button>
            <span className="ks-fact-sub">切换只改清单 / lock 并 checkout；模块与 SDK 由上方「一键准备」拉取。</span>
          </div>

          {platConfirm ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>{`切版（L2 写操作，${platMode === 'full' ? '全量模式' : `按需：${platChip || '未选芯片'}`}）会改这些文件，并 git checkout：`}</div>
              <div>· <span className="ks-mono">kharon-manifest/west.yml</span>（zephyr revision + pinned 模块 revision{platMode === 'chip' ? ' / 收敛到该芯片' : ''}）；</div>
              <div>· <span className="ks-mono">kharon-manifest/platform.lock.json</span>（新增/覆盖：commit、模块、SDK、verified）；</div>
              <div>· <span className="ks-mono">kharon-manifest/workspace.yaml</span>（requires.west_revision 建议值）；</div>
              <div>· 任何一步失败按备份回滚，checkout 失败会退回原版本。</div>
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button
                  className="ks-btn"
                  type="button"
                  data-variant="danger"
                  disabled={platBusy !== ''}
                  onClick={() => { void startPlat() }}
                >
                  {platBusy === 'start' ? '提交中…' : '确认切换（L2）'}
                </button>
                <button className="ks-btn" type="button" onClick={() => setPlatConfirm(false)}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {platJob ? (
            <div className="ks-audit" style={{ marginTop: 10, maxHeight: 200 }}>
              {(platJob.lines || []).length === 0 ? (
                <div className="ks-audit-line">等第一行输出…</div>
              ) : (platJob.lines || []).map((line, index) => (
                <div className="ks-audit-line" key={`${index}-${line}`}>{line}</div>
              ))}
            </div>
          ) : null}

          {platFail !== '' || platFailLines.length > 0 ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>
                {platFail !== ''
                  ? platFail
                  : `切版未完成（${platJob?.status || 'failed'}，退出码 ${platJob?.code ?? '?'}）`}
              </div>
              {platFailLines.length > 0 ? (
                <div className="ks-audit" style={{ marginTop: 8, maxHeight: 160 }}>
                  {platFailLines.map((line, index) => (
                    <div className="ks-audit-line" key={`${index}-${line}`}>{line}</div>
                  ))}
                </div>
              ) : null}
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button className="ks-btn" type="button" onClick={() => { void copyCommand(platCommand, setPlatCopied) }}>
                  {platCopied ? '已复制' : '复制命令'}
                </button>
                <span className="ks-mono">{platCommand}</span>
              </div>
            </div>
          ) : null}

          {platNotice ? (
            <div className="ks-notice" data-tone={platNotice.tone}>{platNotice.text}</div>
          ) : null}

          {/* 计划原文（`bootstrap --full --dry-run`：不联网、不写盘） */}
          {bootShowPlan ? (
            <div className="ks-audit" style={{ marginTop: 10, maxHeight: 300 }}>
              {bootPlanLines.length === 0 ? (
                <div className="ks-audit-line">（还没有计划输出：先点「重新检查」）</div>
              ) : bootPlanLines.map((line, index) => (
                <div className="ks-audit-line" key={`${index}-${line}`}>{line}</div>
              ))}
              <div className="ks-audit-line">
                {`—— ${boot?.plan?.lineCount ?? 0} 行 · 退出码 ${boot?.plan?.code ?? '—'} · 通道 ${boot?.plan?.channel || '—'}`}
              </div>
            </div>
          ) : null}

          {/* 二次确认：写明体积、写哪个文件、SDK 那一步还得手动 */}
          {bootConfirm ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>{`一键准备（L2 写操作）会做这些事，下载 ${bootSizeText}：`}</div>
              <div>· 建 <span className="ks-mono">.deps/venv</span> 并装 west；初始化 / 增量补齐 west 工作区；</div>
              <div>· 下载环境包（Zephyr SDK / arm-gcc / cmake / ninja / openocd），校验 sha256 后解压到 <span className="ks-mono">%USERPROFILE%\.kharon\env</span>；</div>
              <div>· 写本机 <span className="ks-mono">kharon.local.yaml</span>（内核 host 视图的最高优先级覆盖，已在 .gitignore）；</div>
              <div>· Zephyr SDK 是 .7z：下载完还要你手动运行安装器，这一步不会自动完成。</div>
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button
                  className="ks-btn"
                  type="button"
                  data-variant="danger"
                  disabled={bootBusy !== ''}
                  onClick={() => { void startBoot() }}
                >
                  {bootBusy === 'start' ? '提交中…' : '确认开始（L2）'}
                </button>
                <button className="ks-btn" type="button" onClick={() => setBootConfirm(false)}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {/* 实时进度：最近 200 行（宿主侧环形缓冲） */}
          {bootJob ? (
            <div style={{ marginTop: 10 }}>
              <div className="ks-notice">
                {`进度：job ${bootJob.id} · ${bootJob.status} · ${bootJob.lineCount ?? 0} 行`
                  + (bootJob.status === 'running' ? '（实时滚动）' : '')}
              </div>
              <div className="ks-audit" ref={bootLogRef} style={{ maxHeight: 240 }}>
                {(bootJob.lines || []).length === 0 ? (
                  <div className="ks-audit-line">等第一行输出…</div>
                ) : (bootJob.lines || []).map((line, index) => (
                  <div className="ks-audit-line" key={`${index}-${line}`}>{line}</div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 被拒 / 失败：最后 5 行 + 退出码 + 可复制的等价命令 */}
          {bootFail !== '' || bootFailLines.length > 0 ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>
                {bootFail !== ''
                  ? bootFail
                  : `环境准备未完成（${bootJob?.status || 'failed'}，退出码 ${bootJob?.code ?? '?'}）`}
              </div>
              {bootFailLines.length > 0 ? (
                <div className="ks-audit" style={{ marginTop: 8, maxHeight: 160 }}>
                  {bootFailLines.map((line, index) => (
                    <div className="ks-audit-line" key={`${index}-${line}`}>{line}</div>
                  ))}
                </div>
              ) : null}
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button className="ks-btn" type="button" onClick={() => { void copyCommand(bootCommand) }}>
                  {bootCopied ? '已复制' : '复制命令'}
                </button>
                <span className="ks-mono">{bootCommand}</span>
              </div>
            </div>
          ) : null}

          {bootNotice ? (
            <div className="ks-notice" data-tone={bootNotice.tone}>{bootNotice.text}</div>
          ) : null}
        </div>
      </section>

      {/* ⓪ 工作区：登记 / 切换整根 + 把官方示例导入到任意路径（`.kharon/workspaces.json`） */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">工作区</div>
            <div className="ks-card-sub">
              登记并切换整个工作区（applications/ + kharon-manifest/ 的那个根），也可以把官方示例导入到任意目录。
              切换只改本机指针：CLI 下一条命令即生效，<b>本面板要重启内核后才换根</b>
            </div>
          </div>
          <div className="ks-spacer" />
          <Badge tone="ok">{`${(ws?.workspaces || []).length} 个已登记`}</Badge>
          <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void loadWs() }}>
            刷新
          </button>
        </div>
        <div className="ks-card-body">
          <div className="ks-facts">
            <div className="ks-fact" title={ws?.root || ''}>
              <div className="ks-fact-label">当前根</div>
              <div className="ks-fact-value ks-mono">{ws?.root || '—'}</div>
            </div>
            <div className="ks-fact">
              <div className="ks-fact-label">来源</div>
              <div className="ks-fact-value">
                {ws?.source === 'registry:active-workspace' ? '登记簿指针' : (ws?.source || '—')}
              </div>
            </div>
          </div>

          {(ws?.workspaces || []).length > 0 ? (
            <div style={{ marginTop: 10 }}>
              {(ws?.workspaces || []).map((entry) => (
                <div
                  key={entry.path}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '6px 0', borderTop: '1px solid var(--ks-line, #e4e7ec)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{entry.name}{entry.active ? ' · 当前' : ''}</div>
                    <div
                      className="ks-mono"
                      title={entry.path}
                      style={{ opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {entry.path}
                    </div>
                  </div>
                  <span className="ks-mono" style={{ opacity: 0.7 }}>
                    {entry.exists ? (entry.west ? 'west' : '无 .west') : '目录不存在'}
                    {` · apps ${entry.apps} · products ${entry.products}`}
                  </span>
                  <button
                    className="ks-btn"
                    type="button"
                    disabled={wsBusy !== '' || !entry.exists || entry.active}
                    onClick={() => { void wsUse(entry.name) }}
                  >
                    切换
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="ks-card-sub" style={{ marginTop: 8 }}>
              还没有登记任何工作区：在下面选一个目录「登记并切换」，或直接「导入示例」。
            </div>
          )}

          <div className="ks-actions" style={{ marginTop: 10 }}>
            <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void wsDiscover() }}>
              {wsBusy === 'scan' ? '扫描中…' : '扫描附近工作区'}
            </button>
            <span className="ks-card-sub">只认 .west/config，最多 3 层，不改任何东西</span>
          </div>

          {wsCandidates.length > 0 ? (
            <div style={{ marginTop: 6 }}>
              {wsCandidates.map((candidate) => (
                <div
                  key={candidate.path}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '6px 0', borderTop: '1px solid var(--ks-line, #e4e7ec)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>
                      {candidate.name || candidate.path.split(/[\\/]/).pop()}
                      {candidate.active ? ' · 当前' : ''}
                    </div>
                    <div
                      className="ks-mono"
                      title={candidate.path}
                      style={{ opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {candidate.path}
                    </div>
                  </div>
                  <span className="ks-mono" style={{ opacity: 0.7 }}>
                    {candidate.registered ? '已登记' : '未登记'}
                    {` · apps ${candidate.apps} · products ${candidate.products}`}
                  </span>
                  <button
                    className="ks-btn"
                    type="button"
                    disabled={wsBusy !== '' || candidate.active || candidate.registered}
                    onClick={() => { void wsAddCandidate(candidate.path) }}
                  >
                    登记并切换
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="ks-actions" style={{ marginTop: 8 }}>
            <input
              value={wsPkg}
              onChange={(e) => setWsPkg(e.target.value)}
              placeholder="或 zip / 目录绝对路径（D:\pkg\my-ws.zip）"
              spellCheck={false}
              style={{
                flex: 1, minWidth: 220, height: 28, padding: '0 8px', borderRadius: 6,
                border: '1px solid var(--ks-line, #d0d5dd)', background: 'transparent',
                color: 'inherit', font: 'inherit',
              }}
            />
            <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void wsPull() }}>
              {wsBusy === 'pull' ? '拉入中…' : '拉入并切换'}
            </button>
          </div>

          <div className="ks-actions" style={{ marginTop: 10 }}>
            <input
              value={wsPath}
              onChange={(e) => setWsPath(e.target.value)}
              placeholder="D:\\my-ws（绝对路径）"
              spellCheck={false}
              style={{
                flex: 1, minWidth: 220, height: 28, padding: '0 8px', borderRadius: 6,
                border: '1px solid var(--ks-line, #d0d5dd)', background: 'transparent',
                color: 'inherit', font: 'inherit',
              }}
            />
            <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void wsBrowse() }}>
              浏览…
            </button>
            <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void wsAdd(true) }}>
              登记并切换
            </button>
            <button
              className="ks-btn"
              type="button"
              data-variant="primary"
              disabled={wsBusy !== ''}
              onClick={() => setWsConfirm(true)}
            >
              {wsBusy === 'init' ? '写入中…' : '导入示例…'}
            </button>
            <button className="ks-btn" type="button" disabled={wsBusy !== ''} onClick={() => { void wsLaunch() }}>
              {wsBusy === 'launch' ? '启动中…' : '在新端口打开'}
            </button>
          </div>

          {wsConfirm ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>把官方示例工作区（applications/ kharon-boards/ elab-app-common/ kharon-manifest/）写到：</div>
              <div className="ks-mono">{wsPath || '（先选目录）'}</div>
              <div>· 只写不存在的文件，已有工程一个都不动；</div>
              <div>· 写完会登记并设为当前工作区（CLI 立即生效；本面板重启内核后才换根）。</div>
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button className="ks-btn" type="button" data-variant="danger" disabled={wsBusy !== ''} onClick={() => { void wsInit() }}>
                  确认写入（L2）
                </button>
                <button className="ks-btn" type="button" onClick={() => setWsConfirm(false)}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {wsFail !== '' ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>{wsFail}</div>
          ) : null}
          {wsNotice ? (
            <div className="ks-notice" data-tone={wsNotice.tone}>{wsNotice.text}</div>
          ) : null}
          {wsLaunchUrl !== '' ? (
            <a className="ks-card-sub ks-mono" href={wsLaunchUrl} target="_blank" rel="noreferrer">
              {wsLaunchUrl}
            </a>
          ) : null}
        </div>
      </section>

      {/* ① 示例工作区：装完插件、跑完环境准备之后的第二步（只读体检 + 写入，L2） */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">示例工作区</div>
            <div className="ks-card-sub">
              第二步：把随插件发布的默认工作区骨架写进工作区 —— applications/ 里每颗芯片一个最小工程（能编、能烧、串口有心跳），
              外加 kharon-boards 板级与 elab-app-common 公共层；只写不存在的文件，已存在的一律跳过
            </div>
          </div>
          <div className="ks-spacer" />
          <Badge tone={exBadge.tone}>{exBadge.text}</Badge>
          <button
            className="ks-btn"
            type="button"
            disabled={exBusy !== ''}
            onClick={() => { void loadEx() }}
          >
            {exBusy === 'check' ? '检查中…' : '重新检查'}
          </button>
          <button
            className="ks-btn"
            type="button"
            data-variant="primary"
            disabled={exBusy !== '' || ex?.ok !== true || exNew === 0}
            onClick={() => setExConfirm(true)}
          >
            {exBusy === 'init' ? '写入中…' : exNew === 0 ? '已落盘' : `写入示例（${exNew}）`}
          </button>
        </div>
        <div className="ks-card-body">
          <div className="ks-facts">
            <div className="ks-fact" title={ex?.template?.dir || ''}>
              <div className="ks-fact-label">骨架</div>
              <div className="ks-fact-value">
                {ex?.template?.ok ? <Badge tone="ok">在</Badge> : <Badge tone="fail">缺</Badge>}
                {` ${ex?.template?.dir || '—'}`}
              </div>
            </div>
            <div className="ks-fact" title={ex?.target || ''}>
              <div className="ks-fact-label">落点</div>
              <div className="ks-fact-value">{ex?.target || '—'}</div>
            </div>
            <div className="ks-fact">
              <div className="ks-fact-label">文件</div>
              <div className="ks-fact-value">{`${exExisting}/${exTotal} 已在磁盘`}</div>
            </div>
            <div className="ks-fact">
              <div className="ks-fact-label">示例</div>
              <div className="ks-fact-value">{`${exExamples.length} 个（每芯片一个）`}</div>
            </div>
          </div>

          {exExamples.length > 0 ? (
            <div className="ks-facts" style={{ marginTop: 8 }}>
              {exExamples.map((item) => (
                <div className="ks-fact" key={item.product} title={item.path}>
                  <div className="ks-fact-label">{item.product}</div>
                  <div className="ks-fact-value">
                    <span className="ks-mono">{item.chip || '—'}</span>
                    {` · ${item.app}`}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {exConfirm ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>写入示例（L2 写操作）会做这些事：</div>
              <div>
                · 往 <span className="ks-mono">{ex?.target || '工作区'}</span> 写
                <span className="ks-mono"> applications/**</span>、
                <span className="ks-mono"> kharon-boards/**</span>、
                <span className="ks-mono"> elab-app-common/**</span> 与
                <span className="ks-mono"> kharon-manifest/**</span>（含 hello_*.yaml 产品定义与 west.yml 清单）；
              </div>
              <div>· 只写不存在的文件，已存在的一律跳过（不删、不改、不合并）；</div>
              <div>· 写完会重启本插件托管的内核，好让新工程立刻出现在列表里 —— <b>正在跑的 run 会被中断</b>。</div>
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button
                  className="ks-btn"
                  type="button"
                  data-variant="danger"
                  disabled={exBusy !== ''}
                  onClick={() => { void startExamples() }}
                >
                  {exBusy === 'init' ? '写入中…' : '确认写入（L2）'}
                </button>
                <button className="ks-btn" type="button" onClick={() => setExConfirm(false)}>
                  取消
                </button>
              </div>
            </div>
          ) : null}

          {exFail !== '' ? (
            <div className="ks-alert" style={{ marginTop: 10 }}>
              <div>{exFail}</div>
              <div className="ks-actions" style={{ marginTop: 8 }}>
                <button className="ks-btn" type="button" onClick={() => { void copyCommand(exCommand) }}>
                  {bootCopied ? '已复制' : '复制命令'}
                </button>
                <span className="ks-mono">{exCommand}</span>
              </div>
            </div>
          ) : null}

          {exNotice ? (
            <div className="ks-notice" data-tone={exNotice.tone}>{exNotice.text}</div>
          ) : null}
        </div>
      </section>

      {/* ① 环境总览 */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">环境总览</div>
            <div className="ks-card-sub">双根、内核、SDK、主机工具与串口（与工作区树同一份事实）</div>
          </div>
          <div className="ks-spacer" />
          <button className="ks-btn" type="button" disabled={loading} onClick={() => { void load(true) }}>
            {loading ? '读取中…' : '重新扫描'}
          </button>
        </div>
        <div className="ks-card-body">
          <div className="ks-facts">
            {overview.map((item) => (
              <div className="ks-fact" key={item.label}>
                <div className="ks-fact-label">{item.label}</div>
                <div className="ks-fact-value" title={item.value}>{item.value}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ② 芯片依赖矩阵 */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">芯片依赖矩阵</div>
            <div className="ks-card-sub">
              行 = 芯片型号；列 = 适配包 / 环境依赖 / 工具链 / west 依赖 / 工程；`fail` 的芯片禁止 agent 直跑 onhw 步骤
            </div>
          </div>
          <div className="ks-spacer" />
          <select
            className="ks-btn"
            aria-label="深检工程"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
          >
            {projects.length === 0 ? <option value="">（无工程）</option> : null}
            {projects.map((p) => (
              <option key={p.name} value={p.name}>{p.target ? `${p.name} · ${p.target}` : p.name}</option>
            ))}
          </select>
          <button
            className="ks-btn"
            type="button"
            data-variant="primary"
            disabled={busy === 'deep' || !projectName}
            onClick={() => { void runDeep() }}
          >
            {busy === 'deep' ? '提交中…' : '跑深检'}
          </button>
          <Badge tone={deepState.tone}>{`深检：${deepState.text}`}</Badge>
        </div>
        <div className="ks-card-body" style={{ padding: 0 }}>
          {chips.length === 0 ? (
            <div className="ks-empty">
              {loading ? '正在扫描芯片…' : '树里没有芯片节点：先装适配包 / 补芯片描述'}
            </div>
          ) : (
            <div className="ks-scroll">
              <table className="ks-table">
                <thead>
                  <tr>
                    <th>态</th>
                    <th>厂商</th>
                    <th>芯片型号</th>
                    <th>内核</th>
                    <th>适配包</th>
                    <th>环境依赖</th>
                    <th>工具链</th>
                    <th>west 依赖</th>
                    <th>工程</th>
                    <th>深检</th>
                  </tr>
                </thead>
                <tbody>
                  {chips.map((row) => (
                    <tr
                      key={row.id}
                      data-active={selectedChip === row.id ? '1' : '0'}
                      onClick={() => setSelectedChip(row.id)}
                    >
                      <td>
                        <Badge tone={row.status === 'ok' ? 'ok' : row.status === 'warn' ? 'warn' : 'fail'}>
                          {row.status}
                        </Badge>
                      </td>
                      <td className="ks-dim">{row.vendor}</td>
                      <td className="ks-mono">{row.label}</td>
                      <td className="ks-dim">{row.core}</td>
                      <td className="ks-mono">{clip(row.packsText, 42)}</td>
                      <td className="ks-dim" data-tone={row.missing > 0 ? 'fail' : undefined}>{row.envText}</td>
                      <td className="ks-mono">{clip(row.toolText, 34)}</td>
                      <td className="ks-dim">{row.westText}</td>
                      <td>{row.projects}</td>
                      <td className="ks-dim">
                        {deepProjectChip && deepProjectChip === row.id ? deepCell : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* ③ 主工作区树（唯一入口） */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">主工作区树</div>
            <div className="ks-card-sub">
              厂商 → 系列 → 芯片型号 → 项目 / 环境 / 工具链 / 适配包；树只此一份，右栏驾驶舱不放树
            </div>
          </div>
        </div>
        <div className="ks-card-body" style={{ padding: 8 }}>
          <div className="ks-tree-host">
            <WorkspaceTreeView
              onOpenProject={(name: string) => setProjectName(name)}
              onRefresh={() => { void load(true) }}
            />
          </div>
          <div className="ks-tree-note">
            点工程行 = 选中它作为深检对象（矩阵「深检」列按该工程所属芯片回填）。
            未拉取的 west 模块可在树里直接「拉取」（L3 写操作：清单级项目走 `west update`，
            HAL 这类 import 项目按清单钉定的 commit 只取该模块，不触发全量）。
          </div>
        </div>
      </section>

      {/* ④ 工具能力页 A：统计 */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">工具能力页 · 统计</div>
            <div className="ks-card-sub">
              唯一事实源 `ctx.tools.getAll()`；写级来自工具描述结尾标记，解析不到标 `L2?`（保守）
            </div>
          </div>
          <div className="ks-spacer" />
          <Badge tone={face?.bridgeOnline ? 'ok' : 'warn'}>
            {face?.bridge ? `bridge · ${face.bridge.mode || '?'}` : 'bridge · 未接'}
          </Badge>
          {face?.fallback ? <Badge tone="warn">fallback-native</Badge> : null}
        </div>
        <div className="ks-card-body">
          <div className="ks-stats">
            <div className="ks-stat">
              <div className="ks-stat-label">agent 可见工具</div>
              <div className="ks-stat-value">{counts.total ?? 0}</div>
            </div>
            <div className="ks-stat">
              <div className="ks-stat-label">MCP 桥</div>
              <div className="ks-stat-value">{counts.bridged ?? 0}</div>
            </div>
            <div className="ks-stat">
              <div className="ks-stat-label">原生兜底</div>
              <div className="ks-stat-value">{counts.nativeFallback ?? 0}</div>
            </div>
            <div className="ks-stat">
              <div className="ks-stat-label">别家插件</div>
              <div className="ks-stat-value">{counts.other ?? 0}</div>
            </div>
            <div className="ks-stat" data-tone={(counts.failedServers ?? 0) > 0 ? 'fail' : undefined}>
              <div className="ks-stat-label">失效 server</div>
              <div className="ks-stat-value">{counts.failedServers ?? 0}</div>
            </div>
            <div className="ks-stat">
              <div className="ks-stat-label">写级 L0 / L1 / L2 / L3</div>
              <div className="ks-stat-value">
                {`${levels.L0 ?? 0}/${levels.L1 ?? 0}/${levels.L2 ?? 0}/${levels.L3 ?? 0}`}
              </div>
            </div>
            <div className="ks-stat">
              <div className="ks-stat-label">未标记（按 L2 保守）</div>
              <div className="ks-stat-value">{levels.unknown ?? 0}</div>
            </div>
          </div>
          {face?.dualFace ? (
            <div className="ks-alert">
              双面并存：桥工具与原生兜底工具同时可见。这不合法 —— 桥在时兜底必须下线（§3.7.3）。
            </div>
          ) : null}
          {face?.toolsError ? <div className="ks-alert">工具清单读取失败：{face.toolsError}</div> : null}
        </div>
      </section>

      {/* ④ 工具能力页 B / C / D */}
      <section className="ks-card">
        <div className="ks-card-head">
          <div>
            <div className="ks-card-title">工具能力页 · 清单 / server / 热插拔</div>
            <div className="ks-card-sub">B 分组清单 · C 每台 MCP server · D 动作（只允许人操作）</div>
          </div>
          <div className="ks-spacer" />
          <button className="ks-btn" type="button" disabled={loading} onClick={() => { void load(false) }}>
            刷新
          </button>
        </div>
        <div className="ks-card-body">
          {/* B 分组清单 */}
          {groups.map((group) => {
            const open = expanded[group.id] ?? group.id !== 'other-plugins'
            return (
              <details
                className="ks-group"
                key={group.id}
                open={open}
                onToggle={(event) => {
                  const next = (event.currentTarget as HTMLDetailsElement).open
                  setExpanded((prev) => ({ ...prev, [group.id]: next }))
                }}
              >
                <summary>
                  {group.label}
                  <Badge>{group.tools.length}</Badge>
                </summary>
                {group.tools.length === 0 ? (
                  <div className="ks-empty">（无）</div>
                ) : group.tools.map((tool) => (
                  <div className="ks-tool" key={tool.name} title={paramTitle(tool.params)}>
                    <Badge tone={levelTone(tool.level)}>{tool.levelLabel}</Badge>
                    <span className="ks-tool-name" title={tool.name}>{tool.name}</span>
                    <span className="ks-tool-desc">{clip(tool.description, 96) || '（无描述）'}</span>
                  </div>
                ))}
              </details>
            )
          })}

          {/* C 每台 server */}
          <div className="ks-scroll" style={{ marginTop: 12, maxHeight: 220 }}>
            <table className="ks-table">
              <thead>
                <tr>
                  <th>server</th>
                  <th>transport</th>
                  <th>启动命令</th>
                  <th>env 键</th>
                  <th>toolLoading</th>
                  <th>状态</th>
                  <th>工具数</th>
                </tr>
              </thead>
              <tbody>
                {serverRows.map((server) => {
                  const isKharon = server.name === 'kharon'
                  const entry = isKharon ? face?.entry : null
                  const command = entry
                    ? `${entry.command || ''} ${(entry.args || []).join(' ')}`.trim()
                    : '—'
                  return (
                    <tr key={server.name}>
                      <td className="ks-mono">{server.name}{server.configured ? ' · profile' : ''}</td>
                      <td className="ks-dim">{entry?.transport || server.transport || '—'}</td>
                      <td className="ks-mono" title={command}>{clip(command, 72)}</td>
                      <td className="ks-dim">{entry?.envKeys?.join(', ') || '—'}</td>
                      <td className="ks-dim">{entry?.toolLoading || '—'}</td>
                      <td>
                        <Badge tone={server.state.startsWith('failed') ? 'fail' : server.state === 'connected' ? 'ok' : 'warn'}>
                          {server.state}
                        </Badge>
                        {server.lastError ? <div className="ks-dim">{clip(server.lastError, 80)}</div> : null}
                      </td>
                      <td>{server.toolCount ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {face?.serversError ? <div className="ks-alert">server 列表读取失败：{face.serversError}</div> : null}

          {/* D 动作 */}
          <div className="ks-actions" style={{ marginTop: 14 }}>
            <button
              className="ks-btn"
              type="button"
              data-variant={face?.bridgeOnline ? 'danger' : 'primary'}
              disabled={Boolean(busy)}
              onClick={() => { void runFace(face?.bridgeOnline ? 'bridge-off' : 'bridge-on') }}
            >
              {face?.bridgeOnline ? '关桥（撤 12 工具）' : '接桥（挂 12 工具）'}
            </button>
            <button
              className="ks-btn"
              type="button"
              disabled={Boolean(busy) || !face?.bridgeOnline}
              onClick={() => { void runFace('restart') }}
            >
              重启 server
            </button>
            <button
              className="ks-btn"
              type="button"
              disabled={Boolean(busy) || !face?.bridgeOnline}
              onClick={() => { void probe() }}
            >
              探测能力
            </button>
            <button
              className="ks-btn"
              type="button"
              data-variant="danger"
              disabled={Boolean(busy)}
              onClick={() => { void runFace('reset') }}
            >
              恢复默认
            </button>
          </div>

          <div className="ks-checks">
            {bridged.length === 0 ? (
              <span className="ks-dim">桥当前没有工具可收紧（先接桥）</span>
            ) : bridged.map((tool) => (
              <label className="ks-check" key={tool.name} title={tool.name}>
                <input
                  type="checkbox"
                  checked={deny.includes(tool.name)}
                  onChange={() => toggleDeny(tool.name)}
                />
                {tool.raw}
              </label>
            ))}
          </div>
          <div className="ks-actions" style={{ marginTop: 8 }}>
            <button
              className="ks-btn"
              type="button"
              disabled={Boolean(busy) || deny.length === 0}
              onClick={() => { void runFace('restrict', { deny }) }}
            >
              {`应用收紧（${deny.length}）`}
            </button>
            <span className="ks-dim">
              软开关 = `agent.ctx.tools.restrict({ deny })`：只改 agent 可见性，工具仍注册着；放开用「恢复默认」。
            </span>
          </div>

          {/* 审计尾 */}
          <div className="ks-audit">
            {(face?.audit || []).length === 0 ? (
              <div className="ks-audit-line">暂无动作记录（每次切换都会追加一行，不记参数）</div>
            ) : (face?.audit || []).slice(-8).reverse().map((line, index) => (
              <div className="ks-audit-line" key={`${index}-${String(line.at || '')}`}>
                {formatAudit(line)}
              </div>
            ))}
          </div>

          {notice ? <div className="ks-notice" data-tone={notice.tone}>{notice.text}</div> : null}
        </div>
      </section>
    </div>
  )
}

export default KharonSettings
