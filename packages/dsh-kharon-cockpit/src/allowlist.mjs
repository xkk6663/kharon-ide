/**
 * `/kharon/api` 前缀路由的端点白名单。
 *
 * ★ 事实源：`kharon-ide/cockpit/api/routes/*.py` 的真实路由表（handle_get /
 *   handle_post / handle_delete 里的 `path == "/api/..."`），不是手写清单。
 *   重新生成方法见 README「复核平台契约」一节的同款脚本思路：
 *   按处理函数分组抓 `path ==` / `u.path ==` / `path.startswith`。
 *
 * 为什么不用通配：`/api/*` 里既有 `pick-folder`（弹窗）也有 `project`（删工程），
 * 通配反代等于把整个内核面一次性交给浏览器侧。方法 + 路径双白名单是最低成本的门。
 */

/** GET：相对 `/api/` 的路径（精确匹配）。 */
export const GET_ALLOW = new Set([
  'architecture',
  'architecture/source',
  'capabilities',
  'chip/job',
  'chip/resolve',
  'debug/audit',
  'debug/breakpoints',
  'debug/disasm',
  'debug/events',
  'debug/memory',
  'debug/peripherals',
  'debug/registers',
  'debug/rtos',
  'debug/runtime',
  'debug/session',
  'debug/source',
  'debug/stack',
  'debug/variables',
  'debug/watch',
  'events',
  'matrix',
  'modbus/map',
  'modbus/meta',
  'modbus/state',
  'modbus/transactions',
  'packs',
  'pkg/job',
  'plan',
  'projects',
  'run-events',
  'runs',
  'runs/active',
  'runs/export',
  'serial/console',
  'serial/control',
  'serial/frames',
  'serial/frames/templates',
  'serial/log-profiles',
  'serial/monitor',
  'serial/monitor/bytes',
  'serial/monitor/decoded',
  'serial/monitor/issues',
  'serial/monitor/poll',
  'serial/monitor/stats',
  'serial/widget/job',
  'serial/widgets',
  'workspace',
  'workspace/tree',
  // 工作区登记簿（切换整个工作区 / 导入示例到指定路径）；`workspaces/{id}/…` 走前缀
  'workspaces',
])

/**
 * 前缀型端点（内核按 `path.startswith` 分发的一组）。
 *
 * ★ 工作区 ICD 全部收在 `workspaces/` 下：`…/{id}/views/{view}`（GET 读）与
 *   `…/{id}/actions/{action}`（POST 写）。视图名/动作名由 provider 声明，
 *   宿主**不再逐个列举** —— 逐个列举就等于宿主替 provider 决定有哪些能力。
 */
export const GET_PREFIX = ['workspaces/']
/** POST 的前缀型端点（动作：写闸由内核/provider 守，白名单只放行形状）。 */
export const POST_PREFIX = ['workspaces/']

/** POST：全部是有副作用的动作。 */
export const POST_ALLOW = new Set([
  'adapt',
  'architecture/project',
  'cancel',
  'chip/ensure',
  'chip/onboard',
  'debug/breakpoints',
  'debug/control',
  'debug/evaluate',
  'debug/registers',
  'debug/session',
  'debug/watch',
  'debug/write',
  'modbus/close',
  'modbus/map',
  'modbus/open',
  'modbus/read',
  'modbus/start',
  'modbus/stop',
  'modbus/write',
  'pick-folder',
  // 适配包市场 + 写动作：内核 `cockpit/api/routes/runs.py` 的 `startswith("/api/pkg/")`
  // 分支只认这 6 个动作（install / remove / verify / update / activate / market）。
  // 面板的「适配包」页会直接调它们，缺一条就是 404 unknown-endpoint。
  'pkg/activate',
  'pkg/install',
  'pkg/market',
  'pkg/remove',
  'pkg/update',
  'pkg/verify',
  'project',
  'run',
  'runs/export',
  'runs/prune',
  'serial',
  'serial/capture',
  'serial/control',
  'serial/decode',
  'serial/frames',
  'serial/frames/auto',
  'serial/frames/codegen',
  'serial/frames/encode',
  'serial/frames/learn',
  'serial/frames/preview',
  'serial/frames/templates/import',
  'serial/frames/verify',
  'serial/loop',
  'serial/monitor',
  'serial/symbolize',
  'serial/widget/cancel',
  'serial/widget/pause',
  'serial/widget/run',
  'serial/widgets',
  'workspace/modules/pull',
  // 工作区树里「缺失工具链」的安装入口（202 + 用 pkg/job 轮询）
  'workspace/tools/install',
  // 工作区登记簿写口：登记 / 切换指针 / 导入示例 / 拉包 / 移除（全部有副作用）
  'workspaces',
])

/** DELETE：只有「关闭调试会话」一个合法端点。 */
export const DELETE_ALLOW = new Set(['debug/session'])

/**
 * **插件本地端点**（不是内核端点）：由宿主自己执行，**绝不进反代**。
 *
 * 与上面三张表分开放的理由：那三张是「内核真实路由表的事实拷贝」，改了就必须同步
 * `cockpit/api/routes/*.py`；而这几个是本插件自己的入口，进内核白名单只会让
 * `bootstrap` 被转发到一台不认识它的内核（404 unknown-endpoint）。
 *
 * `bootstrap`：
 *   - `GET /kharon/api/bootstrap`        → 只读计划（`--full --dry-run`）
 *   - `GET /kharon/api/bootstrap?job=…`  → 进度尾（最近 200 行）
 *   - `POST /kharon/api/bootstrap`       → 一键准备（L2，必须 `confirm:true`）
 *
 * `examples`：
 *   - `GET /kharon/api/examples`         → 示例骨架体检（`kharon examples --json`）
 *   - `POST /kharon/api/examples`        → 落盘示例（L2，必须 `confirm:true`）
 *
 * `platform`：
 *   - `GET /kharon/api/platform`              → 版本列表（`platform versions --json`）
 *   - `GET /kharon/api/platform?ref=<tag>`    → 影响预览（`platform use --dry-run --json`）
 *   - `GET /kharon/api/platform?job=<id>`     → 切版进度尾
 *   - `POST /kharon/api/platform`             → 切版（L2，必须 `confirm:true`）
 */
export const GET_LOCAL = new Set(['bootstrap', 'examples', 'platform'])
export const POST_LOCAL = new Set(['bootstrap', 'examples', 'platform'])

/**
 * 本地端点的方法 + 路径双门（与 `matchAllowed` 同形状，但不会命中内核端点）。
 *
 * @param {string} method 大写 HTTP 方法
 * @param {string} rel    相对 `/api/` 的路径（已去掉尾斜杠）
 * @returns {boolean}
 */
export function matchLocal(method, rel) {
  if (typeof rel !== 'string' || rel === '') return false
  if (method === 'GET') return GET_LOCAL.has(rel)
  if (method === 'POST') return POST_LOCAL.has(rel)
  return false
}

/**
 * 需要注入 `actor` 的端点：内核用它在审计里区分「谁动的」。
 * 面板请求默认 human；插件工具层走内部头 `x-kharon-actor: agent` 时才是 agent。
 */
export const ACTOR_INJECT = new Set([
  'run',
  'serial/widget/run',
  'serial/loop',
  'serial/control',
  'serial/monitor',
  'modbus/open',
  'debug/session',
  // 适配包写动作会改「哪套芯片数据在用」，内核审计必须能区分人与 agent。
  'pkg/install',
  'pkg/remove',
  'pkg/update',
  'pkg/verify',
  'pkg/activate',
  'pkg/market',
  // 接入动作会建工程目录 + 拉 west 模块 + 编译，同样必须能区分人与 agent。
  'chip/onboard',
])

/** SSE 端点：必须字节级透传（保 `id:` 帧，`Last-Event-ID` 续传依赖它）。 */
export const SSE_PATHS = new Set(['events', 'debug/events'])

/**
 * 方法 + 路径双白名单。
 *
 * @param {string} method 大写 HTTP 方法
 * @param {string} rel    相对 `/api/` 的路径（已去掉尾斜杠）
 * @returns {boolean}
 */
export function matchAllowed(method, rel) {
  if (typeof rel !== 'string' || rel === '') return false
  if (method === 'GET') {
    if (GET_ALLOW.has(rel)) return true
    return GET_PREFIX.some((p) => rel.startsWith(p))
  }
  if (method === 'POST') {
    if (POST_ALLOW.has(rel)) return true
    return POST_PREFIX.some((p) => rel.startsWith(p))
  }
  if (method === 'DELETE') return DELETE_ALLOW.has(rel)
  return false
}

/** 该方法允许的端点总数（设置页/自检用，不含前缀型）。 */
export function allowlistSize(method) {
  if (method === 'GET') return GET_ALLOW.size
  if (method === 'POST') return POST_ALLOW.size
  if (method === 'DELETE') return DELETE_ALLOW.size
  return 0
}
