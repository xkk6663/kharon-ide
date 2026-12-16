# 文档索引 · kharon-ide

> 教程从 [`tutorials/`](tutorials/README.md) 进：两条主线（Zephyr / IDE）+ 一条实车专题（CAN）。
> 现行边界与 ADR 看 [`current/`](current/README.md)。

## tutorials/ —— 教程（统一入口）

| 文档 | 内容 |
|---|---|
| [教程总目录](tutorials/README.md) | 三个入口、三条阅读路径、维护约定 |
| [Zephyr 上手 101](tutorials/zephyr-101.md) | 从 0 到心跳：环境 → 编译 → 烧录 → 驱动 → 系统 → 跨芯片 → 无线 |
| [IDE 上手 101](tutorials/ide-101.md) | 装插件 → 首启三步 → 选工程 → 六步闭环 → 面板巡览 → chip onboard |
| [工作区皆插件](tutorials/workspace-plugin.md) | IDE 发现任意 Zephyr 工作区的三根判据、三条接入路、一句话建芯片工程 |
| [Zephyr 主线 `zephyr/`](tutorials/zephyr/README.md) | 00–28 章 + 附录 A，配 `课程同款/` `参考/` `archive/` |
| [CT117E · CAN 专题 `can/`](tutorials/can/README.md) | 24 章上车实战 + 实板验收 / 引脚总表 / 方案 |
| [00 项目全览与快速开始](tutorials/00-项目全览与架构解读.md) | clone → bootstrap → 编译 F411，四层事实源与目录地图 |
| [07 串口面板使用](tutorials/07-串口面板使用.md) | 串口视图、编码/解码、帧协议 |
| [09 协议上手_Modbus](tutorials/09-协议上手_Modbus.md) | Modbus 主站/从站入门 |
| [10 Zephyr 模式上手](tutorials/10-Zephyr模式上手.md) | Kharon provider、工程登记、闭环步骤；§2.5 驾驶舱版本选择与一键拉取（图文） |
| [11 Zephyr Modbus 从站](tutorials/11-Zephyr_Modbus从站.md) | Zephyr 侧 Modbus 从站与串口判据 |
| [12 Zephyr 工作区三形态](tutorials/12-Zephyr工作区三形态.md) | 仓库应用 / 工作区 / 独立应用三种形态 |
| [13 Zephyr OTA 局域网升级](tutorials/13-Zephyr_OTA局域网升级.md) | MCUboot + 局域网 OTA |
| [14 Zephyr 调试区操作](tutorials/14-Zephyr调试区操作.md) | GDB、断点、变量、寄存器、实时内存 |
| [15 双根与 Board / APP / Product](tutorials/15-Zephyr工作区双根与板级APP产品.md) | IDE/工作区双根、板级真相、APP 契约、产品 targets 与架构页 |
| [16 F411 新建工程与 DAC-ADC 回环](tutorials/16-F411新建工程与DAC-ADC直连波形.md) | 新建工程向导实机、PWM 当 DAC、直连 PA1、四档串口波形与 IDE 修复 |

## current/ —— 现行口径

| 文档 | 内容 |
|---|---|
| [README](current/README.md) | 现行入口与阅读顺序 |
| [ADR-001 事实源与边界](current/ADR-001-事实源与边界.md) | 唯一事实源、分层边界 |
| [迁移说明](current/迁移说明_从dsh-elab-flow拆分.md) | 旧仓冻结、新仓范围、公共层/工程登记变更 |

## 验收/ —— 实测与回归记录

| 文档 | 内容 |
|---|---|
| [2026-12-05 IDE 功能核查](验收/2026-12-05-IDE功能核查.md) | 项目发现、CLI 命令、F103/F411/S3/S31 构建烧录调试映射、驾驶舱逐项实测与缺陷清单 |
| [handoff/](验收/handoff/README.md) | DSH 插件交接台：M1–M4 桌面真会话验收清单、自验收提示词、`check-host.mjs` |

## agent/ —— Agent 接入

| 文档 | 内容 |
|---|---|
| [AGENTS.md](../AGENTS.md) | 仓库级 agent 说明书：两个根、命令速查、门禁表、任务配方、硬边界 |
| [MCP 工具](agent/MCP.md) | stdio MCP 薄适配层、与 cockpit 的单一 daemon 关系、plan/run 调用顺序与错误契约 |

## design/ —— 设计与约束

以下文档与 Zephyr 产品线直接相关；其余 classic 时代文档仅作历史参考，不再作为现行依据
（文首统一加“历史文档（classic / DSH 时代）”标注，路径与流程可能已失效）。

| 文档 | 内容 |
|---|---|
| [设计约束](design/设计约束.md) | C1–C36 硬约束 |
| [仓库结构地图与官方对照](design/仓库结构地图与官方对照_2026-11-18.md) | 目录术语与 Zephyr 官方结构对照 |
| [架构优化与目录重构方案](design/架构优化与目录重构方案_2026-11-19.md) | 应用公共层、工程登记、bootstrap 收口 |
| [企业级 Zephyr 工作区边界](design/企业级Zephyr工作区边界.md) | IDE / 板级 / APP 三分边界与 P0–P4 迁移路径 |
| [应用层多板解耦与企业级改造计划](design/应用层多板解耦与企业级改造计划_2026-11-20.md) | APP 层硬件真相审计、Board/App/Product 契约与 A0–A5 实施路径 |
| [技术方案_Kharon融合实施与UI改造](design/技术方案_Kharon融合实施与UI改造_2026-11-18.md) | Kharon 模式与驾驶舱改造 |
| [技术方案_Provider工具链架构](design/技术方案_Provider工具链架构.md) | provider 是数据、执行器只认解析结果 |
| [ICD_cockpit_events](design/ICD_cockpit_events.md) | 事件契约与 SSE |
| [技术方案_调试面板复刻cortex-debug](design/技术方案_调试面板复刻cortex-debug.md) | 调试工作区 P0–P3 |
| [DSH 插件 · Zephyr 驾驶舱可行性调研](design/DSH插件-Zephyr驾驶舱-可行性调研_2026-12-14.md) | 插件形态、客户端契约、设置页与构建链路取证 |
| [技术方案_Zephyr版本选择与默认工作区](design/技术方案_Zephyr版本选择与默认工作区_2026-12-16.md) | 版本选择器、platform use 写入顺序、锁文件与骨架去 S31 |

## assets/

教程共用截图与 SVG；新增图放 `docs/tutorials/assets/`，命名按教程编号前缀。
