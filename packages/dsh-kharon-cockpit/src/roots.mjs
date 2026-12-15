/**
 * 会话根 → 实例登记（§3.5.2）。
 *
 * 两条纪律：
 *   ① **根只在 host 半解析一次**。面板、设置页、agent 工具都看同一个实例登记簿，
 *      不允许任何入口自带路径参数（否则两边会看到不同的树）。
 *   ② **不猜**：候选里没有 kharon 环境就明确 `no-ide-root`，不拉起、不回落任意目录。
 *
 * 候选优先级（用户 2026-12-14 裁定「工程由 DSH 打开的那个工作区根目录决定」）：
 *
 *   | 顺序 | 来源 | 说明 |
 *   |---|---|---|
 *   | 1 | `session-wd` | `workingDirectory.get(session)`：会话当前提交的工作目录 |
 *   | 2 | `session-header` | `session.header.cwd`：会话创建时的规范化目录（§3.5.2 路线 A） |
 *   | 3 | `session-workspace` | `workspaceRegistry.get(session.workspaceId).path`（路线 B） |
 *   | 4 | `config` | 插件 config 显式给的 `ideRoot` |
 *   | 5 | `env` | `IDE_ROOT` / `ELAB_ROOT` |
 *   | 6 | `default-dir` | `workingDirectory.defaultDirectory`：部署默认目录 |
 *   | 7 | `process-cwd` | **仅在无会话时**才用；有会话还拿宿主进程 cwd 兜底就是「猜」 |
 *
 * ★ 会话根**优先于**插件配置：配置是「这台机器上一般用哪套环境」，会话是「我现在在干什么」。
 *
 * 实例键（§3.5.2）：
 *   - 默认派生下 `IDE_ROOT` 与实例 1:1 → 键 = IDE 根；
 *   - 显式 `WORKSPACE_ROOTS` 与派生不一致时（一份 IDE 根配多份工作区）→ 键取
 *     `IDE_ROOT + 工作区根` 组合，否则两个工作区会撞进同一进程。
 *
 * 端口（§3.5.2）：
 *   - **默认根**（部署级根解析成功的那一个）固定用 `defaultPort`（8334）—— 用户可能已经
 *     手动起了内核，探活复用靠的就是这个端口；
 *   - 其它键由稳定哈希落进 8340–8399，被占用则顺延到下一个空位；
 *   - `defaultPort` 永远**只**给默认根：别的键哈希到 8334 也跳过，否则第二个根会
 *     意外复用别人手动起的内核（那台内核的 `cfg` 是另一个工作区）。
 *   - 端口分配是**进程内**的：同一键在插件生命周期内永远拿到同一个端口。
 */

import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { hasWorkspaceRoot, resolveIdeRoot } from './kernel.mjs'

export const DEFAULT_PORT = 8334
export const HASH_PORT_MIN = 8340
export const HASH_PORT_MAX = 8399

/** 端口探测超时：只判断「有没有人在听」，不关心它说什么。 */
const PORT_PROBE_MS = 400

const NO_ROOT_HINT =
  '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
  + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide，或先执行 kharon.cmd bootstrap'

function messageOf(err) {
  return String((err && err.message) || err)
}

/** Windows 上路径大小写不敏感，统一小写再比，避免同一根被当成两个键。 */
function normPath(p) {
  const s = String(p || '').replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? s.toLowerCase() : s
}

/**
 * 内核的**默认工作区根**（用来判断「显式给的根是不是就是默认那个」）。
 *
 * 判据顺序（全部是通用事实，不认目录名）：
 *   1. `WORKSPACE_ROOTS` / `WORKSPACE_ROOT` / `ELAB_WORKSPACE`（与内核同一套）；
 *   2. IDE 根的兄弟目录里**唯一**带 `.west/config` 的那个（本仓 `…/kharon`
 *      布局下就是工作区本身）；
 *   3. 否则 `IDE_ROOT/west`。
 *
 * ★ 为什么不照抄内核的"固定目录名"派生：宿主一旦写死某个生态的目录名，
 *   "换一个工作区生态"就要改宿主（本方案要消灭的正是这条耦合）。兄弟目录
 *   有多个工作区时**不猜**，退回第 3 档 —— 那种情况本来就该显式给根。
 *
 * @param {string} ideRoot
 * @returns {string}
 */
export function deriveWorkspaceRoot(ideRoot) {
  const declared = firstRoot(process.env.WORKSPACE_ROOTS)
    || String(process.env.WORKSPACE_ROOT || '').trim()
    || String(process.env.ELAB_WORKSPACE || '').trim()
  if (declared) return path.resolve(declared)

  const parent = path.resolve(ideRoot, '..')
  const self = path.resolve(ideRoot)
  const siblings = []
  try {
    for (const name of fs.readdirSync(parent)) {
      const dir = path.join(parent, name)
      if (path.resolve(dir) === self) continue
      if (hasWorkspaceRoot(dir)) siblings.push(dir)
    }
  }
  catch {
    /* 读不到父目录就不猜，退回固定回落 */
  }
  if (siblings.length === 1) return siblings[0]
  return path.resolve(ideRoot, 'west')
}

/** `a;b`（`path.delimiter` 分隔）→ 第一个非空项。 */
function firstRoot(raw) {
  const first = String(raw || '').split(path.delimiter).map((x) => x.trim()).find(Boolean)
  return first || ''
}

/**
 * 实例键。
 *
 * 默认派生下 `IDE_ROOT` 与实例 1:1 → 键 = IDE 根。
 * 显式 `WORKSPACE_ROOTS` **与默认派生一致**时也退回纯 IDE 根（同一台内核，别开两台）。
 * 只有「一份 IDE 根配多份工作区」这种偏离默认的情况才取 `IDE_ROOT + 工作区根` 组合，
 * 否则两个工作区会撞进同一进程。
 *
 * @param {{ideRoot: string, workspaceRoot?: string|null}} root
 * @returns {string}
 */
export function instanceKey(root) {
  const ide = normPath(root.ideRoot)
  if (!root.workspaceRoot) return ide
  const derived = normPath(deriveWorkspaceRoot(root.ideRoot))
  if (normPath(root.workspaceRoot) === derived) return ide
  return `${ide}\u0000${normPath(root.workspaceRoot)}`
}

/**
 * 稳定哈希（FNV-1a 32bit）→ 端口区间。
 * 同一键在任意进程、任意时刻算出同一个起点（不依赖 Map 顺序或启动次序）。
 */
export function hashPort(key, min = HASH_PORT_MIN, max = HASH_PORT_MAX) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return min + (h % (max - min + 1))
}

/** 端口上有没有进程在听（只连不读，够判断占用）。 */
export function isPortBusy(port, timeoutMs = PORT_PROBE_MS) {
  return new Promise((resolve) => {
    let done = false
    const finish = (busy) => {
      if (done) return
      done = true
      try {
        socket.destroy()
      }
      catch {
        /* 已销毁 */
      }
      resolve(busy)
    }
    const socket = net.connect({ host: '127.0.0.1', port })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

/** `ctx.get()` 的安全包装：cordis 里读未 inject 的服务属性是**抛错访问**。 */
function service(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
  }
  catch {
    return undefined
  }
}

/**
 * 会话级根候选（§3.5.2 路线 A + B），按优先级。
 *
 * @param {object} ctx
 * @param {string|undefined|null} sessionId
 * @returns {Array<{source: string, dir: string}>}
 */
export function sessionRootSources(ctx, sessionId) {
  const out = []
  const sessions = service(ctx, 'sessions')
  const workingDirectory = service(ctx, 'workingDirectory')
  const session = sessionId ? sessions?.get?.(sessionId) : undefined

  const wd = session !== undefined ? workingDirectory?.get?.(session) : undefined
  if (typeof wd === 'string' && wd !== '') out.push({ source: 'session-wd', dir: wd })

  const headerCwd = session?.header?.cwd
  if (typeof headerCwd === 'string' && headerCwd !== '') out.push({ source: 'session-header', dir: headerCwd })

  // 路线 B：会话若声明了所属工作区，用注册表里的规范路径（已 realpath）。
  const workspaceId = session?.workspaceId ?? session?.header?.workspaceId
  if (typeof workspaceId === 'string' && workspaceId !== '') {
    const registry = service(ctx, 'workspaceRegistry')
    const ws = registry?.get?.(workspaceId)
    if (typeof ws?.path === 'string' && ws.path !== '') out.push({ source: 'session-workspace', dir: ws.path })
  }

  const def = workingDirectory?.defaultDirectory
  if (typeof def === 'string' && def !== '') out.push({ source: 'default-dir', dir: def })

  return out
}

/**
 * 会话根候选（字符串形式，保留给设置页展示「这个会话到底认了哪些目录」）。
 * @returns {string[]}
 */
export function sessionRootCandidates(ctx, sessionId) {
  return sessionRootSources(ctx, sessionId).map((c) => c.dir)
}

/**
 * 全部候选，按 §3.5.2 优先级；同一条路径只留第一次出现。
 *
 * @param {object} o
 * @param {object} o.ctx
 * @param {string} [o.sessionId]
 * @param {string} [o.configuredRoot]
 * @param {string[]} [o.envRoots]
 * @param {string} [o.processCwd]
 * @returns {Array<{source: string, dir: string}>}
 */
export function rootCandidates({ ctx, sessionId, configuredRoot, envRoots = [], processCwd }) {
  const raw = []
  if (sessionId) raw.push(...sessionRootSources(ctx, sessionId))
  if (typeof configuredRoot === 'string' && configuredRoot.trim() !== '') {
    raw.push({ source: 'config', dir: configuredRoot })
  }
  for (const e of envRoots) {
    if (typeof e === 'string' && e.trim() !== '') raw.push({ source: 'env', dir: e })
  }
  // default-dir 已经在 sessionRootSources 里（有会话时）；无会话时补上。
  if (!sessionId) {
    const def = service(ctx, 'workingDirectory')?.defaultDirectory
    if (typeof def === 'string' && def !== '') raw.push({ source: 'default-dir', dir: def })
  }
  if (!sessionId && typeof processCwd === 'string' && processCwd.trim() !== '') {
    raw.push({ source: 'process-cwd', dir: processCwd })
  }

  const seen = new Set()
  const out = []
  for (const c of raw) {
    const k = normPath(c.dir)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(c)
  }
  return out
}

/**
 * 按候选顺序解析出**第一个**命中的根，并记住它是谁给的。
 *
 * @param {Array<{source: string, dir: string}>} candidates
 * @returns {{ok: true, ideRoot: string, workspaceRoot: string|null, from: string, source: string, candidate: string}
 *          |{ok: false, reason: 'no-ide-root', hint: string, source: null, candidate: null}}
 */
export function resolveRoot(candidates) {
  for (const c of candidates || []) {
    const r = resolveIdeRoot([c.dir])
    if (r.ok) return { ...r, source: c.source, candidate: c.dir }
  }
  return { ok: false, reason: 'no-ide-root', hint: NO_ROOT_HINT, source: null, candidate: null }
}

/**
 * 解析一个会话的根（面板 / 设置页 / 路由用）。
 *
 * @param {object} o
 * @param {object} o.ctx
 * @param {string} [o.sessionId]
 * @param {string} [o.configuredRoot]
 * @param {string[]} [o.envRoots]
 * @param {string} [o.processCwd]
 */
export function resolveSessionRoot({ ctx, sessionId, configuredRoot, envRoots = [], processCwd }) {
  const candidates = rootCandidates({ ctx, sessionId, configuredRoot, envRoots, processCwd })
  const sessionRoot = sessionId ? (sessionRootSources(ctx, sessionId)[0]?.dir ?? null) : null
  const root = resolveRoot(candidates)
  return { ...root, sessionRoot, candidates }
}

/**
 * 解析**部署级默认根**（无会话：桥 / 闸 / 兜底工具面用）。
 * 与会话解析同一套判据，只是候选里没有会话来源。
 */
export function resolveDefaultRoot({ ctx, configuredRoot, envRoots = [], processCwd }) {
  const candidates = rootCandidates({ ctx, sessionId: undefined, configuredRoot, envRoots, processCwd })
  return { ...resolveRoot(candidates), sessionRoot: null, candidates }
}

/**
 * 实例登记簿：一个键一个内核，端口进程内稳定。
 *
 * @param {object} o
 * @param {(root: object, port: number) => object} o.createHost  造一个内核宿主（测试可注入）
 * @param {object|null} [o.primaryRoot] 部署级默认根（`resolveDefaultRoot` 的成功结果）：它的键固定用 `defaultPort`
 * @param {number} [o.defaultPort]
 * @param {(port: number) => Promise<boolean>} [o.isBusy]
 * @param {{warn?: Function, info?: Function}} [o.logger]
 */
export function createInstanceRegistry(o) {
  const {
    createHost,
    primaryRoot = null,
    defaultPort = DEFAULT_PORT,
    isBusy = isPortBusy,
    logger,
  } = o

  /** @type {Map<string, {key: string, root: object, port: number, host: object, refs: number}>} */
  const instances = new Map()
  /** 并发 ensure 同一个新键时共用一个 in-flight，避免两次分端口。 */
  const pending = new Map()
  /** 端口 → 键：同一端口只服务一个键，防止哈希撞车后两个实例抢同一端口。 */
  const portOwner = new Map()
  let disposed = false

  const primaryKey = primaryRoot && primaryRoot.ok !== false && primaryRoot.ideRoot
    ? instanceKey(primaryRoot)
    : null

  async function allocatePort(key) {
    if (primaryKey !== null && key === primaryKey) return defaultPort

    const start = hashPort(key)
    const span = HASH_PORT_MAX - HASH_PORT_MIN + 1
    for (let i = 0; i < span; i += 1) {
      const port = HASH_PORT_MIN + ((start - HASH_PORT_MIN + i) % span)
      // 8334 永远留给默认根：别的键不许落进来（否则会复用别人手动起的内核）。
      if (port === defaultPort) continue
      const owner = portOwner.get(port)
      if (owner !== undefined && owner !== key) continue
      // 已被别的进程占用（例如用户手动起的另一个内核）→ 顺延。
      if (await isBusy(port)) continue
      return port
    }
    throw new Error(`${HASH_PORT_MIN}–${HASH_PORT_MAX} 全部被占用，无法为 ${key} 分配端口`)
  }

  return {
    /**
     * 拿到（或创建）一个实例。并发调用共用同一个 in-flight。
     * @param {object} root `resolveSessionRoot` / `resolveDefaultRoot` 的成功结果
     */
    async ensure(root) {
      if (disposed) throw new Error('kharon 实例登记簿已卸载')
      if (!root || root.ok === false || !root.ideRoot) {
        throw new Error(root?.hint || NO_ROOT_HINT)
      }
      const key = instanceKey(root)
      const existing = instances.get(key)
      if (existing) {
        existing.refs += 1
        return existing
      }

      const inflight = pending.get(key)
      if (inflight) {
        const entry = await inflight
        entry.refs += 1
        return entry
      }

      const task = (async () => {
        const port = await allocatePort(key)
        const host = createHost(root, port)
        const entry = { key, root, port, host, refs: 0 }
        instances.set(key, entry)
        portOwner.set(port, key)
        logger?.info?.(
          `[kharon] 实例 ${root.ideRoot}${root.workspaceRoot ? ` (工作区: ${root.workspaceRoot})` : ''} → 127.0.0.1:${port}`,
        )
        return entry
      })()
      pending.set(key, task)
      try {
        const entry = await task
        entry.refs += 1
        return entry
      }
      finally {
        pending.delete(key)
      }
    },

    /** 只读快照（设置页显示用）。 */
    list() {
      return [...instances.values()].map((e) => ({
        key: e.key,
        ideRoot: e.root.ideRoot,
        workspaceRoot: e.root.workspaceRoot ?? null,
        source: e.root.source ?? null,
        port: e.port,
        baseUrl: e.host.baseUrl,
        owned: e.host.status?.().owned === true,
        refs: e.refs,
      }))
    },

    get(key) {
      return instances.get(key)
    },

    /** 默认根的键（没有就是 null）。设置页用它标出「哪一台是工具面用的」。 */
    primaryKey() {
      return primaryKey
    },

    async dispose() {
      disposed = true
      const entries = [...instances.values()]
      instances.clear()
      portOwner.clear()
      for (const e of entries) {
        try {
          await e.host.dispose?.()
        }
        catch (err) {
          logger?.warn?.(`[kharon] 实例 ${e.key} 回收失败：${messageOf(err)}`)
        }
      }
    },
  }
}
