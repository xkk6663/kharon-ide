/**
 * MCP 桥：把 kharon 自带的 MCP server 接进 DSH 的工具面。
 *
 * 契约唯一事实源 = `kharon-ide/services/kharon_mcp/server.py`（12 个工具）。
 * DSH 侧**一个 `defineTool` 都不写** —— 其它 MCP 客户端直连同一个 server，
 * 拿到的 `tools/list` 逐字一致，两侧能力相同（只有名字多一层 `mcp__kharon__` 前缀）。
 *
 * 三条纪律：
 *   ① 恒带 `--no-autostart`：kharon MCP 默认会自己拉起 cockpit（`server.py` 的
 *      `autostart=True`）。cockpit 只归插件托管（kernel.mjs），两个拥有者会抢 8334。
 *   ② 名字冲突不崩：`register` 遇同名抛 `already configured or registered`，
 *      所以先 `list()` 探 —— 同名且在提供工具 → 复用那一台；同名但 disabled/failed →
 *      不能注册，改用兜底原生工具。
 *   ③ 桥在 → 原生兜底工具必须下线（永不双面并存）。
 */

import { FALLBACK_TOOLS } from './policy.mjs'

export const SERVER_NAME = 'kharon'

/** 这些状态下同名 server 已经在（或即将）提供工具，按「复用」处理。 */
const REUSABLE_STATES = new Set([
  'connected',
  'connecting',
  'reconnecting',
  'waiting-credentials',
  'waiting-authorization',
])

function messageOf(err) {
  return String((err && err.message) || err)
}

/**
 * @param {object} deps
 * @param {{bridge?: object|null, fallback?: boolean}} deps.state 共享状态（设置页读它）
 * @param {() => object} deps.buildEntry   返回 `McpServerRegistration`
 * @param {() => Array<() => void>} deps.registerFallback 注册兜底原生工具，返回 disposer 数组
 * @param {{warn?: Function, info?: Function}} [deps.logger]
 */
export function createBridge(deps) {
  const { state, buildEntry, registerFallback, logger } = deps
  let disposeServer = null
  let fallback = []
  let fallbackGen = 0
  let fallbackPending = null
  let disposed = false

  function isProviding() {
    const mode = state.bridge && state.bridge.mode
    return mode === 'registered' || mode === 'reuse'
  }

  function dropFallback() {
    // 代数 +1：让还在 in-flight 的注册结果作废（桥可能刚好在这期间接上）。
    fallbackGen += 1
    fallbackPending = null
    for (const off of fallback) {
      try {
        off?.()
      }
      catch {
        /* 卸载阶段不抛 */
      }
    }
    fallback = []
    state.fallback = false
  }

  /**
   * 桥没在提供工具时才允许兜底；桥在就立刻下线（永不双面）。
   * `registerFallback` 可以同步返回 disposer 数组，也可以返回 Promise（懒加载平台包时）。
   * @returns {Promise<void>|undefined}
   */
  function syncFallback() {
    if (disposed) return undefined
    if (isProviding()) {
      dropFallback()
      return undefined
    }
    if (fallback.length > 0 || fallbackPending) return fallbackPending || undefined

    const gen = ++fallbackGen
    const settle = (disposers) => {
      const list = Array.isArray(disposers) ? disposers : []
      // 期间桥接上了 / 被卸载 / 又同步过一次 → 这批结果作废，立刻摘掉。
      if (disposed || gen !== fallbackGen || isProviding()) {
        for (const off of list) {
          try {
            off?.()
          }
          catch {
            /* 卸载阶段不抛 */
          }
        }
        state.fallback = false
        return
      }
      fallback = list
      state.fallback = fallback.length > 0
    }

    let result
    try {
      result = registerFallback()
    }
    catch (err) {
      logger?.warn?.(`kharon 兜底工具注册失败：${messageOf(err)}`)
      state.fallback = false
      return undefined
    }

    if (result && typeof result.then === 'function') {
      fallbackPending = result
        .then(settle, (err) => {
          logger?.warn?.(`kharon 兜底工具注册失败：${messageOf(err)}`)
          state.fallback = false
        })
        .finally(() => {
          fallbackPending = null
        })
      return fallbackPending
    }

    settle(result)
    return undefined
  }

  /**
   * 在 `ctx.inject(['mcpManager'], …)` 的回调里调用。
   * @param {{mcpManager: object}} scope
   * @returns {() => void} 该 fiber 的清理函数
   */
  function attach(scope) {
    const mgr = scope && scope.mcpManager
    if (!mgr) {
      state.bridge = { mode: 'unavailable', error: 'mcp-manager 不在场' }
      syncFallback()
      return () => {}
    }

    let existing = null
    try {
      existing = (mgr.list() || []).find((s) => s && s.name === SERVER_NAME) || null
    }
    catch (err) {
      logger?.warn?.(`kharon MCP list() 失败：${messageOf(err)}`)
    }

    const existingState = existing && existing.status ? existing.status.state : null
    if (existing && REUSABLE_STATES.has(existingState)) {
      state.bridge = { mode: 'reuse', name: SERVER_NAME, state: existingState }
      syncFallback()
      return () => {
        state.bridge = null
        dropFallback()
      }
    }

    try {
      disposeServer = mgr.register(SERVER_NAME, buildEntry())
      state.bridge = { mode: 'registered', name: SERVER_NAME }
    }
    catch (err) {
      state.bridge = { mode: 'failed', name: SERVER_NAME, error: messageOf(err) }
      logger?.warn?.(`kharon MCP 桥注册失败：${state.bridge.error}`)
    }
    syncFallback()

    // ★ 撤桥时**不重新注册兜底**：这个 disposer 在「mcp-manager 离场」和「插件卸载」两种
    //   场景都会跑，卸载期再注册一遍会留下孤儿工具。运行中 manager 消失时工具面宁可空着，
    //   由设置页（M4）显式「重新接桥」再调 syncFallback()。
    return () => {
      const off = disposeServer
      disposeServer = null
      try {
        off?.()
      }
      catch {
        /* 卸载阶段不抛 */
      }
      state.bridge = null
      dropFallback()
    }
  }

  return {
    attach,
    syncFallback,
    /** 供设置页/自检读取的快照（不自报工具清单 —— 清单以 `ctx.tools.getAll()` 为准）。 */
    snapshot() {
      return {
        server: SERVER_NAME,
        bridge: state.bridge ? { ...state.bridge } : null,
        fallback: state.fallback === true,
        fallbackTools: [...FALLBACK_TOOLS],
      }
    },
    dispose() {
      disposed = true
      const off = disposeServer
      disposeServer = null
      try {
        off?.()
      }
      catch {
        /* 卸载阶段不抛 */
      }
      dropFallback()
      state.bridge = null
    },
  }
}
