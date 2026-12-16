/**
 * `/kharon/api/platform` —— Zephyr 版本下拉与切版（**本地 handler，不转发内核**）。
 *
 * 数据面全部来自 CLI 的机读输出：
 *   - `kharon platform versions --json`（官方 tag + 作者实测基线；可带 `--refresh`）
 *   - `kharon platform use <ref> --dry-run --json`（影响预览：零写盘、零网络）
 *   - `kharon platform use <ref> [--accept-unverified] --json`（真正切版，job 化）
 *
 * | 方法 | 入参 | 出参 |
 * |---|---|---|
 * | `GET` | 无（默认只读缓存） / `?refresh=1` | `{ok, verified, tags[], stale, cache}` |
 * | `GET` | `?ref=<tag|sha>&mode=chip\|full&chip=<board>` | `{ok, plan:{…}}`（等价 `use --dry-run`） |
 * | `GET` | `?job=<id>` | `{ok, job:{id, status, code, lines, lineCount}}` |
 * | `POST` | `{ref, mode?, chip?, acceptUnverified?, confirm:true}` | `{ok, job:{…}}` |
 *
 * `GET` 恒 200：`ok:false` 是**可展示状态**（离线、没有 tag、计划失败），不是协议错误；
 * 4xx 只用于协议错误（缺 confirm / 离线 / 忙 / job 不存在）。
 */

import { spawn } from 'node:child_process'
import { requireConfirm } from './gate.mjs'
import {
  bootstrapEnv,
  isOffline,
  probe,
  runnerOf,
  TAIL_LINES,
} from './bootstrap.mjs'
import { localLevel } from './policy.mjs'
import { readBody, sessionIdOf } from './routes.mjs'

export const PLATFORM_PATH = 'platform'
export const VERSIONS_TIMEOUT_MS = 90_000
export const PREVIEW_TIMEOUT_MS = 30_000
export const MANUAL_COMMAND = 'cd kharon-ide && kharon.cmd platform use <tag>'
const OFFLINE_ENV = 'KHARON_OFFLINE'

function messageOf(err) {
  return err && typeof err.message === 'string' ? err.message : String(err)
}

function createState() {
  return { lines: [], lineCount: 0 }
}

function pushLine(state, line) {
  state.lines.push(line)
  state.lineCount += 1
  while (state.lines.length > TAIL_LINES) state.lines.shift()
}

function killTree(proc, spawnImpl) {
  if (!proc || proc.exitCode !== null) return
  try {
    if (process.platform === 'win32') {
      const killer = spawnImpl('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.on?.('error', () => {
        try {
          proc.kill()
        }
        catch {
          /* 已退出 */
        }
      })
    }
    else {
      proc.kill('SIGTERM')
    }
  }
  catch {
    try {
      proc.kill()
    }
    catch {
      /* 已退出 */
    }
  }
}

/** 拉取模式 → CLI 参数：按需（--chip，可多块）或全量（--full）。 */
export function scopeArgs(mode, chip) {
  const raw = Array.isArray(chip) ? chip : (chip ? String(chip).split(',') : [])
  const chips = raw.map((s) => String(s).trim()).filter(Boolean)
  if (String(mode || '') === 'full') return ['--full']
  return chips.length > 0 ? ['--chip', chips.join(',')] : []
}

/** 从输出里抠 JSON：`use --json` 是纯 JSON，但别假设前面绝无空行/告警。 */
export function parseJsonOutput(lines) {
  const text = (lines || []).join('\n').trim()
  if (text === '') return null
  try {
    return JSON.parse(text)
  }
  catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      return JSON.parse(text.slice(start, end + 1))
    }
    catch {
      return null
    }
  }
}

function spawnPlatform(kernel, args, { spawnImpl = spawn, env, state } = {}) {
  const st = state || createState()
  const child = spawnImpl(runnerOf(kernel), ['-u', '-m', 'kharon', 'platform', ...args], {
    cwd: kernel.ideRoot,
    env: env || bootstrapEnv(kernel),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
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

function runOnce(kernel, args, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : PREVIEW_TIMEOUT_MS
  const spawnImpl = opts.spawnImpl || spawn
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let run = null
    let timer = null

    const finish = (code, error = '') => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve({
        code,
        timedOut,
        error,
        lines: run ? [...run.state.lines] : [],
        lineCount: run ? run.state.lineCount : 0,
        json: run ? parseJsonOutput(run.state.lines) : null,
      })
    }

    try {
      run = spawnPlatform(kernel, args, { spawnImpl, env: opts.env })
    }
    catch (err) {
      finish(-1, `启动 kharon platform 失败：${messageOf(err)}`)
      return
    }

    run.child.on?.('error', (err) => finish(-1, `启动 kharon platform 失败：${messageOf(err)}`))
    run.child.once?.('exit', (code) => finish(Number.isFinite(code) ? code : -1))
    timer = setTimeout(() => {
      timedOut = true
      killTree(run.child, spawnImpl)
      const guard = setTimeout(() => finish(-1, `超时（${timeoutMs}ms）`), 2000)
      guard.unref?.()
    }, timeoutMs)
    timer.unref?.()
  })
}

function failure(kind, run, hint) {
  const json = run.json || {}
  return {
    ok: false,
    code: `${kind}-failed`,
    message: run.error || json.error || `退出码 ${run.code}`,
    hint: json.hint || hint,
    command: MANUAL_COMMAND,
    lines: run.lines,
    lineCount: run.lineCount,
  }
}

/**
 * 版本列表：`kharon platform versions --json`。
 *
 * @param {object} kernel `{ideRoot, workspaceRoot?, pythonPath?}`
 * @param {{refresh?: boolean, offline?: boolean, env?: object, spawnImpl?: Function, timeoutMs?: number}} [opts]
 */
export async function versions(kernel, opts = {}) {
  const args = ['versions', '--json']
  if (opts.refresh) args.push('--refresh')
  else if (opts.offline !== false) args.push('--offline')
  const run = await runOnce(kernel, args, {
    ...opts,
    timeoutMs: opts.timeoutMs || VERSIONS_TIMEOUT_MS,
  })
  const data = run.json
  if (!data || !Array.isArray(data.tags)) {
    return failure('versions', run,
      `先手动跑一次看完整输出：kharon platform versions --refresh`)
  }
  return {
    ok: true,
    at: new Date().toISOString(),
    verified: data.verified || { label: '', commit: '', verified: false },
    tags: data.tags,
    stale: Boolean(data.stale),
    cache: data.cache || '',
    hint: data.hint || '',
    command: `kharon platform versions${opts.refresh ? ' --refresh' : ''}`,
  }
}

/**
 * 影响预览：`kharon platform use <ref> --dry-run --json`（零写盘、零网络）。
 *
 * @param {object} kernel
 * @param {string} ref tag / 40 位 commit / baseline
 * @param {{mode?: 'chip'|'full', chip?: string|string[], env?: object, spawnImpl?: Function, timeoutMs?: number}} [opts]
 */
export async function preview(kernel, ref, opts = {}) {
  const args = ['use', String(ref || ''), '--dry-run', '--json',
    ...scopeArgs(opts.mode, opts.chip)]
  const run = await runOnce(kernel, args, opts)
  const plan = run.json
  if (!plan || typeof plan !== 'object') {
    return failure('preview', run, `先手动跑一次看完整输出：kharon platform use ${ref} --dry-run`)
  }
  return {
    ok: plan.ok !== false && Boolean(plan.sha),
    at: new Date().toISOString(),
    plan,
    hint: plan.hint || '',
    lines: run.lines,
    lineCount: run.lineCount,
    command: `kharon platform use ${ref} --dry-run`,
  }
}

function snapshot(job) {
  return {
    id: job.id,
    status: job.status,
    code: job.code,
    at: job.at,
    endedAt: job.endedAt,
    pid: job.pid,
    ref: job.ref,
    lineCount: job.state.lineCount,
    lines: [...job.state.lines],
  }
}

/**
 * 切版运行器（job 登记 + 尾部回看）。同一时间只允许一轮。
 *
 * @param {{spawnImpl?: Function, logger?: object, now?: () => Date}} [opts]
 */
export function createPlatform(opts = {}) {
  const spawnImpl = opts.spawnImpl || spawn
  const logger = opts.logger
  const now = opts.now || (() => new Date())
  const jobs = new Map()
  let current = null
  let seq = 0
  let disposed = false

  function nextId() {
    seq += 1
    return `pf-${now().getTime().toString(36)}-${seq.toString(36)}`
  }

  function prune() {
    const finished = [...jobs.values()].filter((j) => j.status !== 'running')
    while (jobs.size > 8 && finished.length > 0) {
      jobs.delete(finished.shift().id)
    }
  }

  function start(kernel, o = {}) {
    const ref = String(o.ref || '').trim()
    if (disposed) {
      return { ok: false, code: 'disposed', message: '插件已卸载', hint: MANUAL_COMMAND, command: MANUAL_COMMAND }
    }
    if (ref === '') {
      return { ok: false, code: 'bad-ref', message: '缺少 ref（tag / commit / baseline）', hint: MANUAL_COMMAND, command: MANUAL_COMMAND }
    }
    const info = probe(kernel)
    if (!info.ok) {
      return { ok: false, code: info.code, message: info.hint, hint: info.hint, command: MANUAL_COMMAND }
    }
    if (isOffline(o.env || process.env)) {
      return {
        ok: false,
        code: 'offline',
        message: `${OFFLINE_ENV}=1：本机已声明离线，不启动切版`,
        hint: `去掉 ${OFFLINE_ENV}=1 后重试，或手动跑：${MANUAL_COMMAND}`,
        command: MANUAL_COMMAND,
      }
    }
    if (current && current.status === 'running') {
      return {
        ok: false,
        code: 'busy',
        message: '已有一轮切版在跑（同一时间只允许一轮）',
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
      ref,
      state: createState(),
    }

    const args = ['use', ref, '--json', ...scopeArgs(o.mode, o.chip)]
    if (o.acceptUnverified) args.push('--accept-unverified')

    let run
    try {
      run = spawnPlatform(kernel, args, {
        spawnImpl,
        env: o.env || bootstrapEnv(kernel),
        state: job.state,
      })
    }
    catch (err) {
      return {
        ok: false,
        code: 'spawn-failed',
        message: `启动 kharon platform 失败：${messageOf(err)}`,
        hint: `手动跑：${MANUAL_COMMAND}`,
        command: MANUAL_COMMAND,
      }
    }

    job.pid = run.child.pid ?? null
    job.child = run.child
    jobs.set(job.id, job)
    current = job

    run.child.on?.('error', (err) => {
      pushLine(job.state, `启动失败：${messageOf(err)}`)
      job.status = 'failed'
      job.code = -1
      job.endedAt = now().toISOString()
      logger?.warn?.(`kharon platform 启动失败：${messageOf(err)}`)
    })
    run.child.once?.('exit', (code) => {
      const rc = Number.isFinite(code) ? code : -1
      job.code = rc
      job.status = job.cancelled ? 'cancelled' : rc === 0 ? 'ok' : 'failed'
      job.endedAt = now().toISOString()
      logger?.info?.(`kharon platform 结束：退出码 ${rc}（job ${job.id} · ${ref}）`)
      prune()
    })

    return { ok: true, job: snapshot(job), command: `kharon platform use ${ref}` }
  }

  function status(jobId) {
    const id = String(jobId || '')
    if (id === '') return current ? snapshot(current) : null
    const job = jobs.get(id)
    return job ? snapshot(job) : null
  }

  function cancel(jobId) {
    const job = jobId ? jobs.get(String(jobId)) : current
    if (!job || job.status !== 'running') return false
    job.cancelled = true
    killTree(job.child, spawnImpl)
    return true
  }

  return {
    versions: (kernel, o) => versions(kernel, { ...opts, ...o }),
    preview: (kernel, ref, o) => preview(kernel, ref, { ...opts, ...o }),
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

const NO_ROOT_HINT = '当前目录不是 kharon 环境（找不到 services/elab/core/config.py）；'
  + '把 DSH 工作区开到 …/kharon 或 …/kharon/kharon-ide，或先执行 kharon.cmd bootstrap'

/**
 * `/kharon/api/platform` 的本地 handler。
 *
 * @param {object} deps
 * @param {ReturnType<typeof createPlatform>} deps.platform
 * @param {(sessionId?: string) => Promise<object>} deps.resolveKernel
 * @param {{info?: Function, warn?: Function}} [deps.logger]
 */
export function createPlatformHandler(deps) {
  const { platform, resolveKernel, logger } = deps

  return async function handle(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    const url = new URL(req.url || '/', 'http://dsh.internal')
    const level = localLevel(PLATFORM_PATH, method)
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
      return sendJson(res, 503, {
        ok: false,
        code: 'no-ide-root',
        message: (kernel && kernel.hint) || NO_ROOT_HINT,
        hint: (kernel && kernel.hint) || NO_ROOT_HINT,
        command: MANUAL_COMMAND,
      })
    }

    if (method === 'GET') {
      const jobId = url.searchParams.get('job')
      if (jobId) {
        const job = platform.status(jobId)
        if (!job) {
          return sendJson(res, 404, { ok: false, code: 'job-not-found', message: `没有这个 job：${jobId}` })
        }
        return sendJson(res, 200, { ok: true, job })
      }
      const ref = (url.searchParams.get('ref') || '').trim()
      const mode = (url.searchParams.get('mode') || '').trim()
      const chip = (url.searchParams.get('chip') || '').trim()
      try {
        if (ref !== '') {
          return sendJson(res, 200, await platform.preview(kernel, ref, { mode, chip }))
        }
        const refresh = ['1', 'true', 'yes'].includes(
          String(url.searchParams.get('refresh') || '').toLowerCase(),
        )
        return sendJson(res, 200, await platform.versions(kernel, { refresh }))
      }
      catch (err) {
        logger?.warn?.(`kharon platform 读取失败：${messageOf(err)}`)
        return sendJson(res, 200, {
          ok: false,
          at: new Date().toISOString(),
          code: 'platform-failed',
          message: messageOf(err),
          hint: `先手动跑一次看完整输出：${MANUAL_COMMAND}`,
          command: MANUAL_COMMAND,
        })
      }
    }

    // ── POST：写级闸（L2：改清单 / lock / workspace.yaml + git checkout） ──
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

    const result = platform.start(kernel, {
      ref: payload.ref,
      mode: payload.mode,
      chip: payload.chip,
      acceptUnverified: payload.acceptUnverified === true,
      env: payload.env,
    })
    if (!result.ok) {
      const status = ['offline', 'busy'].includes(result.code) ? 409
        : ['spawn-failed', 'disposed'].includes(result.code) ? 500
          : 400
      return sendJson(res, status, result)
    }
    return sendJson(res, 200, result)
  }
}
