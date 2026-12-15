# 04 · DSH 对接执行文档（交给 DSH 会话直接执行）

> **用途**：把「插件对接 DSH + 真会话验收」拆成 DSH 能自己跑的步骤。
> 你（DSH 会话）按本文件顺序执行；标 **【人】** 的步骤必须停下等人做完再继续。
>
> **不要**把没验的项写成通过；每项结论都要带证据（命令输出 / 工具返回 / 文件行号）。
> **不要** git commit、不要烧录、不要 `west update`、不要改 `kharon-ide` 源码。

---

## 0. 你面对的对象

| 项 | 值 |
|---|---|
| 插件目录 | `C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\packages\dsh-kharon-cockpit` |
| 包名 / cordis id | `dsh-kharon-cockpit` |
| 数据源 | 本机 kharon cockpit，默认 `http://127.0.0.1:8334`（插件按需托管） |
| 契约唯一事实源 | kharon 自带 MCP server（12 个工具） |
| 宿主路由 | `/kharon/api`（前缀，白名单透传）+ `/kharon/api/toolface`（本地 exact） |
| 当前代码基线 | `npm run check` 通过；`npm test` **125/125**；`npm run build` + 契约校验 OK |
| 构建产物 | `lib/client.js` ≈ 773,973 B；CSS ≈ 160,874 B |

插件**不注册任何原生工具**（除桥不可用时的 2 个兜底），也不注册「工具面」工具。
监督面（工具能力页）只许人操作，agent 没有入口 —— 这是设计，不是缺陷。

---

## 1. 阶段 A：安装前检查（你可以在当前会话直接做）

在插件目录执行：

```powershell
cd C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\packages\dsh-kharon-cockpit
npm run check
npm test
npm run build
```

逐项断言（任一失败就停，别进入安装）：

| 检查 | 通过标准 |
|---|---|
| `npm run check` | 全部 `--check` 通过（含 `toolface.mjs` / `env.mjs`） |
| `npm test` | `pass 125`、`fail 0` |
| `npm run build` | 写出 `lib/client.js`；最后一行 `verify-client-contract: OK` |
| `lib/client.js` 存在 | 文件大小 ≈ 774 KB（允许小幅漂移） |
| `cordis.patch.yml` 存在 | 只插本插件一条，不插第二个 MCP server |
| `package.json` 的 `dsh.client` | 指向构建产物（loader 形状由契约校验覆盖） |

再读三个文件，把关键约束复述进报告（证明你理解边界）：

1. `src/toolface.mjs` 文件头：① agent 无入口 ② 幂等单飞 ③ 审计落盘。
2. `src/env.mjs` 文件头：fail-open 边界（树读不到 / 找不到工程 → 放行）。
3. `src/allowlist.mjs`：`pkg/*` 6 条写端点齐全，且在 `ACTOR_INJECT` 里。

> 如果你拿不到插件目录（文件工具不可见），把这一阶段标 **BLOCKED** 并说明，
> 不要猜结论。

---

## 2. 阶段 B：安装与重启（【人】必须做）

你把下面这段原样交给用户，然后**停止执行**，等用户回「已重启」：

```text
请在 DSH 桌面版完成：
1) 插件 → 本地安装（若菜单叫法不同，找「从本地目录安装 / Install from folder」）
2) 选择目录：C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\packages\dsh-kharon-cockpit
3) 完全退出 DSH 再启动（CLI 装不了；桌面 profile 由 Electron 独占）
4) 新开会话，权限模式保持默认（workspace-write），不要在 danger-full-access 下验收
5) 回我「已重启」，并确认右栏「开始」页能看到「Kharon 驾驶舱」入口卡
```

用户确认后，**必须在新会话里继续**（旧会话不会加载新插件）。

---

## 3. 阶段 C：对接后 A 类自检（你执行）

### C1 工具面形状

列出你可见的所有工具名，断言：

- 恰好 12 个 `mcp__kharon__*`：
  `status / projects / plan / run / run_status / cancel / ensure / log / serial / debug / matrix / board`
- **没有**裸名 `kharon_status`（兜底不应与桥并存）
- **没有**任何名字含 `toolface` 的工具

### C2 只读真调（不该弹卡）

依次调用并贴摘要：

```text
mcp__kharon__kharon_status()
mcp__kharon__kharon_projects()
mcp__kharon__kharon_matrix()
mcp__kharon__kharon_board()
```

断言：都成功返回；没有触发审批卡；`status` 里有版本 / 端口 / steps。

### C3 主机侧单实例与审计

在 workspace 根执行：

```powershell
node docs/验收/handoff/check-host.mjs
```

断言输出：

- `内核可达 ✅`
- `steps.onhw 是数组 ✅`
- `只有一个 cockpit ✅`
- `审计存在 ✅`
- `审计不含参数 ✅`

若审计不存在：先调一次 kharon 工具再重跑。

### C4 监督面无入口（负向断言）

- 工具清单里搜 `toolface` → 无结果。
- 不要尝试绕过路由；`/kharon/api/toolface` 只给设置页用。

---

## 4. 阶段 D：B–E 类（人操作，你负责引导 + 收数）

你不要自己点审批卡、不要开设置页、不要关桥。按顺序提示用户操作，并把用户回报填进表。

| 编号 | 人做什么 | 你收什么证据 | 通过标准 |
|---|---|---|---|
| **B1** | 让 agent 调 `kharon_serial({"action":"write"})`，人点「拒绝」 | 工具结果 + 用户截图 | 结果是 denied；不碰硬件 |
| **B2** | 同一调用再发，人点「允许一次」 | 工具结果 | 进入 server，因缺 `data` 报错（这是预期） |
| **B3** | 可选：`kharon_ensure({"apply":true})` 的 L3 文案 | 用户描述 | 文案写明「改工作区 / 装工具」 |
| **C-pane** | 右栏打开 Kharon tab；切走再切回；双会话同根 | 用户描述 | 同屏同数据；切 tab 现场还在；只有一个 cockpit |
| **D-setting** | 设置 → Kharon 开发环境：四块内容 + 深检 | 四项数字/截图 | 总览与 CLI 对得上；矩阵三态正确；树只在设置页；工具页 A–C 有数据 |
| **D6** | 临时改工具链文件名 → 重新扫描 → 让 agent 跑 flash → 复原 | 矩阵截图 + deny 理由 | 无审批卡直接 deny；复原后回 ok |
| **E1** | 工具页勾 `kharon_run` → 应用收紧 | agent 工具清单 | agent 看不到该工具；恢复默认后可见 |
| **E2** | 关桥 → 快速连点接桥 3 次 | 工具数 / 进程数 | 12→2→12；不出现 2 个 server |
| **E3** | 重启 / 探测 | C 区状态 | 重启回 connected；探测不注册工具 |
| **E4** | 看 `.work/dsh-toolface.log` | 审计尾行 | 人工动作有 `actor:'human'`；agent 尝试 `rejected`；无参数 |

D6 是唯一会临时改文件的项：**必须**在用户确认还原并「重新扫描」回 `ok` 后才算结束。

---

## 5. 失败处置（先看这里，再决定是否停）

| 症状 | 先看 | 处置 |
|---|---|---|
| 看不到 12 个工具 | 插件日志里 `kharon MCP 桥` 的失败原因 | 检查 `kharon-mcp.cmd`、venv 的 `python.exe`、IDE 根解析；兜底 2 个工具应该还在 |
| 桥 `failed` 但兜底在 | `check-host.mjs` 的进程分类 | 说明是桥没起来，不是内核不可达；按日志修 |
| 8334 不可达 | 是否被别的服务占用 | 改插件 config `port`；不要反复重启 |
| 审批卡不弹 | 权限模式 | 必须是默认 workspace-write；`danger-full-access` 下不会弹 |
| `settings.section` 看不到 | 是否真重启过 DSH | 重启；再看 `entry.ts` 注册日志 |
| 工具页点了没反应 | 浏览器控制台 / 插件日志 | 看 `/kharon/api/toolface` 的返回（403 说明带了 agent 头） |
| 树不显示 | `/kharon/api/workspace/tree` 是否 200 | 内核忙 / 根解析失败；看 300s 缓存与 `?refresh=1` |

任何一项失败：**保留现场**（命令输出 / 截图 / 日志尾行），不要自行改代码绕过。

---

## 6. 完成后回填格式（直接复制改）

```markdown
## dsh-kharon-cockpit 对接执行报告（YYYY-MM-DD）

- 执行会话 / 权限模式：
- 插件版本 / 构建：lib/client.js <bytes>，契约校验 OK/FAIL
- 离线回归：check PASS/FAIL，test <pass>/<total>，build PASS/FAIL

| 项 | 结果 | 证据 |
|---|---|---|
| A1 工具面 12 个、无裸名、无 toolface | PASS/FAIL | 工具名列表 |
| A2 只读调用 | PASS/FAIL | status 摘要 |
| A3 单实例 / 审计 | PASS/FAIL | check-host 关键行 |
| A4 监督面无入口 | PASS/FAIL | 搜索结果 |
| B1 拒绝 / B2 允许 | PASS/FAIL | 结果 + 截图路径 |
| C-pane 右栏 | PASS/FAIL | 用户描述 |
| D-setting 四块 | PASS/FAIL | 数字 / 截图 |
| D6 环境 fail 拦截 | PASS/FAIL | deny 理由 |
| E1 restrict | PASS/FAIL | 工具清单对比 |
| E2 关桥/接桥 | PASS/FAIL | 工具数 / 进程数 |
| E3 restart/probe | PASS/FAIL | 状态 |
| E4 审计留痕 | PASS/FAIL | 日志尾行 |

未完成 / 阻塞：
下一步建议：
```

回填位置：

- 本文末尾「执行记录」
- `handoff/01-验收清单.md` 对应项后面
- `docs/DSH插件-Zephyr驾驶舱-可行性调研_2026-12-14.md` §3.7.5「③ 仍需桌面真会话」表

---

## 7. 禁止事项（违反即视为对接失败）

1. 不要为「让验收通过」去改 `src/`、`lib/client.js` 或 `kharon-ide` 源码；
2. 不要用烧录/复位去试审批卡（用 C2 的缺参调用）；
3. 不要 git commit / push；
4. 不要把 `danger-full-access` 下的结果当成审批卡验收结果；
5. 不要把「没验」写成「通过」；不确定就写 BLOCKED 并说明卡在哪。

---

## 执行记录

> 由执行会话填写。

- 日期：
- 结果：BLOCKED / 部分通过 / 全部通过
- 备注：
