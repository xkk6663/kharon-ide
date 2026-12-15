/**
 * 「首次打开 → 一键准备环境」：把内核的 `kharon bootstrap` 做成面板可点的动作。
 *
 * 三条边界（写死在代码里，不靠注释约束）：
 *   ① **只读的 `plan` 可以直接调**：它是 `bootstrap --full --dry-run`，内核自带
 *      「不发网络请求、不写任何文件」的保证；**会写盘的 `start` 必须由调用方先过写级闸**
 *      （`POST` 要求 `confirm:true`，定级见 `policy.mjs` 的 `LOCAL_LEVELS` = L2）。
 *   ② **不重写内核的引导逻辑**：venv / west 工作区 / 环境包下载 / sha256 校验 / 解压 /
 *      写 `kharon.local.yaml` 全在内核（`services/kharon/bootstrap.py` + `envpacks.json`），
 *      宿主只负责「跑它、把逐行进度摊给人看、失败时把尾部与退出码带出来」。
 *   ③ **一次只跑一轮**：约 1.4 GB 下载 + 写本机配置，两轮并发只会互相踩 `env-state.json`
 *      与 `kharon.local.yaml`。第二轮的 `start` 返回 `busy`（带当前 job 的 id 与尾部）。
 *
 * 进度：子进程 stdout/stderr **合并**进同一个环形缓冲（最近 `TAIL_LINES` 行，写法与
 * `cockpit.mjs` / `kernel.mjs` 的 tail 一致）；非 0 退出码 = 失败。Windows 上按进程树
 * 回收用 `taskkill /PID <pid> /T /F`（同 `kernel.mjs`），非 Windows 退化为 SIGTERM。
 *
 * ★ 关于 Zephyr SDK：清单里那条 `install: manual`（`.7z`）只做下载 + 校验，**必须人工
 *   运行安装器**。这里如实把它列进 `packs.manual`，不假装「一键准备」已经装完。
 */

import { spawn } from 'node:child_process'
import path from 'node:path'
import { requireConfirm } from './gate.mjs'
import { hasWorkspaceRoot, isIdeRoot, venvPython } from './kernel.mjs'
import { localLevel } from './policy.mjs'
import { deriveWorkspaceRoot } from './roots.mjs'
import { readBody, sessionIdOf } from './routes.mjs'

/** 相对 `/kharon/api/` 的路径（同时是 allowlist.mjs 的本地端点键）。 */
export const BOOTSTRAP_PATH = 'bootstrap'

/** 环形缓冲上限：面板只看尾部，保留整份输出只会把内存交给「下载进度行」。 */
export const TAIL_LINES = 200

/** `--dry-run` 是只读的，20s 足够；超时按失败处理并回收进程树。 */
export const PLAN_TIMEOUT_MS = 20_000

/** 离线声明：置 1 时拒绝启动任何下载（`plan` 不受影响）。 */
export const OFFLINE_ENV = 'KHARON_OFFLINE'

/** 等价的手工命令：面板失败时原样给人复制，不让人猜。 */
export const MANUAL_COMMAND = 'cd kharon-ide && kharon.cmd bootstrap --full'

/** `--full` = venv + west 工作区 + 环境包（SDK / arm-gcc / cmake / ninja / openocd）。 */
export const BOOTSTRAP_ARGS = Object.freeze(['--full'])

function messageOf(err) {
  return String((err && err.message) || err)
}

function createState() {
  return { lines: [], lineCount: 0 }
}

function pushLine(state, line) {
  state.lineCount += 1
  state.lines.push(line)
  while (state.lines.length > TAIL_LINES) state.lines.shift()
}

/** `KHARON_OFFLINE=1` → 本机已声明离线（不联网、不下载）。 */
export function isOffline(env = process.env) {
  return String((env && env[OFFLINE_ENV]) ?? '').trim() === '1'
}

/**
 * 跑 bootstrap 用的解释器。
 *
 * 顺序与 `kernel.mjs` / `kharon.cmd` 一致：显式给的 → kharon 自己的 venv →
 * `%PATH%` 上的 `python`（**首次**跑必然走第三条：venv 正是 bootstrap 要创建的东西，
 * 内核自己也用 `sys.executable -m venv` 从当前解释器建 venv）。
 */
export function runnerOf(kernel) {
  const explicit = kernel && typeof kernel.pythonPath === 'string' ? kernel.pythonPath.trim() : ''
  if (explicit !== '') return explicit
  const venv = venvPython((kernel && kernel.ideRoot) || '')
  if (venv) return venv
  return process.platform === 'win32' ? 'python' : 'python3'
}

/** 子进程环境：与 `createKernelHost` 同一套（PYTHONPATH / IDE_ROOT / 编码）。 */
export function bootstrapEnv(kernel, base = process.env) {
  const env = { ...base }
  const ideRoot = String((kernel && kernel.ideRoot) || '')
  const pypath = [path.join(ideRoot, 'services'), ideRoot]
  if (env.PYTHONPATH) pypath.push(env.PYTHONPATH)
  env.PYTHONPATH = pypath.join(path.delimiter)
  env.ELAB_ROOT = ideRoot
  env.IDE_ROOT = ideRoot
  if (kernel && kernel.workspaceRoot) {
    // 显式工作区根：内核读 `ZEPHYR_ROOT`，DSH 侧通用契约读 `WORKSPACE_ROOTS`，两个都给。
    env.ZEPHYR_ROOT = kernel.workspaceRoot
    env.WORKSPACE_ROOTS = kernel.workspaceRoot
  }
  env.ELAB_HOST = env.ELAB_HOST || 'kharon'
  env.PYTHONIOENCODING = 'utf-8'
  env.PYTHONUNBUFFERED = '1'
  return env
}

/** 按进程树回收（Windows 上等价于 Job Object，见 `kernel.mjs` 的说明）。 */
function killTree(proc, spawnImpl) {
  if (!proc || proc.exitCode !== null) return
  if (process.platform === 'win32') {
    try {
      const tk = spawnImpl('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
      tk.on?.('error', () => {})
      tk.on?.('exit', () => {})
    }
    catch {
      /* 已退出 */
    }
    return
  }
  try {
    proc.kill('SIGTERM')
  }
  catch {
    /* 已退出 */
  }
}

/**
 * 判断「这套环境能不能跑 bootstrap」。
 *
 * 只做**文件系统判据**（不 spawn、不联网）：IDE 根标记 + 解释器 + 工作区标记，
 * 与 `kernel.mjs` 的 `isIdeRoot` / `venvPython` / `roots.mjs` 的派生同一套事实，
 * 所以面板、内核托管、设置页看到的是同一个根。
 *
 * @param {{ideRoot?: string, workspaceRoot?: string|null, pythonPath?: string}} kernel
 * @returns {{
 *   ok: boolean, code: string|null, hint: string, ideRoot: string|null,
 *   runner: string|null, python: {ok: boolean, path: string},
 *   workspace: {ok: boolean, path: string}, offline: boolean,
 *   rows: Array<{id: string, label: string, ok: boolean, detail: string}>,
 * }}
 */
export function probe(kernel) {
  const ideRoot = kernel && typeof kernel.ideRoot === 'string' ? kernel.ideRoot : ''
  const offline = isOffline()

  if (ideRoot === '' || !isIdeRoot(ideRoot)) {
    const hint = '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
      + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide'
    return {
      ok: false,
      code: 'no-ide-root',
      hint,
      ideRoot: ideRoot === '' ? null : ideRoot,
      runner: null,
      python: { ok: false, path: '' },
      workspace: { ok: false, path: '' },
      offline,
      rows: [
        {
          id: 'kernel',
          label: '内核',
          ok: false,
          detail: '找不到 IDE 根（无 services/elab/core/config.py）',
          fix: '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide',
        },
        { id: 'python', label: 'Python', ok: false, detail: '—', fix: '先解决内核那一行' },
        { id: 'workspace', label: '工作区', ok: false, detail: '—', fix: '先解决内核那一行' },
      ],
    }
  }

  const venv = venvPython(ideRoot)
  const runner = runnerOf(kernel)
  const workspaceRoot = (kernel && kernel.workspaceRoot) || deriveWorkspaceRoot(ideRoot)
  const wsReady = hasWorkspaceRoot(workspaceRoot)
  const venvHint = path.join('.deps', 'venv', process.platform === 'win32' ? 'Scripts' : 'bin')

  return {
    ok: true,
    code: null,
    hint: '',
    ideRoot,
    runner,
    python: { ok: Boolean(venv), path: venv || '' },
    workspace: { ok: wsReady, path: workspaceRoot },
    offline,
    rows: [
      { id: 'kernel', label: '内核', ok: true, detail: `IDE 根 ${ideRoot}`, fix: '' },
      {
        id: 'python',
        label: 'Python',
        ok: Boolean(venv),
        detail: venv || `缺 ${path.join(ideRoot, venvHint)}（一键准备会创建）`,
        // 缺什么 → 修法写在同一行：面板不用让人去猜该跑哪条命令
        fix: venv ? '' : '一键准备（kharon.cmd bootstrap --full）',
      },
      {
        id: 'workspace',
        label: '工作区',
        ok: wsReady,
        detail: wsReady ? workspaceRoot : `${workspaceRoot}（缺 .west/config）`,
        fix: wsReady ? '' : '一键准备（kharon.cmd bootstrap --full）',
      },
    ],
  }
}

/**
 * 解析 `bootstrap --full --dry-run` 的逐行输出（纯函数，测试直接用）。
 *
 * 只认内核**自己打印的形状**，不猜：
 *   `  [ok] venv       <path>` / `  [!!] workspace  <path>`
 *   `[kharon] 环境包 win32-x64 → <root>（5 个工具，全量约 1381 MB）`
 *   `  - arm-gcc 13.3.1  已装=否 需下载=是（约 300 MB）`
 *   `      落点: …（需人工运行安装器）`
 */
export function parsePlan(lines) {
  const out = {
    channel: '',
    steps: {},
    packs: { total: 0, ready: 0, needDownload: 0, downloadMB: 0, pendingMB: 0, manual: [], rows: [] },
  }
  let last = null
  for (const raw of lines || []) {
    const text = String(raw)

    const channel = text.match(/通道=([A-Za-z]+)/)
    if (channel) out.channel = channel[1].toLowerCase()

    const total = text.match(/全量约\s*(\d+)\s*MB/)
    if (total) out.packs.downloadMB = Number(total[1])

    const step = text.match(/^\s+\[(ok|!!)\]\s+(\S+)\s+(.+)$/)
    if (step) {
      // 同名步骤只留第一条（`venv` / `workspace` 是本模块关心的两条）。
      if (out.steps[step[2]] === undefined) {
        out.steps[step[2]] = { ready: step[1] === 'ok', detail: step[3].trim() }
      }
      continue
    }

    const row = text.match(/^\s{2}-\s+(\S+)\s+(\S+)\s+已装=(是|否)\s+需下载=(是|否)\s*（约\s*(\d+)\s*MB）/)
    if (row) {
      last = {
        id: row[1],
        version: row[2],
        installed: row[3] === '是',
        needsDownload: row[4] === '是',
        sizeMB: Number(row[5]),
        manual: false,
        url: '',
        dest: '',
      }
      out.packs.rows.push(last)
      continue
    }

    if (last === null) continue

    const url = text.match(/^\s+url\s*:\s*(.+)$/)
    if (url) {
      // 内核在清单缺直链时打印 `url : (清单缺 url)`；那不是 URL，别当链接给出去。
      const value = url[1].trim()
      last.url = value.startsWith('(') ? '' : value
      continue
    }

    const dest = text.match(/^\s+落点:\s*(.+)$/)
    if (dest) {
      const manual = /需人工运行安装器/.test(dest[1])
      last.dest = dest[1].replace(/（需人工运行安装器）\s*$/, '').trim()
      last.manual = manual
      if (manual && !out.packs.manual.includes(last.id)) out.packs.manual.push(last.id)
    }
  }

  out.packs.total = out.packs.rows.length
  out.packs.ready = out.packs.rows.filter((r) => r.installed).length
  out.packs.needDownload = out.packs.rows.filter((r) => r.needsDownload).length
  out.packs.pendingMB = out.packs.rows
    .filter((r) => r.needsDownload)
    .reduce((sum, r) => sum + (Number.isFinite(r.sizeMB) ? r.sizeMB : 0), 0)
  if (out.packs.downloadMB === 0) out.packs.downloadMB = out.packs.pendingMB
  return out
}

function spawnBootstrap(kernel, args, { spawnImpl = spawn, env, state } = {}) {
  const st = state || createState()
  const child = spawnImpl(runnerOf(kernel), ['-u', '-m', 'kharon', 'bootstrap', ...args], {
    cwd: kernel.ideRoot,
    env: env || bootstrapEnv(kernel),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  // stdout / stderr **合并**进同一个缓冲：顺序就是人眼在终端里看到的顺序。
  const onData = (buf) => {
    for (const line of String(buf).split(/\r?\n/)) {
      if (line.trim() === '') continue
      pushLine(st, line)
    }
  }
  child.stdout?.on('data', onData)
  child.stderr?.on('data', onData)
  return { child, state: st }
}

/** 跑一次并等它结束（`plan` 用；带超时与进程树回收）。 */
function runOnce(kernel, args, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : PLAN_TIMEOUT_MS
  const spawnImpl = opts.spawnImpl || spawn
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let boot = null
    let timer = null

    const finish = (code, error = '') => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve({
        code,
        timedOut,
        error,
        lines: boot ? [...boot.state.lines] : [],
        lineCount: boot ? boot.state.lineCount : 0,
      })
    }

    try {
      boot = spawnBootstrap(kernel, args, { spawnImpl, env: opts.env })
    }
    catch (err) {
      finish(-1, `启动 bootstrap 失败：${messageOf(err)}`)
      return
    }

    boot.child.on?.('error', (err) => finish(-1, `启动 bootstrap 失败：${messageOf(err)}`))
    boot.child.once?.('exit', (code) => finish(Number.isFinite(code) ? code : -1))

    timer = setTimeout(() => {
      timedOut = true
      killTree(boot.child, spawnImpl)
      // 被杀之后应当很快 exit；万一不 exit，兜底给调用方一个结果（不再等）。
      const guard = setTimeout(() => finish(-1, `超时（${timeoutMs}ms）`), 2000)
      guard.unref?.()
    }, timeoutMs)
    timer.unref?.()
  })
}

/**
 * 只读计划：`bootstrap --full --dry-run`。
 *
 * @param {object} kernel `{ideRoot, workspaceRoot?, pythonPath?}`
 * @param {{spawnImpl?: Function, timeoutMs?: number, env?: object}} [opts]
 */
export async function plan(kernel, opts = {}) {
  const info = probe(kernel)
  const at = new Date().toISOString()
  const packs = { total: 0, ready: 0, needDownload: 0, downloadMB: 0, pendingMB: 0, manual: [], rows: [] }

  if (!info.ok) {
    return {
      ok: false,
      at,
      code: info.code,
      message: info.hint,
      hint: info.hint,
      command: MANUAL_COMMAND,
      ideRoot: info.ideRoot,
      offline: info.offline,
      status: {
        ok: false,
        rows: [...info.rows, { id: 'packs', label: '环境包', ok: false, detail: '内核未就绪，未取计划' }],
      },
      plan: { lines: [], lineCount: 0, code: null, timedOut: false, channel: '', steps: {}, packs },
    }
  }

  const run = await runOnce(kernel, [...BOOTSTRAP_ARGS, '--dry-run'], opts)
  const parsed = parsePlan(run.lines)
  const ok = run.code === 0 && !run.timedOut

  // 四行状态：前三行优先用**内核自己打印的**那一行（它是事实），拿不到才回落到 host 侧判据。
  const venvStep = parsed.steps.venv
  const wsStep = parsed.steps.workspace
  const rows = [
    info.rows[0],
    venvStep
      ? { id: 'python', label: 'Python', ok: venvStep.ready, detail: venvStep.detail }
      : info.rows[1],
    wsStep
      ? { id: 'workspace', label: '工作区', ok: wsStep.ready, detail: wsStep.detail }
      : info.rows[2],
    {
      id: 'packs',
      label: '环境包',
      ok: ok && parsed.packs.needDownload === 0 && parsed.packs.manual.length === 0,
      detail: ok
        ? `${parsed.packs.ready}/${parsed.packs.total} 就绪`
          + (parsed.packs.needDownload > 0 ? ` · 待下载 ${parsed.packs.needDownload}（约 ${parsed.packs.pendingMB} MB）` : '')
          + (parsed.packs.manual.length > 0 ? ` · ${parsed.packs.manual.length} 个需人工运行安装器` : '')
        : `计划读取失败（退出码 ${run.code}）`,
      fix: 'kharon.cmd bootstrap --full（Zephyr SDK 是 .7z，装完还要手动跑安装器）',
    },
  ]

  const body = {
    ok,
    at,
    command: MANUAL_COMMAND,
    ideRoot: info.ideRoot,
    offline: info.offline,
    status: { ok: rows.every((r) => r.ok), rows },
    plan: {
      lines: run.lines,
      lineCount: run.lineCount,
      code: run.code,
      timedOut: run.timedOut,
      channel: parsed.channel,
      steps: parsed.steps,
      packs: parsed.packs,
    },
  }
  if (!ok) {
    body.message = run.timedOut
      ? `计划读取超时（${PLAN_TIMEOUT_MS / 1000}s）`
      : `计划读取失败（退出码 ${run.code}）`
    body.hint = `先手动跑一次看完整输出：${MANUAL_COMMAND}`
  }
  return body
}

function snapshot(job) {
  return {
    id: job.id,
    status: job.status,
    code: job.code,
    at: job.at,
    endedAt: job.endedAt,
    pid: job.pid,
    lineCount: job.state.lineCount,
    lines: [...job.state.lines],
  }
}

/**
 * 带 job 登记的运行器（`start` / 进度尾）。
 *
 * @param {object} [opts]
 * @param {Function} [opts.spawnImpl]
 * @param {{info?: Function, warn?: Function}} [opts.logger]
 * @param {() => Date} [opts.now]
 */
export function createBootstrap(opts = {}) {
  const spawnImpl = opts.spawnImpl || spawn
  const logger = opts.logger
  const now = opts.now || (() => new Date())
  /** @type {Map<string, object>} 保留最近若干轮，供 `?job=` 回看尾部。 */
  const jobs = new Map()
  let current = null
  let seq = 0
  let disposed = false

  function nextId() {
    seq += 1
    return `bs-${now().getTime().toString(36)}-${seq.toString(36)}`
  }

  function prune() {
    const finished = [...jobs.values()].filter((j) => j.status !== 'running')
    while (jobs.size > 8 && finished.length > 0) {
      jobs.delete(finished.shift().id)
    }
  }

  function start(kernel, o = {}) {
    if (disposed) {
      return { ok: false, code: 'disposed', message: '插件已卸载', hint: MANUAL_COMMAND, command: MANUAL_COMMAND }
    }
    const info = probe(kernel)
    if (!info.ok) {
      return {
        ok: false,
        code: info.code,
        message: info.hint,
        hint: info.hint,
        command: MANUAL_COMMAND,
      }
    }
    if (info.offline) {
      return {
        ok: false,
        code: 'offline',
        message: `${OFFLINE_ENV}=1：本机已声明离线，不启动下载`,
        hint: `去掉 ${OFFLINE_ENV}=1 后重试，或手动跑：${MANUAL_COMMAND}`,
        command: MANUAL_COMMAND,
      }
    }
    if (current && current.status === 'running') {
      return {
        ok: false,
        code: 'busy',
        message: '已有一轮环境准备在跑（同一时间只允许一轮）',
        hint: `先等 job ${current.id} 结束，或看它的尾部`,
        job: snapshot(current),
      }
    }

    const job = {
      id: nextId(),
      status: 'running',
      code: null,
      at: now().toISOString(),
      endedAt: null,
      pid: null,
      cancelled: false,
      state: createState(),
    }

    let boot
    try {
      boot = spawnBootstrap(kernel, [...BOOTSTRAP_ARGS], {
        spawnImpl,
        env: o.env || bootstrapEnv(kernel),
        state: job.state,
      })
    }
    catch (err) {
      return {
        ok: false,
        code: 'spawn-failed',
        message: `启动 bootstrap 失败：${messageOf(err)}`,
        hint: `手动跑：${MANUAL_COMMAND}`,
        command: MANUAL_COMMAND,
      }
    }

    job.pid = boot.child.pid ?? null
    job.child = boot.child
    jobs.set(job.id, job)
    current = job

    boot.child.on?.('error', (err) => {
      pushLine(job.state, `启动失败：${messageOf(err)}`)
      job.status = 'failed'
      job.code = -1
      job.endedAt = now().toISOString()
      logger?.warn?.(`kharon bootstrap 启动失败：${messageOf(err)}`)
    })
    boot.child.once?.('exit', (code) => {
      const rc = Number.isFinite(code) ? code : -1
      job.code = rc
      job.status = job.cancelled ? 'cancelled' : rc === 0 ? 'ok' : 'failed'
      job.endedAt = now().toISOString()
      logger?.info?.(`kharon bootstrap 结束：退出码 ${rc}（job ${job.id}）`)
      prune()
    })

    return { ok: true, job: snapshot(job), command: MANUAL_COMMAND }
  }

  function status(jobId) {
    const id = String(jobId || '')
    if (id === '') return current ? snapshot(current) : null
    const job = jobs.get(id)
    return job ? snapshot(job) : null
  }

  /** 取消当前这一轮（按进程树杀）。面板没有这个按钮，但卸载/换根时必须能收尾。 */
  function cancel(jobId) {
    const job = jobId ? jobs.get(String(jobId)) : current
    if (!job || job.status !== 'running') return false
    job.cancelled = true
    killTree(job.child, spawnImpl)
    return true
  }

  return {
    probe: (kernel) => probe(kernel),
    plan: (kernel, o) => plan(kernel, { ...opts, ...o }),
    start,
    status,
    cancel,
    jobs: () => [...jobs.keys()],
    dispose() {
      disposed = true
      if (current && current.status === 'running') cancel(current.id)
      jobs.clear()
      current = null
    },
  }
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(text)
}

/** 不带 sessionId 时的兜底提示（根解析失败与 `routes.mjs` 的 503 口径一致）。 */
const NO_ROOT_HINT = '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
  + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide，或先执行 kharon.cmd bootstrap'

/**
 * `/kharon/api/bootstrap` 的本地 handler（**不转发内核**）。
 *
 * | 方法 | 入参 | 出参 |
 * |---|---|---|
 * | `GET` | 无（可选 `sessionId` 选实例） | `{ok, at, status:{rows[4]}, plan:{lines, lineCount, ...}}` |
 * | `GET` | `?job=<id>` | `{ok, job:{id, status, code, lines, lineCount, endedAt}}` |
 * | `POST` | `{confirm:true}` | `{ok, job:{…}}`；`confirm` 缺失 → 400 `confirm-required` |
 *
 * ★ `GET` 恒 200：`ok:false` 是**可展示状态**（四行里有缺项），不是协议错误 ——
 *   面板要能把「内核/Python/工作区/环境包」原样铺出来。4xx 只用于协议错误
 *   （缺 confirm / 离线 / 忙 / job 不存在）。
 *
 * @param {object} deps
 * @param {ReturnType<typeof createBootstrap>} deps.bootstrap
 * @param {(sessionId?: string) => Promise<object>} deps.resolveKernel 返回 `{ok, ideRoot, workspaceRoot, pythonPath}` 或 `{ok:false, hint}`
 * @param {{warn?: Function}} [deps.logger]
 */
export function createBootstrapHandler(deps) {
  const { bootstrap, resolveKernel, logger } = deps

  return async function handle(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    const url = new URL(req.url || '/', 'http://dsh.internal')
    const level = localLevel(BOOTSTRAP_PATH, method)
    if (level === null) {
      return sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: `不支持的方法：${method}` })
    }

    let kernel
    try {
      kernel = await resolveKernel(sessionIdOf(req, url))
    }
    catch (err) {
      const code = err && typeof err.code === 'string' ? err.code : 'no-ide-root'
      return sendJson(res, 503, { ok: false, code, message: messageOf(err), hint: NO_ROOT_HINT })
    }
    if (!kernel || kernel.ok === false) {
      // 根解析不出来：仍然给四行结构（内核那行是 `fail`），面板才好显示「缺什么」。
      const info = probe({ ideRoot: '' })
      return sendJson(res, 200, {
        ok: false,
        at: new Date().toISOString(),
        code: 'no-ide-root',
        message: (kernel && kernel.hint) || NO_ROOT_HINT,
        hint: (kernel && kernel.hint) || NO_ROOT_HINT,
        command: MANUAL_COMMAND,
        status: {
          ok: false,
          rows: [...info.rows, { id: 'packs', label: '环境包', ok: false, detail: '内核未就绪，未取计划' }],
        },
        plan: {
          lines: [],
          lineCount: 0,
          code: null,
          timedOut: false,
          channel: '',
          steps: {},
          packs: { total: 0, ready: 0, needDownload: 0, downloadMB: 0, pendingMB: 0, manual: [], rows: [] },
        },
      })
    }

    if (method === 'GET') {
      const jobId = url.searchParams.get('job')
      if (jobId) {
        const job = bootstrap.status(jobId)
        if (!job) {
          return sendJson(res, 404, { ok: false, code: 'job-not-found', message: `没有这个 job：${jobId}` })
        }
        return sendJson(res, 200, { ok: true, job })
      }
      try {
        return sendJson(res, 200, await bootstrap.plan(kernel))
      }
      catch (err) {
        logger?.warn?.(`kharon bootstrap 计划失败：${messageOf(err)}`)
        return sendJson(res, 200, {
          ok: false,
          at: new Date().toISOString(),
          code: 'plan-failed',
          message: messageOf(err),
          hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
          command: MANUAL_COMMAND,
          status: { ok: false, rows: probe(kernel).rows },
        })
      }
    }

    // ── POST：写级闸（L2：下载 ~1.4 GB + 写本机 kharon.local.yaml） ──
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
    if (refusal) {
      return sendJson(res, refusal.status, { ok: false, ...refusal, command: MANUAL_COMMAND })
    }

    const result = bootstrap.start(kernel, { env: payload.env })
    if (!result.ok) {
      const status = result.code === 'offline' || result.code === 'busy' ? 409
        : result.code === 'spawn-failed' || result.code === 'disposed' ? 500
          : 400
      return sendJson(res, status, result)
    }
    return sendJson(res, 200, result)
  }
}
