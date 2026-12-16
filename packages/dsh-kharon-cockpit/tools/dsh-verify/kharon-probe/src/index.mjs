/**
 * dsh-kharon-probe —— 一次性只读探针（验证 M1 真机四件事里能在无 UI 运行时里验的部分）。
 *
 * 做：等 MCP 桥把工具挂上 → 读 `ctx.tools.getAll()` / `ctx.mcpManager.list()` /
 *     审批服务是否在场 / 8334 是否有 cockpit → 用插件自己的 policy 解析写级（并模拟"抹掉标记"）
 *     → 写 JSON → 立刻退出进程。
 * 不做：不注册工具、不改配置、不调工具、不起进程、不弹审批。
 */

import fs from 'node:fs'
import path from 'node:path'

export const name = 'dsh-kharon-probe'

/** cordis：没声明 inject 就读 `ctx.tools` 会直接抛 "cannot get property without inject"。 */
export const inject = ['tools']

const OUT = process.env.KHARON_PROBE_OUT
  || 'C:/Users/xiao1/Desktop/ELAB/kharon/.work/dsh-verify/probe.json'
const POLICY_URL = process.env.KHARON_POLICY_URL
  || 'file:///C:/Users/xiao1/Desktop/ELAB/kharon/kharon-ide/packages/dsh-kharon-cockpit/src/policy.mjs'
const WAIT_MS = Number(process.env.KHARON_PROBE_WAIT_MS) > 0 ? Number(process.env.KHARON_PROBE_WAIT_MS) : 45_000
const EXPECT = 13

function safe(fn, fallback) {
  try {
    return fn()
  }
  catch (err) {
    return { __error: String((err && err.message) || err) }
  }
}

async function probeOnce(ctx, policy) {
  const all = ctx.tools.getAll()
  const bridged = all.filter(t => t.name.startsWith('mcp__kharon__'))
  const native = all.filter(t => /^kharon_/.test(t.name))
  const mcpManager = ctx.get('mcpManager')
  const servers = mcpManager && typeof mcpManager.list === 'function' ? safe(() => mcpManager.list(), []) : null

  let cockpit = null
  try {
    const res = await fetch('http://127.0.0.1:8334/api/capabilities', { signal: AbortSignal.timeout(3000) })
    cockpit = { reachable: res.ok, status: res.status }
  }
  catch (err) {
    cockpit = { reachable: false, error: String((err && err.message) || err) }
  }

  const tools = bridged.map((t) => {
    const description = typeof t.description === 'string' ? t.description : ''
    const level = policy ? safe(() => policy.parseLevel(description), null) : null
    const stripped = description.replace(/【只读】|【写 L1】|【写 L2】|【写 L3】/g, '')
    const levelIfStripped = policy ? safe(() => policy.parseLevel(stripped), null) : null
    return {
      name: t.name,
      raw: policy ? safe(() => policy.rawToolName(t.name), null) : null,
      descLen: description.length,
      descHead: description.slice(0, 90),
      level,
      levelIfMarkerStripped: levelIfStripped,
      paramKeys: t.parameters && t.parameters.properties
        ? Object.keys(t.parameters.properties)
        : [],
    }
  })

  // 闸的真实判定（decideLevel）：原描述 vs 抹掉标记，以及按 args 细化的几条关键路径
  const onhw = ['flash', 'debug_verify', 'monitor']
  const decide = async (name, description, args = {}) => {
    if (!policy) return null
    try {
      const r = await policy.decideLevel({
        name,
        args,
        description,
        getOnhwSteps: async () => onhw,
      })
      return `${r.level}/${r.reason}`
    }
    catch (err) {
      return `__error ${String((err && err.message) || err)}`
    }
  }
  const byRaw = new Map(bridged.map(t => [policy ? policy.rawToolName(t.name) : t.name, t]))
  const gate = {}
  for (const [raw, t] of byRaw) {
    const description = typeof t.description === 'string' ? t.description : ''
    const stripped = description.replace(/【只读】|【写 L1】|【写 L2】|【写 L3】/g, '')
    gate[raw] = {
      asIs: await decide(t.name, description),
      markerStripped: await decide(t.name, stripped),
    }
  }
  gate.__refine = {
    'run(steps=build)': await decide('mcp__kharon__kharon_run', byRaw.get('kharon_run')?.description, { steps: 'build' }),
    'run(steps=flash)': await decide('mcp__kharon__kharon_run', byRaw.get('kharon_run')?.description, { steps: 'flash' }),
    'ensure(apply)': await decide('mcp__kharon__kharon_ensure', byRaw.get('kharon_ensure')?.description, { apply: true }),
    'ensure(查询)': await decide('mcp__kharon__kharon_ensure', byRaw.get('kharon_ensure')?.description, {}),
    'serial(console)': await decide('mcp__kharon__kharon_serial', byRaw.get('kharon_serial')?.description, { action: 'console' }),
    'serial(write)': await decide('mcp__kharon__kharon_serial', byRaw.get('kharon_serial')?.description, { action: 'write' }),
    'debug(registers)': await decide('mcp__kharon__kharon_debug', byRaw.get('kharon_debug')?.description, { action: 'registers' }),
    'debug(open)': await decide('mcp__kharon__kharon_debug', byRaw.get('kharon_debug')?.description, { action: 'open' }),
  }

  return {
    totalTools: all.length,
    bridgedCount: bridged.length,
    nativeFallbackCount: native.length,
    nativeFallbackNames: native.map(t => t.name),
    mcpServers: servers,
    approvalService: Boolean(ctx.get('approval')),
    webServerService: Boolean(ctx.get('webServer')),
    cockpit,
    tools,
    gate,
  }
}

export function apply(ctx) {
  let policy = null
  const started = Date.now()
  let finished = false

  const finish = async (reason) => {
    if (finished) return
    finished = true
    clearInterval(timer)
    const snapshot = await probeOnce(ctx, policy).catch(err => ({ __error: String(err) }))
    const payload = {
      at: new Date().toISOString(),
      reason,
      waitedMs: Date.now() - started,
      cwd: process.cwd(),
      env: {
        IDE_ROOT: process.env.IDE_ROOT ?? null,
        ELAB_ROOT: process.env.ELAB_ROOT ?? null,
        WORKSPACE_ROOTS: process.env.WORKSPACE_ROOTS ?? null,
        DSH_PERMISSION_MODE: process.env.DSH_PERMISSION_MODE ?? null,
      },
      policyLoaded: Boolean(policy),
      ...snapshot,
    }
    try {
      fs.mkdirSync(path.dirname(OUT), { recursive: true })
      fs.writeFileSync(OUT, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
      console.log(`[kharon-probe] wrote ${OUT} (${reason})`)
    }
    catch (err) {
      console.error(`[kharon-probe] 写文件失败：${err}`)
    }
    // 立刻退出：验证只需要"启动后工具面长什么样"，不需要跑任务。
    setTimeout(() => process.exit(0), 200)
  }

  const timer = setInterval(() => {
    void (async () => {
      try {
        if (!policy) {
          policy = await import(POLICY_URL).catch(() => null)
        }
        const bridged = ctx.tools.getAll().filter(t => t.name.startsWith('mcp__kharon__'))
        if (bridged.length >= EXPECT) {
          // 再等一拍，让 mcpManager.list() 的状态稳定下来
          setTimeout(() => void finish(`桥已挂上 ${bridged.length} 个工具`), 1500)
          return
        }
        if (Date.now() - started > WAIT_MS) {
          void finish(`超时 ${WAIT_MS}ms，只看到 ${bridged.length} 个桥工具`)
        }
      }
      catch (err) {
        // 上下文被卸载（应用自己收摊）时不要把整个 load 打成 fatal
        void finish(`轮询出错：${String((err && err.message) || err)}`)
      }
    })()
  }, 500)

  return () => {
    clearInterval(timer)
  }
}
