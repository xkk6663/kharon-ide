# handoff —— dsh-kharon-cockpit 交接与待验收

> 本目录原在仓库外（`../../handoff/`），2026-12-15 并入仓库：`docs/验收/handoff/`。
> 文中的命令按仓库根执行，例如 `node docs/验收/handoff/check-host.mjs`。

> **2026-12-15 更新（任务 #3–#6 已落盘）。** 本文档是交接入口；历史进度快照见
> [`03-进度与后续任务.md`](./03-进度与后续任务.md)。
>
> 代码进度：K1 + M1 **已验**（离线 + 隔离 DSH 运行时）；M2（根绑定 + 右栏 pane）、
> M3（白名单 / 设置页 / 工具能力页 A–C）、M4（D 区热插拔）**代码全部完成**：
> `npm run check` 通过、`npm test` **125/125**、`npm run build` + 契约校验 OK
> （`lib/client.js` ≈ 774 KB，CSS ≈ 161 KB）。
> **尚未做的是桌面真会话验收** —— 按 [`01-验收清单.md`](./01-验收清单.md) 一次性跑完
> M1–M4（A 类可交给 DSH 会话，B–E 类必须人点/人看）。
>
> [`02-自验收提示词.md`](./02-自验收提示词.md) 已重写成 **M1–M4 版本**，可直接粘进新会话。

## 30 秒上手

| 步骤 | 谁做 | 做什么 |
|---|---|---|
| 0 | **DSH 会话 / 接手开发** | 先读 [`03-进度与后续任务.md`](./03-进度与后续任务.md)：知道哪些代码已完成、下一步写什么、哪些坑不要重踩 |
| 1 | **人** | 桌面 DSH → 插件 → 本地安装 → 选 `C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\packages\dsh-kharon-cockpit` → **重启 DSH**（CLI 装不了，桌面 profile 由 Electron 独占） |
| 2 | **DSH 会话** | 按 [`04-DSH对接执行文档.md`](./04-DSH对接执行文档.md) 执行；只想贴一段话就用 [`02-自验收提示词.md`](./02-自验收提示词.md) |
| 3 | **人** | B 类审批卡：先点「拒绝」，再点「允许一次」；M3 的环境 fail 演练按 01 §5 的顺序做 |
| 4 | **人** | C/D/E 类：右栏 pane、设置页四处、工具面热插拔（01 里逐项给了判读标准） |
| 5 | **DSH 会话** | 把结论回填到 `docs/DSH插件-Zephyr驾驶舱-可行性调研_2026-12-14.md` §3.7.5「③ 仍需桌面真会话」表与 01 末尾回填区 |

## 文件

| 文件 | 用途 |
|---|---|
| [`03-进度与后续任务.md`](./03-进度与后续任务.md) | 历史进度快照（K1/M1/M2 内容 + 任务 #3–#6 原始计划、平台契约坑位）。任务已执行完，保留用于追溯 |
| [`01-验收清单.md`](./01-验收清单.md) | **M1–M4 一次性桌面真会话验收清单**（前置 / 离线基线 / A–E 类怎么触发、怎么判读、失败处置、回滚） |
| [`02-自验收提示词.md`](./02-自验收提示词.md) | 可直接粘给 DSH 会话的一段话，让 agent 跑完能自验的部分 |
| [`04-DSH对接执行文档.md`](./04-DSH对接执行文档.md) | **给 DSH 会话直接执行**：安装前后检查 → 人安装重启 → A 类自检 → 引导人做 B–E 类 → 回填模板与禁止事项 |
| [`check-host.mjs`](./check-host.mjs) | 主机侧检查脚本（8334 探活 / python 进程分类 / 审计日志尾部），agent 用 bash 跑：`node docs/验收/handoff/check-host.mjs` |

## 结论速览（接手前先知道这些）

- **已离线验完**：桥 `connected`、`toolCount 12`、12 个 `mcp__kharon__*`、`--no-autostart`
  生效（8334 未被 MCP server 拉起、退出无孤儿 python）、写级 12/12 命中、抹掉标记全部退化成
  `L2/unmarked`、按 args 细化与 server 逐条一致；插件侧 **128 项单测全绿**。
- **M2 代码**：会话根优先于配置根（同一 IDE 根命中同一实例/端口）；右栏 pane 已按
  「两段式注册 + keyed 槽位 + `keepMounted`」装配，tab 体是**原生侧栏六页**
  （工程 / 运行 / 串口 / 调试 / Modbus / 设备树），`scripts/build-client.mjs`
  **只编译本包 `src/client/**`**（不再内嵌/打包 `kharon-ide/cockpit/web`）；
  `--kharon-*` 令牌映射跟随 DSH 主题。
- **M3 代码**：`pkg/*` 6 条写端点进白名单并注入 actor；设置页 `settings.section`
  （环境总览 / 芯片矩阵 / 主树唯一入口 / 工具能力页）；芯片环境 fail 时 DSH 侧冗余保险
  直接拒 L2/L3 的 `kharon_run`（`src/env.mjs`，fail-open 边界见文件头）。
- **M4 代码**：`/kharon/api/toolface`（本地 exact 路由，agent 无入口）支持
  `bridge-on / bridge-off / restart / probe / restrict / reset`；动作单飞、审计落盘；
  关桥自动回落 2 个原生工具。
- **桌面真会话还欠**：M1 agent 真调工具 + 审批卡；M2 右栏同屏/切 tab/双根；M3 设置页四处
  数据与真机一致；M4 热插拔后 agent 侧「看不见」而不是「调用时报错」。
- **别用烧录去试审批卡**：B 类用 `mcp__kharon__kharon_serial({"action":"write"})`
  （故意不给 `params.data`）——审批卡照样弹，但 server 在发 HTTP 之前就因缺参报错，**不碰硬件**。
- **权限模式**：会话必须是默认（workspace-write）。`DSH_PERMISSION_MODE=danger-full-access`
  时平台 approval policy 变 `never`，**不会弹卡**。
- **已知局限**：
  - 内核探活只看 `GET /api/capabilities` 是否 200，别的服务占了 8334 会被误认成内核
    （缓解：改插件 config 的 `port`；M2 多实例按根哈希分流，默认根仍 8334）。
  - 服务端 `kharon_status` 仍没有 `env` 字段；环境 fail 的拦截在 DSH 侧
    （`src/env.mjs`），且**判定不出来就放行**（fail-open，见文件头）。
  - 设置页的树没有节点选中回调：矩阵行点击只高亮自己，「点芯片 → 矩阵高亮」未做。
  - 设置页会自己拉一次 `/api/workspace/tree`（矩阵用），`WorkspaceTree` 再拉一次；
    内核有 300s 缓存，但没有做宿主侧 5s 单飞（原计划的优化项）。
- **M4 未做**：上架材料（图标 / 截图 / capabilities 声明 / catalog）；热插拔代码已全。
- **不要 git commit**（等指令）。
