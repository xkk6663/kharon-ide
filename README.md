<div align="center">

# Kharon

**一个插件，让 agent 接管任意芯片的嵌入式开发。**
agent 时代的 Zephyr 开发插件 · 一句话完成任意芯片的环境与工程配置

![npm](https://img.shields.io/npm/v/dsh-kharon-cockpit?style=flat-square&label=dsh-kharon-cockpit)
![CI](https://img.shields.io/github/actions/workflow/status/xkk6663/kharon-ide/kharon-ci.yml?branch=main&style=flat-square&label=CI)
![Zephyr](https://img.shields.io/badge/Zephyr-4.5.99-6A5ACD?style=flat-square)
![Windows 11 + pwsh 7](https://img.shields.io/badge/Windows%2011-pwsh%207-0078D4?style=flat-square)

</div>

![主工作区树：厂商 → 系列 → 型号，右侧是共享工作区与工具链事实](assets/shots/tree.png)

<p align="center"><sub><b>主工作区树</b>（浏览器实机截图）：厂商 → 系列 → 型号 → 项目；右侧是 Zephyr 内核、west 依赖（31 就位 / 40 缺）、14 项工具链与适配包的真实状态。只读，不改你的工作区。</sub></p>

## 是什么

内核把 Zephyr 那圈杂活收进一处，外面套两块壳：**浏览器驾驶舱给人看，命令行给 agent 用**。两边读的是**同一份 run**。

- 发现工程 → 编译 → 烧录 → 串口 → 调试 → 判闭环，每步留证据，结论落 `verdict`。
- 芯片是**可安装的适配包**，工具链是**声明式 provider**：接新芯片是装包，不是改 IDE。
- Zephyr 版本**可选**：作者实测基线 + 官方 tag；默认全量，也可按芯片只拉必需模块。
  选择落进 `platform.lock.json`，驾驶舱、DSH 插件、CLI 读的是同一份锁。
- 13 个 MCP 工具桥给 agent（含工作区的发现 / 切换 / 导入）；读的随便调，碰硬件、写工作区一律先弹卡。

## 有什么功能

![工程轨道 + 一轮 run + 用量报告树图](assets/shots/run.png)

<p align="center"><sub><b>工程轨道与一轮 run</b>：左边是工作区里的工程（芯片 + 适配状态），中间是这轮 run 的步骤可用性与耗时，右边是按符号展开的 RAM/ROM 占用分区。</sub></p>

| | |
|---|---|
| ![设备树](assets/shots/devicetree.png) | ![Kconfig](assets/shots/kconfig.png) |
| **设备树**：读本次构建的 `zephyr.dts`，带 dtsi 来源行 | **Kconfig**：只看真编进去的那一份，可筛选 |
| ![调试](assets/shots/debug.png) | ![串口](assets/shots/serial.png) |
| **源码级调试**：断点 / 单步 / 栈 / 变量 / 寄存器 / 内存 | **串口**：`监视中 COM10@115200`，`[alive] test tick=N` 心跳逐行滚动 |

## 给 agent 的 13 把扳手（MCP）

| 工具 | 干什么 | 闸 |
|---|---|---|
| `kharon_status` | 在线 / 工作区 / 串口 / 活跃 run | L0 |
| `kharon_projects` | 工程清单，含哪步能跑、被谁阻断 | L0 |
| `kharon_plan` | **先看再跑**：每步命令、副作用、blockers | L0 |
| `kharon_run` | 起闭环；带 flash / debug / monitor 按 L2 算 | L1→L2 |
| `kharon_run_status` | 按 `after` 增量读事件流 | L0 |
| `kharon_cancel` | kill 进程树并落事件 | L1 |
| `kharon_log` | 按通道取日志尾，`last_seq` 给下次增量 | L0 |
| `kharon_serial` | 串口门面：10 读 + 7 写 | 读 L0 · 写 L2 |
| `kharon_debug` | 调试门面：13 读 + 7 写 | 读 L0 · 写 L2 |
| `kharon_board` | 工作区树 / modules / 架构拓扑 | L0 |
| `kharon_matrix` | 多板对照矩阵 | L0 |
| `kharon_ensure` | 芯片接入：型号 → 候选板 → 适配包 | L3 |
| `kharon_workspace` | 工作区：发现 / 列表 / 检查 / 登记 / 切换 / 导入 / 打包 / 新端口启动 | 读 L0 · 写 L2 |

写级只有四档：L0 只读直通、L1 进程级（编译 / 取消，不打扰）、**L2 动硬件一定弹卡**、L3 写工作区或装工具再弹一次。

## 怎么用

```powershell
dsh plugin --profile web add dsh-kharon-cockpit@^1.2.0   # 1. 装插件（随包带内核 + 默认骨架）
kharon.cmd examples --init                                # 2. 骨架落盘：5 颗芯片各一个最小工程
kharon.cmd platform versions --json                       # 3. 看官方 tag（缓存优先，--refresh 才联网）
kharon.cmd platform use v4.5.0 --full                     # 4. 切版本：写清单 / lock + checkout
kharon.cmd bootstrap                                      # 5. 按 lock 通道拉模块
kharon.cmd run -p hello_f411 --steps doctor,build,report  # 6. 跑；有板子再加 flash,debug_verify,monitor
```

浏览器打开 `http://127.0.0.1:8333` 是同一套界面的 Web 版；右栏面板是 DSH 里的同一套壳。

## 边界（如实写）

- 验收基线 **Windows 11 + PowerShell 7**；Linux / macOS 未作为主路径验证。
- 六步走完的实机记录是 **STM32F411CE + DAP-Link**；其余 4 颗芯片骨架工程构建通过，未逐块实机验收。
- 串口没命中 `close_on` 会落 `inconclusive`，**不计通过**。

## 深入

[教程（Zephyr 101 / IDE 101 / CAN 专题）](docs/tutorials/README.md) · [开发指南（内核 / CLI / 驾驶舱）](DEV-GUIDE.md) · [插件说明与排障](packages/dsh-kharon-cockpit/README.md) · [默认工作区骨架与开发规范](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md) · [仓库边界](ARCHITECTURE.md)

**许可**：MIT
