/**
 * kharon cockpit 的最小 HTTP 客户端（**零第三方依赖**）。
 *
 * 边界（写死在代码里，不靠注释约束）：
 *   1. **只允许 loopback**：`127.0.0.1` / `localhost` / `::1`，否则构造时直接抛错；
 *   2. **只允许白名单路径**：`/api/*` 里明确列出的 GET，不做通配反代；
 *   3. **只读**：M0 阶段没有 POST；写操作（run/cancel/serial）等工具契约定稿后再开，
 *      且必须显式带 `actor=agent`；
 *   4. 错误统一成 `CockpitError`（`code` 机器可读 + `hint` 给人看），
 *      agent 拿到的永远是结构化 JSON，不是一段 stderr。
 *
 * 这份文件不 import 任何 DSH 平台包，因此可以脱离宿主用 `node --test` 独立验收。
 */

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8334'

/** M0 只读白名单：路径必须是精确匹配（不接正则，避免手滑放宽）。 */
export const READ_PATHS = Object.freeze([
  '/api/capabilities',
  '/api/projects',
  '/api/plan',
  '/api/runs/active',
  '/api/runs',
  '/api/matrix',
  '/api/architecture',
  '/api/workspace/tree',
])

/** 机器可读错误码。 */
export const COCKPIT_ERRORS = Object.freeze({
  BAD_BASE_URL: 'bad-base-url',
  NOT_WHITELISTED: 'not-whitelisted',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  HTTP: 'http',
  BAD_JSON: 'bad-json',
})

export class CockpitError extends Error {
  /**
   * @param {string} code   `COCKPIT_ERRORS` 之一
   * @param {string} message
   * @param {{status?: number, hint?: string, body?: unknown}} [extra]
   */
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'CockpitError'
    this.code = code
    this.status = extra.status ?? 0
    this.hint = extra.hint ?? ''
    this.body = extra.body ?? null
  }

  /** 给工具返回值用的扁平结构（不带堆栈）。 */
  toJSON() {
    return {
      ok: false,
      code: this.code,
      status: this.status,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
    }
  }
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

function assertLoopback(url) {
  const u = new URL(url)
  if (!LOOPBACK_HOSTS.has(u.hostname)) {
    throw new CockpitError(
      COCKPIT_ERRORS.BAD_BASE_URL,
      `只允许连接本机 kharon cockpit（收到 ${u.hostname}）`,
      { hint: 'baseUrl 必须是 http://127.0.0.1:<port>' },
    )
  }
  return u
}

/**
 * @param {object} [opts]
 * @param {string}  [opts.baseUrl]   缺省 `KHARON_COCKPIT_URL` 再缺省 8334
 * @param {Function}[opts.fetchImpl] 注入 fetch（测试用）
 * @param {number}  [opts.timeoutMs] 单次请求超时，缺省 8000
 */
export function createCockpitClient(opts = {}) {
  const raw = String(opts.baseUrl || process.env.KHARON_COCKPIT_URL || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const base = assertLoopback(raw).origin
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000
  const fetchImpl = opts.fetchImpl || globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('createCockpitClient: 当前运行时没有 fetch，请注入 fetchImpl')
  }

  /**
   * 一次 GET + JSON 解析。路径必须先过白名单。
   *
   * @param {string} path
   * @param {Record<string, string|number|undefined>} [query]
   */
  async function get(path, query) {
    if (!READ_PATHS.includes(path)) {
      throw new CockpitError(
        COCKPIT_ERRORS.NOT_WHITELISTED,
        `路径不在只读白名单里：${path}`,
        { hint: `可用：${READ_PATHS.join('、')}` },
      )
    }
    const url = new URL(base + path)
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }

    let res
    try {
      res = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    }
    catch (err) {
      const name = err && err.name
      const isTimeout = name === 'TimeoutError' || name === 'AbortError'
      throw new CockpitError(
        isTimeout ? COCKPIT_ERRORS.TIMEOUT : COCKPIT_ERRORS.UNREACHABLE,
        isTimeout
          ? `kharon cockpit 在 ${timeoutMs}ms 内没有响应：${url.pathname}`
          : `连不上 kharon cockpit（${base}）：${err && err.message ? err.message : err}`,
        {
          hint: '先在 kharon-ide 下执行 `kharon.cmd cockpit --port 8334`，再重试',
        },
      )
    }

    const text = await res.text()
    let body = null
    if (text !== '') {
      try {
        body = JSON.parse(text)
      }
      catch {
        throw new CockpitError(
          COCKPIT_ERRORS.BAD_JSON,
          `cockpit ${path} 返回非 JSON（HTTP ${res.status}）：${text.slice(0, 160)}`,
          { status: res.status },
        )
      }
    }
    if (!res.ok) {
      const msg = (body && body.error && (body.error.message || body.error)) || `HTTP ${res.status}`
      throw new CockpitError(COCKPIT_ERRORS.HTTP, `cockpit ${path} 失败：${msg}`, {
        status: res.status,
        body,
      })
    }
    return body
  }

  /** 探活：驾驶舱在跑就复用，绝不重复拉起（端口单例）。 */
  async function probe() {
    try {
      await get('/api/capabilities')
      return true
    }
    catch {
      return false
    }
  }

  /**
   * 能力快照（工具 `kharon_status` 的数据源）。
   *
   * 只挑稳定字段，不把 capabilities 整包丢给 agent —— 那里面有大段宿主路径。
   */
  async function status() {
    const cap = await get('/api/capabilities')
    const meta = cap && cap.meta ? cap.meta : {}
    return {
      ok: true,
      cockpit: {
        version: cap?.cockpit?.version ?? null,
        schema_version: cap?.schema_version ?? null,
        dist_ready: cap?.cockpit?.dist_ready ?? null,
      },
      python: cap?.python?.version ?? null,
      root: cap?.root ?? null,
      steps: cap?.steps?.all ?? [],
      plans: Array.isArray(meta.plans)
        ? meta.plans.map((p) => ({ id: p?.id, steps: p?.steps ?? [], requires_hardware: p?.requires_hardware === true }))
        : [],
      active_runs: cap?.active_runs ?? [],
      serial: {
        available: cap?.serial?.available ?? null,
        backend: cap?.serial?.backend ?? null,
        ports: (cap?.serial?.ports ?? []).map((p) => ({ name: p?.name, device: p?.device, desc: p?.desc })),
      },
    }
  }

  /** 工程卡（工具 `kharon_projects` 的数据源）。 */
  async function projects() {
    const body = await get('/api/projects')
    // 兼容两种历史形状：`{projects:[...]}` / `{cards:[...]}`（缺字段时给空数组，不猜）。
    const list = Array.isArray(body?.projects) ? body.projects : Array.isArray(body?.cards) ? body.cards : []
    const cards = list.map((c) => ({
      name: c?.name ?? '',
      steps: c?.steps ?? null,
      targets: c?.targets ?? null,
      board: c?.board ?? c?.target ?? null,
      source: c?.source ?? c?.origin ?? null,
    }))
    return { ok: true, count: cards.length, projects: cards }
  }

  return { baseUrl: base, get, probe, status, projects }
}
