# DSH 插件（Zephyr / Kharon 环境）可行性调研

> 调研日：2026-12-14 ｜ 定稿：同日 21:50 ｜ **修订：2026-12-15（侧栏改为原生 React 组件；不再内嵌/打包 `kharon-ide/cockpit/web`）**
> 形态照 `dsh-elab-cockpit` 的 **dsh-web 适配器**：右栏一个 pane tab，tab 内是六页原生侧栏；宿主 `/kharon/api` 前缀路由 + SSE 透传
> 22:43 选 β（DSH 侧不写 12 个契约）→ 23:05 追加「**最好一套工具，两侧都可以调用，能力一样**」
> → **裁定：工具契约唯一事实源 = kharon 自带 MCP server**，DSH 侧只做**桥 + 闸**，两侧 `tools/list` 逐字一致（§3.2、§3.7）
> 结论一句话：**可行，走自建**——`kharon` 根仓里的一个独立 npm 包，只吃 DSH 平台契约
> （`defineTool` / 右栏 pane tab / `ctx.webServer` 路由）和本机 kharon cockpit 的 HTTP ICD；
> **不 import、不复制任何第三方插件代码**，也不与任何其他插件项目产生耦合。

---

## 0. 结论速览

| 问题 | 结论 | 依据 |
|---|---|---|
| 能不能做 | **能**。宿主半 = cordis bundle；浏览器半 = `dsh.client` 声明的 React bundle | §2.1、§2.2 |
| 依赖谁 | 平台包（`dsh-tools` / `cordis` / `dsh-host-webserver` / `dsh-client-ui-*` / `dsh-client-connection`）+ kharon `:8334`；第三方插件依赖 = **0** | `packages/dsh-kharon-cockpit/package.json` |
| **侧栏形态（本次要求）** | **DSH 右栏一个 `kharon` tab（session 作用域）+ 引导页卡片**；tab 内是**原生侧栏六页**（工程 / 运行 / 串口 / 调试 / Modbus / 设备树·Kconfig·内存旭日）；`keepMounted` 保活 | §3.4.1、§3.4.2 |
| 面板组件 | **直接复用** `kharon-ide/cockpit/web/src`（12,109 行），零重写；插件只加右栏外壳与设置分区 | §3.4.3 |
| 面板取数 | **宿主前缀路由** `ctx.webServer.register({kind:'prefix', path:'/kharon/api'})` → 8334；SSE **字节级透传**（保 `id:` 帧）；前端零源码改动，构建期换前缀 | §3.4.4 |
| **设备树 / Kconfig / 内存旭日（22:15 口径）** | **在右栏 tab 内**（`dash` 工作区的 `ZephyrDashboard` 四页：内存旭日 / Kconfig / 设备树 / 调试器）**原样保留**；不并入工作区树、不搬去设置页 | §3.4.3 行 13 |
| **主工作区树（22:15 口径）** | 只做**工作区树**一棵（`/api/workspace/tree`，980 行聚合），**唯一落点 = DSH 设置页**，右栏不放树；根**以 IDE 根为唯一锚**（判据 `services/elab/core/config.py`），`ZEPHYR_ROOT` 默认交内核派生、只有「打开的就是工作区本身」时显式注入；一个 IDE 根一实例 | §3.5、§3.6.2 |
| **设置页（本次追加）** | DSH 设置分区 `settings.section` = **芯片环境自检**（依赖/版本矩阵，直接从树的芯片节点 `env` / `toolchain` / `packs` 派生）+ **主工作区树（树的唯一入口）**；深检借 run 的 `doctor_deep` 步骤，不新增内核端点 | §3.6 |
| **工具面（23:05 裁定：一套工具，两侧同源）** | 契约**唯一事实源 = kharon 自带 MCP server**（`services/kharon_mcp/server.py`）：12 个 = 已有 7 + 扩充 5（`log` / `serial` / `debug` / `matrix` / `board`）。DSH 侧**一个 `defineTool` 都不写**，用 `ctx.mcpManager.register('kharon', …)` 把 server 桥进来（agent 看到 `mcp__kharon__kharon_*`）；其它 MCP 客户端直连同一个 server → 两侧工具集合 / 参数 / 返回 / 禁止规则**逐字一致** | §3.2、§3.7 |
| **写闸（本次新增）** | 写级标记写在 server 的 `description` 里（保持单一事实源，`mcp-client` 不透传 MCP `annotations`）；DSH 侧 `ctx.on('tools/pre-execute')` 返回 `{kind:'ask'}` → **平台原生审批卡**（`dsh-user-approval`，`allowed-once` 才放行），L2/L3 逐次确认；硬拒绝走 `ctx.tools.guard()`；**agent 侧没有任何改闸入口** | §3.2.3、§3.2.4 |
| **工具能力页（22:36 追加）** | 设置页第 ④ 块：列出 **agent 真正可见的工具全集**（`ctx.tools.getAll()`，不是自报清单），逐个给描述/参数摘要/写级（从描述标记解析）/依赖；**热插拔两级** = 软 `tools.restrict`（改可见性，微秒级）+ 硬 `mcpManager.register()` 的 disposer（起停 stdio server，秒级）。**只允许人操作**，agent 一律拒绝；不重造官方「连接器」页 | §3.8 |
| 实时性 | IDE 原生 `EventSource`（`/kharon/api/events`），`Last-Event-ID` 续传 | §3.4.4 |
| kharon 侧缺什么 | **基本不缺**：HTTP ICD + SSE（`Last-Event-ID` / `?from=` 续传）+ MCP server（**已 12 个**，K1 ✅）+ 驾驶舱 Web | `cockpit/api/routes/**`、`services/kharon_mcp/server.py` |
| 放哪 | `kharon/packages/dsh-kharon-cockpit/`（独立包；不进 west、不参与固件构建） | §1.2 |
| 已经做到哪 | **M0 / M1 / K1 / M2 / M3 / M4（热插拔）代码全部完成（2026-12-15）**。kharon 侧：MCP server 12 工具 + 写级标记 + confirm 闸（29/29）。插件侧：桥 + 闸 + 前缀路由 + 按需托管（M1）；会话根绑定 + 右栏 pane（M2）；`pkg/*` 白名单 + `settings.section` 设置页（环境总览 / 芯片矩阵 / 主树唯一入口 / 深检）+ 工具能力页 A–C + `src/env.mjs` 环境冗余保险（M3）；`/kharon/api/toolface` 本地 exact 路由 + `bridge-on/off`、`restart`、`probe`、`restrict`、`reset` 热插拔 + 审计留痕（M4）。**剩：桌面真会话验收（M1–M4 一次跑完）+ M4 上架材料** | `npm run check` 通过；`npm test` **125/125**；`npm run build` + `verify:contract` OK（`lib/client.js` ≈ 774 KB / CSS ≈ 161 KB）；`python tests/test_kharon_mcp.py` 29/29；`.work/dsh-verify/probe.json` |
| 最大风险 | ① 桌面 `file://` 下相对路由可用性（elab 已验证，仍需自测） ② 0.2→0.3 右栏 tab 契约差异 ③ Python 子进程泄漏 ④ 误烧板 ⑤ 审批 seam 未组合时 `ask` 直接 deny ⑥ 环境保险的 fail-open 边界（判定不出就不拦） | §5 |
| 工期（单人） | 插件侧 **M0–M4（热插拔）代码已全部落地**；剩余 = 桌面真会话验收 + M4 上架（图标 / 截图 / catalog）。kharon 侧 **K1 ✅** | §6 |
| 明确不做 | 内建内核、自带 sidecar、iframe 直嵌 8334、跨项目相位桥 | §7 |

---

## 1. 定位与归属

### 1.1 只做一个形态：kharon 驾驶舱工作台

| 面 | 消费方 | 内容 | 判定 |
|---|---|---|---|
| **工具面** | DSH agent **与**其它 MCP 客户端 | **一套**工具（12 个），契约唯一事实源 = kharon MCP server；DSH 侧只做桥 + 闸，两侧能力一致（§3.2） | 主线，M1 接桥 |
| **面板面** | 人 | 同一个 ICD 事件流画成的 React 面板：阶梯进度 / 通道日志 / RAM·FLASH / 串口 | 主线，M2–M3 |
| **设置面** | 人（装环境时） | DSH 设置分区一节：芯片开发环境依赖/版本自检 + 主工作区树（§3.6）+ 工具能力台账与热插拔（§3.8） | M3–M4 |

> 面板不是"给 agent 看的第二块屏"，而是**同一份事实源**的另一种呈现：agent 起 run，人看着它走完；
> 面板不产生新状态，也不绕过 `actor` 归属。
> 工具面同理：**不是给 DSH 另写一套**，而是让 DSH 与其它客户端消费同一个 server（§3.2）。

### 1.2 放 kharon 根仓，而不是 kharon-ide

| 方案 | 好处 | 代价 |
|---|---|---|
| 放 `kharon-ide/`（L5 工具层，符合原分层） | 分层一致 | 独立 npm 包被迫跟 Python/前端发布节奏绑在一起 |
| **放 `kharon/packages/`（本次选择）** | 与水区/应用/板级同仓迭代；`link:` 装本机即可热改 | 偏离 `ARCHITECTURE.md §1` 的 L5 归属 → 已在该文档补「DSH 插件例外」一行 |

约束（写死，防漂移）：该目录**不进 `west.yml`**、不被任何 `applications/*` 引用、
不产生固件构建依赖；只允许 `kharon → 插件 →（HTTP）cockpit` 这一条单向调用。

---

## 2. 已确证事实（证据表）

### 2.1 宿主面（Host / Node 侧）

| 能力 | 契约 | 证据 |
|---|---|---|
| 注册工具 | `ctx.tools.register(defineTool({ name, description, parameters, output, execute }))`，卸载靠 disposer | `@deepseek-ai/dsh-tools` `README.zh.md`「注册工具」 |
| **具名 HTTP 路由（本插件主通道）** | `ctx.webServer.register({ kind: 'exact'\|'prefix', path, auth, handler\|resource })`；`auth` 可 `required`/`anonymous`/`deny` 或同步选择器；默认 `required` 要求存活 Peer | `dsh-host-webserver` `README.zh.md`「注册路由」；elab `src/adapters/kernel-http/routes.ts` 用 `prefix: '/elab/api'` |
| SSE 透传 | 路由 handler 是原生 `(req, res)`，可逐字节转发上游 SSE（保 `id:` 帧 / `no-transform` / 心跳） | elab `routes.ts` 注释 ④（实测） |
| 精确 Fetch 路由（备用） | `ctx.connection.fetch.register({ path, methods, requestBody, fetch })`；走共享 `/api` 通道，**仅 owner Peer** | `dsh-client-connection/src/rpc.ts:147-176` |
| 通用 RPC 通道（备用） | `ctx.connection.rpc.handle(channel, handler)`；客户端 `rpc.call(channel, endpoint, payload, signal)` | `src/rpc.ts:177-202`、`:261-283` |
| 来源/凭据栅栏 | Host 必须回环或命中 `trustedHosts`；`Origin` 同 authority；拒 `sec-fetch-site: cross-site` | `dsh-client-connection` `README.zh.md`「浏览器请求信任」 |

### 2.2 浏览器面（Client / React 侧）

| 能力 | 契约 | 证据 |
|---|---|---|
| 客户端 bundle 声明 | `package.json` 的 `dsh.client = { platform: 'web', immediately: true }` + `exports["./client"]`；宿主在 `/plugins/<pkg>/client.js` 提供 | `dsh-client-modules` `README.zh.md`；elab `package.json` `dsh.client` |
| **加载器（0.3 仍在用）** | 产物首句直接 `window.__ModuleLoader__.load({ id, factory(require) { … return { inject, apply } } })`；工厂返回 cordis 插件对象 | `dsh-client-modules/lib/client.js`（平台自身包就这样写）；elab `src/adapters/dsh-web/index.tsx:14-30` |
| **右栏 pane tab（本插件的主落点）** | `'sidebar.right.pane.tab'` 是 **keyed / session 作用域**；先 `ctx.sidebarRightTabs.register({ id, kind, title, keepMounted?, guide? })`，再用 `key` = 类型 id 注册正文 | `dsh-client-ui-sidebar-right/src/client/contract/slots.ts`；`dsh/docs/subsystems/sidebar-right.zh.md`「Tab 类型注册」 |
| 打开右栏 tab | `ctx.sidebarRight.openTab(kind, options?)`；`guide` 卡片点击即打开该类型 | `ui-sidebar-right/src/client/index.ts:234`；同上文档 |
| 保活 | `keepMounted: true` —— 正文跨隐藏 / 会话切换 / 停靠切换保留 | 同上文档「Tab 类型注册」表 |
| 左栏入口（M3 可选） | `sidebar.panellist`（list，root）：`{ name, id, order, label, locale }`，id 寻址 `main` keyed slot 的同名面板 | `ui-sidebar/src/client/contract/slots.ts`；`ui-plugin-manager/src/client/index.ts:189-195` |
| 设置分区（M3） | `sidebar.settings`（single，root）承载设置面板；elab 的 `SettingsSection` 同构 | 同上契约；elab `src/adapters/dsh-web/SettingsSection.tsx` |
| 主题 | 客户端可注入 `theme` 服务读当前配色，再映射到自有 token | elab `theme/dsw-map.ts`（`applyThemeScheme`） |
| slot 纪律 | 注册即独占该 key 的渲染权；未声明的子 slot / 重复注册在加载期抛错；disposer 级联撤子 slot | `dsh-client-ui-slots` `README.zh.md`「声明纪律」 |
| 工具卡片（可选） | 客户端经 `tool.call.toolview` 选 renderer 渲染工具调用 | `dsh-tools` `README.zh.md`「presentCall/presentResult」段 |

> 以上全部读自**平台自身**的包（随桌面版打进 `app.asar`，版本 `0.3.0-rc.2`）；
> 复核方式见 §8 的 `platform-survey.mjs`（`list` 看文件名、`grep` 搜内容），不依赖任何第三方插件。

### 2.3 kharon 侧（数据源）

| 事实 | 证据 |
|---|---|
| 驾驶舱是**同内核 + kharon 主机事实源**，默认 8334，与 classic 8333 并列 | `services/kharon/__main__.py::cmd_cockpit` |
| HTTP 面：`/api/capabilities`、`/api/projects`、`/api/plan`、`/api/run`、`/api/runs/active`、`/api/run-events`、`/api/events`(SSE)、`/api/serial/*`、`/api/debug/*`、`/api/adapt`、`/api/chip/ensure`、`/api/architecture`、`/api/matrix`、`/api/workspace/*` | `cockpit/api/routes/{system,project,runs,serial,debug}.py` |
| SSE：`Last-Event-ID` + `?run=&from=` 续传；心跳 15 s；`MAX_SSE_CONNS = 16`；proc 行 100 ms 合批 | `cockpit/api/routes/sse.py`、`cockpit/core.py:99-107` |
| 事件信封：`run/*` 持久不可丢、`proc/*` 可丢、`seq` 全局单调、`actor` 必填、`verdict` 三态 | `docs/design/ICD_cockpit_events.md §2–§3` |
| `/api/run` 收 `actor` 字段（agent 发起的 run 面板可见、可取消） | `cockpit/api/routes/runs.py:178` |
| 档位/步骤由内核自描述：`capabilities.meta.plans` + `meta.steps` | `cockpit/platform/state.py:101-105` |
| 已有 7 个意图级 MCP 工具：`kharon_status/projects/plan/run/run_status/cancel/ensure` | `services/kharon_mcp/server.py:348-436` |
| 「DSH 若要接，只作为外部消费者」 | `kharon-ide/README.md:424` |

### 2.4 载体差异（取数方式怎么定）

| 载体 | 页面来源 | 取数 | 对插件的含义 |
|---|---|---|---|
| 浏览器（`dsh web`） | `http://127.0.0.1:<port>` | 同源相对 URL | 直连宿主前缀路由即可 |
| **DSH 桌面（Electron）** | `file://` 加载 dist，fetch 经 IPC 桥接 | 由桥接解析到宿主 HTTP | 相对 URL 是否可用**取决于桥接实现**；elab 插件在桌面即用相对路由（`/elab/api/*`），说明该路径可走，但我们仍把它列为 M2 第一天的验证项（R1） |

结论：**照 elab 用宿主前缀路由**（`/kharon/api/*`），SSE 同源；不在面板里写死 `127.0.0.1:8334`。
若 R1 验证失败（桌面相对 URL 不可用），退化路径是 `connection.fetch.register`（精确路由，走 `/api` 通道），
前端只换前缀常量，不改组件。

### 2.5 参考实现：`dsh-elab-cockpit`（同构，不依赖）

| 事实 | 证据 |
|---|---|
| 浏览器半入口：产物**第一句直接** `window.__ModuleLoader__.load({ id, factory(require){…} })`；`apply` 只做 `ctx.slots.inject/register` | `dsh-elab-flow/packages/dsh-elab-cockpit/src/adapters/dsh-web/index.tsx:14-30`；平台自己的 `dsh-client-modules/lib/client.js` 同样写法 |
| **只注册一个右栏 pane**，工作区导航在 pane 内部 | 同上；`CockpitPane.tsx`（1398 行）+ `SerialPane/ModbusPane` 在内部切换 |
| 宿主路由 `/elab/api/*`：方法白名单、`actor` 注入、**SSE 字节级透传**（保 `id:` 帧）、进程按需拉起 | `src/adapters/kernel-http/routes.ts`（473 行，头部注释 ①–⑤） |
| 路由幂等守卫：per-ctx `WeakMap`，避免重装 bundle 撞 `duplicate exact route` | `src/adapters/kernel-http/route-guard.ts`（实测 2026-10-26） |
| 构建：esbuild **cjs 单表达式** + `external:['react']`，**只编译本包 `src/client/**`**（原生侧栏，不再 alias 到 web 端源码），契约手写在外壳 | `scripts/build-client.mjs` + `verify-client-contract.mjs` |
| 设置/引导：`SettingsSection`、`PackSettingsView`、`BootstrapWizard` 走 DSH 设置分区与引导页 | `src/adapters/dsh-web/{SettingsSection,PackSettingsView,BootstrapWizard}.tsx` |
| 差异：elab 按 0.2 契约 `{ name, id }` 单段注册；0.3 右栏 tab 是 **keyed + 两段式**（先 `sidebarRightTabs.register`，再用 `key` 注册正文） | `dsh-client-ui-sidebar-right/src/client/contract/slots.ts`；`ui-deliverables/src/client/index.ts:93-96`（用 `key`） |

---

## 3. 插件形态：kharon 驾驶舱

### 3.1 架构

```mermaid
flowchart LR
  AGENT["DSH agent<br/>(工具调用)"]
  OTHER["其它 MCP 客户端<br/>(Claude Code / Cursor / 自研)"]
  PANE["右栏 pane<br/>tab=kharon（原生侧栏六页）"]
  HOST["插件宿主半<br/>桥 + 闸 + /kharon/api 前缀路由"]
  MCPS["kharon MCP server<br/>(12 工具 = 唯一契约源)"]
  KERNEL["kharon cockpit :8334"]
  WS["Zephyr 工作区<br/>west / SDK / applications"]

  AGENT -->|"mcp__kharon__kharon_*"| HOST
  HOST -->|"pre-execute ask → 平台审批卡"| AGENT
  HOST -->|"mcpManager.register<br/>(stdio, --no-autostart)"| MCPS
  OTHER -->|"直连同一 server"| MCPS
  PANE -->|"同源 fetch / EventSource<br/>(/kharon/api/*)"| HOST
  HOST -->|"方法白名单 + loopback"| KERNEL
  MCPS -->|"CockpitClient"| KERNEL
  KERNEL --> WS
```

四条硬边界（已写进代码，不只写在文档里）：

1. **仅 loopback**：`baseUrl` 不是 `127.0.0.1/localhost/::1` → 构造期抛错（`src/cockpit.mjs`）；
2. **路径白名单**：M0 只有 8 个只读路径，非白名单直接拒，不发请求；
3. **写闸不在我们这儿发明**：`tools/pre-execute` 返回 `ask` → 平台审批 seam；硬拒绝用 `tools.guard()`（§3.2.4）；
4. **错误归一**：`unreachable / timeout / http / bad-json / not-whitelisted` + 可执行 `hint`，
   agent 拿到结构化 JSON，不中断轮次。

### 3.2 工具契约：**一套工具，两侧同源**（23:05 裁定）

> 用户 22:43 选 β（DSH 侧不写 12 个契约），23:05 追加「**最好一套工具，两侧都可以调用，能力一样**」。
> 裁定：**契约唯一事实源 = kharon 自带 MCP server**（`kharon-ide/services/kharon_mcp/server.py`）。
> DSH 侧**一个 `defineTool` 都不写**，只把 server 桥进来；其它 MCP 客户端直连同一个 server，
> 拿到的 `tools/list` 完全相同 → 两侧的**工具集合 / 参数 / 返回 / 禁止规则逐字一致**，只有名字多一层 `mcp__kharon__` 前缀。

#### 3.2.1 工具清单（12 个 = 已有 7 + 扩充 5，全部在 server 侧）

| 工具 | 动作 | 上游 | 读写 | server 现状 |
|---|---|---|---|---|
| `kharon_status` | 能力/版本/活跃 run/串口 | `GET /api/capabilities` | 读 | 已有 |
| `kharon_projects` | 工程卡（应用/产品/target/板） | `GET /api/projects` | 读 | 已有 |
| `kharon_plan` | 档位 → 步骤解析、前置预检（不执行） | `GET /api/plan` | 读 | 已有 |
| `kharon_run` | 起 run（steps），`actor` 默认 `agent` | `POST /api/run` | 写 | 已有（`server.py:246`） |
| `kharon_run_status` | 活跃/最近 run + 事件快照（`after` 增量） | `/api/runs/active`、`/api/run-events` | 读 | 已有（`:267`） |
| `kharon_cancel` | 取消 run（杀进程树 + 落事件） | `POST /api/cancel` | 写 | 已有 |
| `kharon_ensure` | 芯片确保 / 外来工程适配（`apply` / `install_tools`） | `POST /api/chip/ensure` | 写 | 已有（`:295`） |
| `kharon_log` | **按通道**取日志尾 | `/api/run-events?channel=` | 读 | **扩充** |
| `kharon_serial` | 串口门面：open/close/read/write/capture | `/api/serial/*` | 写（默认关） | **扩充** |
| `kharon_debug` | 调试门面：session/断点/寄存器/内存 | `/api/debug/*` | 写（默认关） | **扩充** |
| `kharon_matrix` | CI 矩阵 | `GET /api/matrix` | 读 | **扩充** |
| `kharon_board` | 门面 `action = tree \| modules \| arch`（`node`/`depth`/`refresh`，§3.5.5） | `/api/architecture`、`/api/workspace/*` | 读 | **扩充** |

扩充的 5 个都是**薄包装**：照 server.py 现有 7 个的写法各 20–40 行（`_need` / `_steps_list` / `CockpitError` 都在手边），上游端点全部已存在。**工期 +2 人日，记在 kharon 侧，不进插件工期**（§6）。

为什么不在 DSH 侧补这 5 个：那样 DSH 就比其它 MCP 客户端**多** 5 个能力，两侧不再一致，直接违背「能力一样」。

#### 3.2.2 DSH 侧看到的形状（都是平台现成行为，无需我们改）

| 项 | 事实 | 证据 |
|---|---|---|
| 名字 | `mcp__kharon__<rawName>`（raw 名只上线、不解析） | `dsh-mcp-client/src/tools.ts` 首注 |
| 描述 / 参数 | **原样透传** server 的 `description` + `inputSchema` | 同文件 `:260-261`、`:435-440` |
| 写级 | **不透传 MCP `annotations`**（实测 `grep annotations` 在 `dsh-mcp-client/src/` **0 命中**）→ 只能靠描述里的约定标记 | §3.2.3 |
| 可见性 | `ctx.tools.getAll()` 能看到全部（含别家插件的） | `dsh-tools/src/index.ts:387` |

#### 3.2.3 写级：标记写在 server 的 `description` 里（保持单一事实源）

| 标记（描述结尾） | 含义 | DSH 插件动作 |
|---|---|---|
| `【只读】` | L0 | 放行 |
| `【写 L1】` | 只动构建产物 / 日志 / 可取消的 run | 放行 + 审计 |
| `【写 L2】` | 动硬件（`flash` / `debug_verify` 步、串口写、调试写） | `ask`（平台审批卡，文案写明端口/芯片） |
| `【写 L3】` | 改仓 / 装工具（`ensure` 的 `apply` / `install_tools`、`modules pull`） | `ask` + 文案写明后果 |

- 标记同时**对模型可见**（描述本来就是模型读到的），等于把「这步会真烧板」写进提示；
- 解析不到标记 → **保守当 L2**（宁可多问一次）；
- 细化规则在插件侧按 args 判：例如 `kharon_run` 的 `steps` 与 `capabilities.steps.onhw` 有交集才升到 L2（只 build 就是 L1）；
- **server 侧另有一套硬规则，两侧都有、不依赖任何 client**：仅 loopback、`env` 不 ok 拒 L2/L3（§3.6.3）、未知项目名在 202 之前就报错（`tool_run:246-253` 已有）、长任务单飞。

#### 3.2.4 插件侧的策略层（是闸，不是契约）

| 钩子 | 用途 | 证据 |
|---|---|---|
| `ctx.on('tools/pre-execute', async (exec, next) => …)` | 按 §3.2.3 判定；L2/L3 返回 `{kind:'ask', reason, displayReason:{en, zh}}`；否则 `next()` | `dsh-tools/src/events.ts`（waterfall，agent 作用域分发）；`pipeline.ts:312-328` |
| `ctx.tools.guard(fn)` | **单调拒绝**：`env` 不 ok、桥未就绪、写级表读不到 → 返回 reason | `dsh-tools/src/index.ts:583`（"evaluated after extensible pre-execute policy and before the tool body"） |
| `ctx.on('tools/result', …)` | 审计一行 `{at, agent, tool, level, outcome}`（**不记参数**） | `events.ts`（emit，失败被隔离） |

审批走平台原生 seam：`ask` → `ctx.get('approval').request({agent, toolName, callId, reason, displayReason, signal})`（`pipeline.ts:585`）→ 结果 `allowed-once` 放行；`rejected` / `cancelled` / `unavailable` **各自 deny**，即**失败即关闭**（`dsh-user-approval` README：「应答者缺失或失败时返回 `unavailable`，使操作以拒绝方式关闭」）。

> 也就是说：**二次确认不需要我们做任何 UI**，审批卡是平台自己的（`dsh-client-ui-approval`）。
> 其它 MCP 客户端没有这层卡 —— 它们的等价物是 server 的硬规则 + 描述里的写级标记（模型自证）。这一点在 §3.7.4 单独讲清。

#### 3.2.5 计数与测试口径的变化

- 旧：`TOOL_SPECS.length ≤ 12`（`test/contracts.test.mjs`）是**唯一计数事实源**；
- 新：**工具数由 server 的 `tools/list` 决定**（12），插件侧不再有契约表，只有**策略表**（`src/policy.mjs`：名字 → 写级解析 + args 谓词）。
  测试改为：① 策略表能解析 12 个名字的标记；② 解析不到 → L2；③ `steps ∩ onhw` 升 L2；④ 闸对 L0/L1 放行。

### 3.3 宿主托管（M1）

| 事项 | 做法 | 为什么 |
|---|---|---|
| 探活 | 先 `GET /api/capabilities`；活着直接复用 | 8334 是单例，重复拉会抢端口 |
| 按需拉起 | 只在探活失败时 spawn `python -m cockpit.server --port 8334` | 不替用户常驻一个内核 |
| 解释器 | 优先 `kharon-ide/.deps/venv/Scripts/python.exe`，缺则报错指 `kharon.cmd bootstrap` | 不自带 Python，不下载工具链 |
| 编码 | `-u` + `PYTHONIOENCODING=utf-8` | Windows 中文工程名/日志会乱码（历史踩坑） |
| 回收 | Windows Job Object 终结进程树；空闲 1800 s 自杀 | 插件被卸/DSH 退出后不能留僵尸 python |
| 端口冲突 | 启动前探端口；失败把 stderr 尾 20 行回给 agent | 报错要可执行，不要"启动失败"四个字 |
| **与 MCP server 的所有权边界** | cockpit 只由**插件**托管；桥进 DSH 的 kharon MCP server 一律带 **`--no-autostart`**（它默认会自己拉起 cockpit） | 两个拥有者 = 两个 python 进程 + 抢 8334（R18）；`server.py:47` 的 `autostart` 默认 True，必须关掉 |

### 3.4 侧栏与面板：照 elab 的形态（右栏 pane tab + 宿主路由）

#### 3.4.1 形态裁决

| 位置 | 形态 | 依据 / 理由 |
|---|---|---|
| **DSH 右栏**（`rightbar`，每会话一份停靠面） | **一个 `kharon` tab**，tab 内就是 IDE 驾驶舱（工程轨 / 阶段轨 / 证据轨 / 9 个工作区，**含 `dash` 的设备树 / Kconfig / 内存旭日 / 调试器**），`keepMounted: true` | **elab 同构**：`dsh-elab-cockpit` 只注册一个 pane（`CockpitPane`），工作区导航在 pane 内部；右栏首开占视口 45%、可拖到 70% |
| DSH 左栏（`sidebar.panellist`） | 可选：**1 个**「Kharon」入口 → 全局面板（完整三列，宽屏用） | 平台里 panellist 的 id 一一寻址 `main` keyed slot；不是主路径，M3 再加 |
| DSH 设置（`sidebar.settings` 分区） | **诊断台**：芯片环境自检矩阵 + **主工作区树（树的唯一入口）** + 适配包市场 / 首次引导 | elab 的 `SettingsSection` / `PackSettingsView` / `BootstrapWizard` 同构 |
| **不做** | 右栏 9 个 tab、左栏 11 项 | 右栏 tab 是**会话级地址**（每 tab 一份会话状态），9 个 tab = 9 份重挂载；左栏塞 11 项会挤爆导航，且不随工程显隐 |

> **树的分工（用户 2026-12-14 22:15 裁定，覆盖上一版「树进右栏」）**：
> 右栏 tab = **干活台面**——设备树 / Kconfig / 内存旭日 / 调试器留在 `dash` 工作区里原样用；
> **主工作区树（`/api/workspace/tree`）只放设置页**，右栏不放、也不与那三页并成一棵。
> 理由：那三页是**构建产物投影**（先有 build 才有数据、天然贴 run），属干活台面；
> 工作区树是**工程 / 依赖导航**（进程级、5–9 s、带 west 拉取动作），放设置页不抢右栏宽度，也不和 run 状态混在一起。

> 「侧栏复现驾驶舱功能」的落点：**右栏那个 tab 里是原生侧栏六页**——工程选择、阶段轨、证据轨、串口、调试、Modbus、设备树/Kconfig/内存旭日，
> 由本插件的 React 组件直接实现（**不内嵌独立网页、不打包 `kharon-ide/cockpit/web`**），颜色走 `--kharon-*` 令牌映射。
> 不是把功能拆成 9 个平台 tab；这与 elab 的 dsh-web 适配器一致，也避免平台 tab 与会话状态耦合。

**借鉴 vs 照抄**：elab v1.2.0 的浏览器半按 **0.2 契约**写（`ctx.slots.register({ name, id })` 单段式）；
当前桌面是 **0.3.0-rc.2**，右栏 tab 改成**两段式**——先 `ctx.sidebarRightTabs.register(definition)` 注册类型，
再用 `key` 注册正文（`dsh-client-ui-deliverables` 就是这么写的）。我们照它的**结构**、按 0.3 的**接口**实现。

#### 3.4.2 右栏 tab 的两段式注册（0.3 契约，已核对平台源码）

```ts
// ① 类型：静态定义（id 唯一；kind 是 openTab 点名的对象）
ctx.effect(() => ctx.sidebarRightTabs.register({
  id: 'dsh-kharon-cockpit',
  kind: 'kharon',
  title: () => 'Kharon 驾驶舱',
  keepMounted: true,                       // 切走 tab 不卸载：串口监视/调试会话不丢
  guide: { order: 20, title: () => 'Kharon 驾驶舱', description: () => '编译 / 烧录 / 串口 / 调试闭环' },
}), 'kharon:tab-type')

// ② 正文：keyed slot，key = 类型 id
ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
  { name: 'sidebar.right.pane.tab', key: 'dsh-kharon-cockpit', locale: 'kharon' },
  KharonPane,
))
```

| 事实 | 证据 |
|---|---|
| 右栏 tab 是 **keyed / session 作用域**，key = 类型 id | `dsh-client-ui-sidebar-right/src/client/contract/slots.ts`（`'sidebar.right.pane.tab': { kind: 'keyed'; scope: 'session' }`） |
| 类型必须先注册：`ctx.sidebarRightTabs.register({ id, kind, patterns?, canOpen?, title, keepMounted?, guide? })` | `dsh/docs/subsystems/sidebar-right.zh.md`「Tab 类型注册」 |
| 打开 tab：`ctx.sidebarRight.openTab(kind)` / `openContent(kind, content)` | `ui-sidebar-right/src/client/index.ts:234` |
| 引导页卡片：`guide: { order, title(), description?(), icon? }`，点卡片即打开该类型 | 同上文档 |
| 平台自家页面也用 `key` 注册正文 | `dsh-client-ui-deliverables/src/client/index.ts:93-96` |

> 用户可见路径：右栏「引导」页出现 **Kharon 驾驶舱** 卡片 → 点开即 tab；之后在同一会话里常驻（`keepMounted`）。

#### 3.4.3 功能对等矩阵（IDE 的全部功能 → 右栏 tab 内）

| # | IDE 功能 | 组件（行数） | 端点 | 在 tab 内怎么保留 | 阶段 |
|---|---|---|---|---|---|
| 1 | 工作区树（工程 / 芯片 / 依赖导航，点产品×target 进驾驶舱） | `WorkspaceTree`（442） | `/api/workspace/tree` | **只挂设置页**（§3.6.2 ③，`embedded` 宽栏两列），**不进右栏**；点项目可跳回右栏 tab | M3 |
| 2 | 顶栏：连接态 / 契约版本 / 适配包 / 串口后端 / 字号 / 主题 | `App.tsx` header | `/api/capabilities` | 原样（连接态读 SSE 状态）；窄宽度下由 IDE 自己的 `<820px` 规则收成下拉 | M2 |
| 3 | 工程轨：卡片、多 target、运行中锁定 | `ProjectsRail`（1020） | `/api/projects` | 原样；右栏窄时收成顶栏工程下拉（IDE 已有 `compactSelector`） | M2 |
| 4 | 工程适配 / 改名 / 移除 / 切探针 | 同上 + `manage` 弹层 | `POST /api/adapt`、`/api/project` | 原样，L3 二次确认 | M3 |
| 5 | 阶段轨：全闭环 / 单步 / clean / jobs / 取消 / 刷新 / 门禁 | `StageRail`（772） | `/api/plan`、`/api/run`、`/api/cancel` | 原样；`actor` 由宿主按入口注入（面板=human / 工具=agent） | M2 |
| 6 | 证据轨 9 个工作区 Tab（profile 重排、Zephyr 专属过滤） | `EvidenceRail`（871）+ `workspaces.ts` | — | 原样（这就是「侧栏功能」本体，不拆成平台 tab） | M2 |
| 7 | 构建 / 烧录 / 工具：日志环 4000 行、截断提示、导出日志/证据链、清空 | `LogView`（223）+ `store/logs` | `/api/events`（SSE） | 原样 | M2 |
| 8 | 跟随 agent run（2 s 轮询 `/api/runs/active`，只跟新出现的） | `App.tsx` effect | `/api/runs/active` | 原样 | M2 |
| 9 | 串口：行/字节/终端/波形、监视开关、发送、DTR/RTS、复位、帧模板、解码、symbolize、抓包、loop、连接方式 | `SerialWorkspace`（2717） | `/api/serial/*`（11 条） | 原样；SSE 透传保 `id:` 帧，波形不断流 | M3 |
| 10 | 调试：会话/断点/控制/evaluate/寄存器/watch/写内存/SVD/RTOS/反汇编 | `DebugWorkspace`（1761） | `/api/debug/*`（7 条） | 原样，L2 二次确认 | M3 |
| 11 | Modbus：主站开关、轮询、单次读写、点表、事务 | `ModbusWorkspace`（626） | `/api/modbus/*`（6 条） | 原样，L2 二次确认 | M3 |
| 12 | 多板矩阵 | `MatrixWorkspace`（213） | `/api/matrix` | 原样 | M3 |
| 13 | 设备树 / Kconfig / 内存旭日 / 调试器（`dash` 四页） | `ZephyrDashboard`（623） | `/api/zephyr/{footprint,kconfig,devicetree,runners}`（4 条）+ `report` 步 | **原样留在右栏 tab 的 `dash` 工作区**（22:15 裁定）；不并入工作区树、不搬设置页 | M3 |
| 14 | 架构：Board/APP/Product、新建产品、源码定位 | `ArchitectureWorkspace`（592） | `/api/architecture`(+2) | 原样 | M3 |
| 15 | 芯片适配包市场 | `PacksView`（501） | `/api/pkg/*`（6 条） | 原样；设置分区里的「环境自检」复用其入口（§3.6.5） | M3 |
| 16 | 主题 / 字号 / 列宽持久化 | `layoutStore`（177）、`themeStore` | — | 原样；`--elab-*` token 跟随 DSH 主题由 `theme/dsw-map.ts` 式映射解决（R5） | M2 |
| 17 | 日志通道语义（`serial/*`、`tool:*`、proc/step 归类） | `@elab/cockpit-ui-core` `channels.ts` | — | 构建期 alias 内联（elab 同款做法） | M2 |

合计：**12,109 行 TS/TSX、46 条 `/api/*`** 全部保留；差异只有「谁供给数据」与「外壳挂哪」。

#### 3.4.4 取数：宿主前缀路由 + SSE 字节透传（elab 同构）

| 项 | 做法 | 依据 |
|---|---|---|
| 路由 | `ctx.webServer.register({ kind: 'prefix', path: '/kharon/api', auth: 'required', handler })` | `dsh-host-webserver`「注册路由」；elab `src/adapters/kernel-http/routes.ts` 用 `prefix + '/elab/api'` |
| 转发 | 方法白名单（GET/POST 按端点表）+ 只打 `127.0.0.1:8334` | elab 「方法白名单：只转发已知端点，不做通配反代」 |
| `actor` | `POST /kharon/api/run` 统一注入：面板入口 = `human`，工具调用 = `agent` | elab routes.ts ③ |
| SSE | `/kharon/api/events` **字节级透传**：保 `id:` 帧（`Last-Event-ID` 续传）、`no-transform`、心跳 | elab routes.ts ④ |
| 幂等 | 路由注册挂 per-ctx WeakMap，重装 bundle 时不撞 `duplicate exact route` | elab `route-guard.ts`（实测踩坑） |
| 前端改动 | **零源码改动**：构建期把字面量 `"/api/` 前缀替换成 `"/kharon/api/`（46 条 + SSE 1 条） | 见 §4.3 |
| 为什么不用 `connection.rpc` | 要么逐条写 46 个 shim、要么上 Typert 生成链；elab 已验证路由方案 | §3.4.1 借鉴 |
| 为什么不用 `/api/...` | 那是 DSH 网关的通道（typert mux + 精确路由），不能占 | `dsh-api-gateway`「/api」 |
| Electron 相对 URL | elab 在桌面就是这么跑的；仍列为 R1，M2 第一天验 | §5 R1 |

#### 3.4.5 写操作分级（面板与 agent 两套门禁）

| 级 | 端点（示例） | 面板 UI | agent（走 MCP server，§3.2.3） |
|---|---|---|---|
| **L0 只读** | `capabilities`、`projects`、`plan`、`runs`、`runs/active`、`architecture(+project/source)`、`pkg/market`、`serial`(读)、`serial/console`、`frames/templates`、`decode`、`symbolize`、`matrix`、`workspace/tree` | 直接可用 | 放行 |
| **L1 可逆** | `run`、`cancel`、`serial/monitor` 开/关、`serial/loop`、`serial/widget/cancel`、`report` 步、`pick-folder`、`pkg/verify` | 直接可用（有进度/可取消） | 放行 + 审计（`actor=agent`） |
| **L2 动硬件** | `flash`/`debug_verify` 步、`serial`(写)、`serial/capture`、`serial/frames/learn`、`debug/session\|control\|write`、`modbus/open\|start\|stop\|write`、`chip/ensure` | **二次确认**（写明端口/芯片） | **`ask` → 平台审批卡**（逐次，不设"记住"） |
| **L3 破坏/变更仓** | `project`(rename/remove)、`adapt`、`pkg/install\|update\|remove\|activate`、`frames/templates/import`、`workspace/modules/pull` | 灰底 + 明确后果 + 二次确认 | **`ask` + 文案写明后果**；`env` 不 ok 时由 `guard` 直接拒 |

> IDE 的动词纪律（`GET` 纯读 / `POST` 有副作用）已经写在 `api/client.ts` 注释里；
> 宿主的白名单照抄这套方法，就继承了语义。分级只加「谁有权点」。
> agent 一侧的门禁**不靠开关常开/常关**，而是**每次调用都过一次闸**（§3.2.4）：
> L2/L3 弹平台审批卡，允许即 `allowed-once`，拒绝/取消/无通道一律 deny —— 失败即关闭。

**实施回填（2026-12-15）**：右栏 pane 已落地，未做桌面真会话验收。

- 入口：[`src/client/entry.ts`](../../packages/dsh-kharon-cockpit/src/client/entry.ts)
  三段式（`sidebarRightTabs.register` + keyed `pane.tab` + 同 key `pane.tab.title`），
  `keepMounted: true`；面板 = `KharonPane`，Runtime 补 `sessionId`。
- 构建：[`scripts/build-client.mjs`](../../packages/dsh-kharon-cockpit/scripts/build-client.mjs)
  从 `kharon-ide/cockpit/web/src` 直接构建（不复制源码）：`/api/` → `/kharon/api/` **103 处**、
  `vh/vw` → `cq*` **12 处**、`@media` → `@container` **5 处**、主题令牌作用域化到
  `.kharon-cockpit` **22 个选择器**、App 级 patch **2 处**；
  [`verify-client-contract.mjs`](../../packages/dsh-kharon-cockpit/scripts/verify-client-contract.mjs)
  校验 loader 形状 / 三段式 / URL 改写 / 根作用域。
- **偏差**：没有用 iframe（照 0.3 契约直接挂 React 组件）；IDE 的 `App` 只做两处必要 patch，
  其余组件原样复用。

### 3.5 主工作区树：只放设置页（根随 DSH 打开的工作区）

> 用户 2026-12-14 裁定（22:15 二次收口，覆盖上一版「树进右栏」）：
> ① **只做「主 Zephyr 树」一棵**——`/api/workspace/tree` 的工作区树；
> ② **具体的项目 / 工程由 DSH 打开的那个工作区根目录决定**，不由插件或内核全局配置决定；
> ③ **这棵树只落设置页**（§3.6.2 ③），右栏 tab 不放；
> ④ **设备树 / Kconfig / 内存旭日属右栏 tab**（`dash` 工作区，§3.4.3 行 13），不并入树、也不搬设置页。
> 本节只定规划，不含实施。

#### 3.5.1 这棵树到底是什么（先说清对象，避免又变成「三棵树」）

| 项 | 内容 | 证据 |
|---|---|---|
| 端点 | `GET /api/workspace/tree[?refresh=1]`（只读聚合，**不收 root 参数**） | `cockpit/api/routes/system.py:55-61` |
| 实现 | `services/elab/workspace_tree.py`（**980 行**），不解析文件、只拼已有事实 | 文件头注释 |
| 树顶 | 两棵：`vendors`（厂商 → 系列 → 型号 → 项目 / 环境依赖 / 工具链 / 适配包，含 `vendor:unassigned`）、`shared` | `_build_unccached` 末段 |
| `shared` 子节点 | `shared:core`（内核版本/revision/ZEPHYR_BASE）、`shared:modules`（west 全部依赖，`present/total`）、`shared:tools`（SDK/west/CMake/Ninja/Python）、`shared:packs`（适配包）、`shared:config`（工作区配置） | 同上 |
| 节点字段 | `id / label / kind / subtitle / badge / status / facts[] / children[] / project` | `_node()` |
| 统计 | `stats`: vendors / parts / boards / products / chips / modules / packs / tools | 同上 |
| 前端 | `workspace/WorkspaceTree.tsx`（442 行），`DEFAULT_OPEN = ["vendors"]`，`shared:modules` 显示 `present/total` 并带「下载」按钮 | 源码 |
| 唯一写动作 | `POST /api/workspace/modules/pull` → 同步跑 `west update <name>`（失败也结构化返回） | `system.py:74-80` |

#### 3.5.2 根绑定：以 **IDE 根**为唯一锚，Zephyr 根派生（22:27 裁定）

> 用户 2026-12-14 22:27：「**归 ide 的根比较好**」——采纳。即 host 只解析出一个权威根 `IDE_ROOT`，
> `ZEPHYR_ROOT` 默认交给内核自己的规则派生，**只在需要偏离默认时才显式注入**。
> 依据：内核进程本来就是从 IDE 根起来的（`Config.__init__` 默认 `parents[3]` = IDE 根，`ELAB_ROOT` 只是覆盖，`config.py:76-81`）；
> IDE 根是「这套环境」的身份，Zephyr 根是它的**参数**。

判据只有一个，照内核自己的定义：`R` 或 `R` 的直接子目录里存在 `services/elab/core/config.py` → 它就是 IDE 根。
`zephyr_root` **不重复实现**：内核按 `ZEPHYR_ROOT`/`ELAB_ZEPHYR_ROOT` → `IDE_ROOT/../zephyr-workspace`（有 `.west/config`）→ `IDE_ROOT/west` 的顺序自己定（`config.py:100-121`）。

| DSH 会话根 `R` | host 做什么 | 注入 |
|---|---|---|
| `…/kharon/kharon-ide`（IDE 根） | 直接命中 | `ELAB_ROOT=R`；`ZEPHYR_ROOT` **不注入**（内核派生 `R/../zephyr-workspace`） |
| `…/kharon`（仓根） | 向下找一层 `kharon-ide/`（有 `services/elab/core/config.py`） | `ELAB_ROOT=R/kharon-ide`；`ZEPHYR_ROOT` 不注入 |
| `…/kharon/zephyr-workspace`（工作区本身） | 上跳一层找 `kharon-ide/` | `ELAB_ROOT=R/../kharon-ide`；**显式** `ZEPHYR_ROOT=R`（派生会给错，只有这一档需要） |
| `…/kharon/west`（旧布局） | 上跳一层找 `kharon-ide/` | `ELAB_ROOT=R/../kharon-ide`；显式 `ZEPHYR_ROOT=R` |
| 其它目录 | 不猜 | `ok:false, reason:no-ide-root` + 指 `kharon.cmd bootstrap`，或让用户把 DSH 工作区开到 `…/kharon` / `.../kharon-ide` |

要点：

- **默认只注入一个变量**：`ELAB_ROOT`（= IDE 根）。`ZEPHYR_ROOT` 让内核派生——少一条规则就少一种错。
- **只有「DSH 打开的是工作区本身」才显式给 `ZEPHYR_ROOT`**：派生是从 IDE 根算兄弟目录，此时 IDE 根在上一层。
- 旧布局 `IDE_ROOT/west` 由内核回落处理，host 不再自己枚举（上一版的「旧布局」判定档删掉）。

**根的来源**（host 半，两选一，M2 第 1 天定）：

| 路线 | 取法 | 证据 |
|---|---|---|
| A（首选） | 会话头 `SessionHeader.cwd` — 会话创建时的规范化工作目录 | `dsh/docs/subsystems/session.zh.md:486`（header 带 `cwd`） |
| B（回落） | `ctx.workspaceRegistry` → `Workspace.path`（已是 `fs.realpath` 规范路径） | `dsh/docs/subsystems/workspace.zh.md`「标识」 |

**实例与端口**（一个 IDE 根一实例；工作区是参数）：

- **实例键 = `IDE_ROOT`**（默认派生下 1:1）。若显式 `ZEPHYR_ROOT` 与之不匹配（一份 IDE 根配多份工作区），键取 `IDE_ROOT + ZEPHYR_ROOT` 组合，端口用组合哈希 —— 否则两个工作区会撞进同一进程。
- 同一键 → 复用一个内核（先 `GET /api/capabilities` 探活）；默认根用 `8334`，其它键由稳定哈希取 `8340–8399`，占用顺延；实例登记 `{ideRoot, zephyrRoot, port, pid}`。
- 设置页「换工作区根」= 改显式 `ZEPHYR_ROOT` 并重启实例（§3.6.6）；**不换 IDE 根**。
- 设置页与工具**看同一实例**：根只在 host 半解析一次，不允许设置页自带路径参数（否则两边看到不同的树）。
- 为什么不做 `?root=`：`workspace_tree()` 全程吃 `cfg`（拓扑 / packs / host / 工具版本），改成 per-root 要给内核造「per-root Config + 缓存分键 + 预热改造」，属 kharon-ide 主干改动 —— 记为 M3 可选项，仅当出现「一个会话频繁切根」的真实需求才做。

#### 3.5.3 设置页里的树怎么放（宽栏规则，替代上一版「窄栏单列」）

设置分区正文比右栏宽得多（≥860px 常见），所以不再需要「挤成单列」那套妥协，按**两列主从**摆放：

| 项 | 规则 |
|---|---|
| 布局 | **两列**：左 ~60% 树、右 ~40% 节点详情（≥860px）；<860px（小窗 / 分屏）退化为单列 + 详情抽屉。树组件以 `embedded` 模式渲染，**不套 `AppFrame` 三列** |
| 节点行 | `label` + `badge`（如 `12 / 28 已拉取`）+ `status` 点；宽度够时回填 `subtitle` 一行；缩进 14px/层 |
| `facts` | 进右侧详情：`facts[]` 全量 + 该节点可用动作 + `project` 入口 + 「**在右栏打开该工程**」（跳回右栏 tab，异常顺手） |
| 默认展开 | 「当前工程优先」：命中 project cards 的路径自动展开到可见；`shared` 默认展开、`vendors` 折叠 |
| `stats` | 顶部一行 chip（厂商 / 型号 / 工程 / 模块 / 包 / 工具），先到先渲染，不阻塞树体 |
| 模块下载 | 保留（`POST /api/workspace/modules/pull`），归 **L3**：灰底 + 写明「会跑 `west update`，可能数分钟」+ 二次确认 |
| 刷新 | 右上「缓存 3 分 12 秒前」+ 刷新（`?refresh=1`）；刷新中禁用、单飞 |
| 与自检矩阵联动 | 选中芯片节点 → 矩阵对应行高亮；矩阵行点开 → 树定位到该 `{part}` 节点（**同一份数据两个投影**，见 §3.6.2） |

#### 3.5.4 成本与刷新纪律（树是全套端点里最贵的一个）

| 事实 | 数值 | 证据 |
|---|---|---|
| 首屏构建 | 4 路并发（topology / 工程卡 / `west list` / 工具版本）后 ≈ 最慢的 `west list` **~5 s**（串行时 ~9 s） | `_build_unccached` 注释 |
| 缓存 | `_CACHE_TTL_S = 300.0`；`?refresh=1` 强制重建；**服务端启动预热一次** | `workspace_tree.py` |
| 副作用 | 构建会并发起 `--version` 子进程 | `ThreadPoolExecutor` + `_winproc.proc_kwargs` |

纪律（写进契约，别只写注释）：

1. **设置页**：打开分区只拉一次；右栏 tab 及其它工作区**一律不请求树**；只有「切工程 / 换根 / 手动刷新」才再拉。
2. **agent 工具**：`kharon_board` 的树动作**默认不带 `refresh`**；`refresh:true` 需显式且限频 **1 次 / 5 min**。
3. **禁止轮询树**：树是纯 GET 聚合，没有增量通道；需要实时性的是 run/日志（走 SSE）。
4. **裁剪返回**：给 agent 的树必须裁（`depth ≤ 3`、节点 ≤ 300、去 `facts` 长文本），整棵树只给人看。

#### 3.5.5 工具面：`kharon_board` 门面（实现落在 MCP server，§3.2.1）

| 参数 | 取值 | 说明 |
|---|---|---|
| `action` | `tree` \| `modules` \| `arch` | `tree` = 工作区树（裁剪）；`modules` = `shared:modules` 子树（含 `present`）；`arch` = 现 `/api/architecture` |
| `node` | 节点 id（如 `shared:modules`、`vendor:unassigned`、`project:xxx`） | 只返回该子树；与设置页树里选中的节点同名（人机同构） |
| `depth` | 1–3，默认 2 | agent 上下文预算 |
| `refresh` | 默认 `false` | 见 §3.5.4 限频 |

> 这个门面**写在 kharon MCP server 里**（不是 DSH 侧）：两侧客户端都拿得到同一份裁剪口径。
> `refresh` 限频也在 server 侧做（进程级时间戳），否则两个客户端各自限频等于没限。

#### 3.5.6 与 agent 的联动：本期只**预留协议**，不实施

- 树节点 `id` 就是工具入参名；run 事件里若出现 `project` / `target`，**设置页的树**（树的唯一宿主）高亮对应节点 —— **不新增 SSE 通道、不改内核**。
- 明确不做：把「树的选中节点」写进对话上下文（DSH 侧无此能力，需平台级改动）；树的自定义布局 / 图形化（sunburst 归 `dash`，拓扑归 `arch`）。

#### 3.5.7 阶段与验收

| 阶段 | 内容 | 增量 | 验收 |
|---|---|---|---|
| M2 | **只做根绑定**（按 §3.5.2：从会话根 `R` 找到 **IDE 根** → 注入 `ELAB_ROOT`，`ZEPHYR_ROOT` 仅在工作区档显式给；端口派生 + 探活复用）；**树视图不在 M2**（右栏也不放） | 已含在 M2 基线（4–5d） | ① 从 `…/kharon` 与 `…/kharon/kharon-ide` 各开会话 → 命中**同一 IDE 根、同一实例**；② 从 `…/kharon/zephyr-workspace` 开会话 → 同一 IDE 根 + 显式 `ZEPHYR_ROOT`，仍复用实例；③ 打开无关目录 → 明确 `no-ide-root`，不猜、不拉起 |
| M3 | 树进**设置页**（`embedded` 宽栏两列、`stats` chip、缓存戳、当前工程默认展开、按芯片定位）+ 模块 pull（L3）+ run 进行中在树里高亮（可选 0.5d） | +1 人日（M3 基线 5–7d + 设置页合计 2d → **7–9d**） | ① 设置页一打开即见当前工程的树，首屏 ≈5 s；② 点芯片节点 → 自检矩阵高亮同一行；③ pull 一个未拉取模块（L3 确认）后 `present/total` 转满 |
| 不做 | 设备树 / Kconfig / 内存旭日并入树（它们在右栏 `dash`）；树的图形化；树节点写操作（除 pull）；**右栏放树** | — | — |

**实施回填（2026-12-15）**：

- 根绑定在 [`src/roots.mjs`](../../packages/dsh-kharon-cockpit/src/roots.mjs)：会话根 → IDE 根；
  同一根命中同一实例，`ZEPHYR_ROOT` 只在工作区档显式注入；解析不到时写 `state.denyReason`，
  `tools.guard` 硬拒并给修复指引（不猜、不拉起）。
- 树的落点 = 设置页：直接复用 `WorkspaceTree`（本版没有 `embedded` prop，用
  `.ks-tree-host` 的 `container-type: size` + 540px 高提供 `100cqh` 容器），
  **右栏 pane 不放树**。
- **偏差（未实现项，验收时按此判）**：
  ① 树没有 `onNodeSelect` 回调，「点芯片节点 → 矩阵高亮同一行」未做；矩阵行点击只高亮自身，
  树里点工程行 = 选中它作为深检对象；
  ② 设置页用「重新扫描」按钮而不是缓存戳（`/api/workspace/tree` 仍是内核 300s 缓存 +
  前端手动 `?refresh=1`）。

### 3.6 DSH 设置分区：芯片开发环境自检 + 主工作区树（树的唯一入口）

> 用户 2026-12-14 追加：**设置页负责可视化各芯片开发环境的依赖与版本号自检**，
> 确保每个芯片环境**无缺陷、无依赖缺失**；**主 Zephyr 工作树也放这里 —— 而且只放这里**（22:15 收口：右栏不放树）。
> 设备树 / Kconfig / 内存旭日**不在这里**：它们是构建产物投影，留在右栏 tab 的 `dash` 工作区（§3.4.3 行 13）。
> 本节同样只定规划。

#### 3.6.1 契约：`settings.section`

| 项 | 值 | 证据 |
|---|---|---|
| 槽位 | `settings.section`（列槽：宿主渲染设置导航行 + 正文） | elab `scripts/build-client.mjs:158-172`（已在 0.2/0.3 跑通） |
| 注册 | `ctx.slots.inject('settings.section', () => ctx.slots.register({ name:'settings.section', id:'dsh-kharon-cockpit', order: 90, label: () => 'Kharon 开发环境' }, EnvSection))` | 同上 |
| 数据 | 组件自足：只打宿主 `/kharon/api/*`，不直连 `:8334` | §3.4.4 |
| 分工 | 设置页 = **诊断台 + 工程导航 + 工具面台账**（环境有没有问题、树在哪、agent 手里有什么）；右栏 tab = **干活台面**（设备树 / Kconfig / 内存旭日 + 编译 / 烧录 / 串口 / 调试）。**树与工具能力页只在设置页，那三页只在右栏** | §3.8 |

#### 3.6.2 页面四块（①②③ 属本节，④ 见 §3.8）

| # | 块 | 内容 | 数据来源（零新端点） |
|---|---|---|---|
| ① | 环境总览条 | 双根（IDE_ROOT / ZEPHYR_ROOT）、内核版本 + revision、SDK、west、CMake、Ninja、Python、OpenOCD、端口、缓存龄 | `capabilities`（cockpit/python/root/packs/serial）+ 树里 `shared:core`、`shared:tools`、`shared:config` |
| ② | **芯片依赖矩阵**（核心） | 行 = 芯片型号；列 = 适配包 / 交叉工具链（按架构走 ARM·Xtensa·RISC-V，不串用）/ OpenOCD（含 ESP32 专用）/ west 依赖（该芯片实际需要 & 是否已拉取）/ 工程数；格 = 版本号 + 三态 | 树里**已经有**：`{part}:packs`（适配包）、`{part}:env`（环境依赖）、`{part}:toolchain`（按芯片架构挑的工具链） |
| ③ | **主工作区树（树的唯一入口）** | `WorkspaceTree`（`embedded`）宽栏两列：左树 / 右节点详情；`shared` 默认展开、`vendors` 折叠、**当前工程展开到可见**；右上「重新扫描」= `?refresh=1`；点芯片节点 → 矩阵对应行高亮 | `GET /api/workspace/tree`（§3.5、§3.5.3） |
| ④ | **工具能力页（22:36 追加）** | agent 可见工具全集（MCP 桥 12 / 原生兜底 0\|2 / 别家 M / 失效 K）+ 逐个描述 / 参数摘要 / **写级（描述标记解析）** / 依赖 + **两级热插拔**（软 `restrict` / 硬 `register` 的 disposer） | `ctx.tools.getAll()` + `ctx.mcpManager.{list,register,probe,restart}`（§3.8） |

> 关键点：矩阵**不是**第二套体检引擎，而是树的另一种投影（同一份 `facts`）。
> - `{part}:env`（环境依赖）= Zephyr 内核 + **厂商 HAL**（badge 数就是需要的 HAL 个数）+ 板级支持 + 主机环境（OS / host profile / west python / ccache）；
> - `{part}:toolchain`（工具链）= `_arch_of(core)` 先判架构（arm / xtensa / riscv），再由 `_tool_nodes_for_core` 只取该架构的 gcc / gdb / openocd（**不把 ARM 套到 Xtensa**）；
> - `shared:tools`（全量）= 各工具 `--version`（`_environment`：west/python/cmake/ninja/openocd/openocd_esp32/ccache + 三架构 gcc·gdb + SDK）。
>
> 所以「每颗芯片的依赖与版本」本来就是树的子集 —— 设置页只是把它**摊平成一屏矩阵**。

#### 3.6.3 「无缺陷」的判据（别做成绿灯秀）

| 态 | 判据 | 后果 |
|---|---|---|
| `ok` | 路径可达 + 版本与声明一致 + 该芯片需要的 pack / west 依赖齐全 | 全放行 |
| `warn` | 可用但版本偏离声明；或有未拉取模块但该芯片不需要 | 放行 build；flash 前提示 |
| `fail` | 缺件 / 不可达 / 芯片引用的适配包未装 / 工程 target 的芯片无描述（`vendor:unassigned`） | **禁止 agent 直跑 onhw 步骤**；面板显示「先修环境」 |

联动（写进 **MCP server** 的工具契约，不靠人自觉 —— 两侧客户端都受约束，§3.2）：

- `kharon_status` 增 `env: { ok, fail_count, warn_count, items[] }`；
- `kharon_run` 在 `env.ok === false` 且 steps 命中 `capabilities.steps.onhw`（flash / debug_verify）时**直接拒绝**，返回可读原因 + 修复引导；
- `env` 随树重建（refresh / 换根）失效重算，不做"上次通过就一直绿"；
- DSH 侧另有一层**冗余保险**：`tools.guard()` 在 `env.ok === false` 时对 L2/L3 调用再拒一次（防止 server 侧漏判），两边不冲突（先 server 拒，agent 根本到不了审批卡）。

#### 3.6.4 快检 / 深检（成本差两个数量级，必须分开）

| 深度 | 做什么 | 成本 | 触发 |
|---|---|---|---|
| **快检**（默认） | 只读聚合：路径可达、版本、pack / module 覆盖 | 与树同一次请求（内核 300 s 缓存；host 侧 5 s 单飞） | 打开设置页 / 点刷新 |
| **深检**（按需） | `doctor --deep`：真跑一次 configure，比对链接脚本内存布局 / 编译 flags / 预定义宏（**两源漂移**） | 分钟级，会写 `.work/<name>.doctor` | 按钮「跑深检」→ 起一个 run，`steps: ['doctor_deep']` |

- 深检**不新增端点**：cockpit 没有 `/api/doctor`，`doctor_deep` 本就是 run 步骤（`pkg_actions.py:165-207` 就是这套引导：写入后跑「体检 + 编译」自证）。
- 深检结论回填：读该 run 的 step 结果（`doctor_deep` 的 ok/err + 日志尾），在矩阵上加「深检」列（未跑 / 通过 / N 项漂移），点开看 `Report.render()` 的行。
- 不做：给内核加 `/api/doctor`（跨仓改动，且 doctor 起子进程、天然属于 run 语义）——M4 之后按真实需求再议。

#### 3.6.5 修复引导（只给路，不代跑）

| 缺什么 | 引导 | 级 |
|---|---|---|
| SDK / venv / Python | 复制可执行命令 `kharon.cmd bootstrap`（设置页只复制，不执行） | — |
| west 依赖缺 | `west update <name>` 按钮 → `POST /api/workspace/modules/pull` | **L3** 二次确认 |
| 适配包缺 / 版本不符 | 跳「适配包市场」（`PacksView`） | **L3** |
| 芯片描述缺 | 跳「架构」页新建产品 / 适配 | **L3** |

> 设置页**不自带安装器**：不在插件里下载 Zephyr / SDK / 内核归档（§7）。

#### 3.6.6 与右栏 tab 的一致性

- **树只有一个入口**：右栏 tab 不再请求 `/kharon/api/workspace/tree`；树只由设置页拉（agent 的 `kharon_board` 仍读裁剪版，§3.5.5）。
- **同一份数据**：host 对 `/kharon/api/workspace/tree` 做 5 s 单飞去重（内核本身 300 s 缓存），设置页与 agent 同时要只多一次请求；矩阵的芯片行与树的 `{part}` 节点同源（同一份 `facts`），不各算一遍。
- **同一个根**：根由 host 按 §3.5.2 解析，设置页显示的必须是同一个实例的同一个根；不允许设置页自己选路径。
- **换根只在设置页**（用户显式改工作区根 → 切/重启实例），右栏 tab 只读跟随。
- **跨入口手势**：树上「在右栏打开该工程」→ 同会话切到右栏 tab 并选中该工程（复用实例，不新开）。

#### 3.6.7 阶段与验收

| 阶段 | 内容 | 增量 |
|---|---|---|
| **M3** | 设置分区：环境总览 + 芯片依赖矩阵 + **主树（唯一入口）** + 深检按钮 + 修复引导 + **工具能力页 A/B/C 三块（只读，§3.8.3）** | 相对 M3 基线 +2.5d（设置页自检 + 主树 +2d，其中树 `embedded` 宽栏 +0.5d；工具清单 +0.5d）→ 合计 **7.5–9.5d** |
| **M4** | 工具能力页 **D 区热插拔**（软 restrict / 硬 register-disposer + 审计 + 幂等，§3.8.4） | +1 人日（M4 1d → 2d） |

验收（真闭环，不看截图）：

1. 把 SDK 目录改名 → 矩阵对应芯片行变 `fail`、`kharon_run(flash)` 被拒并给出引导；改回 → 恢复正常。
2. 一个未拉取的 west 模块在树里显示 `present/total` 不足；点 pull（L3 确认）成功后转 `ok`。
3. 跑一次深检：矩阵「深检」列出现漂移项，且与终端 `elab doctor --deep` 的输出条目一致（同 `code`）。

**实施回填（2026-12-15）**：设置分区 `settings.section` 已落地（
[`KharonSettings.tsx`](../../packages/dsh-kharon-cockpit/src/client/KharonSettings.tsx) +
[`settings.css`](../../packages/dsh-kharon-cockpit/src/client/settings.css)）。

- 入口注册：`ctx.slots.inject('settings.section', …)`，选项 `id / order:90 / label()`；
  根元素 = `.kharon-cockpit`（颜色令牌）+ `.kharon-settings`（解除 pane 尺寸约束）。
- ① 环境总览：双根 / Zephyr 版本 + rev / 内核 + schema / SDK·west·CMake·Ninja·Python·OpenOCD·
  ccache / 串口 / 活跃 run，全部来自 `capabilities` + `workspace/tree`，不新增端点。
- ② 芯片矩阵：**从树的芯片节点派生**（`packs` / `env` / `toolchain` / `projects`）；
  三态 = 缺 HAL·工具链·适配包 → `fail` / 全局有未拉模块 → `warn` / 其余 `ok`。
- ③ 主树：树的唯一入口（见 §3.5 回填）。
- ④ 深检：`POST /api/run` + `steps:['doctor_deep']`，提交后轮询 `/api/runs`；
  结果只回填到「所选工程所属芯片」那一行的「深检」列。
- 环境冗余保险：[`src/env.mjs`](../../packages/dsh-kharon-cockpit/src/env.mjs) 在
  `tools/pre-execute` 里对 **L2/L3 的 `kharon_run`**、**弹审批卡之前**判定；
  树读取失败 / 树里没有该工程 → fail-open 放行；判定有 60s 缓存。
- **偏差（未实现项）**：
  ① 不解析 `doctor_deep` 的条目级 `code`，UI 只显示 run 状态（通过 / 未通过 / 超时）；
  ② 「矩阵深检列出现漂移项」未做，矩阵列只显示该工程的运行结论；
  ③ 没做「修复引导」按钮（只在拒绝文案里指向本设置页）。

### 3.7 工具面：MCP 桥（22:33 追加 → 23:05 裁定 β）

> 22:33 用户问「主内核的 MCP 工具有没有同时映射到 dsh 插件里，启动插件后 dsh 里可无缝调用」；
> 22:43 选 **β**（DSH 侧不写 12 个契约），23:05 追加「**一套工具，两侧都能调，能力一样**」。
> 结论：**接桥**——`ctx.mcpManager.register('kharon', …)`，装插件即带工具面，DSH 侧零契约。

#### 3.7.1 三方现状（均已在盘上核对）

| 东西 | 事实 | 证据 |
|---|---|---|
| kharon MCP server | **stdio** JSON-RPC；它本身只是 :8334 的薄客户端（`CockpitClient`）；`run` 的 schema 已带 `actor{enum:agent\|human, default:agent}`；默认**会自动拉起 cockpit**（`--no-autostart` 可关）。工具数：23:05 规划时 **7 个**（status / projects / plan / run / run_status / cancel / ensure）→ **K1 后 12 个**（+ `log` / `serial` / `debug` / `matrix` / `board`，每个描述带唯一写级标记） | `services/kharon_mcp/server.py`（K1 后 1060 行）、`kharon-mcp.cmd`、`docs/agent/MCP.md:94-100` |
| DSH 平台 MCP | `dsh-mcp-client`（工具注册进 `ctx.tools`，命名 `mcp__<server>__<tool>`）+ `dsh-mcp-manager`（**`register(name, entry)` → disposer，插件生命周期内有效**；`list()` / `restart` / `probe` / `watch`） | `dsh-mcp-manager/src/index.ts:185`（"Contribute one server for the calling plugin's lifetime… plugin disposal withdraws the server's tools before settling"） |
| 本插件 | 23:05 规划时：M0 的 2 个原生工具（`kharon_status` / `kharon_projects`），`defineTool` + HTTP，**无 MCP 桥** → **M1 后：桥已接**，那 2 个降级为"仅 MCP 桥不可用时的兜底"（桥在即下线） | `src/index.mjs`、`src/contracts.mjs`、`src/bridge.mjs` |

#### 3.7.2 桥怎么接：两条路，选 P1

| 路 | 做法 | 优点 | 代价 |
|---|---|---|---|
| **P1（选它）** | 插件 host 半在 `apply()` 里 `ctx.mcpManager.register('kharon', {transport:'stdio', command:<abs>/kharon-mcp.cmd, args:['--no-autostart'], …})` | ① 装插件即带工具面（字面满足"启动插件后无缝"）② disposer 天然支持**热插拔**（§3.8.4）③ 不写 profile、不动用户配置 ④ 名字唯一，冲突可探测 | 需要 `mcp-manager` 服务在场（可选注入） |
| P2 | `cordis.patch.yml` 的 `insert` 加第二条 `dsh-mcp-client` | 纯声明 | ① 不可编程开关 ② 要验宿主是否判 disabled（elab 踩过）③ 与用户 profile 行抢名字 |

**名字冲突的处理**：`register` 在名字已被 profile 配置或已注册时抛 `server "kharon" is already configured or registered`。所以先 `list()` 探：已存在同名 → **不注册**，直接复用那一台（设置页显示「使用已配置的 kharon」），绝不抛错崩插件。

#### 3.7.3 裁定：工具面只有一套，DSH 侧零契约

| 项 | 裁定 |
|---|---|
| 契约在哪 | **kharon MCP server**（12 个 = 7 已有 + 5 扩充，§3.2.1）；DSH 侧不写 `defineTool` |
| DSH 怎么用 | 桥（`mcp__kharon__kharon_*`），能力与直连的客户端**逐字一致** |
| M0 那 2 个原生工具 | **M1 下线**（与 `mcp__kharon__kharon_status/projects` 重复）；仅当 `ctx.get('mcpManager') === undefined` 时作为**兜底**注册（设置页标注 `fallback`） |
| 写闸 | DSH：`pre-execute ask` → 平台审批卡；两侧共有的硬规则在 server（§3.2.3） |
| 两套并存 | **永不**。桥在 → 原生 0；桥不在（无 manager）→ 原生 2 兜底。设置页 A 区把「双面」直接亮红条 |

#### 3.7.4 两侧的差异要说清（只有两处，且都不改能力）

| 差异 | DSH 侧 | 其它 MCP 客户端 | 为什么不影响"能力一样" |
|---|---|---|---|
| 名字 | `mcp__kharon__kharon_run` | `kharon_run` | 平台固定命名规则（`mcp__<server>__<raw>`），raw 名与 schema 不变 |
| 人工二次确认 | `ask` → 平台审批卡（每次） | 无卡；靠描述里的写级标记让模型自证 + server 硬规则 | 能力集合、参数、返回、**禁止规则**都一致；差别只在"谁来点同意"。无 UI 的部署可开 `KHARON_MCP_REQUIRE_CONFIRM=1`，让 server 强制要求 `confirm` 字段（两侧都生效） |

#### 3.7.5 M1 第 1 天要验的四件事（离线 → 隔离运行时 → 桌面，逐级验）

> 2026-12-14 当轮：M1 代码与 K1 契约都已落地，四件事分**三级**验：
> ① 离线单测（插件 83 项 + kharon 29 项 + 一次真实 stdio `tools/list`）；
> ② **隔离 DSH 运行时**（`kharonverify` profile + 只读探针，真 `dsh-mcp-manager`、真 `kharon-mcp.cmd`、真 `ctx.tools`）——**已跑通，见下**；
> ③ 桌面 profile 里的真会话（agent 真调工具、真审批卡）——**仍待验**，因为桌面 profile 由 Electron 独占、CLI 拒写，且生效要重启 DSH。

**② 隔离运行时实测结果（2026-12-14，探针输出 `.work/dsh-verify/probe.json`）**

| 观测项 | 结果 |
|---|---|
| 桥是否挂上 | `mcpManager.list()` → `{name:'kharon', configured:true, status:{state:'connected', toolCount:12}}` |
| agent 可见工具 | `ctx.tools.getAll()` 共 25 个，其中 **12 个 `mcp__kharon__*`**（`toolLoading:'eager'` 生效，约 2.5 s 就绪） |
| 是否双面并存 | **兜底原生工具 0 个** —— 桥在，兜底已下线 |
| 单一拥有者 | 桥恒带 `--no-autostart` → 探针时 `127.0.0.1:8334` **不可达**（MCP server 没有自己拉起 cockpit）；进程退出后**无孤儿 python** |
| 写级解析（原描述） | 12 个全部命中：`status/projects/plan/run_status/log/matrix/board`=L0，`run`/`cancel`=L1，`serial`/`debug`=L2，`ensure`=L3（查询态 L0）——**无 `L2?`** |
| **抹掉标记** | 12 个全部变 `L2/unmarked`（保守弹卡，不是放行） |
| 按 args 细化 | `run(build)`=L1、`run(flash)`=**L2/steps-onhw**、`ensure(apply)`=**L3**、`ensure(查询)`=L0、`serial(console)`=L0、`serial(write)`=L2、`debug(registers)`=L0、`debug(open)`=L2 —— 与 server 的 `effective_level` 逐条一致 |
| 审批服务 | `ctx.get('approval')` **在场**（`@deepseek-ai/dsh-user-approval` 在 `dsh-base`）；应答者 UI `@deepseek-ai/dsh-client-ui-approval` 在 `dsh-web-app`（桌面 profile 有） |
| webServer | headless 无此服务 → 前缀路由**未注册且插件照常**（桥与闸不受影响） |

**③ 仍需桌面真会话的两件（不能由隔离运行时替代）**

| # | 待验 | 为什么 |
|---|---|---|
| 1 | agent **真调** `mcp__kharon__kharon_status` 并拿到结果 | 需要真会话 + 模型；探针只读工具面，不跑工具 |
| 2 | L2 调用**真弹审批卡**、批准 `allowed-once` 放行、拒绝即 deny | 应答者 UI 只在 web-app/桌面；headless 没有应答者（fail-closed 会直接 deny，验不到"弹卡"这一半） |
| 3 | 插件**按需托管**内核时 `tasklist` 只有一个 cockpit；卸载后按树回收 | 探针不调工具 → 不触发 `ensureKernel`；这条要在真会话里调一次工具才看得到 |

**验证台（可复跑，不碰桌面 profile）**

```powershell
# 一次性 profile：~/.dsh/profiles/kharonverify（base + headless + 本插件 + 探针，patch 里重开 credentials、插入 mcp-manager、关掉 headless 任务驱动）
"$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile kharonverify install
cd C:\Users\xiao1\Desktop\ELAB\kharon
"$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" --profile kharonverify "probe-noop"
# 结果：.work/dsh-verify/probe.json
```

探针源码：`packages/dsh-kharon-cockpit/tools/dsh-verify/kharon-probe/`（只读 `ctx.tools.getAll()` / `mcpManager.list()` / 审批服务在场性 / 8334 探活，再用插件自己的 `policy.mjs` 跑 `decideLevel`；写完 JSON 立刻 `process.exit(0)`，不注册工具、不改配置、不调工具、不起进程）。

**桌面安装的硬约束（实测）**：`dsh --profile desktop …` 一律报 `profile "desktop" is managed exclusively by the Electron application` —— CLI 既不能 `--dump-config` 也不能装插件；只能走应用内「插件 → 本地安装」，且生效需要重启 DSH（会结束当前会话）。

**交接文档**：`handoff/`（2026-12-14 23:40）——`README.md` 30 秒上手、`01-验收清单.md`（A 类 agent 自验 6 项 / B 类需人点一次审批卡 2 项 / C 类卸载回收 / D 类留 M2 + 风险回滚）、
`02-自验收提示词.md`（整段粘给 DSH 会话让它自己跑）、`check-host.mjs`（8334 探活 / 进程分类 / 审计尾部，只读）。
B 类用 `mcp__kharon__kharon_serial({"action":"write"})`（故意缺 `params.data`）触发审批卡——**不碰硬件**。

### 3.8 工具能力页：设置页第 ④ 块（可视化 + 热插拔，22:36 追加）

> 用户 2026-12-14 22:36 追加：设置页要**展示当前插件可供 agent 调用的 MCP 工具能力**，**最好支持热插拔**。
> 本节结论：可视化以 `ctx.tools.getAll()` 为**唯一事实源**（不是自报清单）；热插拔分**两级**
> （软 `restrict` / 硬 `register` 的 disposer），且**只允许人操作**。只定规划。

#### 3.8.1 能读到什么（平台已备，全是现成 API）

| 需要 | API | 形状 | 证据 |
|---|---|---|---|
| **agent 真正可见的工具全集** | `ctx.tools.getAll(scope?)` | `readonly ToolDefinition[]`（含别家插件注册的） | `dsh-tools/src/index.ts:387` |
| 单个工具定义 | `ctx.tools.get(name, scope?)` | `ToolDefinition`（`parameters` = JSON Schema） | 同文件 `:373` |
| 软开关（不改注册） | `ctx.tools.restrict({ allow?, deny? })` | 返回 disposer；**未知名字报错**（`:291`） | 同文件 `:273` |
| MCP 服务器运行态 | `ctx.mcpManager.list()` | `{name, configured, status}[]`；status 含 `disabled` / `failed(load\|cleanup)` | `dsh-mcp-manager/src/index.ts:163`、`types.ts` |
| **热挂载 / 卸载一台 MCP server** | `ctx.mcpManager.register(name, entry)` | **返回 disposer**（只在其插件生命周期内有效） | `dsh-mcp-manager/src/index.ts:185` |
| entry 字段 | `McpServerRegistration` | `transport: 'stdio' \| 'streamable-http'`、`command/args/env/cwd`、`url/headers`、`enabled`、`startupTimeoutMs`、`toolLoading: 'eager' \| 'on-demand'` | 同包 `src/entry.ts:22-35`；`dsh-mcp-client/src/config.ts:67` |
| 能力探测（**不注册**） | `ctx.mcpManager.probe(name, {timeoutMs,maxPages,maxToolNames})` | `{ok, serverInfo?, toolNames[], truncated, durationMs}` | `dsh-mcp-client/src/probe.ts` 首注「Nothing registers on `ctx.tools`」、`types.ts:89-99` |
| 重启一台 server | `@Remote restart(name)` | manager 内部 `tail` 串行化 | `dsh-mcp-manager/src/index.ts:263` |
| 状态变化流 | `@Remote({mode:'stream'}) watch(signal)` + 事件 `mcp-manager/status(name,status)` | 合并列表 / 单台状态 | 同文件 `:210`、`types.ts` 的 `Events` |
| 工具公共命名 | `mcp__<serverName>__<rawName>` | 模型可见名；raw 只上线、不解析 | `dsh-mcp-client/src/tools.ts` 首注 |

**所以不需要新造 MCP 基础设施**：插件只是把上面 6 个读口 + 3 个写口（`register` / `restart` / `probe`）包成一块 UI。

#### 3.8.2 不重造官方「连接器」页（边界）

平台已有 `@deepseek-ai/dsh-client-ui-connectors`（实验性 bundle）：插件页「连接器」标签管 **profile 里的 MCP 服务器行**（增删改 / 测试 / 开关 / OAuth 账号）。它**不满足**本需求：

| 差异 | 官方连接器页 | 本节要的页 |
|---|---|---|
| 管什么 | profile 配置行（跨插件、持久化） | **本插件贡献的工具面**（内存态、随插件生命周期） |
| 粒度 | 「测试连接」只给**工具数量** | **逐个工具**：名字 / 描述 / 参数摘要 / 写级 / 依赖 |
| 热插拔 | 改配置行 → 管理器重建（写盘） | `register` / disposer，**不写 profile** |

所以本页**不提供**添加/编辑 profile 行的表单；要装别的 MCP 服务器时给**深链**到官方连接器页（避免两个写配置的入口，elab `SettingsSection` 同款纪律）。

#### 3.8.3 页面四块

| # | 块 | 内容 |
|---|---|---|
| A | 统计条 | `agent 可见工具 N`（= `tools.getAll().length`）/ **MCP 桥 12** / 原生兜底 `0\|2` / 别家 M / 失效 server K / **工具面状态**（`bridge` · `fallback-native` · **双面并存（红条）**）/ 写级分布（L0/L1/L2/L3 各几个） |
| B | 分组清单 | 三组：`mcp-kharon`（12，`mcp__kharon__*`）/ `native-fallback`（仅无 manager 时 2 个）/ `other-plugins`（默认折叠）；行 = 工具名 + 一句描述（截 60 字）+ 徽标（**写级从描述标记解析** → `L0–L3`；解析不到标 `L2?` / `lazy` / `fallback`）；悬停展开**参数摘要**（`字段名: 类型`，`*` 标 required，不铺整段 JSON） |
| C | 每台 MCP server 行 | 名字 / transport / 启动命令（**env 只显示键名，值一律 `***`**；`${credential:…}` 原样显示模板、不解析）/ `toolLoading` / status（`connected` · `connecting` · `disabled` · `failed:load` + `lastError` 首行）/ 工具数（探测得来） |
| D | 动作区 | ① `kharon` 桥总开关（`register` ↔ dispose）② 单台「重启」`restart` ③「探测」`probe`（不注册，仅列能力）④ 桥内逐项 `restrict` 勾选（deny 列表）⑤「恢复默认」 |

刷新：打开拉一次 → 每次动作后重拉（5 s 单飞）→ 订阅 `mcp-manager/status` 增量；**不做第三套推送通道**。

#### 3.8.4 热插拔的两级与三条铁律

| 级 | 手段 | 生效面 | 成本 | 可逆 |
|---|---|---|---|---|
| **软（L0）** | `ctx.tools.restrict({ deny: [...] })` | 只改 **agent 可见性**，工具仍注册着 | 同步、微秒级 | dispose 即恢复 |
| **硬（L1）** | `ctx.mcpManager.register()` 的 disposer | 起 / 停 **stdio 子进程**及其全部工具 | 秒～十秒 | 再 `register` |
| 半硬 | `mcpManager.restart(name)` | 换 connection generation（工具重挂） | 秒级 | — |

三条铁律：

1. **agent 侧根本没有入口（结构性保证）**：β 之后插件**不注册任何工具**，agent 手里没有 `kharon_toolface` 这类东西；
   改工具面只有两条路 —— 人在设置页点，或 host 路由 `/kharon/api/toolface`（面板专用）。
   理由：工具面是 agent 的**监督面** —— 能关工具 = 能关掉约束自己的写闸；现在连"关闸的开关"都不给它。
   （对比 §3.4.5 的 L2/L3：那是**每次调用**弹审批卡，这里是**连入口都不存在**。）
2. **幂等 + 单飞**：重复点开关复用 in-flight；`register` 抛 `name taken` 视为「已开」；`restart` 走 manager 自己的 `tail`，面板不并发。
3. **审计落盘**：每次切换追加 `{at, actor, action, target, result}` 到 `.work/toolface.log`（留最近 200 行），页面显示最近 10 条。**不记参数、不记返回值**。

#### 3.8.5 数据通道（复用 §3.4.4 前缀路由，不加端口）

| 方法 | 路径 | 做什么 | 级 |
|---|---|---|---|
| `GET` | `/kharon/api/toolface` | host 半组装：`tools.getAll()` 裁剪 + `mcpManager.list()` + **写级解析**（描述标记，§3.2.3）+ 审计尾 | L0 读 |
| `POST` | `/kharon/api/toolface` `{action}` | `bridge-on` / `bridge-off` / `restart` / `probe` / `restrict` / `reset` | 开关与 `restart`/`probe` = L1；`restrict` = L0 |

> 面板是这条路由的**唯一调用方**（agent 没有工具可调它，§3.8.4 铁律 1）；路由本身仍走宿主前缀路由的同一套白名单与 loopback 约束。

- **写级不靠自报**：`tools.getAll()` 里没有 L 级，`mcp-client` 也不透传 MCP `annotations`（实测 0 命中）→ B 区徽标由**描述里的标记**解析（§3.2.3）；解析不到显示 `L2?`（保守）。别家插件的工具一律 `L?` 且**禁止**纳入 restrict 白名单（只许操作自家 `mcp__kharon__*`）。
- `mcpManager` 是**可选服务**：profile 未跑 mcp-manager 时，`mcp-kharon` 组与 D 区 ①②③ 整体隐藏，插件退到**原生兜底 2 个工具**并在 A 区标 `fallback-native` + 一行灰字「本 profile 未启用 MCP 管理器」。可选注入（`inject` 的 optional 段）语法 M1 首日核实；**缺失时插件仍必须能加载** —— 这是 R1 之外的新失败模式（R23）。

#### 3.8.6 这条对 §3.7 的意义

- 「工具面只有一套」从**文档纪律**变成**可观测**：A 区直接算 `bridge=12 && native>0` → 红条「双面并存」，不靠人回忆；
- **热插拔就是桥的开关**：关桥 → 12 个 `mcp__kharon__*` 一起撤（disposer 等待 unmount，工具先撤再结算），面板上立刻能看到 agent 少了什么；再开 → 回来。无需重启插件；
- 写级也在这页**被核对**：B 区徽标来自描述标记，若 server 漏标一个 L2 工具，这里会显示 `L2?`，与「保守当 L2」的行为一致；
- 反向证据直观：把桥关掉后 A 区变成 `fallback-native（2）`，能力缺口一眼可见 —— 这正是「为什么必须接桥」的可视化论证。

#### 3.8.7 阶段与验收

| 阶段 | 内容 | 增量 |
|---|---|---|
| **M3** | A/B/C 三块 + 探测 + 桥内只读清单（含写级解析） | +0.5 人日 |
| **M4** | D 区热插拔（两级 + 审计 + 幂等） | +1 人日（M4 1d → 2d） |

验收（看行为，不看截图）：

1. `restrict` 关掉 `mcp__kharon__kharon_projects` → agent 调用报**未知工具**；放开 → **同一会话内**恢复（不重启插件）。
2. 关桥 → `tasklist | findstr python` 少一个（`--no-autostart` 前提下），且 `tools.getAll()` 里 12 个 `mcp__kharon__*` 全撤；连点 3 次开关，进程数只在 0/1 摆动，绝不出现 2 个。
3. agent 想改工具面 → **无工具可调**（`tools.getAll()` 里没有任何 `kharon_toolface` 之类）；面板操作在 `.work/toolface.log` 留痕。
4. 把 `kharon-mcp.cmd` 改名 → C 区 `failed: load` + `lastError` 首行；点「重启」**不无限重试**（失败即停）。
5. 抹掉某个工具描述里的写级标记 → B 区显示 `L2?`，且 agent 调用时**照弹审批卡**（保守兜底生效）。

> **不做**：第二个连接器页 / 管理 profile 行（深链官方页）；展示完整 JSON Schema 原文；调用历史持久化（只留 200 行审计）；给 agent 任何改工具面的入口。

**实施回填（2026-12-15）**：A/B/C/D 四区全部落地。

- 路由：[`src/toolface.mjs`](../../packages/dsh-kharon-cockpit/src/toolface.mjs)
  的 `TOOLFACE_PATH = '/kharon/api/toolface'`，在 [`src/index.mjs`](../../packages/dsh-kharon-cockpit/src/index.mjs)
  以 `kind:'exact'` + `auth:'required'` 注册（**exact 先于前缀匹配**，且不进白名单）。
- A/B：`ctx.tools.getAll()` 唯一事实源 → 分组（MCP 桥 / 原生兜底 / 其它插件）、
  写级 = 描述标记（解析不到 `L2?`）、参数 = 字段名/类型/必填（悬停 `title`）。
- C：`mcpManager.list()` + 本插件 entry（transport / 启动命令 / **env 只给键名** /
  toolLoading / 状态 / lastError 首行）。
- D 六动作：`bridge-on` / `bridge-off` / `restart` / `probe` / `restrict` / `reset`；
  同一动作**单飞**（在飞复用 Promise）；人工动作与 agent 尝试都写
  `.work/dsh-toolface.log`（只记 `{at, actor, action, target, result}`）；
  agent 带 `x-kharon-actor: agent` 一律 403 并留痕。
- 两级开关的实际接线：
  - 软：`agent.ctx.tools.restrict({ deny })`，`agent/created` 补挂、`agent/disposed` 释放；
    deny 只接受本插件工具名，空过滤器拒绝（放开走 `reset`）。
  - 硬：`mcpManager.register()` 的 disposer 即 `bridge-off`；关桥后 `syncFallback()`
    挂回 2 个原生工具（插件卸载 / manager 离场仍只 `dropFallback()`，避免孤儿）。
- **偏差（未实现项）**：
  ① `probe` 结果只在提示条显示，不持久化；
  ② 「重启失败不无限重试」依赖 `mcpManager` 自身行为，插件没有额外的重试计数器；
  ③ 服务端 `kharon_status` 仍无 `env` 字段（环境判定在 DSH 侧，见 §3.6 回填）。

---

## 4. 实现结构（照 elab 的分层，接口按 0.3）

```text
packages/dsh-kharon-cockpit/
├── src/
│   ├── app/            cockpit-service（探活 / 按需托管 / 空闲回收）、ports
│   ├── domain/         写级解析 + args 谓词（纯逻辑，可单测）、事件→通道
│   ├── adapters/
│   │   ├── kernel-http/  routes.ts（/kharon/api 前缀 + SSE 透传）、route-guard.ts、icd-client.ts
│   │   ├── dsh-mcp/      bridge.ts（mcpManager.register + 名字冲突降级 + 恒带 --no-autostart）、
│   │   │                 policy.ts（pre-execute ask / tools.guard / tools/result 审计）、
│   │   │                 toolface.ts（tools.getAll 清单组装 + 热插拔，§3.8）
│   │   └── dsh-web/      KharonPane.tsx（原生侧栏：六页 + 宽度三档 + SSE 认领 run）、EnvSection.tsx（设置页，M3）、ToolfaceSection.tsx（§3.8）、api.ts、entry.ts
├── scripts/
│   ├── build-client.mjs        esbuild → lib/client.js（只编译本包 src/client/**，手写 __ModuleLoader__.load 外壳）
│   └── verify-client-contract.mjs
├── test/               写级解析 + 闸决策 + 路由白名单 + 事件→通道（纯 Node，不装宿主）
└── cordis.patch.yml    （只插本插件一条；MCP 桥走代码 register，不靠 patch 插第二条）
```

> **没有 `dsh-tools/` 目录**：β 之后插件不注册任何工具，工具面由 MCP server 提供（§3.2）。
> 唯一可能出现的原生工具是「无 mcp-manager 时的 2 个兜底」，放在 `dsh-mcp/fallback.ts`，默认不注册。

### 4.1 浏览器半入口（照 elab 实测结论）

```js
// lib/client.js 产物外形（由 scripts/build-client.mjs 生成，不手写）
window.__ModuleLoader__.load({
  id: 'dsh-kharon-cockpit',
  factory(require) {
    const hostReact = require('react')
    globalThis.__KHARON_HOST_REACT__ = hostReact   // esbuild 把 react 外部化后从这里取
    const module = { exports: {} }
    /* …esbuild cjs 产物… */
    return {
      inject: ['slots', 'sidebarRightTabs'],       // 另可选注入 theme / sidebarRight
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register({ /* §3.4.2 的类型 */ }), 'kharon:type')
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: 'dsh-kharon-cockpit', locale: 'kharon' },
          module.exports.KharonPane,
        ))
        // M3：设置页一节（§3.6）。列槽只需 id/order/label，正文自足取数。
        ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: 'dsh-kharon-cockpit', order: 90,
            label: () => 'Kharon 开发环境' },
          module.exports.EnvSection,
        ))
      },
    }
  },
})
```

三条从 elab 实测抄来的铁律（不照抄必踩）：

1. **产物第一句就是** `window.__ModuleLoader__.load(...)`：外套 IIFE 或前置 `if (loader === undefined)` 守卫，宿主不认；
2. **契约手写在外壳、组件只导出**：把 `{ inject, apply }` 也打包进去，esbuild 会把返回值折叠成模块导出 → `inject` 变 `undefined`；
3. **React 外部化**：`external: ['react']`，靠 factory 的 `require('react')` 拿同一份实例（不打包第二份 React）。

### 4.2 构建（照 elab `scripts/build-client.mjs`）

```js
await build({
  entryPoints: ['src/client/entry.ts'],
  bundle: true, write: false, format: 'cjs', platform: 'browser', target: ['es2020'],
  jsx: 'automatic', jsxImportSource: 'react',        // 不用给几十个 tsx 逐个注入 import React
  external: ['react'],
  // ★ 没有 alias：侧栏是原生组件，不引 kharon-ide/cockpit/web 的任何源码
  loader: { '.tsx': 'tsx', '.ts': 'ts', '.css': 'css' },
})
// 产物再把 CSS 内联成 <style data-kharon-cockpit>；请求全走显式 '/kharon/api/*'
```

### 4.3 面板与设置节组件（唯一新增的 UI 代码）

```tsx
// src/client/KharonPane.tsx —— 原生侧栏：顶栏（工程 + 内核态 + run 态）+ 六页
export function KharonPane({ sessionId, visible = true }: KharonPaneProps) {
  // caps + projects（轮询）→ 工程卡 / 步骤可用性
  // runs/active（轮询）→ 认领 agent 起的 run → EventStream → run-store + logs
  return <div className="kharon-cockpit kharon-root" data-kharon-scheme={scheme}>
    <TopBar />  <TabStrip />  {/* 工程 / 运行 / 串口 / 调试 / Modbus / 设备树 */}
  </div>
}

// src/client/components/WorkspaceTreeView.tsx（设置页与设备树页共用，原生递归渲染）
export function WorkspaceTreeView(props: { onOpenProject?: (name: string) => void }) {
  return <Tree />   // 自己的节点渲染，不再复用 IDE 的 WorkspaceTree
}

// src/client/KharonSettings.tsx
/** 设置页「Kharon 开发环境」：环境总览 + 芯片矩阵 + 主树（唯一写入口）+ 工具能力页 A–D。 */
export function KharonSettings() {
  return <section className="kharon-cockpit kharon-root kharon-settings">…</section>
}
```

// src/adapters/dsh-web/ToolfaceSection.tsx（M3 只读 / M4 加 D 区）
/** 设置页第 ④ 块：工具能力台账（§3.8）。数据只有一条：fetch('/kharon/api/toolface')。 */
export function ToolfaceSection() {
  return <Toolface />    // 不 import 任何平台 UI 包，纯自有组件
}
```

设置页正文**不 import 平台的连接器组件**（那是另一个 bundle 的面板，跨 bundle 引用会绑死版本）；
需要「去连接器页」时用一个 `<a>` 深链，M4 再按真实路由补齐。

两个组件共用同一个取数封装（`src/adapters/dsh-web/api.ts` → `fetch('/kharon/api/...')`），
不各自造 client；树的渲染复用 IDE 的 `WorkspaceTree`（`embedded` 模式），不新写树组件。

M3 才加的两个小改（都在我们自己的仓里，additive、不破坏 IDE）：

| 改动 | 目的 |
|---|---|
| `App` 增可选 `embedded?: boolean` | 隐藏 tab 内重复的「工作区树 / 品牌」按钮行（右栏里没有意义） |
| `App` 增可选 `initialWs?: string` | 左栏全局面板按入口预设工作区（M3 可选） |

**实施修正（2026-12-15，以实现为准）**：

- 实际目录是 `src/client/`（不是 `src/adapters/dsh-web/`）：`KharonPane.tsx` /
  `KharonSettings.tsx` / `runtime.ts` / `pane.css` / `settings.css`。
- 没有拆 `EnvSection` / `ToolfaceSection` 两个组件：统一在 `KharonSettings` 里按四块渲染
  （同一份 `fetch` 封装，避免两套取数）。
- **没有**给 `App` 加 `embedded` / `initialWs`：右栏里重复的按钮行在窄宽度下被 IDE 自己的
  `<820px` 规则收掉；设置页不渲染 `App`，只渲染 `WorkspaceTree`。
- 设置页的树放在 `.ks-tree-host`（`container-type: size` + 固定高）里，让 IDE 的
  `100vh → 100cqh` 有尺寸容器可解。

### 4.4 严禁

1. **不写原生工具契约**：工具面只有 kharon MCP server 一处（§3.2）；插件里出现第二个 `defineTool` 就是两套工具面，直接违背「两侧能力一样」；
2. 不在插件里**重写**驾驶舱组件（复制即漂移）；
3. 不把 `@elab/cockpit-ui-core` 写进 `dependencies`（private 包，构建期 alias 内联 —— elab 同款）；
4. 不让面板直连 `http://127.0.0.1:8334`（走宿主前缀路由，认证与来源检查归宿主）；
5. 不做通配反代（只转发白名单端点，elab 的教训）；
6. 不在右栏塞多个 tab（会话级地址，会放大重挂载成本）；
7. **不让桥自己拉起 cockpit**：kharon MCP 恒带 `--no-autostart`，cockpit 归插件托管（§3.3）。

---

## 5. 风险登记

| # | 风险 | 级 | 依据 | 缓解 | 怎么验 |
|---|---|---|---|---|---|
| R1 | 桌面 `file://` 下相对路由（`/kharon/api`）是否可用 | 中 | 桌面 fetch 经 IPC 桥；elab 在桌面即用 `/elab/api/*` | 先照 elab 做；失败则退化 `connection.fetch.register`（只换前缀常量） | M2 第一天：真机里 tab 拿到 1 张工程卡 + 一条 SSE 事件 |
| R2 | 0.2 → 0.3 右栏 tab 契约差异（elab 单段 `{name,id}`；0.3 要 type + `key`） | 中 | `ui-sidebar-right` 契约是 keyed/session；deliverables 用 `key` | 两段式实现 + `guide` 卡片打开；拿 deliverables 当活范本 | 装本插件后右栏引导页出现 Kharon 卡、点开有正文 |
| R3 | 客户端构建链（esbuild cjs 单表达式 / React external / 契约手写） | 中 | elab 三条实测铁律（外套 IIFE 不认、契约被折叠、React 双份） | 照抄 `build-client.mjs` 结构 + `verify-client-contract.mjs` | 产物首句是 `window.__ModuleLoader__.load`；`inject` 非空；切 tab 不白屏 |
| R4 | 直接引用 `kharon-ide/cockpit/web/src` → 与子模块指针耦合 | 中 | 构建期跨仓引用，IDE 改前端即影响插件产物 | 构建打印 `git -C kharon-ide rev-parse --short HEAD`；CI 两侧同跑 | 改动 IDE 一处文案 → 重建插件 → tab 内可见 |
| R5 | 主题 token：IDE 的 `--elab-*` 与 DSH 主题不一致 | 中 | IDE 自带 light/dark 两套；DSH 用 `data-ds-dark-theme` | 照 elab 的 `theme/dsw-map.ts`：读 `ctx.theme` → 写 `html[data-elab-scheme]` | 切换 DSH 主题，tab 内配色跟随 |
| R6 | 右栏宽度（首开 45%、上限 70%）下三列拥挤 | 中 | 平台布局规则 | IDE 自身 `<820px` 已收成工程下拉；再给 `embedded` 隐藏重复行；需要时用 `sidebarRight.toggleFullscreen` 放大（elab 已用） | 右栏 45% 与全屏各跑一次闭环 |
| R7 | Python 子进程泄漏 / 僵尸 | **高** | M1 才托管 | Job Object + 空闲自杀 + 探活复用 | 关 DSH 后 `tasklist | findstr python` 为空 |
| R8 | 8334 单例冲突（CLI 与插件同开） | 中 | 内核无锁 | 先探活再决定是否拉起 | 两边同开只起一个进程 |
| R9 | 路由重复注册（重装 bundle 时新旧 fiber 并存） | 中 | elab 实测撞 `duplicate exact route` | per-ctx `WeakMap` 幂等守卫（照 elab `route-guard.ts`） | 连续 enable/disable 10 次，路由表仍只有一份 |
| R10 | Windows 编码：中文工程名/日志乱码 | 中 | 历史踩坑 | `-u` + `PYTHONIOENCODING=utf-8` | 中文项目名构建一次 |
| R11 | 写操作误烧板 | **高** | `flash` 是真烧 | 写分级（§3.4.5）：L2/L3 面板二次确认，agent 默认关 | 断言默认值；故意让 agent 发 flash |
| R12 | 前置缺失（west / SDK / venv） | **高** | 插件不是安装器 | 明确报错 + 引导 `kharon.cmd bootstrap`（照 elab 的 `BootstrapWizard`） | 干净目录跑一次，看到可读报错 |
| R13 | 边界承诺过头（S31 分支 / 仅 Windows） | 中 | `pr-s31`、Windows 唯一基线 | README 首屏写死边界 | 文档评审 |
| R14 | 会话根解析错（DSH 打开在不同层目录，找不到 IDE 根 / 派生错工作区） | 中 | 双根是**进程级**（`config.py:76-121`），`zephyr_root` 从 IDE 根派生 | 按 §3.5.2 以 **IDE 根为唯一锚**（判据 `services/elab/core/config.py`）：只注入 `ELAB_ROOT`，`ZEPHYR_ROOT` 仅工作区档显式给；实例键 `IDE_ROOT`（显式工作区时用组合键）+ 端口派生；找不到就报 `no-ide-root`，不猜 | 分别从 `…/kharon`、`…/kharon/kharon-ide`、`…/kharon/zephyr-workspace` 开会话：命中同一实例、树根一致、不重复起进程 |
| R15 | 树这个重接口被 agent 滥用（循环 `refresh`） | 中 | 构建 5–9 s 且并发起 `--version` 子进程 | 工具默认不带 refresh；`refresh:true` 限频 1 次/5 min；返回按 `depth` 裁剪 | 让 agent 连发 3 次 refresh：第 2/3 次被拒并给出原因 |
| R16 | 深检 `doctor --deep` 的副作用 | 中 | 真跑一次 configure、写 `.work/<name>.doctor`、分钟级 | 只在设置页按钮触发；同项目单飞；结论落 run 日志可回溯 | 深检结论与终端 `elab doctor --deep` 的条目一致；并发两次被拒 |
| R17 | 设置页被当成「安装器」（期待一键修好） | 中 | 环境缺失是常态（R12） | 只复制命令 + 跳转对应页；不代跑 bootstrap、不下载 SDK | 干净目录打开设置页：只见引导，不见下载进度 |
| R18 | 两个进程拥有者（cockpit 被拉起两次）/ 桥名与 profile 冲突 | 中 | kharon MCP 默认 `autostart=True`（`server.py:47`）；`register` 遇同名抛 `already configured or registered` | 桥恒带 `--no-autostart`，cockpit 只归插件托管；注册前先 `list()` 探，同名则**复用不注册**、不抛错 | 装插件后 `tasklist` 只有一个 cockpit python；profile 里预置同名 `kharon` 时插件仍正常、A 区显示「使用已配置的 kharon」 |
| R19 | **热插拔竞态**（旧 stdio 未退 + 新实例已挂 → 两个 kharon-mcp 抢 cockpit） | 中 | manager 的 `restart` 用 `tail` 串行化，但 `register`/dispose 由面板触发，可能连点 | 面板侧单飞 + `name taken` 视为已开；只走 manager API，不自己 spawn；审计里记 `result` | 连点开关 10 次：进程数只在 0/1 摆动；`.work/toolface.log` 无 failed |
| R20 | 能力页泄漏密钥（`env` / `headers` 里含 `${credential:…}` 或真值） | 中 | entry 字段原样带值 | **只显示键名，值一律 `***`**；模板原样显示、不解析；`GET /toolface` 在 host 侧先脱敏再序列化 | 给一台 server 配 Bearer/env 密钥：页面只见键名；抓响应体无明文 |
| R21 | agent 关掉监督自己的工具面 | 低（结构性消除） | `restrict` / `register` 都是可调 API，但**插件不注册任何工具** | agent 侧无入口（§3.8.4 铁律 1）：没有 `kharon_toolface` 可调；面板路由只由人触发 | `tools.getAll()` 里搜不到任何工具面管理工具；面板每次切换在 `.work/toolface.log` 留痕 |
| R22 | 审批 seam 未组合 / 应答者缺失 → `ask` 直接 deny | 中 | `pipeline.ts:576-584`：无 `approval` 服务或调用无 agent 时，`ask` → `APPROVAL_UNAVAILABLE`（fail-closed） | 这是**期望行为**（宁可不烧）；M1 首日确认桌面 profile 已组合 `dsh-user-approval` + 应答者（`dsh-client-ui-approval`）；若未组合，设置页显式提示「审批通道不可用」，别让 agent 反复重试 | agent 发 flash：要么弹卡，要么 deny 且原因可读；连发 3 次不出现"有时放行" |
| R23 | profile 没有 `mcp-manager` → 桥接不上，工具面塌成 2 个兜底 | 中 | `mcpManager` 是可选服务，缺失时 `register` 无从调用 | 可选注入；缺失时**插件仍必须能加载**，退到原生兜底 2 个并标 `fallback-native` + 原因 | 关掉 mcp-manager 起 DSH：插件不崩、面板正常、A 区显示兜底与原因 |
| R24 | 两侧确认机制不同（DSH 有审批卡，其它 MCP 客户端没有） | 中 | `ask` 是 DSH 平台能力；MCP 侧无统一审批通道 | 能力 / 参数 / 返回 / **禁止规则**两侧一致（§3.7.4）；无 UI 部署开 `KHARON_MCP_REQUIRE_CONFIRM=1`，由 server 强制 `confirm` 字段（两侧都生效）；DSH 侧不因此放松 | 直连客户端发 flash：server 硬规则生效（`env` 不 ok 必拒）；开强制开关后缺 `confirm` 必拒 |
| R25 | 写级标记漏标 / 文案被改 | 低 | 标记写在 server 的 `description` 里，改文案容易漏 | 解析不到 → **保守 L2**（照弹卡）；能力页 B 区显示 `L2?` 让漏标可见 | 抹掉一个 L2 工具的标记 → 仍弹卡，B 区出现 `L2?` |

> 与上一版相比：删掉了「sidecar / rpc 载体」类风险（形态已定为宿主路由），
> 新增 elab 实测过的三条（构建三铁律、路由幂等、0.2→0.3 契约差异）。
> 本轮追加 R14–R17：树/设置页引入的两个新面（**根绑定**、**重接口与深检的成本**），以及「设置页别变安装器」的边界。
> 二轮追加 R18：桥与 cockpit 的所有权冲突。
> 三轮追加 R19–R21：工具能力页把「热插拔」变成写动作后新增的三个面（**竞态**、**密钥脱敏**、**agent 自关监督面**）。
> 四轮追加 R22–R25：改成「一套 MCP 工具 + 平台审批闸」后新增的四个面（**审批 seam 可用性**、**mcp-manager 缺失**、**两侧确认差异**、**写级标记漏标**）。

---

## 6. 里程碑与现状

| 阶段 | 内容 | 通过标准 | 状态 |
|---|---|---|---|
| **M0** | 独立包骨架 + 2 个只读工具 + 单测 | `npm test` 12/12；真机上 agent 能调 `kharon_status` | ✅ 2026-12-14 |
| **M1** | **桥 + 闸 + 路由骨架**：① `mcpManager.register('kharon', {stdio, --no-autostart})` + 名字冲突降级 ② `tools/pre-execute` 写级闸（`ask` → 平台审批卡）+ `tools.guard` 硬拒 + `tools/result` 审计 ③ **下线 M0 的 2 个原生工具**（只留"无 manager 时"的兜底分支）④ 宿主前缀路由骨架（方法白名单、SSE 透传、路由幂等守卫）⑤ 探活 / 按需托管 | `tools.getAll()` 出 12 个 `mcp__kharon__*`；agent 起 run 出 run id；L2 调用弹审批卡、拒绝即 deny；`curl /kharon/api/capabilities` 通、SSE 断线能续；`tasklist` 只有一个 cockpit；抹掉写级标记仍弹卡 | ✅ **代码 + 离线单测 + 隔离 DSH 运行时已验（2026-12-14）**：`npm run check` 通过、`npm test` **83/83**；`kharonverify` profile 实测桥 `connected`、12 个 `mcp__kharon__*`、兜底 0 个、8334 未被 MCP server 拉起、12 个写级全命中、抹掉标记全变 L2。**剩桌面真会话三件**（agent 真调 / 真审批卡 / 按需托管只一个 cockpit）——§3.7.5 |
| **K1**（kharon 侧，并行） | MCP server 扩充 5 个工具（`log` / `serial` / `debug` / `matrix` / `board`）+ **12 个描述都带写级标记** + `KHARON_MCP_REQUIRE_CONFIRM` 开关 | 直连客户端 `tools/list` 出 12 个、标记齐全；DSH 侧写级解析**全部命中**（B 区无 `L2?`） | ✅ **2026-12-14**：`Ran 29 tests … OK`；真实 stdio 进程 `initialize` → `{'name':'kharon','version':'0.2.0'}`、`tools/list` 出 12 个且标记齐全（`kharon_run`=【写 L1】、`kharon_ensure`=【写 L3】、`kharon_serial`/`kharon_debug`=【写 L2】、其余【只读】）；DSH 侧解析命中由 `policy.test.mjs` + `gate.test.mjs` 覆盖 |
| **M2** | 右栏 pane：类型两段式注册 + 引导卡 + **原生 `KharonPane`（工程选择/阶段轨/证据轨/构建/烧录/日志）** + **根绑定（§3.5.2：`ELAB_ROOT`/`ZEPHYR_ROOT` 注入、端口派生、探活复用）**，`keepMounted` | 右栏点开 Kharon → 与 `:8334` 同屏同数据；切 tab 回来串口输出还在；从 `…/kharon` 与 `…/kharon/zephyr-workspace` 开会话命中同一实例、同一根 | ✅ **代码 2026-12-15**（`roots.mjs` + 原生侧栏 + 构建/契约）；**桌面真会话未验**（01 C 类） |
| **M3** | 全量工作区接通（串口/调试/Modbus/架构/矩阵/**设备树·Kconfig·内存旭日（`dash`）/适配包**）+ 写分级 + **设置分区（§3.6：芯片环境依赖 / 版本矩阵 + 主树唯一入口 + 深检 + 修复引导）** + **工具能力页 A/B/C（§3.8：`tools.getAll()` 清单 + 探测，只读）** + 可选左栏全局面板 | 右栏内完成一次「编译→烧录→串口→调试」真闭环，不再开浏览器；设置页能指出**哪颗芯片缺什么**，且 `env.fail` 时 agent 的 flash 被拒；工具页的 `agent 可见工具 N` 与 agent 实调一致 | ✅ **代码 2026-12-15**：`pkg/*` 白名单（52 条 POST）、`settings.section` 四块、`src/env.mjs` 冗余保险（L2/L3 `kharon_run` 在弹卡前拒）；**桌面真会话未验**（01 D 类） |
| **M4** | **工具能力页 D 区热插拔（§3.8.4：软 restrict / 硬 register-disposer + 审计 + 幂等 + 只许 human）** + 上架（图标/截图/capabilities/catalog） | 关原生一个工具 → agent 同会话内立刻调不到；关 MCP 桥 → 少一个 python 进程、连点不双开；agent 自关被拒并留痕；市场可搜到，一键装可跑 | ✅ **热插拔代码 2026-12-15**（exact 路由 + 6 动作 + 单飞 + 审计 + agent 尝试留痕）；⏳ **上架材料未做**；桌面真会话未验（01 E 类） |

**M1–M4 自查（离线，全部可复跑）**：

```powershell
# 插件侧：语法 + 128 项单测（假 cockpit / 假 mcpManager / 真 http 上游 / 假 spawn，不碰真内核）
cd C:\Users\xiao1\Desktop\ELAB\kharon\packages\dsh-kharon-cockpit
npm run check
npm test
npm run build          # 含 verify:contract

# kharon 侧：29 项契约测试（12 工具清单 / 写级标记唯一 / 细化规则 / confirm 闸）
cd C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide
.\.deps\venv\Scripts\python.exe tests\test_kharon_mcp.py
```

**真机联调（待用户决定是否 link 进 DSH 桌面 profile）**：

```powershell
# 另一窗口起数据源（也可不启——插件会按需托管）
cd C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide; .\kharon.cmd cockpit --port 8334
# DSH 桌面 → 插件 → 本地 link 安装 packages\dsh-kharon-cockpit
# 会话里问「用 kharon 工具看状态」；再试「烧录」看是否弹审批卡
```

**实施偏差（与本文档早期设想不同，已按实现为准）**：

| 偏差 | 实际做法 | 原因 |
|---|---|---|
| 内核进程回收 | `taskkill /PID /T /F` 按树杀，**不用 Job Object** | Job Object 需原生依赖；记为 M2 可选增强 |
| 撤桥时的兜底工具 | **卸载 / manager 离场**：只 `dropFallback()`，不重新注册；**M4 人工 `bridge-off`**：撤桥后显式 `syncFallback()` 挂回 2 个原生工具 | 卸载期重新注册会留下孤儿工具；人工关桥是要看「能力缺口」，A 区必须能显示 fallback-native（`bridge.test.mjs` 断言卸载路径 `fallbackLive()===0`） |
| 设置页的容器与树 | 设置页根同时带 `.kharon-cockpit` + `.kharon-root`（颜色令牌）+ `.kharon-settings`（解除 pane 的 100% 高 / overflow / size containment）；树用**原生 `WorkspaceTreeView`** 渲染 | 侧栏不再内嵌 IDE 组件，不需要 `100vh→100cqh` 的宿主容器；设置页自身不能整页 `100vh`，否则会被 DSH 设置壳裁掉 |
| 设置页的芯片矩阵 | 从 `/api/workspace/tree` 的芯片节点**派生**（env / toolchain / packs 子组），不新增内核端点；深检走 `POST /api/run` + `steps:['doctor_deep']`，结果轮询 `/api/runs` | 保持「树是唯一事实源」；避免为设置页再开一套矩阵接口 |
| 环境保险 | `src/env.mjs` 只对 L2/L3 的 `kharon_run` 在**弹审批卡之前**判定；树读取失败 / 树里找不到该工程 → fail-open 放行；判定有 60s 缓存 | 服务端 `kharon_status` 暂无 `env` 字段；DSH 侧做冗余而不是唯一防线，避免 UI 数据接口抖动拦住烧录 |
| 工具面路由 | `/kharon/api/toolface` 是**插件本地 exact 路由**（`exact` 先于最长前缀匹配），不转发内核、不进白名单 | 监督面必须只许 human：走内核会被白名单暴露给 agent；exact 与 prefix 同一 webServer，无需第二条托管实例 |
| 工具面留痕 | 人工动作记 `{at, actor:'human', action, target, result}`；agent 带内部头尝试时记 `{actor:'agent', result:'rejected:…'}`，均不记参数 | 满足「agent 自关被拒并留痕」，同时守住审计不含参数的纪律 |
| 写级细化 | 静态标记 + 按 args 细化（`kharon_run` ∩ onhw、`kharon_ensure` apply/install_tools、serial/debug 读动作）；**解析不到标记 → 保守 L2 且不再按 args 降级** | 宁可多弹一次卡，也不因 args 好看而放行 |
| `kharon_run` 的描述 | 只留**一个**标记（【写 L1】），"含 onhw 步骤按 L2 对待"写进描述正文 | 多个标记会让插件按"取最高"误判成静态 L2 |

---

## 7. 明确不做

1. **不做跨项目相位桥**：本项目不订阅、不推送任何桌宠/角色状态事件。
2. **不内建内核**：不编译、不托管 west、不复制驾驶舱前端；只读 HTTP ICD（`kharon-ide/README.md:424`）。
3. **不依赖、不复用第三方插件代码**：构型相似只体现在同一份平台契约。
4. **不自带 sidecar 端口、不用 iframe**：取数走宿主前缀路由，UI 走平台右栏 pane。
5. **不重写、不 fork 驾驶舱前端**：`kharon-ide/cockpit/web/src` 是唯一事实源，插件只加外壳。
6. **不自动下载 Zephyr / SDK / 内核归档**：那是 `kharon.cmd bootstrap` 的职责；设置页只复制命令、不代跑（§3.6.5）。
7. **不做通配反代**：白名单 + loopback，写死在客户端。
8. **不做第二棵树、也不搬家**：工作区树只有一棵，**只放设置页**（右栏不放）；设备树 / Kconfig / 内存旭日**留在右栏 tab 的 `dash` 工作区**（M3 原样），不并入树、也不搬设置页；树的图形化同样不做（旭日归 `dash`、拓扑归 `arch`）。
9. **不给内核加体检端点**：深检走 run 的 `doctor_deep` 步骤（§3.6.4），不为面板新增 `/api/doctor`。
10. **不写第二套工具面**：契约只在 kharon MCP server（12 个，§3.2）；DSH 侧不写 `defineTool`，也不在插件里"补"原生工具来凑能力 —— 那会让两侧不再一致。唯一例外是**无 mcp-manager 时的 2 个兜底**（标注 `fallback`）。工具能力页会把「双面并存」直接亮成红条（§3.8.3）。
11. **不做第二个连接器页**：profile 里的 MCP 服务器行归平台「连接器」页（`dsh-client-ui-connectors`），本插件只给深链；工具能力页只管**自己贡献的桥**，不写 profile（§3.8.2）。
12. **不给 agent 改工具面的入口**：`restrict` / `register` / disposer 只由人在设置页触发；插件不注册任何工具，所以 agent 连"入口"都没有（§3.8.4、R21）。
13. **不改 cockpit 内核、不改驾驶舱前端**：`K1` 允许动的只有 **kharon MCP server**（`services/kharon_mcp/server.py`）——那是"给所有 agent 的契约层"；`cockpit/api/**` 与 `cockpit/web/src/**` 一行不动。
14. **不承诺 Linux/macOS**：kharon 只验收 Windows 11 + pwsh 7。

---

## 8. 证据位置

| 主题 | 路径 / 命令 |
|---|---|
| **本插件（M0）** | `kharon/packages/dsh-kharon-cockpit/{package.json,cordis.patch.yml,src/**,test/**}` |
| **平台契约测绘（可复现）** | `platform-survey.mjs pkgs | list <正则> | cat <包内路径> | grep <字串> [文件名正则]`（只读桌面 `app.asar`） |
| asar 读取口径（踩过的坑） | 本机 `offset` 是**十进制字符串**（Electron 防精度丢失）；头部 JSON 有 0–3 字节补位（实测 jsonLen 6059638 → 补 2），**数据区 = `8 + u32@4`**，写成 `8 + jsonLen` 会整体前移（`cat` 先吐上一文件尾巴）。叶子还可能是软链（`link`，无 `offset`）或 `unpacked`（实体在 asar 外），扫描前要跳过 |
| 宿主路由 / 回退席位 | `cat dsh-host-webserver/README.zh.md`「注册路由」 |
| 右栏 tab 契约（keyed/session） | `cat dsh-client-ui-sidebar-right/src/client/contract/slots.ts`；`cat dsh/docs/subsystems/sidebar-right.zh.md`「Tab 类型注册」 |
| 右栏导航服务 | `cat dsh-client-ui-sidebar-right/src/client/index.ts`（234：`openTab`） |
| keyed 正文注册范式（用 `key`） | `cat dsh-client-ui-deliverables/src/client/index.ts`（93–96） |
| 客户端 bundle 加载器 | `cat dsh-client-modules/lib/client.js`（首句 `window.__ModuleLoader__.load`） |
| **参考实现（elab，同构）** | `C:/Users/xiao1/Desktop/ELAB/dsh-elab-flow/packages/dsh-elab-cockpit/src/adapters/{dsh-web,kernel-http}/**`、`scripts/build-client.mjs` |
| IDE 前端（复用源） | `kharon-ide/cockpit/web/src/**`（12,109 行，46 条 `/api/*`）、`kharon-ide/packages/cockpit-ui-core/src/**` |
| kharon 事件契约 | `kharon-ide/docs/design/ICD_cockpit_events.md` |
| kharon HTTP 面 | `kharon-ide/cockpit/api/routes/{system,project,runs,serial,debug}.py`、`sse.py` |
| 工作区树实现（§3.5） | `kharon-ide/services/elab/workspace_tree.py`（980 行；`_CACHE_TTL_S=300`；4 路并发）；端点 `cockpit/api/routes/system.py:55-61`；`POST /api/workspace/modules/pull` 同文件 `:74-80` |
| 树里已有的芯片依赖（§3.6.2） | 同文件 `:637`（`{part}:packs`）、`:713`（`{part}:env`）、`:725`（`{part}:toolchain`）、`:257`（按架构挑工具链）、`_environment`（各工具 `--version`） |
| 环境体检引擎（§3.6.4） | `services/elab/workflow/doctor.py`（`Report.items` = `(level, code, msg)`，`passed`）；CLI `services/elab/api/cli.py:75`（`elab doctor [-p NAME] [--deep]`）；深检引导 `cockpit/api/routes/pkg_actions.py:165-207`（`steps: ['doctor_deep','build']`） |
| 设置页列槽范例（§3.6.1） | `dsh-elab-flow/packages/dsh-elab-cockpit/scripts/build-client.mjs:158-172`（`settings.section` 的 `id/order/label`） |
| 双根与 `onhw` 步骤 | `services/elab/core/config.py:76-121`（`ELAB_ROOT`/`ZEPHYR_ROOT`）；`cockpit/platform/state.py:65-105`（`capabilities.steps.onhw`） |
| DSH 会话根（§3.5.2） | `cat dsh/docs/subsystems/session.zh.md`（:486 header `cwd`）；`cat dsh/docs/subsystems/workspace.zh.md`（`ctx.workspaceRegistry` / `Workspace.path`） |
| kharon MCP server（工具面唯一事实源） | `kharon-ide/services/kharon_mcp/server.py`：**已 12 个工具**（`SERVER_VERSION = "0.2.0"`），每个描述带唯一写级标记（`LEVEL_MARK`）、`BASE_LEVEL` + `effective_level()` 按 args 细化、`KHARON_MCP_REQUIRE_CONFIRM` 闸在 `handle()` dispatch 前；`channel_of_event()` 镜像 `packages/cockpit-ui-core/src/channels.ts`；`kharon-mcp.cmd` 用 `ELAB_PYTHON` 选解释器；`tests/test_kharon_mcp.py` 29 项 |
| **写闸（§3.2.4）** | `cat dsh-tools/src/events.ts`（`tools/pre-execute` waterfall、`tools/result` emit）；`cat dsh-tools/src/pipeline.ts`（`:312-328` waterfall→`ask`→guards；`:585` `approval.request`；`:576-584` 无 seam/无 agent → `APPROVAL_UNAVAILABLE` deny）；`cat dsh-tools/src/index.ts`（`:583` `guard()`）；`cat dsh-user-approval/README.zh.md`（fail-closed、`allowed-once`、审计成对）；`dsh-client-ui-approval`（应答者 UI） |
| 写级**不透传** MCP `annotations` | `grep annotations "dsh-mcp-client/src/"` → **0 命中**；只透传 `description` + `inputSchema`（`dsh-mcp-client/src/tools.ts:260-261`、`:435-440`）→ 所以写级只能落在描述标记里（§3.2.3） |
| **桥接（§3.7.2）** | `cat dsh-mcp-manager/src/index.ts`（`:185` `register` → disposer「plugin disposal withdraws the server's tools before settling」、`:163` `list`、`:263` `restart`、`:210` `watch`）；`cat dsh-mcp-manager/src/entry.ts`（`McpServerRegistration`：`transport/command/args/env/cwd/toolLoading/startupTimeoutMs`） |
| 两侧同源（§3.7.4） | `cat dsh-mcp-client/src/tools.ts`（命名 `mcp__<server>__<raw>`，raw 名只上线不解析） |
| **工具面读 / 写 API（§3.8.1）** | `cat dsh-tools/src/index.ts`（`:373` `get` / `:387` `getAll` / `:273` `restrict`，`unknown` 校验 `:291`）；`cat dsh-mcp-manager/src/index.ts`（`:163` `list` / `:185` `register`→disposer / `:263` `restart` / `:210` `watch`）；`cat dsh-mcp-client/src/probe.ts`（首注「不注册」）+ `src/types.ts:89-99`（`toolNames`/`truncated`/`durationMs`）+ `src/config.ts:67`（`toolLoading: eager\|on-demand`）；`dsh-mcp-manager/src/types.ts`（`McpManagedServerStatus` / 事件 `mcp-manager/status`） |
| 官方连接器页（§3.8.2 的深链目标，不重造） | `cat dsh-client-ui-connectors/README.zh.md`（自定义服务器区块 / 测试连接 = `probe` / 开关写 profile）；`src/index.ts`（`connectors` Remote 服务、只读 `mcpManager`） |

---

## 9. 一句话小结

> **一个薄插件：工具面只有一套 —— 契约写在 kharon 自带 MCP server（12 个），DSH 侧只做「桥 + 闸」，
> 其它 MCP 客户端直连同一个 server，两侧能力逐字一致；右栏一个 pane tab 就是干活台面
> （9 工作区，含设备树 / Kconfig / 内存旭日），设置页一节放「芯片环境自检 + 主工作区树（树的唯一入口）+ 工具能力台账」；
> 面板数据经宿主 `/kharon/api` 前缀路由（SSE 透传）。内核、west、前端仍只属 kharon-ide；树的根跟着 DSH 打开的那个工作区走。**
>
> 写闸不自己发明：`tools/pre-execute` 返回 `ask` → **平台原生审批卡**（`dsh-user-approval`，失败即关闭）；
> 写级标记写在 server 的描述里，解析不到就保守当 L2。热插拔两级（`restrict` 软 / `register` 硬），
> 且 agent 侧**没有任何入口** —— 插件一个工具都不注册。
>
> M0、M1、K1 已落地（插件 `npm test` 83/83，kharon MCP 29/29）；M1 的真机四件事待验（§3.7.5）；
> M2 出右栏 pane + 根绑定，M3 出全量工作区与设置页（自检 + 主树 + 工具清单），M4 出热插拔与上架。
