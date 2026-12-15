/**
 * 工具面的写闸（平台原生 seam，不自造 UI）。
 *
 * 三层，各管一件事：
 *   ① `tools/pre-execute`（waterfall）：按 policy 判写级；L2/L3 返回 `ask`
 *      → 平台 pipeline 转 `ctx.get('approval').request(...)` → **平台原生审批卡**。
 *      结果 `allowed-once` 放行；`rejected` / `cancelled` / `unavailable` 各自 deny
 *      （fail-closed）。所以二次确认不需要我们做任何 UI。
 *   ② `tools.guard`（单调拒绝）：`state.denyReason` 非空时一律拒我们的工具。
 *      guard 没有 allow 结果，听众顺序无法把拒绝翻回允许。
 *   ③ `tools/result`（emit）：审计一行 `{at, tool, level, outcome}`，**不记参数**。
 *
 * 其它插件的工具一律 `next()` / `undefined` —— 只管自己贡献的工具面。
 *
 * 另外导出 `requireConfirm`：面板按钮（人点的本地路由，没有审批卡）的写级闸，
 * 与工具面共用 `policy.mjs` 的定级，但要求显式 `confirm:true`。
 */

import { decideLevel, isKharonTool, needsApproval, rawToolName } from './policy.mjs'

/** 决策缓存上限（token → level），防止长会话无限增长。 */
const DECISION_CAP = 512

function keyOfExec(exec) {
  return (exec && (exec.token ?? exec.callId)) ?? null
}

function messageOf(err) {
  return String((err && err.message) || err)
}

/**
 * @param {object} ctx
 * @param {object} deps
 * @param {{denyReason?: string|null}} deps.state     共享状态（桥/根解析失败时置 denyReason）
 * @param {(signal?: AbortSignal) => Promise<string[]>} [deps.getOnhwSteps]
 * @param {(signal?: AbortSignal) => Promise<unknown>} [deps.ensureKernel] 按需托管内核
 * @param {(args: object, signal?: AbortSignal) => Promise<{reason: string}|null>} [deps.checkEnv]
 *        DSH 侧的冗余保险：芯片环境 fail 时拒 L2/L3 的 `kharon_run`（§3.6.3）
 * @param {(line: object) => void} [deps.audit]
 * @param {{warn?: Function, info?: Function}} [deps.logger]
 * @returns {() => void} 卸载
 */
export function installGate(ctx, deps = {}) {
  const { state = {}, getOnhwSteps, ensureKernel, checkEnv, audit, logger } = deps
  const decisions = new Map()

  function remember(exec, level) {
    const key = keyOfExec(exec)
    if (key === null) return
    if (decisions.size >= DECISION_CAP) {
      const oldest = decisions.keys().next().value
      decisions.delete(oldest)
    }
    decisions.set(key, level)
  }

  function recall(exec) {
    const key = keyOfExec(exec)
    return key === null ? undefined : decisions.get(key)
  }

  const offPre = ctx.on('tools/pre-execute', async (exec, next) => {
    if (!isKharonTool(exec && exec.name)) return next()

    let decision
    try {
      // 按需托管：工具要打内核，内核不在就先拉起；拉不起来直接 deny，
      // 比让 MCP server 回一句「cockpit 不可达」更可执行。
      if (typeof ensureKernel === 'function') await ensureKernel(exec.signal)
      decision = await decideLevel({
        name: exec.name,
        args: (exec && exec.arguments) || {},
        description: exec && exec.definition ? exec.definition.description : undefined,
        getOnhwSteps,
        signal: exec && exec.signal,
      })
    }
    catch (err) {
      return { kind: 'deny', reason: `kharon 工具面未就绪：${messageOf(err)}` }
    }

    remember(exec, decision.level)

    if (!needsApproval(decision.level)) return next()

    // ★ 冗余保险（§3.6.3）：芯片环境 fail 时，连审批卡都不弹 —— 直接拒 onhw 闭环。
    //   只对 `kharon_run` 的 L2/L3 生效（build 是 L1，不查环境）；
    //   判定不出来（树读取失败 / 树里没这个工程）→ 放行，不拿 UI 数据接口抖动作理由。
    if (typeof checkEnv === 'function' && rawToolName(exec.name) === 'kharon_run') {
      let block = null
      try {
        block = await checkEnv((exec && exec.arguments) || {}, exec && exec.signal)
      }
      catch {
        block = null
      }
      if (block && block.reason) {
        return {
          kind: 'deny',
          reason: block.reason,
          displayReason: {
            zh: `${block.reason}。先到 DSH 设置页「Kharon 开发环境」看缺什么，修好再烧。`,
            en: `Kharon environment is not ready: ${block.reason}. Fix it in Settings → Kharon before flashing.`,
          },
        }
      }
    }

    const zh = decision.level === 'L3'
      ? `允许 ${exec.name} 修改工作区或安装工具吗？（L3：会写盘 / 跑 west update / 装 SDK）`
      : `允许 ${exec.name} 操作硬件吗？（L2：烧录 / 串口写 / 调试写）`
    const en = decision.level === 'L3'
      ? `Allow ${exec.name} to modify the workspace or install tools? (L3)`
      : `Allow ${exec.name} to touch hardware? (L2: flash / serial write / debug write)`

    return {
      kind: 'ask',
      reason: `${exec.name} 是 ${decision.level} 写操作（${decision.reason}）`,
      displayReason: { en, zh },
    }
  })

  const offGuard = ctx.tools.guard((exec) => {
    if (!isKharonTool(exec && exec.name)) return undefined
    if (state.denyReason) return state.denyReason
    return undefined
  })

  const offResult = ctx.on('tools/result', (exec, result) => {
    if (!isKharonTool(exec && exec.name)) return
    const key = keyOfExec(exec)
    const level = recall(exec) ?? 'L?'
    if (key !== null) decisions.delete(key)
    try {
      audit?.({
        at: new Date().toISOString(),
        tool: exec.name,
        level,
        outcome: result && result.isError ? 'error' : 'ok',
      })
    }
    catch (err) {
      logger?.warn?.(`kharon 审计写入失败：${messageOf(err)}`)
    }
  })

  return () => {
    for (const off of [offPre, offGuard, offResult]) {
      try {
        if (typeof off === 'function') off()
      }
      catch {
        /* 卸载阶段不抛 */
      }
    }
    decisions.clear()
  }
}

/**
 * 本地路由写动作的闸（**不是工具面**）：`/kharon/api/bootstrap` 的 `POST`。
 *
 * 为什么本地动作不套 `tools/pre-execute`：那条 pipeline 只覆盖 agent 的工具调用；
 * 面板里人点的按钮没有审批卡（平台原生审批的对象是 agent）。所以这里用最朴素也最
 * 不会误伤的口径：**L2/L3 必须显式带 `confirm:true`**，缺了就是 400 并说明理由 ——
 * 让「点了才知道要下载 1.4 GB」这件事不可能发生。
 *
 * ★ 定级不在这里判（唯一事实源是 `policy.mjs` 的 `LOCAL_LEVELS`），这里只负责执行。
 *
 * @param {'L0'|'L1'|'L2'|'L3'|null} level `localLevel(rel, method)`
 * @param {object} [payload] 已解析的请求体
 * @returns {null | {status: number, code: string, level: string, message: string, hint: string}}
 *          null = 放行
 */
export function requireConfirm(level, payload) {
  if (level === null) {
    return {
      status: 404,
      code: 'unknown-endpoint',
      level: 'L?',
      message: '这个本地端点没有登记写级（policy.mjs 的 LOCAL_LEVELS）',
      hint: '先在 policy.mjs 里定级，再开口子',
    }
  }
  if (!needsApproval(level)) return null
  if (payload && payload.confirm === true) return null
  return {
    status: 400,
    code: 'confirm-required',
    level,
    message: `bootstrap 是 ${level} 写操作：未经二次确认一律拒绝`,
    hint: '它会下载环境包（全量约 1.4 GB：Zephyr SDK / arm-gcc / cmake / ninja / openocd）'
      + '并写本机 kharon.local.yaml（内核 host 视图的最高优先级覆盖）；'
      + '确认后带 {"confirm":true} 重发。只想看计划用 GET（只读，不联网）。',
  }
}
