/**
 * kharon 内核 HTTP 客户端（只打宿主前缀 `/kharon/api/*`）。
 *
 * 三条纪律（与 host 半的 `src/routes.mjs` 对应）：
 *  ① **不直连 `127.0.0.1:8334`**：CSP/CORS 会拦，认证与来源检查本来就归宿主；
 *  ② **所有请求都带 `sessionId`**（`runtime.ts` 的 `withSession`）—— host 半据此
 *     选内核实例，缺了它多会话时会打到别处；
 *  ③ **读走 GET、写走 POST/DELETE**：动词本身就是「有没有副作用」的声明，
 *     面板不能把烧录写成 GET（浏览器/代理会预取）。
 */

import { withSession } from './runtime'
import type {
  ActiveRunInfo,
  Capabilities,
  ChipJobSnapshot,
  ChipResolveResponse,
  DebugBreakpointsResponse,
  DebugRegistersResponse,
  DebugSessionResponse,
  DebugStackResponse,
  DevicetreeResponse,
  ElabEvent,
  FootprintResponse,
  KconfigResponse,
  MatrixResponse,
  ModbusMap,
  ModbusRunResult,
  ModbusStateResponse,
  PlanPreview,
  ProjectsResponse,
  RunStarted,
  SerialPollResponse,
  SerialWriteResult,
  WorkspaceTreeResponse,
} from './types'

const API = '/kharon/api/'

/** 默认超时：`/api/run` 之外都应是毫秒级，卡住就是内核不在。 */
const TIMEOUT_MS = 20_000

export class ApiError extends Error {
  code: string
  status: number
  hint?: string

  constructor(code: string, message: string, status: number, hint?: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.hint = hint
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

async function request<T>(
  path: string,
  init?: { method?: string, body?: unknown, timeoutMs?: number, signal?: AbortSignal },
): Promise<T> {
  const method = init?.method ?? 'GET'
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? TIMEOUT_MS)
  const abort = () => ctrl.abort()
  init?.signal?.addEventListener('abort', abort)
  try {
    const res = await fetch(withSession(`${API}${path}`), {
      method,
      headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: ctrl.signal,
    })
    const text = await res.text()
    let body: unknown = null
    if (text !== '') {
      try {
        body = JSON.parse(text)
      }
      catch {
        body = null
      }
    }
    if (!res.ok) {
      const b = (body ?? {}) as Record<string, unknown>
      const nested = b.error !== null && typeof b.error === 'object' ? b.error as Record<string, unknown> : null
      throw new ApiError(
        str(nested?.code) || str(b.code) || `http-${res.status}`,
        str(nested?.message) || str(b.message) || `HTTP ${res.status}`,
        res.status,
        str(nested?.hint) || str(b.hint),
      )
    }
    return body as T
  }
  finally {
    clearTimeout(timer)
    init?.signal?.removeEventListener('abort', abort)
  }
}

function post<T>(path: string, body: unknown, timeoutMs?: number): Promise<T> {
  return request<T>(path, { method: 'POST', body, timeoutMs })
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    p.set(k, String(v))
  }
  const s = p.toString()
  return s === '' ? '' : `?${s}`
}

export const api = {
  capabilities: () => request<Capabilities>('capabilities'),
  projects: () => request<ProjectsResponse>('projects'),
  runsActive: () => request<{ active: ActiveRunInfo[] }>('runs/active'),
  runEvents: (run: string, from = 0) =>
    request<{ events: ElabEvent[] }>(`run-events${qs({ run, from })}`),

  plan: (opts: { project: string, steps?: string[], clean?: boolean, jobs?: number, target?: string }) =>
    request<PlanPreview>(`plan${qs({
      project: opts.project,
      steps: opts.steps?.length ? opts.steps.join(',') : undefined,
      clean: opts.clean ? '1' : undefined,
      jobs: opts.jobs,
      target: opts.target,
    })}`),

  startRun: (opts: { project: string, steps?: string[], clean?: boolean, jobs?: number, target?: string }) =>
    post<RunStarted>('run', opts, 60_000),
  cancelRun: (run: string, reason = '面板取消') =>
    post<{ ok: boolean, run: string, rc: number | null }>('cancel', { run, reason }),

  // ── 串口 ────────────────────────────────────────────────────────
  serialMonitor: (after: number) => request<SerialPollResponse['line']>(`serial/monitor${qs({ after })}`),
  serialPoll: (cursors: { line: number, byte?: number, issue?: number, dec?: number, dir?: string }) =>
    request<SerialPollResponse>(`serial/monitor/poll${qs({
      line: cursors.line,
      byte: cursors.byte ?? 0,
      issue: cursors.issue ?? 0,
      dec: cursors.dec ?? 0,
      dir: cursors.dir ?? 'all',
    })}`),
  serialAction: (
    action: 'open' | 'close' | 'clear' | 'pause' | 'resume',
    opts?: { project?: string, port?: string, baud?: number, line?: string },
  ) =>
    post<Record<string, unknown>>('serial/monitor', { action, ...opts }),
  serialWrite: (opts: { project: string, data: string, port?: string, baud?: number, format?: string, eol?: string }) =>
    post<SerialWriteResult>('serial', opts, 30_000),
  serialConsole: (limit = 50) =>
    request<{ records?: Array<{ t: string, text: string, ok: boolean }>, total?: number }>(`serial/console${qs({ limit })}`),

  // ── 调试 ────────────────────────────────────────────────────────
  debugSession: (debugSession?: string) =>
    request<DebugSessionResponse>(`debug/session${qs({ debug_session: debugSession })}`),
  debugOpen: (project: string, allowWrite = false) =>
    post<DebugSessionResponse>('debug/session', { project, actor: 'human', allow_write: allowWrite }, 60_000),
  debugClose: (debugSession?: string) =>
    request<{ ok: boolean }>(`debug/session${qs({ debug_session: debugSession })}`, { method: 'DELETE' }),
  debugControl: (opts: { action: string, addr?: string, file?: string, line?: number, confirm?: boolean, debugSession?: string }) =>
    post<Record<string, unknown>>('debug/control', {
      action: opts.action,
      ...(opts.addr === undefined ? {} : { addr: opts.addr }),
      ...(opts.file === undefined ? {} : { file: opts.file }),
      ...(opts.line === undefined ? {} : { line: opts.line }),
      ...(opts.confirm === undefined ? {} : { confirm: opts.confirm }),
      debug_session: opts.debugSession ?? '',
    }, 45_000),
  debugRegisters: (debugSession?: string, group = 'core') =>
    request<DebugRegistersResponse>(`debug/registers${qs({ group, debug_session: debugSession })}`),
  debugStack: (debugSession?: string) =>
    request<DebugStackResponse>(`debug/stack${qs({ debug_session: debugSession })}`),
  debugBreakpoints: (debugSession?: string) =>
    request<DebugBreakpointsResponse>(`debug/breakpoints${qs({ debug_session: debugSession })}`),
  debugBreakpointOp: (
    op: 'add' | 'toggle' | 'remove',
    opts: { id?: string, kind?: string, location?: string, enabled?: boolean, debugSession?: string },
  ) =>
    post<DebugBreakpointsResponse>('debug/breakpoints', {
      op,
      id: opts.id,
      kind: opts.kind ?? 'func',
      location: opts.location,
      enabled: opts.enabled,
      debug_session: opts.debugSession ?? '',
    }),

  // ── Modbus ──────────────────────────────────────────────────────
  modbusState: (project: string, after = 0) =>
    request<ModbusStateResponse>(`modbus/state${qs({ project, after })}`),
  modbusOpen: (body: { project: string, port?: string, baud?: number, unit_id?: number, timeout_ms?: number, retries?: number }) =>
    post<{ ok: boolean, map?: ModbusMap }>('modbus/open', body, 30_000),
  modbusClose: () => post<{ ok: boolean }>('modbus/close', {}),
  modbusStart: () => post<{ ok: boolean, started?: number }>('modbus/start', {}),
  modbusStop: () => post<{ ok: boolean }>('modbus/stop', {}),
  modbusRead: (body: { fc: number, address: number, count: number, unit_id?: number }) =>
    post<ModbusRunResult>('modbus/read', body, 30_000),
  modbusWrite: (body: { fc: number, address: number, value?: number, values?: number[], unit_id?: number }) =>
    post<ModbusRunResult>('modbus/write', { ...body, confirm: true }, 30_000),

  // ── 工作区视图（通用 ICD：`workspaces/{id}/views/{view}`）─────────
  workspaceTree: (refresh = false) =>
    request<WorkspaceTreeResponse>(`workspace/tree${refresh ? '?refresh=1' : ''}`, { timeoutMs: 40_000 }),
  /** 按需拉取一个 west 模块（import 项目自动改走钉定 commit 取；可能几十秒）。 */
  pullModule: (name: string) =>
    post<WorkspacePullResult>('workspace/modules/pull', { name }, 600_000),
  /** 装缺失的 Zephyr SDK 工具链：202 + 用 pkgJob 轮询。 */
  installToolchain: (opts: { toolchain?: string, dir?: string }) =>
    post<{ id: string, state: string, stage: string }>('workspace/tools/install', {
      toolchain: opts.toolchain,
      dir: opts.dir,
      confirm: true,
    }, 30_000),
  pkgJob: (job: string) =>
    request<PkgJobSnapshot>(`pkg/job${qs({ job })}`),
  kconfig: (project: string) =>
    request<KconfigResponse>(`workspaces/current/views/kconfig${qs({ project })}`, { timeoutMs: 40_000 }),
  devicetree: (project: string) =>
    request<DevicetreeResponse>(`workspaces/current/views/devicetree${qs({ project })}`, { timeoutMs: 40_000 }),
  footprint: (project: string, depth = 3) =>
    request<FootprintResponse>(`workspaces/current/views/footprint${qs({ project, depth })}`, { timeoutMs: 40_000 }),
  matrix: (group = '') => request<MatrixResponse>(`matrix${qs({ group })}`),

  // ── 芯片接入（料号 → 最小工程）────────────────────────────────────
  /** 只读：料号 → board 候选（要扫 board.yml，给足 60s）。 */
  chipResolve: (model: string, limit = 8) =>
    request<ChipResolveResponse>(`chip/resolve${qs({ model, limit })}`, { timeoutMs: 60_000 }),
  /** 202 + job：建工程 + 拉环境 + 构建 + 断言（长任务，只负责拿到 job id）。 */
  chipOnboard: (opts: { model: string, name?: string, board?: string, installTools?: boolean, build?: boolean, force?: boolean }) =>
    post<{ id: string, state: string, stage: string }>('chip/onboard', {
      model: opts.model,
      name: opts.name,
      board: opts.board,
      install_tools: opts.installTools ?? true,
      build: opts.build ?? true,
      force: opts.force === true ? true : undefined,
    }, 30_000),
  chipJob: (job: string) =>
    request<ChipJobSnapshot>(`chip/job${qs({ job })}`),
}

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.hint ? `${error.message}（${error.hint}）` : error.message
  if (error instanceof Error) {
    if (error.name === 'AbortError') return '请求超时（内核可能不在或正忙）'
    return error.message
  }
  return String(error)
}
