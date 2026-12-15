/**
 * 面板用到的 kharon 内核契约子集（只写**渲染真正读**的字段）。
 *
 * 事实源是 `kharon-ide/packages/cockpit-ui-core/src/icd.ts`，本文件是自包含镜像：
 * client 半不允许 import kharon-ide 的任何模块（那是「把 web 端搬进侧栏」的老路，
 * 会让侧栏重新背上独立网页的假设）。字段缺失一律按可选处理 —— 内核向前兼容时
 * 旧面板不能白屏（ICD §7）。
 */

// ── 通用 ──────────────────────────────────────────────────────────

export interface Fact { label: string, value: string }

export type StepState =
  | 'pending'
  | 'running'
  | 'ok'
  | 'failed'
  | 'inconclusive'
  | 'skipped'
  | 'cancelled'

export interface MemoryRegion {
  used: number
  region: number
  pct: number
}

export interface StepResult {
  step: string
  ok: boolean
  detail: string
  duration_s: number
  memory?: Record<string, MemoryRegion>
  memory_source?: string
  verdict?: 'ok' | 'failed' | 'inconclusive'
  evidence?: string[]
}

export interface ElabEvent {
  ts: number
  run: string
  topic: string
  seq: number
  actor: string
  step?: string
  project?: string
  [k: string]: unknown
}

// ── /api/capabilities ─────────────────────────────────────────────

export interface Capabilities {
  cockpit?: { version?: string, schema_version?: number, dist_ready?: boolean }
  python?: { version?: string, executable?: string }
  root?: string
  steps?: { all: string[], default: string[], onhw: string[] }
  meta?: {
    steps?: Record<string, { label?: string, channel?: string }>
    plans?: Array<{ id: string, title: string, steps: string[], requires_hardware?: boolean }>
  }
  serial?: {
    available?: boolean
    backend?: string
    layer?: string
    hint?: string | null
    write_available?: boolean
    host_baud?: number
    ports?: Array<{ name: string, description?: string, hwid?: string }>
    monitor?: SerialMonitorSnapshot
  }
  active_runs?: ActiveRunInfo[]
}

// ── /api/projects ─────────────────────────────────────────────────

export interface ChipInfo {
  id: string
  vendor?: string
  family?: string
  part?: string
  core_name?: string
  target?: string
  memory?: Record<string, { origin: number, length: number }>
  measured?: Record<string, MemoryRegion>
}

export interface ProjectCard {
  name: string
  target?: string
  chip: string
  root?: string
  work_dir?: string
  build_type?: string
  step_labels?: Record<string, string>
  serial?: { baud?: number, port?: string, line?: string }
  monitor?: { close_on?: number, fail_on?: number }
  derived?: { built: boolean, work_dir_exists: boolean }
  steps?: Record<string, { ok: boolean, reason: string, warn?: string, judge?: boolean }>
  chip_info?: ChipInfo
  artifacts?: Record<string, string>
}

export interface ProjectsResponse {
  projects: ProjectCard[]
  steps: { all: string[], default: string[], onhw: string[] }
}

// ── /api/plan ─────────────────────────────────────────────────────

export interface PlanStepPreview {
  step: string
  spawns: boolean
  commands: string[][]
  effects: string[]
  blocked: boolean
  note: string
  work_dir?: string
  serial?: { port: string, baud: number }
}

export interface PlanPreview {
  project: string
  steps: string[]
  clean: boolean
  jobs: number | null
  plan: PlanStepPreview[]
  warnings: string[]
}

// ── /api/runs · /api/runs/active ──────────────────────────────────

export interface ActiveRunInfo {
  run: string
  project: string
  steps: string[]
  actor: string
  pid: number
  started_at: number
  alive: boolean
  last_seq: number
  meta_source?: 'event-log' | 'provisional'
}

export interface RunMeta {
  run: string
  project: string
  steps: string[]
  started_at: number
  status: 'running' | 'ok' | 'failed' | 'inconclusive' | 'cancelled'
  last_seq: number
}

export interface RunsResponse {
  runs: RunMeta[]
  active: ActiveRunInfo[]
}

/** `/api/run` 的返回。 */
export interface RunStarted {
  run: string
  project: string
  steps: string[]
  pid: number
}

// ── run 域快照（事件归约的产物）──────────────────────────────────

export interface StepView {
  id: string
  index: number
  state: StepState
  detail: string
  duration_s: number
  result?: StepResult
}

export interface RunSnapshot {
  run: string | null
  project: string
  steps: StepView[]
  actor: string | null
  status: 'idle' | 'running' | 'ok' | 'failed' | 'inconclusive' | 'cancelled'
  startedAt: number | null
  endedAt: number | null
  lastSeq: number
  currentStep: string | null
  overrun: number
  overrunScope: string
  lastBuild: StepResult | null
}

// ── /api/serial ───────────────────────────────────────────────────

export interface SerialPort { name: string, description?: string, hwid?: string }

export interface SerialMonitorLine {
  seq: number
  text: string
  t: string
}

export interface SerialMonitorSnapshot {
  active: boolean
  state?: 'live' | 'reconnecting' | 'suspended' | 'closed'
  project?: string
  port?: string
  baud?: number
  backend?: string
  paused?: boolean
  epoch?: number
  seq?: number
  error?: string | null
  last_error?: string | null
  opened_by?: string
  allow_agent_write?: boolean
}

export interface SerialMonitorTail extends SerialMonitorSnapshot {
  lines: SerialMonitorLine[]
  gap: number
}

export interface SerialPollResponse {
  line: SerialMonitorTail
  bytes?: { chunks?: unknown[] }
  decoded?: { frames?: unknown[], decode?: { decoder?: string, total_frames?: number } }
}

export interface SerialWriteResult {
  ok: boolean
  port: string
  baud: number
  written: number
  payload_bytes: number
  echoed: string[]
  error: string | null
  via?: 'monitor'
}

// ── /api/debug ────────────────────────────────────────────────────

export type DebugState = 'starting' | 'running' | 'stopped' | 'error' | 'closed'

export interface DebugToken {
  name: string
  value: string
}

export interface DebugSessionSnapshot {
  id: string
  project: string
  chip: string
  elf: string
  state: DebugState
  actor: string
  owner: string
  lease_remaining_s?: number
  port?: number
  gdb?: string
  stop: null | { reason: string, thread?: number, func?: string, file?: string, line?: number | null, addr?: string }
  threads?: Array<{ id: number, name: string, current?: boolean }>
  svd?: { available: boolean, file: string }
  features?: string[]
  error: null | { code: string, message: string, hint?: string }
}

export interface DebugSessionResponse {
  session: DebugSessionSnapshot | null
  sessions?: DebugSessionSnapshot[]
  allow_write?: boolean
}

export interface DebugReg {
  name: string
  hex: string
  natural: string
  editable?: boolean
  width?: number
  pc?: boolean
}

export interface DebugRegGroup {
  name: string
  label: string
  regs: DebugReg[]
}

export interface DebugRegistersResponse {
  ok: boolean
  groups: DebugRegGroup[]
}

export interface DebugStackFrame {
  level: number
  addr: string
  func: string
  file: string
  line: number | null
  pc?: boolean
}

export interface DebugStackResponse {
  ok: boolean
  frames: DebugStackFrame[]
}

export interface DebugBreakpoint {
  id: string
  kind: string
  location: string
  condition?: string
  enabled: boolean
  hardware?: boolean
  hits?: number
}

export interface DebugBreakpointsResponse {
  ok: boolean
  rev?: number
  breakpoints: DebugBreakpoint[]
}

// ── /api/modbus ───────────────────────────────────────────────────

export interface ModbusPointDef {
  name: string
  fc: number
  address: number
  count?: number
  type?: string
  scale?: number
  bias?: number
  unit?: string
  writable?: boolean
  note?: string
}

export interface ModbusPointLive {
  name: string
  def: ModbusPointDef
  raw: number | number[] | null
  value: number | string | null
  unit: string
  ts: number
  error: string
}

export interface ModbusStats {
  tx: number
  rx: number
  ok: number
  timeout: number
  crc: number
  exception: number
  last_error: string | null
}

export interface ModbusEngineState {
  active: boolean
  polling?: boolean
  unit_id?: number
  timeout_ms?: number
  retries?: number
  session?: { project: string, port: string, baud: number, epoch: number }
  stats?: ModbusStats
  points?: ModbusPointLive[]
  last_error?: string
  uptime_s?: number
}

export interface ModbusTxn {
  seq: number
  ts: number
  point: string
  fc: number
  address: number
  count: number
  tx_hex: string
  rx_hex: string
  ok: boolean
  attempts: number
  elapsed_ms: number
  error: null | { kind: string, detail: string }
}

export interface ModbusMap {
  rev?: number
  unit_id?: number
  points: ModbusPointDef[]
  groups?: Array<{ name: string, interval_ms: number, enabled?: boolean }>
}

export interface ModbusStateResponse {
  ok: boolean
  engine: ModbusEngineState
  transactions: ModbusTxn[]
  map?: ModbusMap
}

export interface ModbusRunResult {
  ok: boolean
  values?: unknown[]
  error?: { kind: string, detail: string } | string | null
  elapsed_ms?: number
}

// ── /api/workspace · /api/workspaces/{id}/views/{view} ───────────

export interface WorkspaceTreeNode {
  id: string
  label: string
  kind: string
  subtitle?: string
  badge?: string
  status?: string
  facts?: Fact[]
  children?: WorkspaceTreeNode[]
  project?: { name: string, target?: string }
  /** 可执行动作：目前只有 `pull`（按需拉取模块名，或缺失 HAL 的列表）。 */
  actions?: { pull?: string | string[] }
}

export interface WorkspaceTreeResponse {
  root?: { label: string, path: string, ide_root?: string, version?: string, revision?: string }
  stats?: Record<string, number>
  environment?: Record<string, string>
  tree?: WorkspaceTreeNode[]
}

export interface KconfigResponse {
  ok: boolean
  path: string
  count: number
  enabled: number
  groups: Array<{
    name: string
    short?: string
    items: Array<{ name: string, value: string, enabled: boolean, kind: string }>
  }>
}

export interface DevicetreeResponse {
  ok: boolean
  path: string
  count: number
  nodes: Array<{
    path: string
    name: string
    parent: string
    source: string
    props: Array<{ name: string, value: string, source: string }>
  }>
}

export interface FpNode {
  name: string
  size: number
  cut?: number
  children?: FpNode[]
}

export interface FootprintResponse {
  ok: boolean
  targets: Record<string, { ok: boolean, path: string, total?: number, truncated?: boolean, root?: FpNode }>
}

export interface MatrixResponse {
  groups: Array<{
    group: string
    projects: Array<{
      name: string
      chip: string
      target: string
      built: boolean
      memory: Record<string, MemoryRegion>
      memory_source: string
      verdict: 'ok' | 'failed' | 'running' | 'unknown'
      run: string
      elapsed_s: number
    }>
  }>
  group: string
}

// ── /api/chip/*（芯片接入：解析 / 一键接入 / 任务进度）─────────────

export interface ChipCandidate {
  board: string
  target: string
  soc: string
  vendor: string
  arch: string
  flash_kb: number
  ram_kb: number
  runner: string
  adapted: boolean
  score: number
  reasons: string[]
}

export interface ChipResolveResponse {
  model: string
  normalized: string
  vendor: string
  soc: string
  soc_candidates: string[]
  boards: ChipCandidate[]
  board_count: number
  best: ChipCandidate | null
  known: boolean
  notes: string[]
  suggestion?: string
}

export interface ChipCheck {
  name: string
  ok: boolean
  detail: string
}

/** 按需拉取一个模块的结果（`POST /api/workspace/modules/pull`）。 */
export interface WorkspacePullResult {
  ok: boolean
  already?: boolean
  name: string
  rc: number
  present: boolean
  path: string
  output: string
  error: string
  duration_s: number
  /** `west` = 清单级项目；`pinned` = import 项目按钉定 commit 取；`cache` = 已在本地。 */
  via?: string
}

/** pkg/tools 任务快照（202 + 轮询用的通用形状）。 */
export interface PkgJobSnapshot {
  id: string
  action: string
  name: string
  state: 'queued' | 'running' | 'ok' | 'failed'
  stage: string
  log: string[]
  started_at: string
  finished_at: string | null
  error: string | null
  result?: Record<string, unknown> | null
}

export interface ChipJobSnapshot {
  id: string
  action: string
  name: string
  state: 'queued' | 'running' | 'ok' | 'failed'
  stage: string
  log: string[]
  started_at: string
  finished_at: string | null
  error: string | null
  result: {
    ok?: boolean
    project?: string
    board?: string
    product?: string
    scaffold?: { dir: string }
    verify?: {
      ok: boolean
      checks: ChipCheck[]
      elf: string
      build: { status?: string, elapsed_s?: number }
      doctor: { ok: boolean, errors: string[] }
    }
    next?: { run_command?: string }
  } | null
}

