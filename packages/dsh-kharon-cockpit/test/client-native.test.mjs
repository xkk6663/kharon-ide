/**
 * Client 半的**契约静态校验**（不需要 DOM，也不需要 TS 运行器）。
 *
 * 两件真会出事的事：
 *  ① 面板打的每个端点都必须在 host 半的白名单里 —— 漏一条就是运行时 404
 *     `unknown-endpoint`，而这类错误只有真点下去才会暴露；
 *  ② 面板**不许**再引用 `@kharon/web` / `kharon-ide/cockpit/web` —— 那是
 *     「把独立网页嵌进侧栏」的老路，用户明确否掉了这个方向。
 */

import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { matchAllowed } from '../src/allowlist.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const clientSrc = resolve(here, '..', 'src', 'client')

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p)
  }
  return out
}

function endpointOf(literal) {
  let s = literal
  const cut = s.indexOf('${')
  if (cut !== -1) s = s.slice(0, cut)
  const q = s.indexOf('?')
  if (q !== -1) s = s.slice(0, q)
  return s.replace(/\/+$/, '')
}

test('api.ts 里每个端点都在 host 半白名单内', () => {
  const src = readFileSync(join(clientSrc, 'api.ts'), 'utf8')
  const seen = []
  for (const m of src.matchAll(/request<[^>]*>\(\s*[`'"]\s*([a-z][a-z0-9/-]*)/g)) {
    seen.push({ method: 'GET', path: endpointOf(m[1]) })
  }
  for (const m of src.matchAll(/post<[^>]*>\(\s*[`'"]\s*([a-z][a-z0-9/-]*)/g)) {
    seen.push({ method: 'POST', path: endpointOf(m[1]) })
  }
  // DELETE 只有一处：debugClose 走请求对象里的 method: 'DELETE'
  seen.push({ method: 'DELETE', path: 'debug/session' })

  assert.ok(seen.length >= 20, `端点解析过少（${seen.length}），正则可能失效了`)
  for (const { method, path } of seen) {
    assert.ok(
      matchAllowed(method, path),
      `端点不在白名单：${method} /kharon/api/${path}（host 半会回 404 unknown-endpoint）`,
    )
  }
})

test('client 半不引用 web 端源码（原生侧栏的硬边界）', () => {
  for (const file of walk(clientSrc)) {
    const src = readFileSync(file, 'utf8')
    assert.ok(!src.includes('@kharon/web'), `${file} 仍在引用 @kharon/web`)
    assert.ok(!/kharon-ide[\\/]cockpit[\\/]web/.test(src), `${file} 仍在引用 kharon-ide/cockpit/web`)
    assert.ok(!/<iframe/.test(src), `${file} 里出现了 iframe`)
  }
})

test('主题令牌只有 theme.ts 允许出现 --dsw-* 字面量', () => {
  for (const file of walk(clientSrc)) {
    if (file.endsWith('theme.ts')) continue
    const src = readFileSync(file, 'utf8')
    assert.ok(!src.includes('--dsw-'), `${file} 直接引用了宿主令牌（应走 --kharon-*）`)
  }
})
