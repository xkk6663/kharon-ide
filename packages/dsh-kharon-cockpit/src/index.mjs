/**
 * dsh-kharon-cockpit —— 宿主半入口（cordis 插件）。
 *
 * 形态（与 kharon-ide 的边界一致，见其 README「DSH 若要接，只作为外部消费者」）：
 *   本插件**不内建内核、不接管 west、不复制驾驶舱前端**。它只做三件事：
 *     ① **桥**：把 kharon 自带的 MCP server 接进 DSH 工具面（DSH 侧零契约）；
 *     ② **闸**：按写级把 L2/L3 交给平台原生审批卡（`tools/pre-execute` → `ask`）；
 *     ③ **面**：宿主 `/kharon/api` 前缀路由（方法+路径双白名单、SSE 字节透传）+ 按需托管内核。
 *
 * 为什么 `inject` 只有 `tools`：
 *   `ctx.tools` 是工具注册的必经服务；`mcpManager` / `webServer` 都是**可选**的，
 *   缺了不该让插件整个装不上 —— 所以用 `ctx.inject([...], cb)`（服务到场才跑，
 *   离场自动回收），而不是写进 `inject`。
 *
 * 根与实例（M2，§3.5.2）：
 *   - **部署级默认根**：config → env → 默认目录 → 进程 cwd。工具面（桥/闸/兜底工具）
 *     没有会话上下文，只认这一个根，它固定用 `defaultPort`（8334，可探活复用用户手动起的内核）。
 *   - **会话级根**：面板请求带 `sessionId` → 会话根候选优先（§3.5.2 路线 A/B），
 *     解析出的 IDE 根不同就落到另一台实例（端口 8340–8399 稳定哈希）。
 *   - 一个 IDE 根一台内核：登记簿（roots.mjs）负责键、端口、生命周期。
 *
 * ⚠ 平台 API 只有一个来源：`@deepseek-ai/dsh-tools` 的 `defineTool`（兜底工具用）。
 *   本文件不 import 任何第三方插件的代码。
 */

import fs from 'node:fs'
import path from 'node:path'
import { createBootstrap, createBootstrapHandler } from './bootstrap.mjs'
import { createBridge } from './bridge.mjs'
import { createCockpitClient } from './cockpit.mjs'
import { TOOL_SPECS } from './contracts.mjs'
import { evaluateEnv } from './env.mjs'
import { EXAMPLES_PATH, createExamplesHandler } from './examples.mjs'
import { PLATFORM_PATH, createPlatform, createPlatformHandler } from './platform.mjs'
import { installGate } from './gate.mjs'
import { createKernelHost } from './kernel.mjs'
import { parseLevel } from './policy.mjs'
import { DEFAULT_PORT, createInstanceRegistry, resolveDefaultRoot, resolveSessionRoot } from './roots.mjs'
import { registerOnce } from './route-guard.mjs'
import { API_PREFIX, createApiHandler } from './routes.mjs'
import { TOOLFACE_PATH, createToolface, createToolfaceHandler } from './toolface.mjs'

export const name = 'dsh-kharon-cockpit'

/** 硬依赖：没有 tools 服务，插件没有存在的意义（不做静默降级）。 */
export const inject = ['tools']

const ONHW_CACHE_MS = 60_000
const AUDIT_MAX_BYTES = 1024 * 1024
const AUDIT_KEEP_LINES = 200

function messageOf(err) {
  return String((err && err.message) || err)
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ideRoot?: string, port?: number, idleKillSec?: number, pythonPath?: string,
 *          bridge?: boolean, routes?: boolean}} [config]
 */
export function apply(ctx, config = {}) {
  const defaultPort = Number(config.port) > 0 ? Number(config.port) : DEFAULT_PORT
  const idleKillSec = Number(config.idleKillSec) > 0 ? Number(config.idleKillSec) : 1800
  const logger = ctx.logger
  const envRoots = [process.env.IDE_ROOT, process.env.ELAB_ROOT]

  /** 设置页 / 自检读的共享状态（不存工具清单 —— 清单以 `ctx.tools.getAll()` 为准）。 */
  const state = {
    root: null,
    bridge: null,
    fallback: false,
    routes: null,
    denyReason: null,
    instances: null,
  }

  // ── 根：IDE 根为唯一锚，工作区根由内核派生（§3.5.2） ─────────────────
  // 部署级默认根（无会话）：工具面用它。
  const root = resolveDefaultRoot({
    ctx,
    configuredRoot: config.ideRoot,
    envRoots,
    processCwd: process.cwd(),
  })
  state.root = root

  // 实例登记簿：一个 IDE 根一台内核；默认根固定 defaultPort，其它键哈希落 8340–8399。
  const registry = createInstanceRegistry({
    primaryRoot: root.ok ? root : null,
    defaultPort,
    logger,
    createHost: (r, port) => createKernelHost({
      ideRoot: r.ideRoot,
      workspaceRoot: r.workspaceRoot,
      port,
      idleKillSec,
      pythonPath: config.pythonPath,
      logger,
    }),
  })
  state.instances = registry

  if (!root.ok) {
    // 不猜：环境不对就明说，且工具面整体拒绝（guard 会读 denyReason）。
    // ★ 路由仍然注册：面板按会话解析根，会话开在 kharon 工作区时照样可用。
    state.denyReason = `kharon 环境不可用：${root.hint}`
    logger?.warn?.(`[kharon] ${state.denyReason}`)
  }

  const client = createCockpitClient({ baseUrl: `http://127.0.0.1:${defaultPort}` })

  // ── 环境准备（§首次打开）：`kharon bootstrap --full` 的只读计划 / 一键执行 ─────────
  // 面板的「环境准备」块用它；`start` 是 L2（下载 ~1.4 GB + 写 kharon.local.yaml），
  // 闸在 bootstrap.mjs 的本地 handler 里（`policy.mjs` 定级 + `gate.mjs` 的 confirm）。
  const bootstrap = createBootstrap({ logger })
  state.bootstrap = bootstrap

  // ── 平台版本（环境准备卡里的下拉）：`kharon platform versions|use` ──────────
  // GET 只读（版本列表 / --dry-run 预览）；POST 是 L2：改清单 + lock + workspace.yaml
  // 并 `git checkout`，闸同样在本地 handler（policy 定级 + gate 的 confirm）。
  const platform = createPlatform({ logger })
  state.platform = platform

  /**
   * 面板「环境准备」的内核描述子：bootstrap 只需要 IDE 根 + 解释器。
   * 与会话绑定同一套根解析（会话开在 kharon 工作区就按会话，否则用部署级默认根），
   * 所以设置页与面板看到的是同一个根、同一份环境事实。
   */
  async function resolveKernel(sessionId) {
    const r = sessionId
      ? resolveSessionRoot({
        ctx,
        sessionId,
        configuredRoot: config.ideRoot,
        envRoots,
        processCwd: process.cwd(),
      })
      : root
    if (!r || r.ok === false) {
      return { ok: false, reason: 'no-ide-root', hint: (r && r.hint) || root.hint }
    }
    return {
      ok: true,
      ideRoot: r.ideRoot,
      workspaceRoot: r.workspaceRoot ?? null,
      pythonPath: config.pythonPath,
    }
  }

  /** 工具面用的默认实例（按需托管）。 */
  async function ensureDefaultKernel(signal) {
    const entry = await registry.ensure(root)
    return entry.host.ensure({ signal })
  }

  // ── onhw 步骤（run 的 L1→L2 细化要用），60s 缓存 ─────────────────────
  let onhwCache = { at: 0, steps: null }
  async function getOnhwSteps(signal) {
    const now = Date.now()
    if (Array.isArray(onhwCache.steps) && now - onhwCache.at < ONHW_CACHE_MS) {
      return onhwCache.steps
    }
    if (!root.ok) return null
    const base = await ensureDefaultKernel(signal)
    const res = await fetch(`${base}/api/capabilities`, {
      headers: { Accept: 'application/json' },
      signal,
    })
    if (!res.ok) return null
    const cap = await res.json()
    const steps = cap && cap.steps ? cap.steps.onhw : null
    if (!Array.isArray(steps)) return null
    onhwCache = { at: now, steps }
    return steps
  }

  // ── 芯片环境（冗余保险）：只在 L2/L3 的 kharon_run 前查一次，60s 缓存 ──
  // 事实源与设置页矩阵相同：`/api/workspace/tree` 的芯片节点。
  let treeCache = { at: 0, data: null, inflight: null }
  async function getWorkspaceTree(signal) {
    if (treeCache.data && Date.now() - treeCache.at < 60_000) return treeCache.data
    if (treeCache.inflight) return treeCache.inflight
    if (!root.ok) return null
    const task = (async () => {
      const base = await ensureDefaultKernel(signal)
      const res = await fetch(`${base}/api/workspace/tree`, {
        headers: { Accept: 'application/json' },
        signal,
      })
      if (!res.ok) return null
      const data = await res.json()
      treeCache = { at: Date.now(), data, inflight: treeCache.inflight }
      return data
    })()
    treeCache.inflight = task
    try {
      return await task
    }
    catch {
      return null
    }
    finally {
      treeCache.inflight = null
    }
  }

  async function checkEnv(args, signal) {
    if (!root.ok) return null
    const data = await getWorkspaceTree(signal)
    if (!data || !Array.isArray(data.tree)) return null
    const verdict = evaluateEnv(data.tree, {
      project: args && args.project,
      target: args && args.target,
    })
    if (!verdict.determined || verdict.ok) return null
    return {
      reason: `芯片环境未就绪（${verdict.chip}）：缺 ${verdict.missing.join('、')}`,
    }
  }

  // ── 审计：一行一条，不记参数 ────────────────────────────────────────
  const auditPath = root.ok ? path.join(root.ideRoot, '.work', 'dsh-toolface.log') : null
  function audit(line) {
    const text = `${JSON.stringify(line)}\n`
    if (!auditPath) {
      logger?.info?.(`[kharon-toolface] ${text.trimEnd()}`)
      return
    }
    fs.mkdirSync(path.dirname(auditPath), { recursive: true })
    try {
      const stat = fs.statSync(auditPath)
      if (stat.size > AUDIT_MAX_BYTES) {
        const kept = fs.readFileSync(auditPath, 'utf8').split('\n').slice(-AUDIT_KEEP_LINES)
        fs.writeFileSync(auditPath, `${kept.join('\n')}\n`, 'utf8')
      }
    }
    catch {
      /* 文件不存在：直接追加 */
    }
    fs.appendFileSync(auditPath, text, 'utf8')
  }

  // ── 兜底原生工具（桥在就下线） ──────────────────────────────────────
  // 平台包**懒加载**：兜底路径才需要 `defineTool`，缺包不该让整个插件装不上。
  async function registerFallbackTools() {
    const { defineTool } = await import('@deepseek-ai/dsh-tools')
    return TOOL_SPECS.map((spec) => ctx.tools.register(defineTool({
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
      // 统一以 JSON 文本呈现：agent 拿到的是可解析的结构，不是一段给人看的散文。
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      async execute(args, exec) {
        const value = await spec.run(client, args ?? {}, exec)
        return JSON.stringify(value)
      },
    })))
  }

  function buildBridgeEntry() {
    const env = {
      IDE_ROOT: root.ideRoot,
      ELAB_ROOT: root.ideRoot,
      ELAB_HOST: 'kharon',
    }
    // 通用契约（与 createKernelHost 注入的键同名）：工作区根不由宿主解释。
    if (root.workspaceRoot) env.WORKSPACE_ROOTS = root.workspaceRoot
    const venv = path.join(root.ideRoot, '.deps', 'venv', 'Scripts', 'python.exe')
    if (!config.pythonPath && fs.existsSync(venv)) env.ELAB_PYTHON = venv
    if (config.pythonPath) env.ELAB_PYTHON = config.pythonPath
    return {
      transport: 'stdio',
      command: path.join(root.ideRoot, 'kharon-mcp.cmd'),
      // ★ 恒带 --no-autostart：cockpit 只归插件托管。
      args: ['--no-autostart', '--url', `http://127.0.0.1:${defaultPort}`],
      cwd: root.ideRoot,
      env,
      startupTimeoutMs: 30_000,
      toolLoading: 'eager',
    }
  }

  const bridge = createBridge({
    state,
    logger,
    buildEntry: buildBridgeEntry,
    registerFallback: registerFallbackTools,
  })

  // ── 桥的显式开关（M4）：`register` 返回的 disposer 就是 bridge-off ──────
  // ★ 单飞：这里只做同步状态切换，重复点不会留下第二个 stdio 子进程。
  let mcpScope = null
  let bridgeOff = null

  function bridgeOnline() {
    const mode = state.bridge && state.bridge.mode
    return mode === 'registered' || mode === 'reuse'
  }

  function bridgeEnable() {
    if (!mcpScope) {
      throw Object.assign(new Error('mcp-manager 不在场，无法接桥'), {
        code: 'no-mcp-manager',
        status: 503,
      })
    }
    if (bridgeOnline()) return { mode: state.bridge.mode, changed: false }
    bridgeOff = bridge.attach(mcpScope)
    bridge.syncFallback()
    return { mode: state.bridge ? state.bridge.mode : 'failed', changed: true }
  }

  function bridgeDisable() {
    // 同名 server 来自 profile 配置时，插件无权撤（要去官方连接器页）。
    if (state.bridge && state.bridge.mode === 'reuse') {
      return { mode: 'reuse', changed: false, reason: '同名 server 由 profile 配置提供，插件不能撤' }
    }
    const off = bridgeOff
    bridgeOff = null
    if (!off) return { mode: 'off', changed: false }
    off()
    // 桥关掉 → 兜底 2 个原生工具上线（面板 A 区能看到能力缺口）。
    bridge.syncFallback()
    return { mode: 'off', changed: true }
  }

  // 桥：mcp-manager 到场才接；离场自动撤。
  // `bridge:false` 只表示「默认不接」，仍注入服务 —— 设置页的 bridge-on 要能用。
  if (root.ok) {
    ctx.inject(['mcpManager'], (scope) => {
      mcpScope = scope
      if (config.bridge !== false) {
        try {
          bridgeEnable()
        }
        catch (err) {
          logger?.warn?.(`kharon MCP 桥接入失败：${messageOf(err)}`)
        }
      }
      scope.effect(() => () => {
        mcpScope = null
        const off = bridgeOff
        bridgeOff = null
        try {
          off?.()
        }
        catch {
          /* 卸载阶段不抛 */
        }
      }, 'kharon:mcp-bridge')
    })
  }
  bridge.syncFallback()

  // ── 工具能力页（§3.8）：本地只读快照 + 两级热插拔 ─────────────────────
  const toolface = createToolface({
    ctx,
    state,
    audit,
    logger,
    auditPath,
    host: { ideRoot: root.ok ? root.ideRoot : null, port: defaultPort },
    bridgeControl: {
      online: bridgeOnline,
      enable: bridgeEnable,
      disable: bridgeDisable,
      entry: () => {
        if (!root.ok) return null
        const entry = buildBridgeEntry()
        return {
          transport: entry.transport,
          command: entry.command,
          args: [...entry.args],
          // ★ env 只给键名，值一律不出现（路径里可能有用户名，凭据更不该出境）。
          envKeys: Object.keys(entry.env).sort(),
          toolLoading: entry.toolLoading,
        }
      },
    },
  })
  state.toolface = toolface

  // 闸：pre-execute（ask → 平台审批卡）+ guard（硬拒）+ result（审计）。
  ctx.effect(
    () => installGate(ctx, {
      state,
      getOnhwSteps,
      ensureKernel: root.ok ? (signal) => ensureDefaultKernel(signal) : undefined,
      checkEnv,
      audit,
      logger,
    }),
    'kharon:gate',
  )

  // ── 插件本地端点：`bootstrap`（环境准备）+ `examples`（示例工作区） ──────────
  // 两者都由宿主自己执行、**不转发内核**，也都不需要先拉起内核 —— 内核没起来时
  // 设置页照样能看计划、看骨架。按相对路径分发（`allowlist.mjs` 的 `matchLocal` 已筛过）。
  async function restartKernel(sessionId) {
    const r = sessionId
      ? resolveSessionRoot({
        ctx,
        sessionId,
        configuredRoot: config.ideRoot,
        envRoots,
        processCwd: process.cwd(),
      })
      : root
    if (!r || r.ok === false) return { ok: false, reason: (r && r.hint) || 'no-ide-root' }
    const entry = await registry.ensure(r)
    await entry.host.stop()
    return { ok: true }
  }

  function createLocalHandler(scopeLogger) {
    const handlers = {
      bootstrap: createBootstrapHandler({ bootstrap, resolveKernel, logger: scopeLogger }),
      [PLATFORM_PATH]: createPlatformHandler({ platform, resolveKernel, logger: scopeLogger }),
      [EXAMPLES_PATH]: createExamplesHandler({
        resolveKernel,
        restartKernel,
        logger: scopeLogger,
      }),
    }
    return async function local(req, res) {
      const url = new URL(req.url || '/', 'http://dsh.internal')
      const rel = url.pathname.startsWith(`${API_PREFIX}/`)
        ? url.pathname.slice(API_PREFIX.length + 1).replace(/\/+$/, '')
        : ''
      const handler = handlers[rel]
      if (!handler) {
        res.statusCode = 404
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ ok: false, code: 'unknown-local', message: `未知本地端点：${rel || '(空)'}` }))
        return undefined
      }
      return handler(req, res)
    }
  }

  // 面：宿主前缀路由（webServer 到场才注册）。
  // ★ 与桥不同：路由**不依赖默认根**—— 面板按会话解析根，会话开在 kharon 工作区就能用。
  if (config.routes !== false) {
    ctx.inject(['webServer'], (scope) => {
      scope.effect(() => {
        const handler = createApiHandler({
          resolveBaseUrl: async (sessionId) => {
            const r = resolveSessionRoot({
              ctx,
              sessionId,
              configuredRoot: config.ideRoot,
              envRoots,
              processCwd: process.cwd(),
            })
            if (!r.ok) throw Object.assign(new Error(r.hint), { code: 'no-ide-root' })
            const entry = await registry.ensure(r)
            const base = await entry.host.ensure()
            entry.host.touch()
            return base
          },
          // 本地端点（`/kharon/api/bootstrap`、`/kharon/api/examples`）：
          // 不转发内核，也不需要先拉起内核。
          local: createLocalHandler(scope.logger || logger),
          logger: scope.logger || logger,
        })
        const reg = registerOnce(scope, scope, {
          kind: 'prefix',
          path: API_PREFIX,
          auth: 'required',
          handler,
        })
        // 工具能力页是**插件本地 exact 路由**：webServer 的匹配顺序是
        // exact 先于最长前缀，所以它不会被上面的前缀路由吃掉；
        // 反过来它也**绝不能**进内核白名单（§3.8.4 铁律 1）。
        const face = registerOnce(scope, scope, {
          kind: 'exact',
          path: TOOLFACE_PATH,
          auth: 'required',
          handler: createToolfaceHandler(toolface),
        })
        state.routes = {
          path: API_PREFIX,
          registered: reg.registered,
          error: reg.error ?? null,
          toolface: { path: TOOLFACE_PATH, registered: face.registered, error: face.error ?? null },
        }
        return () => {
          face.dispose()
          reg.dispose()
        }
      }, 'kharon:api-route')
    })
  }

  return () => {
    toolface.dispose()
    bootstrap.dispose()
    platform.dispose()
    bridge.dispose()
    void registry.dispose()
  }
}

/** 自检用：当前写级标记能否解析（设置页 M3 会用它显示 `L?`）。 */
export function describeLevel(description) {
  return parseLevel(description)
}
