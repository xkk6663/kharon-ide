/**
 * 面板运行时：宿主元素登记 + 会话 id 注入。
 *
 * 两件事，每一件都对应一个「不这么做就出错」的坑：
 *
 * ① **宿主元素登记**（`setActiveRoot`）
 *    主题令牌、容器查询与宽度档位都挂在面板根上，不能写 `documentElement` ——
 *    那会把宿主的主题属性改掉。
 *
 * ② **会话 id 注入**（`withSession`）
 *    面板的每个 `/kharon/api/*` 请求都要带 `sessionId`，host 半才知道该打哪台
 *    内核实例。这里只对**自己的前缀**生效，宿主自己的请求一个字节都不碰。
 *
 * ★ 原生侧栏不重写 `fetch`/`EventSource` 全局：请求都经过 `api.ts` / `event-stream.ts`，
 *   显式调 `withSession`。少一层全局猴补，排错时少一个变量。
 */

/** 面板根元素的类名（主题作用域 `.kharon-root` 与它同时挂）。 */
export const ROOT_CLASS = 'kharon-cockpit'

/** host 半注册的前缀路由（与 `src/routes.mjs` 的 `API_PREFIX` 必须一致）。 */
export const API_PREFIX = '/kharon/api/'

type AnyGlobal = Record<string, any>

const g = globalThis as AnyGlobal

let activeRoot: HTMLElement | null = null

export function setActiveRoot(el: HTMLElement | null): void {
  activeRoot = el
}

export function getActiveRoot(): HTMLElement | null {
  return activeRoot
}

/** 给 URL 补上 `sessionId`（已有则不重复补）。 */
export function withSession(url: string): string {
  const sid = typeof g.__kharonSessionId === 'function' ? g.__kharonSessionId() : undefined
  if (!sid) return url
  const i = url.indexOf('?')
  const base = i === -1 ? url : url.slice(0, i)
  const search = i === -1 ? '' : url.slice(i)
  if (/(^|[?&])sessionId=/.test(search)) return url
  return `${base}${search ? `${search}&` : '?'}sessionId=${encodeURIComponent(String(sid))}`
}

/** 面板挂载前 `__kharonSessionId` 也要存在（entry 在 apply 前就可能被调用）。 */
if (typeof g.__kharonSessionId !== 'function') g.__kharonSessionId = () => undefined
