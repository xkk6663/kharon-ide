<div align="center">

# Kharon

**一个插件，让 agent 接管任意芯片的嵌入式开发。**

agent 时代的 Zephyr 开发插件 · 自然语言开发嵌入式硬件 · 一句话完成任意芯片的环境与工程配置

![npm](https://img.shields.io/npm/v/dsh-kharon-cockpit?style=flat-square&label=dsh-kharon-cockpit)
![CI](https://img.shields.io/github/actions/workflow/status/xkk6663/kharon-ide/kharon-ci.yml?branch=main&style=flat-square&label=CI)
![Zephyr](https://img.shields.io/badge/Zephyr-4.5.99-6A5ACD?style=flat-square)
![chips](https://img.shields.io/badge/chips-6%20in%20box%20%2B%20onboard%20any-E7352C?style=flat-square)
![Windows 11 + pwsh 7](https://img.shields.io/badge/Windows%2011-pwsh%207-0078D4?style=flat-square)

</div>

![Kharon 驾驶舱：六步闭环跑完，run r-9ff44ad2 · ok · 21.87s](assets/shots/01-run.png)

<p align="center"><sub>DSH 右栏，真实板子（STM32F411CE + DAP-Link）跑完「体检 → 编译 → 用量报告 → 烧录 → 调试校验 → 串口闭环」六步，<code>verdict · ok · 21.87s</code>。</sub></p>

---

## 是什么

**把 Zephyr 那一圈杂活收进一个内核，再装进两块壳：右栏给人看，命令行给 agent 用。**

| | 是什么 |
|---|---|
| 内核 | 发现工程 → 编译 → 烧录 → 串口 → 调试 → 判闭环，每一步都留证据 |
| 壳 ① | **DSH 右栏面板**：点一下跑完整闭环，串口 / 设备树 / Kconfig / 内存同屏 |
| 壳 ② | **全命令行**：每一步都能被脚本与 agent 复现；12 个 MCP 工具桥给 agent |
| 不同之处 | 面板和 CLI 读**同一份 run**——"agent 说烧好了"和你屏幕上的那一轮是同一件事 |

芯片不是写死的：一颗芯片 = 一份可安装的**适配包**，工具链 = 一份声明式 **provider**。所以接新芯片是装包，不是改 IDE。

---

## 有什么功能

### 主工作树：工作区里到底有什么，一眼看完

<p align="center"><img src="assets/shots/09-workspace.png" width="820" alt="工作区只读树：厂商→系列→型号、west 依赖、工具链、适配包的等宽分支图"></p>

<p align="center"><sub>厂商 → 系列 → 型号 → 项目 / west 依赖 / 工具链 / 适配包的等宽分支图，可收起展开、可缩放。只读——它只是把事实摆出来，不改你的工作区。</sub></p>

### 一块板、六个步骤，判据自己说话

<table>
<tr>
<td width="50%"><img src="assets/shots/02-project.png" alt="工程页：芯片、架构、构建状态与每步可用性"></td>
<td width="50%"><img src="assets/shots/03-serial.png" alt="串口页：live COM10 @ 115200，真实心跳"></td>
</tr>
<tr>
<td><b>工程页</b>：芯片 / 架构 / 构建状态 / 每步可用性与原因（为什么这一步现在点不了，写在这儿）</td>
<td><b>串口页</b>：<code>live COM10 @ 115200</code> 是真实活动会话，逐行心跳可回看</td>
</tr>
<tr>
<td><img src="assets/shots/07-devicetree.png" alt="设备树页：92 节点，带 dtsi 来源行"></td>
<td><img src="assets/shots/08-kconfig.png" alt="Kconfig 页：675/1119 已启用，可只看启用项"></td>
</tr>
<tr>
<td><b>设备树</b>：92 节点，读的是本次构建的 <code>zephyr.dts</code>，带 dtsi 来源行</td>
<td><b>Kconfig</b>：675 / 1119 已启用，可只看启用项——看到的是真编进去的那一份</td>
</tr>
</table>

### 接一颗新芯片：输入型号，剩下交给它

<p align="center"><img src="assets/shots/11-chip-onboard.png" width="820" alt="接入页：输入 esp32s3 解析出候选板，命中 devkitc 并标记已适配，底部一键接入"></p>

<p align="center"><sub>输入 <code>esp32s3</code> → 从 Zephyr 板定义解析出 42 个候选板 → 已适配的直接复用、没适配的现场生成适配包 → 跑一次构建验证。</sub></p>

### 串口 / 调试 / 内存：深水区也不用另开工具

<table>
<tr>
<td width="50%"><img src="assets/shots/04-debug.png" alt="调试页：断点、单步、变量、寄存器、内存"></td>
<td width="50%"><img src="assets/shots/06-memory.png" alt="内存 / 分区占用"></td>
</tr>
<tr>
<td><b>源码级调试</b>：断点、单步、变量、寄存器、内存、反汇编；Zephyr 页还有线程表与栈水位</td>
<td><b>RAM / FLASH 用量与分区占用</b>：读本次构建的 footprint 报告，没有就先提示你编译，不猜数字</td>
</tr>
</table>

---

## 给 agent 的 12 把扳手（MCP）

一个 stdio MCP server，**12 个工具、20 个调试动作、17 个串口动作**。规则一句话：
**读的随便调；碰硬件、写工作区一律先弹卡。**

| 工具 | 干什么 | 闸 |
|---|---|---|
| `kharon_status` | 在线状态、工作区、串口、活跃 run 的概览 | L0 |
| `kharon_projects` | 工程清单：芯片、target、**哪些步骤能跑 / 被谁阻断**；可按名 / 芯片 / 路径过滤 | L0 |
| `kharon_plan` | **先看再跑**：每步真实命令、副作用、blockers、`executable` | L0 |
| `kharon_run` | 起一轮闭环；`steps` 里含 `flash` / `debug_verify` / `monitor` 时按 L2 对待 | L1 → L2 |
| `kharon_run_status` | 查活跃 run，按 `after` 增量读事件流（不重复刷全量） | L0 |
| `kharon_cancel` | 取消 run：kill 进程树并落事件 | L1 |
| `kharon_log` | 按通道取日志尾（`all/build/flash/debug/serial/tools`），返回 `last_seq` 供下次增量 | L0 |
| `kharon_serial` | 串口门面：读 10 个动作（console / bytes / decoded / frames / stats / issues …），写 7 个（write / monitor / capture / loop / widget_*） | 读 L0 · 写 L2 |
| `kharon_debug` | 调试门面：读 13 个（栈 / 变量 / 寄存器 / 内存 / 反汇编 / 外设 / RTOS / Zephyr），写 7 个（open / control / breakpoint / evaluate / write …） | 读 L0 · 写 L2 |
| `kharon_board` | 板级事实源：工作区树（可裁 `depth` / 节点 id）、`shared:modules`、架构拓扑 | L0 |
| `kharon_matrix` | 多板对照矩阵：把同一组产品聚合成一张表（只读留档 + 构建产物） | L0 |
| `kharon_ensure` | 芯片接入：查 board → 生成 chip 描述 → 登记产品 → 预检 west / SDK / OpenOCD；`apply=true` 才写盘 | L3 |

一次真实对话长这样：

```text
你：把 hello_f411 编好烧进去，再确认串口有心跳
agent → kharon_projects(query="hello_f411")
      → kharon_plan(steps=["build","flash","debug_verify","monitor"])   # 只读，先把命令摊开
      → kharon_run(...)                                                # 弹确认卡，你点同意
      → kharon_run_status → kharon_serial(action="console")            # 增量读，不刷屏
```

**为什么敢让它动板子**：① 写级闸分四档——L0 只读直通、L1 进程级（编译 / 取消，不打扰你）、
**L2 动硬件（烧录 / 串口写 / 调试写）一定弹卡**、L3 写工作区或装工具再弹一次；
② agent 调的每一步和面板点的是**同一份 run**，没有第二套实现可以撒谎；
③ 结论以 `verdict` 落盘，串口没命中判据就 `inconclusive`，**不算通过**。

---

## 怎么用

### 1. 装插件

```powershell
dsh plugin --profile web add dsh-kharon-cockpit@^1.0.1
```

重启 DSH，右栏 `开始 → 更多 → Kharon 驾驶舱`。包里带内核 + 默认工作区骨架，装完不用再拉别的东西。

### 2. 点两下，环境就齐了

| 步 | 设置页卡片 | 它做什么 |
|---|---|---|
| ① | **环境准备** | 四行自检 → 一键补齐 venv / west 工作区 / SDK / 工具链 |
| ② | **示例工作区** | 把默认骨架写进工作区：6 颗芯片各一个最小工程 + 板级 + 公共层 |

> SDK 是 `.7z`，最后一步要你跑官方 `setup.cmd`；面板会把它标成「需人工」，不会假装装完。

### 3. 选工程，跑闭环

右栏选中 `hello_f411`（或你自己的工程）→ 勾六步 → 运行。没有板子时，`doctor,build,report` 三步照样跑。

命令行等价（agent 走的是同一批工具）：

```powershell
kharon.cmd examples --init                      # 工作区骨架落盘（只写不存在的文件）
kharon.cmd list                                 # 工程 + 芯片
kharon.cmd run -p hello_f411 --steps doctor,build,report --dry-run   # 先看命令
kharon.cmd run -p hello_f411 --steps doctor,build,report,flash,debug_verify,monitor
```

---

## 边界（如实写）

- 验收基线 **Windows 11 + PowerShell 7**；Linux / macOS 未作为主路径验证。
- 实机记录停留在一块 **STM32F411CE + DAP-Link**：六步全绿，串口收到真实心跳；其余 5 颗芯片的骨架工程**构建通过**，但实机未逐块验收。
- 判读以 **`verdict`** 为准：串口没命中 `close_on` 会落 `inconclusive`，**不计通过**。

## 开发者入口

[开发指南（内核 / CLI / 驾驶舱）](DEV-GUIDE.md) · [插件说明与排障](packages/dsh-kharon-cockpit/README.md) · [默认工作区骨架与开发规范](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md) · [仓库边界与约束](ARCHITECTURE.md)

**许可**：MIT
