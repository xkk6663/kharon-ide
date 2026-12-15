# Kharon MCP（agent 接入）

> 目标：让 agent 用**稳定、意图级**的工具操作 Kharon，而不是背 29 个 CLI 叶子命令、
> 再解析它们的纯文本 stderr。

## 设计

```text
Agent / MCP client
        │  stdio JSON-RPC（一行一条）
        ▼
kharon mcp（薄客户端）
        │  HTTP /api/*
        ▼
cockpit daemon :8334
        │
        ├─ 同一份 Config / provider / 芯片包
        ├─ 同一个 RunManager（事件流、取消、串口让位）
        └─ 同一个串口/探针所有权
```

三条硬约束：

1. **不复制执行链**：MCP 不 exec `kharon`，只调 cockpit HTTP API；`plan` 与 GUI
   看到的是同一份 `run.preview()`。
2. **不复制 daemon**：默认复用 `127.0.0.1:8334`；不可达时才 `kharon cockpit`
   拉起一个，避免两个进程抢串口 / 探针。
3. **不做 1:1 叶子映射**：只暴露 13 个意图级工具；新增能力优先扩参数，不再加
   `kharon_build_xxx` 这类平铺工具。

## 13 个工具

| 工具 | 语义 | 关键返回 |
|---|---|---|
| `kharon_status` | 活着吗、工作区/串口/活跃 run 概览 | `cockpit`、`projects`、`serial`、`active_runs` |
| `kharon_projects` | 列/搜工程 | `targets`、`ready_steps`、`blocked_steps` |
| `kharon_plan` | **只读**预览命令与阻断 | `executable`、`blockers`、`plan[].commands/effects` |
| `kharon_run` | 起闭环 | `run`、`active`（202） |
| `kharon_run_status` | 查活跃 run / 按 seq 读事件 | `events`、`last_seq`、`active` |
| `kharon_cancel` | 取消 run | `ok`、状态 |
| `kharon_ensure` | board 事实 → 芯片/产品/环境；默认只读 | `chip.status`、`product.status`、`environment`、`pending`、`blockers`、`executable` |
| `kharon_log` | 按通道取 run 日志尾 | `lines`、`channel` |
| `kharon_serial` | 串口监视 / 写 / 解码 | 行、帧、统计 |
| `kharon_debug` | 调试会话与断点（读动作只读） | 会话、寄存器、栈、断点 |
| `kharon_matrix` | 多板矩阵 | `groups` |
| `kharon_board` | 工作区树 / 模块 / 架构拓扑 | `tree`、`modules`、`arch` |
| `kharon_workspace` | **整个工作区**：发现 / 登记 / 切换 / 起独立实例 / 导入 | `candidates`、`workspaces`、`url`、`restartRequired` |

推荐的 agent 调用顺序：

```text
kharon_status
  → kharon_projects(query=...)
  → 新芯片：kharon_ensure(board=..., app=...?)  # 只读预检
  → kharon_ensure(..., apply=true)              # 写 overlay 芯片/产品
  → kharon_plan(project, target?, steps?)
  → if executable == false：把 blockers 反馈给用户，不执行
  → kharon_run(...)
  → kharon_run_status(run, after=last_seq)
  → 需要时 kharon_cancel(run)

# 换一个陌生工作区时先走这条路
kharon_workspace(action=discover, roots=[...])   # 有界扫描 .west/config，只读
  → kharon_workspace(action=inspect, path=...)
  → kharon_workspace(action=register, path=..., use=true)
  → kharon_workspace(action=launch, target=...)  # 起独立实例，返回可直接打开的 url
  → 提示 restartRequired：换实例 / 重启后 daemon 才用新根（CLI 下一条命令即生效）
```

## `kharon_workspace` 的边界

- `discover` 只认 `.west/config`，深度 ≤ 6、访问 ≤ 20000 目录、结果 ≤ 50，不进
  `build/ zephyr/ modules/ node_modules/`，不跟随符号链接 —— 它是给 agent 的发现，
  不是全盘搜索。默认搜索根读 `WORKSPACE_SEARCH_ROOTS`，再回落 IDE 根父目录 +
  `~/kharon-workspaces`；`rootsSource` 会说明这次用的是哪一档。
- `register/switch/import` 写的是 `.kharon/`（登记簿 + 指针）；`import` 会落盘骨架
  或解包，属 L3，`KHARON_MCP_REQUIRE_CONFIRM=1` 时必须带 `confirm=true`。
- **切换 ≠ 当前 daemon 换根**：返回值里的 `restartRequired` 与 `hint` 就是提示；
  agent 要么按提示重启/换实例，要么继续用 CLI（下一条命令即生效）。
- `launch` 会**起一台新进程**（端口自动挑 8340–8399，同一工作区复用已有实例），
  返回 `url` 可直接交给用户打开；它不改变当前 daemon 的根。

## `kharon_ensure` 的边界

- **board 是事实源**：`board.yml` / `<board>.yaml` / `board.cmake` 决定 target、SoC、
  runner；不从物理探针反推。
- **默认只读**：`apply=false` 只返回将写的文件与环境缺口；`apply=true` 才写
  `packs/installed/zephyr/local`（overlay 包）、OpenOCD cfg 与产品 yaml。
- **工具安装是独立开关**：`install_tools=true` 且 `apply=true` 才执行
  `west update <缺的必需模块>` / `west sdk install`；不会静默安装。
- **批量变更需显式确认**：`all_boards=true` 只扫描三分类；`all_boards + apply`
  必须再加 `force=true`。
- 自动生成的芯片放 **overlay 包**，不改官方 `zephyr/framework` 的内容哈希；
  同 id 的已有描述优先复用，不重复生成。

## 启动

```powershell
# 作为 MCP server 被客户端拉起（stdio）
.\kharon.cmd mcp

# 连已有 cockpit，不自动拉起
.\kharon.cmd mcp --no-autostart

# 指定端口 / 根目录
.\kharon.cmd mcp --url http://127.0.0.1:8334 --root C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide
```

也可直接：

```powershell
$env:PYTHONPATH="$PWD\services;$env:PYTHONPATH"
python -m kharon_mcp.server
```

MCP 客户端配置示例（以 stdio 为例）：

```json
{
  "mcpServers": {
    "kharon": {
      "command": "C:\\Users\\xiao1\\Desktop\\ELAB\\kharon\\kharon-ide\\kharon-mcp.cmd",
      "args": []
    }
  }
}
```

## 错误契约

工具失败统一返回 MCP `isError: true`，正文是：

```json
{
  "error": {
    "message": "cockpit 不可达 / 项目不存在 / openocd cfg 不存在",
    "status": 400,
    "body": {}
  }
}
```

`kharon_plan` 的“不可执行”**不是**工具错误：它返回 `isError:false`，但
`executable:false` + `blockers:[...]`，让 agent 能把原因转述给人，而不是把
“计划生成成功”误当成“可以动手”。

## 传输与依赖

- stdio，一行一条 JSON-RPC 2.0；stdout 只输出协议消息，诊断写 stderr。
- 仅用 Python 标准库（`urllib` + `subprocess`），不引入第三方 MCP SDK。
- 自动拉起时日志写到 `.work/mcp-cockpit.log`。

## 已知边界

- 目前是**薄原型**：没有 resources/prompts/completions，只做 tools。
- `kharon_run` 的 `steps` 由 cockpit 校验；非法步骤会以 HTTP 错误回到
  `isError:true`。
- 串口 `auto` 多候选时，`flash`/`monitor` 会按内核判据返回 blocker；MCP 不会
  替用户猜口。
- 实机烧录/调试仍取决于探针与目标板；`plan` 只能证明“命令构造与前置条件”，
  不能证明“硬件一定成功”。

## 回归

```powershell
python tests/test_kharon_mcp.py
python tests/test_kharon_probe.py
python tests/test_provider_incremental.py
```

手工烟测：

```powershell
# 1) initialize + tools/list + status
'{"jsonrpc":"2.0","id":1,"method":"tools/list"}' |
  .\kharon.cmd mcp --no-autostart

# 2) plan 一个被串口阻断的 flash
'{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"kharon_plan","arguments":{"project":"korvo_apps","target":"s31","steps":"flash"}}}' |
  .\kharon.cmd mcp --no-autostart
```
