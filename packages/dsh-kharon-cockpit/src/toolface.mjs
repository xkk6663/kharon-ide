/**
 * 工具能力页的数据通道与热插拔（§3.8）。
 *
 * 这是**插件本地路由** `/kharon/api/toolface`，不是内核端点：
 *   - GET  → 只读快照（agent 可见工具全集 + MCP server 运行态 + 写级解析 + 审计尾）；
 *   - POST → 动作（bridge-on / bridge-off / restart / probe / restrict / reset）。
 *
 * 三条铁律（§3.8.4）：
 *   ① **agent 侧没有入口**：本插件不注册任何 `toolface` 工具，agent 无工具可调它；
 *      路由只认 human（内部头 `x-kharon-actor: agent` 一律 403）。
 *   ② **幂等 + 单飞**：同一动作在飞时复用 Promise；`register` 视「已在」为成功。
 *   ③ **审计落盘**：每个动作一行 `{at, actor, action, target, result}`，
 *      不记参数、不记返回值；文件只留最近 200 行。
 *
 * ★ 写级的唯一事实源是工具描述结尾的标记（policy.mjs 的 `parseLevel`）：
 *   `tools.getAll()` 里没有 L 级，MCP `annotations` 平台也不透传。解析不到 →
 *   徽标显示 `L2?`（保守），与闸的 `decideLevel` 行为一致。
 */

import fs from 'node:fs'
import { FALLBACK_TOOLS, isKharonTool, parseLevel, rawToolName } from './policy.mjs'
import { SERVER_NAME } from './bridge.mjs'
import { readBody } from './routes.mjs'

export const TOOLFACE_PATH = '/kharon/api/toolface'

export const TOOLFACE_ACTIONS = new Set([
  'bridge-on',
  'bridge-off',
  'restart',
  'probe',
  'restrict',
  'reset',
])

const GROUP_ORDER = ['mcp-kharon', 'native-fallback', 'other-plugins']
const GROUP_LABEL = {
  'mcp-kharon': 'MCP 桥 · kharon',
  'native-fallback': '原生兜底（桥不可用时）',
  'other-plugins': '其它插件',
}

function messageOf(err) {
  return String((err && err.message) || err)
}

function firstLine(value) {
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
  const line = text.split('\n')[0].trim()
  return line.length > 240 ? `${line.slice(0, 239)}…` : line
}

/** 拒绝时只从头部取动作名，**不读 body**（免得为了一次拒绝把请求流消费掉）。 */
function describeRequestedAction(req) {
  const header = req.headers['x-kharon-action']
  return typeof header === 'string' && header ? header.slice(0, 40) : 'unknown'
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(text)
}

/**
 * 参数摘要（只给字段名 / 类型 / 是否必填，不铺整段 JSON Schema）。
 *
 * @param {unknown} schema
 * @returns {Array<{name: string, type: string, required: boolean}>}
 */
export function parseParams(schema) {
  const s = schema && typeof schema === 'object' ? schema : null
  const props = s && s.properties && typeof s.properties === 'object' ? s.properties : null
  if (!props) return []
  const required = new Set(Array.isArray(s.required) ? s.required.map(String) : [])
  return Object.entries(props)
    .slice(0, 16)
    .map(([name, value]) => {
      const v = value && typeof value === 'object' ? value : {}
      const type = typeof v.type === 'string'
        ? v.type
        : Array.isArray(v.enum) ? 'enum' : 'any'
      return { name, type, required: required.has(name) }
    })
}

/** 分组：桥工具 / 原生兜底 / 别家插件。 */
export function groupOf(name) {
  if (typeof name !== 'string' || name === '') return 'other-plugins'
  if (name.startsWith('mcp__kharon__')) return 'mcp-kharon'
  if (FALLBACK_TOOLS.has(name)) return 'native-fallback'
  return 'other-plugins'
}

/**
 * 单个工具的展示行。
 *
 * @param {object} def `ToolDefinition`
 * @returns {object}
 */
export function describeTool(def) {
  const name = String(def && def.name ? def.name : '')
  const group = groupOf(name)
  const description = typeof def?.description === 'string' ? def.description : ''
  const parsed = group === 'other-plugins' ? null : parseLevel(description)
  return {
    name,
    raw: group === 'other-plugins' ? name : rawToolName(name),
    group,
    description: description.length > 240 ? `${description.slice(0, 239)}…` : description,
    // 解析不到标记 → 保守 L2（徽标带问号），与 decideLevel 的行为一致。
    level: group === 'other-plugins' ? null : parsed ?? 'L2',
    levelLabel: group === 'other-plugins' ? 'L?' : parsed ?? 'L2?',
    marked: parsed !== null,
    params: parseParams(def?.parameters),
  }
}

/** 读审计尾（坏行原样保留，不因为一行脏数据整页失败）。 */
export function readAuditTail(auditPath, limit = 10) {
  if (!auditPath) return []
  let text = ''
  try {
    text = fs.readFileSync(auditPath, 'utf8')
  }
  catch {
    return []
  }
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  return lines.slice(-limit).map((line) => {
    try {
      return JSON.parse(line)
    }
    catch {
      return { raw: line }
    }
  })
}

/**
 * @param {object} deps
 * @param {object} deps.ctx            宿主上下文（读 `tools` / `agents` / `mcpManager`）
 * @param {{bridge?: object|null, fallback?: boolean}} deps.state 共享状态
 * @param {(line: object) => void} deps.audit 落盘一行
 * @param {object} deps.bridgeControl  `{ online(), enable(), disable(), entry() }`
 * @param {string|null} deps.auditPath 审计文件（null = 只进 logger）
 * @param {{ideRoot?: string|null, port?: number}} [deps.host] 部署级信息
 * @param {{warn?: Function, info?: Function}} [deps.logger]
 */
export function createToolface(deps) {
  const { ctx, state, audit, bridgeControl, auditPath, host = {}, logger } = deps

  let deny = []
  const agentDisposers = new Map()
  const inflight = new Map()
  let disposed = false

  function agentsService() {
    try {
      return ctx.get('agents') || null
    }
    catch {
      return null
    }
  }

  function mcpService() {
    try {
      return ctx.get('mcpManager') || null
    }
    catch {
      return null
    }
  }

  function applyToAgent(agent) {
    if (!agent || !agent.ctx || !agent.ctx.tools) return
    const previous = agentDisposers.get(agent)
    if (previous) {
      try {
        previous()
      }
      catch {
        /* 卸载阶段不抛 */
      }
      agentDisposers.delete(agent)
    }
    if (deny.length === 0) return
    try {
      // ★ restrict 只能在 agent.ctx 上调（插件 root ctx 会抛
      //   "requires a scoped context"）；deny 接受任意名字，allow 必须是 inherited。
      const off = agent.ctx.tools.restrict({ deny: [...deny] })
      agentDisposers.set(agent, off)
    }
    catch (err) {
      logger?.warn?.(`kharon toolface: 给 agent 挂 restrict 失败：${messageOf(err)}`)
    }
  }

  function clearAgent(agent) {
    const off = agentDisposers.get(agent)
    if (!off) return
    agentDisposers.delete(agent)
    try {
      off()
    }
    catch {
      /* 卸载阶段不抛 */
    }
  }

  // 新 agent 靠事件补挂；已有 agent 在动作里逐台覆盖（§3.8.4）。
  const offCreated = typeof ctx.on === 'function'
    ? ctx.on('agent/created', (payload) => {
      const agent = payload && payload.agent
      if (!agent || deny.length === 0) return
      try {
        applyToAgent(agent)
      }
      catch (err) {
        logger?.warn?.(`kharon toolface: agent/created 补挂失败：${messageOf(err)}`)
      }
    })
    : () => {}
  const offDisposed = typeof ctx.on === 'function'
    ? ctx.on('agent/disposed', (payload) => {
      const agent = payload && payload.agent
      if (agent) clearAgent(agent)
    })
    : () => {}

  /** 只读快照（GET）。 */
  function snapshot() {
    let tools = []
    let toolsError = null
    try {
      tools = [...ctx.tools.getAll()].map(describeTool)
    }
    catch (err) {
      toolsError = messageOf(err)
    }

    const mcp = mcpService()
    let servers = []
    let serversError = null
    if (mcp && typeof mcp.list === 'function') {
      try {
        servers = (mcp.list() || []).map((row) => {
          const st = row && row.status ? row.status : {}
          return {
            name: String(row?.name || ''),
            configured: row?.configured === true,
            state: String(st.state || 'unknown'),
            toolCount: Number.isFinite(st.toolCount) ? st.toolCount : null,
            lastError: firstLine(st.lastError),
            transport: typeof st.transport === 'string' ? st.transport : '',
          }
        })
      }
      catch (err) {
        serversError = messageOf(err)
      }
    }

    const bridged = tools.filter((t) => t.group === 'mcp-kharon')
    const nativeFallback = tools.filter((t) => t.group === 'native-fallback')
    const other = tools.filter((t) => t.group === 'other-plugins')
    const levels = { L0: 0, L1: 0, L2: 0, L3: 0, unknown: 0 }
    for (const t of [...bridged, ...nativeFallback]) {
      if (t.marked && levels[t.level] !== undefined) levels[t.level] += 1
      else levels.unknown += 1
    }

    const groups = GROUP_ORDER.map((id) => ({
      id,
      label: GROUP_LABEL[id],
      tools: id === 'mcp-kharon' ? bridged : id === 'native-fallback' ? nativeFallback : other,
    }))

    return {
      ok: true,
      at: new Date().toISOString(),
      host: {
        ideRoot: host.ideRoot ?? null,
        port: Number.isFinite(host.port) ? host.port : null,
      },
      bridge: state.bridge ? { ...state.bridge } : null,
      bridgeOnline: bridgeControl.online() === true,
      fallback: state.fallback === true,
      dualFace: bridged.length > 0 && nativeFallback.length > 0,
      counts: {
        total: tools.length,
        bridged: bridged.length,
        nativeFallback: nativeFallback.length,
        other: other.length,
        servers: servers.length,
        failedServers: servers.filter((s) => s.state.startsWith('failed')).length,
      },
      levels,
      groups,
      servers,
      serversError,
      toolsError,
      entry: bridgeControl.entry ? bridgeControl.entry() : null,
      restrict: { deny: [...deny] },
      audit: readAuditTail(auditPath, 10),
    }
  }

  function fail(status, code, message) {
    return Object.assign(new Error(message), { status, code })
  }

  async function doAction(action, payload) {
    if (disposed) throw fail(503, 'plugin-disposed', '插件已卸载')

    if (action === 'bridge-on') {
      const result = bridgeControl.enable()
      return { action, target: SERVER_NAME, result }
    }

    if (action === 'bridge-off') {
      const result = bridgeControl.disable()
      return { action, target: SERVER_NAME, result }
    }

    if (action === 'restart') {
      const mcp = mcpService()
      if (!mcp || typeof mcp.restart !== 'function') {
        throw fail(503, 'no-mcp-manager', '本 profile 未启用 MCP 管理器，无法重启')
      }
      await mcp.restart(SERVER_NAME)
      return { action, target: SERVER_NAME, result: { restarted: true } }
    }

    if (action === 'probe') {
      const mcp = mcpService()
      if (!mcp || typeof mcp.probe !== 'function') {
        throw fail(503, 'no-mcp-manager', '本 profile 未启用 MCP 管理器，无法探测')
      }
      // probe 只列能力，不注册、不碰 ctx.tools（§3.8.1）。
      const result = await mcp.probe(SERVER_NAME, { timeoutMs: 8000, maxToolNames: 50 })
      return { action, target: SERVER_NAME, result }
    }

    if (action === 'restrict') {
      // 先校验入参（纯输入错误不该被「服务不在场」盖掉），再看服务在不在。
      const raw = Array.isArray(payload?.deny) ? payload.deny : []
      const names = [...new Set(raw.map((n) => String(n).trim()).filter(Boolean))]
      if (names.length === 0) {
        throw fail(400, 'empty-filter', '空过滤器：要放开请用 reset')
      }
      const foreign = names.filter((n) => !isKharonTool(n))
      if (foreign.length > 0) {
        throw fail(400, 'foreign-tool', `只允许限制本插件贡献的工具：${foreign.join(', ')}`)
      }
      const agents = agentsService()
      if (!agents || typeof agents.list !== 'function') {
        throw fail(503, 'no-agents', '本 profile 没有 agents 服务，无法收紧工具面')
      }
      deny = names
      const live = agents.list()
      for (const agent of live) applyToAgent(agent)
      return { action, target: 'agents', result: { deny: [...deny], agents: live.length } }
    }

    if (action === 'reset') {
      deny = []
      for (const agent of [...agentDisposers.keys()]) clearAgent(agent)
      const bridge = bridgeControl.online() ? { changed: false } : bridgeControl.enable()
      return { action, target: 'all', result: { deny: [], bridge } }
    }

    throw fail(400, 'unknown-action', `未知动作：${action}`)
  }

  /**
   * 幂等单飞：同一动作在飞时复用同一个 Promise（连点不双开）。
   *
   * @param {string} action
   * @param {object} [payload]
   */
  function runAction(action, payload = {}) {
    if (!TOOLFACE_ACTIONS.has(action)) {
      return Promise.reject(fail(400, 'unknown-action', `未知动作：${action}`))
    }
    const existing = inflight.get(action)
    if (existing) return existing
    const task = doAction(action, payload)
      .then((outcome) => {
        audit({
          at: new Date().toISOString(),
          actor: 'human',
          action,
          target: outcome.target,
          result: 'ok',
        })
        return { ok: true, ...outcome }
      })
      .catch((err) => {
        audit({
          at: new Date().toISOString(),
          actor: 'human',
          action,
          target: typeof payload?.target === 'string' ? payload.target : SERVER_NAME,
          result: 'failed',
        })
        throw err
      })
      .finally(() => {
        inflight.delete(action)
      })
    inflight.set(action, task)
    return task
  }

  /**
   * agent 试图动监督面时的留痕（§3.8.4）：只记动作名与拒绝原因，不记参数。
   *
   * @param {string} action
   * @param {string} [reason]
   */
  function recordRejected(action, reason = 'human-only') {
    audit({
      at: new Date().toISOString(),
      actor: 'agent',
      action: action || '(unknown)',
      target: 'toolface',
      result: `rejected:${reason}`,
    })
  }

  return {
    snapshot,
    runAction,
    recordRejected,
    actions: TOOLFACE_ACTIONS,
    dispose() {
      disposed = true
      try {
        offCreated()
      }
      catch {
        /* 卸载阶段不抛 */
      }
      try {
        offDisposed()
      }
      catch {
        /* 卸载阶段不抛 */
      }
      for (const agent of [...agentDisposers.keys()]) clearAgent(agent)
      deny = []
      inflight.clear()
    },
  }
}

/**
 * 把 toolface 包成 `webServer` 的 exact 路由 handler。
 *
 * 不复用 `/kharon/api` 前缀 handler：那条是「白名单 + 字节透传」，而这里是本插件的
 * 本地逻辑（写级解析、动作、审计），并且**绝不能**进内核白名单（§3.8.4 铁律 1）。
 *
 * @param {{snapshot: Function, runAction: Function}} toolface
 */
export function createToolfaceHandler(toolface) {
  return async function handle(req, res) {
    const method = String(req.method || 'GET').toUpperCase()

    // 面板是唯一调用方；agent 若拿到内部头也一律拒，并留痕（只记 actor/action）。
    if (req.headers['x-kharon-actor'] === 'agent') {
      if (typeof toolface.recordRejected === 'function') {
        toolface.recordRejected(describeRequestedAction(req), 'agent-header')
      }
      return sendJson(res, 403, {
        ok: false,
        code: 'human-only',
        message: '工具面只允许人操作（agent 没有改监督面的入口）',
      })
    }

    if (method === 'GET') {
      try {
        return sendJson(res, 200, toolface.snapshot())
      }
      catch (err) {
        return sendJson(res, 500, { ok: false, code: 'toolface-error', message: messageOf(err) })
      }
    }

    if (method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: `不支持的方法：${method}` })
    }

    let payload = {}
    try {
      const raw = await readBody(req)
      if (raw.length > 0) {
        const parsed = JSON.parse(raw.toString('utf8'))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed
        else throw new Error('请求体必须是 JSON 对象')
      }
    }
    catch (err) {
      return sendJson(res, 400, { ok: false, code: 'bad-body', message: messageOf(err) })
    }

    const action = typeof payload.action === 'string' ? payload.action.trim() : ''
    if (!action) {
      return sendJson(res, 400, { ok: false, code: 'missing-action', message: '缺少 action' })
    }

    try {
      const outcome = await toolface.runAction(action, payload)
      return sendJson(res, 200, outcome)
    }
    catch (err) {
      const status = Number(err && err.status) > 0 ? Number(err.status) : 500
      return sendJson(res, status, {
        ok: false,
        code: err && typeof err.code === 'string' ? err.code : 'toolface-error',
        message: messageOf(err),
      })
    }
  }
}
