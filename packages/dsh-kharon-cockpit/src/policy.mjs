/**
 * 写级策略（**是闸，不是契约**）。
 *
 * 契约的唯一事实源是 kharon MCP server（`services/kharon_mcp/server.py`）——
 * DSH 侧不写 `defineTool`，只把 server 桥进来。所以这里没有工具 schema，只有：
 *   ① 从 server 描述结尾的标记解析静态写级；
 *   ② 按 args 细化（与 server 的 `effective_level` **逐条一致**）；
 *   ③ 解析不到标记 → 保守当 L2，且**不再按 args 降级**。
 *
 * 为什么标记写在描述里：实测 `grep annotations "dsh-mcp-client/src/"` 0 命中 ——
 * 平台只透传 `description` + `inputSchema`，MCP 的 `annotations` 到不了 DSH。
 * 标记同时对模型可见，等于把「这步会真烧板」写进提示。
 *
 * 细化规则（两侧必须一致，改一处就改两处）：
 *   kharon_run    steps ∩ capabilities.steps.onhw → L2，否则 L1
 *   kharon_ensure apply / install_tools → L3，否则 L0
 *   kharon_serial 读动作 → L0，其它 → L2
 *   kharon_debug  读动作 → L0，其它 → L2
 */

export const MARKERS = Object.freeze({
  L0: '【只读】',
  L1: '【写 L1】',
  L2: '【写 L2】',
  L3: '【写 L3】',
})

const ORDER = ['L0', 'L1', 'L2', 'L3']

/** 平台给桥进来的工具加的固定前缀（`mcp__<server>__<raw>`）。 */
export const BRIDGE_PREFIX = 'mcp__kharon__'

/** 桥不在时兜底注册的原生工具（与 `mcp__kharon__*` 不重名）。 */
export const FALLBACK_TOOLS = new Set(['kharon_status', 'kharon_projects'])

export const SERIAL_READ = new Set([
  'console', 'bytes', 'decoded', 'frames', 'stats',
  'issues', 'control', 'profiles', 'widgets', 'job',
])

export const SERIAL_WRITE = new Set([
  'write', 'monitor', 'capture', 'loop',
  'widget_run', 'widget_cancel', 'widget_pause',
])

export const DEBUG_READ = new Set([
  'session', 'stack', 'variables', 'registers', 'breakpoints', 'memory',
  'source', 'disasm', 'watch', 'peripherals', 'rtos', 'runtime', 'audit',
])

export const DEBUG_WRITE = new Set([
  'open', 'close', 'control', 'write_registers',
  'breakpoint', 'watch_op', 'evaluate', 'write',
])

/** 本插件关心的工具（桥 + 兜底），其它插件的工具一律不碰。 */
export function isKharonTool(name) {
  if (typeof name !== 'string' || name === '') return false
  return name.startsWith(BRIDGE_PREFIX) || FALLBACK_TOOLS.has(name)
}

/** 去掉平台前缀后的 server 侧原名。 */
export function rawToolName(name) {
  return typeof name === 'string' && name.startsWith(BRIDGE_PREFIX)
    ? name.slice(BRIDGE_PREFIX.length)
    : name
}

/**
 * 从描述里解析写级标记。
 *
 * @param {unknown} description
 * @returns {'L0'|'L1'|'L2'|'L3'|null} 多个标记并存时取最高（保守）
 */
export function parseLevel(description) {
  if (typeof description !== 'string') return null
  let best = null
  for (const level of ORDER) {
    if (!description.includes(MARKERS[level])) continue
    if (best === null || ORDER.indexOf(level) > ORDER.indexOf(best)) best = level
  }
  return best
}

/** 与 server 的 `_steps_list` 同款：字符串按逗号切，数组原样清洗。 */
export function stepsList(value) {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) {
    return value.map((x) => String(x).trim()).filter((x) => x !== '')
  }
  return String(value)
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
}

function actionOf(args) {
  return String((args && args.action) || '').trim().toLowerCase()
}

/**
 * 判定一次调用的写级。
 *
 * @param {object} o
 * @param {string} o.name            agent 看到的工具名（可能带 `mcp__kharon__`）
 * @param {object} [o.args]          已解析的模型参数
 * @param {unknown} [o.description]  `exec.definition?.description`
 * @param {(signal?: AbortSignal) => Promise<string[]>} [o.getOnhwSteps]
 * @param {AbortSignal} [o.signal]
 * @returns {Promise<{level: 'L0'|'L1'|'L2'|'L3', reason: string, raw: string}>}
 */
export async function decideLevel({ name, args = {}, description, getOnhwSteps, signal }) {
  const raw = rawToolName(name)
  const marked = parseLevel(description)

  // 解析不到标记：保守当 L2，且不做任何降级（宁可多问一次）。
  if (marked === null) {
    return { level: 'L2', reason: 'unmarked', raw }
  }

  if (raw === 'kharon_run') {
    const steps = stepsList(args && args.steps)
    if (steps.length > 0) {
      let onhw
      try {
        onhw = typeof getOnhwSteps === 'function' ? await getOnhwSteps(signal) : null
      }
      catch {
        onhw = null
      }
      // 拿不到 onhw 清单（内核不可达/字段缺失）→ 保守 L2。
      if (!Array.isArray(onhw)) return { level: 'L2', reason: 'onhw-unknown', raw }
      if (steps.some((s) => onhw.includes(s))) return { level: 'L2', reason: 'steps-onhw', raw }
    }
    return { level: 'L1', reason: 'run', raw }
  }

  if (raw === 'kharon_ensure') {
    const write = (args && (args.apply === true || args.install_tools === true)) === true
    return { level: write ? 'L3' : 'L0', reason: 'ensure', raw }
  }

  if (raw === 'kharon_serial') {
    const action = actionOf(args)
    return { level: SERIAL_READ.has(action) ? 'L0' : 'L2', reason: 'serial', raw }
  }

  if (raw === 'kharon_debug') {
    const action = actionOf(args)
    return { level: DEBUG_READ.has(action) ? 'L0' : 'L2', reason: 'debug', raw }
  }

  return { level: marked, reason: 'marked', raw }
}

/** 需要人工确认的写级。 */
export function needsApproval(level) {
  return level === 'L2' || level === 'L3'
}

/**
 * **插件本地端点**（`/kharon/api/<rel>`，不转发内核）的写级。
 *
 * 与工具面的 L 级同一套语义，只是入口不同（工具走 `tools/pre-execute`，本地路由走
 * `gate.mjs` 的 `requireConfirm`）：
 *
 *   `bootstrap:GET`  = L0  `--full --dry-run` 只打印计划（内核保证不发网络请求、不写盘）
 *   `bootstrap:POST` = L2  真下载（全量约 1.4 GB）+ 解压 + 写本机 `kharon.local.yaml`
 *   `examples:GET`   = L0  `kharon examples --json`（体检：只读，磁盘不动）
 *   `examples:POST`  = L2  往工作区写示例源文件（只增不改：已存在的一律跳过）
 *   `platform:GET`   = L0  版本列表 / `--dry-run` 预览（零写盘、零网络）
 *   `platform:POST`  = L2  切版：改清单 + lock + `workspace.yaml` 并 `git checkout`
 *
 * 为什么至少 L2：它会改这台机器的状态（`%USERPROFILE%\.kharon\env`、`kharon.local.yaml`），
 * 而且量级是 GB。不给 L3 是因为它**不碰工作区源码、不跑 west update 到用户仓库之外**、
 * 不碰硬件 —— 与 `run` 含 `flash` 同级。
 *
 * `examples:POST` 定 L2 的理由不同：它**确实**往工作区写源码（虽然只写不存在的文件），
 * 属于"改用户的工程目录"，必须有一次显式确认。
 */
export const LOCAL_LEVELS = Object.freeze({
  'bootstrap:GET': 'L0',
  'bootstrap:POST': 'L2',
  'examples:GET': 'L0',
  'examples:POST': 'L2',
  'platform:GET': 'L0',
  'platform:POST': 'L2',
})

/**
 * 查本地端点写级。
 *
 * @param {string} rel    相对 `/api/` 的路径
 * @param {string} method 大写 HTTP 方法
 * @returns {'L0'|'L1'|'L2'|'L3'|null} null = 这不是一个在册的本地端点
 */
export function localLevel(rel, method) {
  const key = `${String(rel || '')}:${String(method || '').toUpperCase()}`
  return LOCAL_LEVELS[key] ?? null
}
