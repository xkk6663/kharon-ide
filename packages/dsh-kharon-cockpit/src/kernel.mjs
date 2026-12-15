/**
 * kharon cockpit 内核的**按需托管**（插件是唯一拥有者）。
 *
 * 边界：
 *   ① 只在探活失败时拉起；8334 是单例，重复拉会抢端口；
 *   ② 只杀**自己拉起**的进程（`owned`），用户手动起的内核一律不动；
 *   ③ 解释器只用 kharon 自己的 venv，不自带 Python、不下载工具链；
 *   ④ 桥进 DSH 的 kharon MCP server 一律带 `--no-autostart`（见 bridge.mjs）——
 *      两个拥有者 = 两个 python 进程 + 抢 8334。
 *
 * 关于「进程树回收」：Windows 上真正的 Job Object 需要原生模块，这里用
 * `taskkill /PID <pid> /T /F`（按树杀）作为等价实现；非 Windows 退化为 SIGTERM。
 * 升级到 Job Object 记为 M2 可选（需要引入原生依赖，暂不做）。
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** IDE 根的判据：内核自己就是靠 `parents[3]` 定位到它的。 */
const IDE_MARKER = path.join('services', 'elab', 'core', 'config.py')
const WORKSPACE_MARKER = path.join('.west', 'config')
/** 插件包根：骨架随包发布，装在 node_modules 时 IDE 根下没有它。 */
const PKG_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const STDERR_TAIL_LINES = 20
const READY_TIMEOUT_MS = 20_000
const PROBE_TIMEOUT_MS = 1500

function isFile(p) {
  try {
    return fs.statSync(p).isFile()
  }
  catch {
    return false
  }
}

export function isIdeRoot(dir) {
  return typeof dir === 'string' && dir !== '' && isFile(path.join(dir, IDE_MARKER))
}

/** 目录是不是一个工作区根：判据就是工作区自己的标记文件（不认目录名）。 */
export function hasWorkspaceRoot(dir) {
  return typeof dir === 'string' && dir !== '' && isFile(path.join(dir, WORKSPACE_MARKER))
}

/**
 * kharon 自己的解释器（`.deps/venv`，Windows / POSIX 两个候选）；没有就是 null。
 *
 * ★ 单独导出而不是只写在 `createKernelHost` 里：`bootstrap.mjs` 判断「Python 就绪没有」
 *   必须与内核托管**同一套判据**，否则面板说没有、内核却能跑（或者反过来）。
 *
 * @param {string} ideRoot
 * @returns {string|null}
 */
export function venvPython(ideRoot) {
  if (typeof ideRoot !== 'string' || ideRoot === '') return null
  const win = path.join(ideRoot, '.deps', 'venv', 'Scripts', 'python.exe')
  if (isFile(win)) return win
  const posix = path.join(ideRoot, '.deps', 'venv', 'bin', 'python')
  return isFile(posix) ? posix : null
}

/**
 * 以 **IDE 根**为唯一锚解析双根（工作区根由内核派生，或由调用方显式给）。
 *
 * | 候选 R | 结果 |
 * |---|---|
 * | `R/services/elab/core/config.py` | ideRoot = R，workspaceRoot 不注入（内核自己派生） |
 * | `R/kharon-ide/...` | ideRoot = R/kharon-ide |
 * | `R/../kharon-ide/...` | ideRoot = 上一层；R 自身是工作区根时**显式**给 workspaceRoot |
 * | 都不是 | `{ok:false, reason:'no-ide-root'}` —— 不猜 |
 *
 * ★ 这里只说"工作区根"，不说是谁的：宿主不该替 provider 决定要什么（D3）。
 *
 * @param {Array<string|null|undefined>} candidates 按优先级
 * @returns {{ok: true, ideRoot: string, workspaceRoot: string|null, from: string}
 *          |{ok: false, reason: 'no-ide-root', hint: string}}
 */
export function resolveIdeRoot(candidates) {
  for (const raw of candidates || []) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    let R
    try {
      R = path.resolve(raw)
    }
    catch {
      continue
    }
    if (isIdeRoot(R)) return { ok: true, ideRoot: R, workspaceRoot: null, from: 'ide' }

    const down = path.join(R, 'kharon-ide')
    if (isIdeRoot(down)) return { ok: true, ideRoot: down, workspaceRoot: null, from: 'repo' }

    const up = path.resolve(R, '..', 'kharon-ide')
    if (isIdeRoot(up)) {
      // 打开的就是工作区本身：内核按 `IDE_ROOT/..` 派生会算错，必须显式给。
      return { ok: true, ideRoot: up, workspaceRoot: hasWorkspaceRoot(R) ? R : null, from: 'workspace' }
    }
  }
  return {
    ok: false,
    reason: 'no-ide-root',
    hint: '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；先执行 kharon.cmd bootstrap',
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * @param {object} opts
 * @param {string} opts.ideRoot
 * @param {string|null} [opts.workspaceRoot] 显式工作区根（仅「打开的就是工作区」时给）
 * @param {number} [opts.port]
 * @param {number} [opts.idleKillSec]
 * @param {string} [opts.pythonPath]
 * @param {Function} [opts.fetchImpl]
 * @param {Function} [opts.spawnImpl]
 * @param {{info?: Function, warn?: Function}} [opts.logger]
 */
export function createKernelHost(opts) {
  const {
    ideRoot,
    workspaceRoot = null,
    port = 8334,
    idleKillSec = 1800,
    pythonPath,
    fetchImpl = globalThis.fetch,
    spawnImpl = spawn,
    logger,
  } = opts

  const baseUrl = `http://127.0.0.1:${port}`
  let child = null
  let lastActivity = Date.now()
  let stderrTail = []
  let starting = null
  let lastExit = null

  function resolvePython() {
    if (pythonPath) return pythonPath
    const py = venvPython(ideRoot)
    if (py) return py
    throw new Error(`找不到 kharon 的 Python 解释器（${path.join(ideRoot, '.deps', 'venv')}）；先执行 kharon.cmd bootstrap`)
  }

  async function probe(timeoutMs = PROBE_TIMEOUT_MS) {
    try {
      const res = await fetchImpl(`${baseUrl}/api/capabilities`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      return res.ok === true
    }
    catch {
      return false
    }
  }

  function spawnKernel() {
    const py = resolvePython()
    const env = { ...process.env }
    const pypath = [path.join(ideRoot, 'services'), ideRoot]
    if (env.PYTHONPATH) pypath.push(env.PYTHONPATH)
    env.PYTHONPATH = pypath.join(path.delimiter)
    env.ELAB_ROOT = ideRoot
    env.IDE_ROOT = ideRoot
    // 通用契约：候选工作区根用 `path.delimiter` 分隔（只有一个也照样是这个形状），
    // 内核侧 `WORKSPACE_ROOTS` 优先于任何单一根。宿主不再替 provider 指定生态根。
    if (workspaceRoot) env.WORKSPACE_ROOTS = workspaceRoot
    // 骨架路径显式给内核：`kharon workspace init` / 面板「导入示例」都靠它，
    // 插件装在 node_modules 时 IDE 根下并没有 zephyr-workspace-exp。
    const templateDir = path.join(PKG_ROOT, 'zephyr-workspace-exp')
    if (fs.existsSync(templateDir)) env.KHARON_WORKSPACE_TEMPLATE = templateDir
    env.ELAB_HOST = env.ELAB_HOST || 'kharon'
    env.PYTHONIOENCODING = 'utf-8'
    env.PYTHONUNBUFFERED = '1'

    stderrTail = []
    lastExit = null
    child = spawnImpl(py, ['-u', '-m', 'kharon', 'cockpit', '--port', String(port)], {
      cwd: ideRoot,
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    })
    child.stderr?.on('data', (buf) => {
      for (const line of String(buf).split(/\r?\n/)) {
        if (line.trim() === '') continue
        stderrTail.push(line)
        if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift()
      }
    })
    child.on('error', (err) => {
      stderrTail.push(`spawn 失败：${String((err && err.message) || err)}`)
      child = null
      lastExit = { code: -1, at: Date.now() }
    })
    child.on('exit', (code) => {
      child = null
      lastExit = { code, at: Date.now() }
    })
  }

  /**
   * 探活 → 活着就复用，不活着才拉起。并发调用共用同一个 in-flight。
   * @param {{signal?: AbortSignal}} [o]
   * @returns {Promise<string>} baseUrl
   */
  async function ensure({ signal } = {}) {
    lastActivity = Date.now()
    if (await probe()) return baseUrl
    if (starting) return starting

    starting = (async () => {
      try {
        spawnKernel()
        const deadline = Date.now() + READY_TIMEOUT_MS
        while (Date.now() < deadline) {
          if (signal && signal.aborted) throw new Error('已取消')
          if (await probe()) return baseUrl
          if (lastExit !== null) {
            throw new Error(
              `内核启动失败（退出码 ${lastExit.code}）：\n${stderrTail.join('\n') || '（无 stderr 输出）'}`,
            )
          }
          await sleep(400)
        }
        throw new Error(
          `内核 ${READY_TIMEOUT_MS / 1000}s 内没有就绪（${baseUrl}）：\n${stderrTail.join('\n') || '（无 stderr 输出）'}`,
        )
      }
      finally {
        starting = null
      }
    })()

    return starting
  }

  /** 回收自己拉起的内核（按树杀）。 */
  async function stop() {
    const proc = child
    child = null
    if (!proc || proc.exitCode !== null) return false
    if (process.platform === 'win32') {
      await new Promise((resolve) => {
        try {
          const tk = spawnImpl('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          })
          tk.on('exit', () => resolve())
          tk.on('error', () => resolve())
        }
        catch {
          resolve()
        }
      })
      return true
    }
    try {
      proc.kill('SIGTERM')
    }
    catch {
      /* 已退出 */
    }
    return true
  }

  const idleTimer = setInterval(() => {
    if (!child) return
    if (Date.now() - lastActivity > idleKillSec * 1000) {
      logger?.info?.(`kharon 内核空闲 ${idleKillSec}s，回收（${baseUrl}）`)
      void stop()
    }
  }, 60_000)
  idleTimer.unref?.()

  return {
    baseUrl,
    ideRoot,
    workspaceRoot,
    probe,
    ensure,
    stop,
    touch() {
      lastActivity = Date.now()
    },
    status() {
      return {
        baseUrl,
        owned: child !== null,
        lastActivity,
        lastExit,
        stderrTail: [...stderrTail],
      }
    },
    dispose() {
      clearInterval(idleTimer)
      return stop()
    },
  }
}
