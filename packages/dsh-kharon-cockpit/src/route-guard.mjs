/**
 * 路由注册的幂等守卫。
 *
 * 为什么需要（elab 实测 2026-10-26）：`install_bundle` 的 enable 阶段会**先 apply 新
 * fiber、再销毁旧 fiber**，两者短暂并存时第二次 `webServer.register({path})` 直接抛
 * `duplicate exact route`，于是整行 activate 失败、插件从未真正生效。
 *
 * ★ 状态挂在 ctx 上（WeakMap），不是模块级 Set：模块级 Set 会把同进程里第二个 ctx
 *   （或单测里的第二个假 ctx）误判成「已注册」而整个跳过。隔离粒度必须是「每个 ctx 一份」。
 *
 * 与 elab 的差别：这里对 `register` 抛错采取**降级而非崩溃** —— 路由冲突不该让整个插件
 * 装不上（面板只是少一条数据通道，工具面与设置页仍可用）。冲突会记在返回值里供自检显示。
 */

const perContext = new WeakMap()

function tableOf(ctx) {
  let table = perContext.get(ctx)
  if (table === undefined) {
    table = new Map()
    perContext.set(ctx, table)
  }
  return table
}

function keyOf(kind, path) {
  return `${kind}:${path}`
}

/**
 * 在同一个 ctx 上对同一条路由只注册一次。
 *
 * @param {object} ctx   宿主上下文（作为 WeakMap 键）
 * @param {object} host  `{ webServer: { register(route): () => void }, logger? }`
 * @param {{kind: 'exact'|'prefix', path: string, handler: Function}} route
 * @returns {{dispose: () => void, registered: boolean, error?: string}}
 */
export function registerOnce(ctx, host, route) {
  const table = tableOf(ctx)
  const key = keyOf(route.kind, route.path)
  const existing = table.get(key)

  if (existing) {
    existing.refs += 1
    return {
      registered: false,
      dispose: () => {
        existing.refs -= 1
        if (existing.refs <= 0) {
          table.delete(key)
          try {
            existing.dispose()
          }
          catch {
            /* 卸载阶段不抛 */
          }
        }
      },
    }
  }

  let dispose
  try {
    dispose = host.webServer.register(route)
  }
  catch (err) {
    const message = String((err && err.message) || err)
    host.logger?.warn?.(`kharon 路由注册失败（${key}）：${message}`)
    return { registered: false, error: message, dispose: () => {} }
  }

  const entry = { dispose, refs: 1 }
  table.set(key, entry)
  return {
    registered: true,
    dispose: () => {
      entry.refs -= 1
      if (entry.refs <= 0) {
        table.delete(key)
        try {
          dispose?.()
        }
        catch {
          /* 卸载阶段不抛 */
        }
      }
    },
  }
}

/** 仅供测试：某个 ctx 上当前登记的路由键。 */
export function registeredKeys(ctx) {
  return [...tableOf(ctx).keys()]
}
