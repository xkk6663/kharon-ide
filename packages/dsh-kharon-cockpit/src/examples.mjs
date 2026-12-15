/**
 * 「首次安装 → 示例工作区」：把随内核仓的骨架落盘（`kharon examples --init`）。
 *
 * 为什么这是**插件本地端点**而不是内核端点
 * ----------------------------------------
 * 与 `bootstrap.mjs` 同一条边界：真正写盘的是内核（`services/kharon/examples.py`，
 * 骨架在 `zephyr-workspace-exp/**`），宿主只做三件事 —— 跑它、把落点与清单摊给人看、
 * 失败时把尾部与等价命令带出来。宿主自己**不复制**骨架，也不判断"哪个文件该不该写"。
 *
 * 三条纪律
 * --------
 *   ① `GET` 只读（`examples --json`，默认就是体检模式）：不写任何文件，随便点；
 *   ② `POST` 是写（L2，`policy.mjs` 的 `LOCAL_LEVELS`）：必须 `confirm:true`；
 *      内核侧**只写不存在的文件**，已存在的一律跳过（不删、不改、不合并）；
 *   ③ 写完可选重载内核（`reload:true`，默认开）：内核的 `Config.projects` 是进程内缓存，
 *      不重建就看不到新工程。重建 = 停掉本插件托管的那台内核，下一次请求按需再拉起。
 *      **有 run 在跑时重启会中断它** —— 确认卡把这句话写明白了，`reload:false` 可跳过。
 *
 * 为什么必须支持"还没有 Zephyr"：全新安装的机器上工作区目录可能压根不存在，
 * 但示例落盘不依赖 Zephyr/SDK（那归 `bootstrap --full`），所以这里只要 IDE 根可解析就跑。
 */

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { bootstrapEnv, runnerOf } from './bootstrap.mjs'
import { requireConfirm } from './gate.mjs'
import { hasWorkspaceRoot, isIdeRoot } from './kernel.mjs'
import { localLevel } from './policy.mjs'
import { readBody, sessionIdOf } from './routes.mjs'

/** 相对 `/kharon/api/` 的路径（同时是 allowlist.mjs 的本地端点键）。 */
export const EXAMPLES_PATH = 'examples'

/**
 * 骨架在本包内的位置（`files` 里已声明，npm / 市场安装都带）。
 *
 * 内核按 `KHARON_WORKSPACE_TEMPLATE` 找骨架：插件可能被装在 `node_modules` 下，
 * 那时 IDE 根里没有骨架，只有这里这一份。所以每个子进程都把路径传过去。
 */
export const TEMPLATE_DIR = fileURLToPath(new URL('../zephyr-workspace-exp', import.meta.url))

/** 等价的手工命令：面板失败时原样给人复制（与 `services/kharon/examples.py` 一致）。 */
export const MANUAL_COMMAND = 'cd kharon-ide && kharon.cmd examples --init'

/** 复制几十个小文件，30s 足够；超时按失败处理并回收进程。 */
export const TIMEOUT_MS = 30_000

function messageOf(err) {
  return String((err && err.message) || err)
}

/** 参数形状：`check` 只读体检，`init` 真写盘。 */
export function argsOf(mode) {
  return mode === 'init' ? ['--init', '--json'] : ['--json']
}

/**
 * 从子进程输出里取**最后一个 JSON 对象**。
 *
 * 内核 `--json` 只打一份 JSON，但前置的 `[kharon]` 人读行、pip/west 的告警都可能
 * 混进同一个流（stdout/stderr 合并）；所以按"最后一段能解析的 {...}"取，而不是假定整份干净。
 */
export function parsePayload(text) {
  const raw = String(text || '')
  const start = raw.lastIndexOf('\n{')
  const candidates = [start === -1 ? raw : raw.slice(start + 1)]
  // 也允许 JSON 就在第一行（无前置输出）
  const head = raw.indexOf('{')
  if (head > 0) candidates.push(raw.slice(head))
  for (const text of candidates) {
    const trimmed = text.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      return JSON.parse(trimmed)
    }
    catch {
      /* 换下一个候选 */
    }
  }
  return null
}

/** 能不能跑：只要 IDE 根对（骨架随 IDE 仓；工作区目录可以还不存在）。 */
export function probe(kernel) {
  const ideRoot = kernel && typeof kernel.ideRoot === 'string' ? kernel.ideRoot : ''
  if (ideRoot === '' || !isIdeRoot(ideRoot)) {
    return {
      ok: false,
      code: 'no-ide-root',
      hint: '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
        + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide',
    }
  }
  const workspaceRoot = (kernel && kernel.workspaceRoot) || ''
  return {
    ok: true,
    code: null,
    hint: '',
    ideRoot,
    workspaceRoot,
    workspaceReady: workspaceRoot !== '' && hasWorkspaceRoot(workspaceRoot),
  }
}

/**
 * 跑一次 `kharon examples [--init] --json`。
 *
 * @param {object} kernel `{ideRoot, workspaceRoot?, pythonPath?}`
 * @param {{mode?: 'check'|'init', spawnImpl?: Function, env?: object, timeoutMs?: number}} [opts]
 * @returns {Promise<object>} 内核 JSON（或失败描述）
 */
export function run(kernel, opts = {}) {
  const mode = opts.mode === 'init' ? 'init' : 'check'
  const info = probe(kernel)
  const at = new Date().toISOString()
  const base = {
    ok: false,
    at,
    mode,
    command: MANUAL_COMMAND,
    ideRoot: info.ideRoot || null,
    target: info.workspaceRoot || '',
  }
  if (!info.ok) {
    return Promise.resolve({ ...base, code: info.code, message: info.hint, hint: info.hint })
  }

  const spawnImpl = opts.spawnImpl || spawn
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : TIMEOUT_MS

  return new Promise((resolve) => {
    let settled = false
    let buf = ''
    let timer = null
    const finish = (payload) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(payload)
    }
    const tail = () => buf.split(/\r?\n/).filter((l) => l.trim() !== '').slice(-8)

    let child
    try {
      child = spawnImpl(runnerOf(kernel), ['-u', '-m', 'kharon', 'examples', ...argsOf(mode)], {
        cwd: info.ideRoot,
        env: {
          ...(opts.env || bootstrapEnv(kernel)),
          // 骨架随包发布：插件装在 node_modules 时 IDE 根里没有它，必须显式告诉内核
          KHARON_WORKSPACE_TEMPLATE: TEMPLATE_DIR,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    }
    catch (err) {
      return finish({ ...base, code: 'spawn-failed', message: `启动 kharon examples 失败：${messageOf(err)}` })
    }

    const onData = (chunk) => {
      buf += String(chunk)
      // 输出上限：示例清单最多几百行，2MB 足够，防某个死循环把内存吃满。
      if (buf.length > 2 * 1024 * 1024) buf = buf.slice(-1024 * 1024)
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on?.('error', (err) => {
      finish({ ...base, code: 'spawn-failed', message: `启动 kharon examples 失败：${messageOf(err)}`, lines: tail() })
    })
    child.once?.('exit', (code) => {
      const rc = Number.isFinite(code) ? code : -1
      const payload = parsePayload(buf)
      if (!payload) {
        return finish({
          ...base,
          code: 'bad-output',
          message: `kharon examples 没给出可解析的 JSON（退出码 ${rc}）`,
          hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
          lines: tail(),
        })
      }
      // 内核 JSON 是事实源：只补宿主关心的几个字段，不重算它的 counts
      finish({
        ...payload,
        at: payload.at || at,
        mode,
        command: payload.command || MANUAL_COMMAND,
        ideRoot: payload.template?.dir ? info.ideRoot : (payload.ideRoot || info.ideRoot),
        code: rc === 0 ? null : rc,
        lines: tail(),
        workspaceReady: info.workspaceReady,
      })
    })

    timer = setTimeout(() => {
      try {
        child.kill()
      }
      catch {
        /* 已退出 */
      }
      finish({
        ...base,
        code: 'timeout',
        message: `kharon examples 超时（${Math.round(timeoutMs / 1000)}s）`,
        hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
        lines: tail(),
      })
    }, timeoutMs)
  })
}

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

/** 根解析失败时的兜底提示（与 routes.mjs 的 503 口径一致）。 */
const NO_ROOT_HINT = '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
  + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide'

/**
 * `/kharon/api/examples` 的本地 handler（**不转发内核**）。
 *
 * | 方法 | 入参 | 出参 |
 * |---|---|---|
 * | `GET` | 无 | `{ok, mode:'check', target, template, examples[], rows[], counts}` |
 * | `POST` | `{confirm:true, reload?:boolean}` | 同上 + `{created, skipped, createdFiles[], skippedFiles[], reload}` |
 *
 * `GET` 恒 200：`ok:false` 是**可展示状态**（骨架不在 / IDE 根不对），不是协议错误。
 * 4xx 只用于协议错误（缺 confirm）。
 *
 * @param {object} deps
 * @param {(sessionId?: string) => Promise<object>} deps.resolveKernel
 * @param {(sessionId?: string) => Promise<object>} [deps.restartKernel] 写完重载内核（可选）
 * @param {{warn?: Function}} [deps.logger]
 */
export function createExamplesHandler(deps) {
  const { resolveKernel, restartKernel, logger } = deps

  return async function handle(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    const url = new URL(req.url || '/', 'http://dsh.internal')
    const level = localLevel(EXAMPLES_PATH, method)
    if (level === null) {
      return sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: `不支持的方法：${method}` })
    }
    const sessionId = sessionIdOf(req, url)

    let kernel
    try {
      kernel = await resolveKernel(sessionId)
    }
    catch (err) {
      return sendJson(res, 503, { ok: false, code: 'no-ide-root', message: messageOf(err), hint: NO_ROOT_HINT })
    }
    if (!kernel || kernel.ok === false) {
      return sendJson(res, 200, {
        ok: false,
        at: new Date().toISOString(),
        mode: 'check',
        code: 'no-ide-root',
        message: (kernel && kernel.hint) || NO_ROOT_HINT,
        hint: (kernel && kernel.hint) || NO_ROOT_HINT,
        command: MANUAL_COMMAND,
        template: { dir: '', ok: false },
        target: '',
        examples: [],
        rows: [],
        counts: { files: 0, new: 0, existing: 0 },
      })
    }

    if (method === 'GET') {
      try {
        return sendJson(res, 200, await run(kernel, { mode: 'check' }))
      }
      catch (err) {
        logger?.warn?.(`kharon examples 体检失败：${messageOf(err)}`)
        return sendJson(res, 200, {
          ok: false,
          at: new Date().toISOString(),
          mode: 'check',
          code: 'check-failed',
          message: messageOf(err),
          hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
          command: MANUAL_COMMAND,
        })
      }
    }

    // ── POST：写级闸（L2：往工作区写源码文件） ──────────────────────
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

    const refusal = requireConfirm(level, payload)
    if (refusal) return sendJson(res, refusal.status, { ok: false, ...refusal, command: MANUAL_COMMAND })

    let result
    try {
      result = await run(kernel, { mode: 'init' })
    }
    catch (err) {
      logger?.warn?.(`kharon examples 落盘失败：${messageOf(err)}`)
      return sendJson(res, 200, {
        ok: false,
        at: new Date().toISOString(),
        mode: 'init',
        code: 'init-failed',
        message: messageOf(err),
        hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
        command: MANUAL_COMMAND,
      })
    }

    // 内核的工程清单是进程内缓存：写了新 yaml 要重建 Config 才看得见。
    // 重建 = 停掉本插件托管的那台内核（下一次请求按需拉起）；有 run 在跑时会被中断，
    // 所以客户端可以先 `reload:false` 跳过这一下。
    let reload = { attempted: false, ok: false, reason: '' }
    if (result.ok !== false && payload.reload !== false && typeof restartKernel === 'function') {
      reload.attempted = true
      try {
        const out = await restartKernel(sessionId)
        reload.ok = out ? out.ok !== false : true
        reload.reason = (out && out.reason) || ''
      }
      catch (err) {
        reload.reason = messageOf(err)
        logger?.warn?.(`kharon 内核重载失败：${reload.reason}`)
      }
    }
    return sendJson(res, 200, { ...result, reload })
  }
}
