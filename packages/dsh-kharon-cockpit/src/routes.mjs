/**
 * `/kharon/api` 前缀路由：把浏览器侧的同源请求转发到本机内核。
 *
 * 为什么走宿主路由而不是让面板直连 `127.0.0.1:8334`：
 *   CSP / CORS 会拦跨源；而且认证与来源检查本来就该归宿主（0.3 的 `auth` 默认 `required`）。
 *
 * 三条硬规则：
 *   ① **方法 + 路径双白名单**（allowlist.mjs，从真实路由表提取），不做通配反代；
 *   ② **actor 注入**：面板默认 human，工具层走内部头 `x-kharon-actor: agent`；
 *   ③ **字节级透传**：不解析、不重组响应体 —— SSE 的 `id:` 帧必须原样过去，
 *      否则 `Last-Event-ID` 续传会错位。请求侧 `Last-Event-ID` 也原样转给上游。
 *
 * 会话绑定（M2）：
 *   面板请求带 `?sessionId=`（或头 `x-kharon-session-id`），handler 把它交给
 *   `resolveBaseUrl(sessionId)` 决定打到哪一台内核实例；**转发给内核前把它从查询串里摘掉**
 *   （内核不认这个参数）。摘法是按 `&` 切原始串、只丢 `sessionId` 这一段，
 *   其余参数保持原始编码 —— 不用 `searchParams` 重建（那会把 `,` 编成 `%2C`）。
 */

import { Readable } from 'node:stream'
import { ACTOR_INJECT, SSE_PATHS, matchAllowed, matchLocal } from './allowlist.mjs'

export const API_PREFIX = '/kharon/api'

const MAX_BODY_BYTES = 8 * 1024 * 1024

/** 不转发的响应头（逐跳头 + 会被 Node 重新计算的头）。 */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'content-encoding',
])

function messageOf(err) {
  return String((err && err.message) || err)
}

function sendJson(res, status, code, message) {
  const body = JSON.stringify({ ok: false, code, message })
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

/** 读请求体（带上限，超限直接 413）。 */
export function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error(`请求体超过 ${limit} 字节`), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** 会话 id：查询串优先，其次内部头（面板 fetch 不好改 URL 时用）。 */
export function sessionIdOf(req, url) {
  const fromQuery = url.searchParams.get('sessionId')
  if (typeof fromQuery === 'string' && fromQuery !== '') return fromQuery
  const fromHeader = req.headers['x-kharon-session-id']
  return typeof fromHeader === 'string' && fromHeader !== '' ? fromHeader : undefined
}

/**
 * 转发用查询串：摘掉 `sessionId`，其余**保持原始编码**（不重建、不重编）。
 * @param {string} search `url.search`，形如 `?a=1&b=x,y`
 */
export function forwardSearch(search) {
  if (!search || search === '?') return ''
  const kept = search.slice(1).split('&').filter((kv) => {
    if (kv === '') return false
    const eq = kv.indexOf('=')
    const key = eq === -1 ? kv : kv.slice(0, eq)
    return key !== 'sessionId'
  })
  return kept.length > 0 ? `?${kept.join('&')}` : ''
}

/**
 * @param {object} deps
 * @param {(sessionId?: string) => Promise<string>} deps.resolveBaseUrl  返回内核 baseUrl（内部负责按会话选实例 + 按需托管）
 * @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>|void} [deps.local]
 *        插件本地端点（`allowlist.mjs` 的 `matchLocal` 命中的那些，例如 `bootstrap`）：
 *        **不转发内核**，由这个 handler 自己干活，所以也不会触发按需托管（`resolveBaseUrl`）。
 * @param {Function} [deps.fetchImpl]
 * @param {{warn?: Function}} [deps.logger]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createApiHandler(deps) {
  const { resolveBaseUrl, local, fetchImpl = globalThis.fetch, logger } = deps

  return async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://dsh.internal')
    const method = String(req.method || 'GET').toUpperCase()

    let rel = url.pathname.startsWith(`${API_PREFIX}/`)
      ? url.pathname.slice(API_PREFIX.length + 1)
      : ''
    rel = rel.replace(/\/+$/, '')

    if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
      res.setHeader('Allow', 'GET, POST, DELETE')
      return sendJson(res, 405, 'method-not-allowed', `不支持的方法：${method}`)
    }
    if (!matchAllowed(method, rel)) {
      // ★ 本地端点先于「未知端点」：它不在内核路由表里（`matchLocal` 查的是 allowlist.mjs
      //   的本地表），由宿主自己接住，**绝不转发** —— 内核不认识 `bootstrap`，转过去只会 404；
      //   本地端点也不需要 `resolveBaseUrl`，所以内核没起来时设置页照样能看计划。
      if (matchLocal(method, rel)) {
        if (typeof local !== 'function') {
          return sendJson(res, 503, 'local-unavailable', `本地端点未装配：${rel}`)
        }
        try {
          return await local(req, res)
        }
        catch (err) {
          logger?.warn?.(`kharon 本地端点失败（${method} ${rel}）：${messageOf(err)}`)
          if (!res.writableEnded) return sendJson(res, 500, 'local-error', messageOf(err))
          return undefined
        }
      }
      return sendJson(res, 404, 'unknown-endpoint', `未知端点：${rel || '(空)'}（${method}）`)
    }

    let base
    try {
      base = await resolveBaseUrl(sessionIdOf(req, url))
    }
    catch (err) {
      const code = err && typeof err.code === 'string' ? err.code : 'host-unavailable'
      return sendJson(res, 503, code, messageOf(err))
    }

    // ★ 查询串按**原始串**透传（只摘 sessionId）：不走 searchParams 重建（那会把 `,` 编成 `%2C`）。
    const target = new URL(`${base}/api/${rel}${forwardSearch(url.search)}`)

    const headers = { 'Accept-Encoding': 'identity' }
    if (req.headers.accept) headers.Accept = String(req.headers.accept)
    const leid = req.headers['last-event-id']
    if (typeof leid === 'string' && leid !== '') headers['Last-Event-ID'] = leid

    let body
    if (method !== 'GET') {
      let raw
      try {
        raw = await readBody(req)
      }
      catch (err) {
        const status = err && err.status === 413 ? 413 : 400
        return sendJson(res, status, status === 413 ? 'payload-too-large' : 'bad-body', messageOf(err))
      }
      if (raw.length > 0) {
        let parsed = null
        try {
          parsed = JSON.parse(raw.toString('utf8'))
        }
        catch {
          parsed = null
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (ACTOR_INJECT.has(rel)) {
            parsed.actor = req.headers['x-kharon-actor'] === 'agent' ? 'agent' : 'human'
          }
          body = JSON.stringify(parsed)
          headers['Content-Type'] = 'application/json; charset=utf-8'
        }
        else {
          // 不是 JSON 对象：原样透传（不猜、不改写）
          body = raw
          if (req.headers['content-type']) headers['Content-Type'] = String(req.headers['content-type'])
        }
      }
    }

    const ac = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) ac.abort()
    })

    let upstream
    try {
      upstream = await fetchImpl(target, {
        method,
        headers,
        body,
        signal: ac.signal,
        redirect: 'manual',
      })
    }
    catch (err) {
      if (ac.signal.aborted) return
      logger?.warn?.(`kharon 上游请求失败（${method} ${rel}）：${messageOf(err)}`)
      return sendJson(res, 502, 'upstream-error', `内核不可达：${messageOf(err)}`)
    }

    res.statusCode = upstream.status
    for (const [k, v] of upstream.headers) {
      if (HOP_BY_HOP.has(k.toLowerCase())) continue
      res.setHeader(k, v)
    }

    const contentType = upstream.headers.get('content-type') || ''
    if (SSE_PATHS.has(rel) || contentType.includes('text/event-stream')) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders?.()
    }

    if (!upstream.body) {
      res.end()
      return
    }
    // ★ 字节级透传：不解析、不重组。
    Readable.fromWeb(upstream.body)
      .on('error', () => res.destroy())
      .pipe(res)
  }
}
