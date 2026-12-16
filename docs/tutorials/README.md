# 教程 · 总目录

> 三个入口，各管一件事：**Zephyr 本身怎么用**、**Kharon IDE 怎么用**、**在真板子上把一辆车的 CAN 节点做出来**。
> 所有章节都带实机证据；没有实测的部分，正文里写明"未验证"。

---

## 先选入口

| 你是谁 | 从这开始 | 读多久 |
|---|---|---|
| 第一次用 Zephyr | **[Zephyr 上手 101](zephyr-101.md)** —— 从 0 到心跳，10 步 | 半天 |
| 第一次用 Kharon | **[IDE 上手 101](ide-101.md)** —— 装插件 → 首启三步 → 六步闭环 | 一小时 |
| 想让 IDE 认识自己的工作区 | **[工作区皆插件](workspace-plugin.md)** —— 三根判据 + 三条接入路 | 一刻钟 |
| 要把 CAN 做成成品 | **[CT117E · CAN 上车实战](can/CT117E-CAN总线-上车实战教程.md)** —— 24 章，25 张图 | 一天 |
| 只想跑通一次就上班 | 仓库首页 [10 分钟跑通](../../DEV-GUIDE.md#10-分钟跑通) + [IDE 101 §4](ide-101.md#4-六步闭环每步一个判据不是一个成功按钮) | 十分钟 |

---

## 三条主线

### 一、Zephyr 主线 · [`zephyr/`](zephyr/README.md)

![Zephyr 学习地图：环境 → 应用 → 驱动 → 系统 → 跨芯片 → 无线](zephyr/assets/learning-map.svg)

| 段 | 章节 | 讲什么 |
|---|---|---|
| 环境 | [02](zephyr/02-配置开发环境.md) · [03](zephyr/03-获取Zephyr代码.md) · [04](zephyr/04-编译与运行.md) · [05](zephyr/05-烧录-UF2与esptool.md) | SDK、west 工作区、第一次 build / flash |
| 应用 | [10 阶段 0–4](zephyr/10-Zephyr应用-阶段0到4.md) · [12 组件](zephyr/12-Zephyr组件.md) | sample → 自己的工程 → 线程/队列/定时器 |
| 驱动 | [11 驱动组](zephyr/11-Zephyr驱动/README.md) · [16 外设进阶](zephyr/16-Zephyr外设进阶/README.md) | 设备树 → 绑定 → device → 句柄；GPIO / I2C / ADC / WS2812 / input |
| 系统 | [14 系统与进阶](zephyr/14-Zephyr系统与进阶/README.md) · [18 树外模块](zephyr/18-Zephyr树外模块/README.md) | NVS、看门狗、复位原因；27 个模块干什么 |
| 跨芯片 | [15 跨芯片](zephyr/15-Zephyr跨芯片/README.md) | 三次真实迁移：换架构 / 换厂商 / 换系列 |
| 无线 | [17 无线能力](zephyr/17-Zephyr无线能力/README.md) · [28 蓝牙与 USB](zephyr/28-Zephyr蓝牙与USB/README.md) | 配网门户、远程 shell、OTA；BLE / GATT / CDC / HID / 抓包 |
| 成品线 | [19 F411 OTA 主线](zephyr/19-F411-OTA主线-RTT到双槽边界.md) · [25 原生 vs 封装](zephyr/25-Zephyr原生与kharon封装边界-源码取证.md) · [26 无线 DAP](zephyr/26-nRF52840无线DAP-协议栈源码读解.md) · [27 资源监视器](zephyr/27-nice-nano-BLE系统资源监视器-可行性与技术方案.md) | 源码级读解与合并稿 |
| 工具 | [命令大全](zephyr/zephyr-cli-guide.md) | `west` 全量参数、四族对照、排障 |
| 附录 | [18 现状校准](zephyr/18-现状校准-2026-11-20.md) · [附录 A S31/Korvo-1](zephyr/附录A-ESP32-S31-Korvo-1.md) | 路径折算；未合并 SoC 的真实样本 |

配套： [`课程同款/`](zephyr/课程同款/README.md)（跟着课程学时对照差异）· [`参考/`](zephyr/参考/README.md)（环境/管脚/对照/坑）· [`archive/`](zephyr/archive/2026-11-26/)（历史原文，路径不追改）

### 二、IDE 主线 · 本目录

![Kharon 单链](assets/kharon/arch.svg)

| 篇 | 讲什么 |
|---|---|
| [00 项目全览与快速开始](00-项目全览与架构解读.md) | 四层事实源、目录地图、clone → bootstrap → 编译 F411 |
| [工作区皆插件](workspace-plugin.md) | IDE 怎么发现任意 Zephyr 工作区：三根判据 + 三条接入路 + 一句话建芯片工程 |
| [07 串口面板](07-串口面板使用.md) | 行/字节/终端/波形四视图，编码与帧协议 |
| [09 协议上手 · Modbus](09-协议上手_Modbus.md) · [11 Zephyr Modbus 从站](11-Zephyr_Modbus从站.md) | 主站调试 → Zephyr 侧从站 |
| [10 Zephyr 模式上手](10-Zephyr模式上手.md) | provider、工程登记、闭环步骤 |
| [12 工作区三形态](12-Zephyr工作区三形态.md) | 仓库应用 / 工作区 / 独立应用 |
| [13 局域网 OTA](13-Zephyr_OTA局域网升级.md) | MCUboot + 局域网升级 |
| [14 调试区操作](14-Zephyr调试区操作.md) | GDB、断点、变量、寄存器、实时内存 |
| [15 双根与 Board/APP/Product](15-Zephyr工作区双根与板级APP产品.md) | IDE/工作区双根、板级真相、产品 targets |
| [16 新建工程 + DAC-ADC 波形](16-F411新建工程与DAC-ADC直连波形.md) | 新建向导实机、PWM 当 DAC、四档波形 |

### 三、实车专题 · [`can/`](can/README.md)

| 篇 | 定位 |
|---|---|
| [CT117E-CAN总线-上车实战教程](can/CT117E-CAN总线-上车实战教程.md) | 24 章：物理层 → 帧 → 位定时 → 信号层 → ISO-TP/UDS → A/B 升级 → 裸机 M_CAN |
| [源码调研与实施计划](can/CT117E-CAN节点-源码调研与实施计划.md) · [验收与简历方案](can/CT117E-CAN节点-验收与简历方案.md) | 立项与验收口径 |
| [实板验收记录](can/CT117E-实板验收记录.md) · [硬件引脚总表](can/CT117E-硬件引脚总表.md) | 这块板到底有什么、跳线怎么接 |

---

## 三条阅读路径

| 路径 | 顺序 |
|---|---|
| **新人上手**（半天） | [zephyr-101](zephyr-101.md) → [zephyr/02](zephyr/02-配置开发环境.md) → [zephyr/10](zephyr/10-Zephyr应用-阶段0到4.md) → [ide-101](ide-101.md) → 跑一次六步闭环 |
| **换芯片**（已有跑通的工程） | [zephyr/15](zephyr/15-Zephyr跨芯片/README.md) → [zephyr/18 现状校准](zephyr/18-现状校准-2026-11-20.md) → [IDE 101 §6 chip onboard](ide-101.md#6-接一颗新芯片料号--候选板--适配包) |
| **agent 接管** | [IDE 101 §7](ide-101.md#7-给-agent-的-13-把扳手mcp) → 首页 [13 把扳手](../../README.md#给-agent-的-13-把扳手mcp) → `kharon mcp` |

---

## 维护约定

1. **图放 `assets/`，按教程编号前缀命名**；截图必须是浏览器/实机真实抓取，不用渲染稿。
2. **每篇开头写判据**：读者读完能做什么，用一句话说清。
3. **没实测的写"未验证"**，不写"应该可以"。
4. **相对链接要能点开**——改目录时同步改链接；不用指向仓库外（工作区）的链接。
5. 新增章节先在本页登记，再写正文；孤儿文档没人会读。
