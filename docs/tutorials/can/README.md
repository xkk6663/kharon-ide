<div align="center">

# CT117E / CAN 专题文档

**一块 CT117E-M4（STM32G431RBT6）上的 500 kbps CAN 节点：教程、方案、实板记录与证据**

</div>

<p align="center">
  <img src="ct117e_top.png" alt="CT117E-M4 原理图：CN5 的 D-/D+ 经 J13/J14 与 PA11/PA12 复用" width="900">
</p>

<p align="center">
  <sub>USB 与 FDCAN1 共用 PA11/PA12：CAN 模式下必须断开 J13（PA11）和 J14（PA12），固件里也不能开 USB Device。</sub>
</p>

> 这里不是 Zephyr 教程主线，而是 CT117E / CAN 的**工作底稿与证据**。
> 教程主线在 [`../zephyr/`](../zephyr/README.md)；
> 应用实现与当前验收状态在 `zephyr-workspace/applications/stm32g4/ct117e_can_node/README.md`（你自己的工作区）。

---

## 当前到哪一步（2026-12-07）

| 项 | 状态 |
|---|---|
| 构建 | 通过：正式版 62,476 B / 128 KB（47.67%）、RAM 11,328 B；取证版（P3 全栈 25 用例）83,280 B（63.54%）；正常模式联调版 `build\ct117e_bus` 71,944 B / 88 KB |
| 位定时 | 实机读回 `NBTP = 0x12019314`：170 tq、500.000 kbps、采样点 87.65% |
| 控制器 + 过滤器 + 回调 | **内部 loopback 通过**：`tx_count=61`、`rx_count=60`、`g_stage=7` |
| 单板回环自测 | P1/P2 `12/12 ALL PASS`；P3/P4/P5 `25/25 PASS`（多周期）；boot 片内自测 `10/10 PASS`；裸机 M_CAN `9/9 PASS` |
| USB / 引脚复用 | PA11/PA12 均为 AF9；构建产物无 `CONFIG_USB*` |
| 外部收发器闭环 | **未通过（2026-12-07）**：换第三片 SN65HVD230 后软件侧与 PCAN 侧全部自证正常，断点锁定在"模块 CANH/CANL 端子 ↔ DB9 pin7/pin2"的连线上（教程 §24） |
| 下一步 | 断电用通断档量那两根线 + 地线，导通后跑 `tools/pcan_loop.py` |

> 一句话：**固件、时序、过滤器、引脚复用、收发器芯片、PCAN 配置都已排除嫌疑；闭环失败只剩物理连线这一处未排除。**

## 先看哪一篇

| 你想做什么 | 先读 |
|---|---|
| 从零做一个 CAN 节点 | [CAN 总线 · 上车实战教程](CT117E-CAN总线-上车实战教程.md) |
| 看当前代码怎么实现 | `zephyr-workspace/applications/stm32g4/ct117e_can_node/README.md` |
| 看为什么这么选型 / 怎么排查 | [源码调研与实施计划](CT117E-CAN节点-源码调研与实施计划.md) |
| 准备验收、写简历 | [验收与简历输出方案](CT117E-CAN节点-验收与简历方案.md) |
| 板子本身是否正常 | [实板验收记录](CT117E-实板验收记录.md) · [板载驱动验收计划](CT117E-板载驱动验收计划.md) |
| 查引脚 / 跳线 | [硬件引脚总表](CT117E-硬件引脚总表.md) |

## 文档清单

### 教程

| 文档 | 内容 |
|---|---|
| [CT117E-CAN总线-上车实战教程.md](CT117E-CAN总线-上车实战教程.md) | 从硬件拓扑、FDCAN 配置、过滤器、位定时到 PCAN 对端的完整上车教程；§22 单区升级、§23 验收边界（含 §23.5 片内自测 10/10）、§24 双节点闭环复盘；配 25 张 SVG |
| [can-tutorial/](can-tutorial/) | 教程配图（01–25）：拓扑、差分、帧格式、位定时、错误状态、软件路径、电平转换、启动三分支、片内自测回环、双节点闭环断点 |

### 方案 / 计划

| 文档 | 定位 |
|---|---|
| [CT117E-CAN节点-源码调研与实施计划.md](CT117E-CAN节点-源码调研与实施计划.md) | 立项期调研：硬件核查、FDCAN 驱动、P1 loopback 优先的实施顺序 |
| [CT117E-CAN节点-验收与简历方案.md](CT117E-CAN节点-验收与简历方案.md) | 验收口径、证据清单与简历写法；方案 C：只做节点，不接电机功率级 |
| [G431车载风机CAN节点-可执行方案.md](G431车载风机CAN节点-可执行方案.md) | CT117E/G431 路线的早期完整方案（硬件、DBC、UDS、OTA） |
| [F411车载风机CAN节点-可执行方案.md](F411车载风机CAN节点-可执行方案.md) | F411 备选路线；结论是 F411 没有片上 CAN 控制器，只作历史对照 |

### 实板记录

| 文档 | 内容 |
|---|---|
| [CT117E-实板验收记录.md](CT117E-实板验收记录.md) | 板载 LCD / 按键 / LED / ADC / EEPROM / Flash / USB 的逐项实测 |
| [CT117E-板载驱动验收计划.md](CT117E-板载驱动验收计划.md) | Phase A 板载驱动、Phase B CAN/UDS/OTA 的验收门禁 |
| [CT117E-硬件引脚总表.md](CT117E-硬件引脚总表.md) | MCU、LCD、LED、按键、USB、CAN、扩展口的引脚与跳线 |

### 原始素材

| 内容 | 说明 |
|---|---|
| `ct117e_top.png` | 原理图主图：CN5 的 D-/D+ 经 J13/J14 与 PA11/PA12 复用 |
| `ct117e_usb_led.png` | USB / LED 段裁图，见[源码调研](CT117E-CAN节点-源码调研与实施计划.md) |
| `can-tutorial/01–25.svg` | 教程配图：拓扑、差分、帧格式、位定时、错误状态、启动三分支、双节点断点 |

> 抓串口 / 裁原理图 / 抽文本用的一次性脚本与中间裁图**不入库**（`ARCHITECTURE.md` §5：中间产物不进源码仓）。

## 与其他文档的关系

- **教程正文**：本目录的实战教程是 CT117E 专题的入口；通用的 Zephyr / BLE / USB 知识仍在 [`../zephyr/`](../zephyr/README.md)。
- **应用事实**：代码结构、引脚表、构建命令、验收判据以 `zephyr-workspace/applications/stm32g4/ct117e_can_node/README.md` 为准；本目录负责“为什么”和“当时怎么测”。
- **板级基线**：LCD / 按键 / LED 等板载驱动仍在 `zephyr-workspace/applications/stm32g4/ct117e_board_test/README.md`，CAN 应用只保留场景需要的三个源文件。

## 维护约定

- 新的实测结论先写进应用 README 的“当前状态”，再回到本目录补教程 / 复盘；两边数字必须能对上。
- 旧方案不删除：文首加“现状更新”指向应用 README，保留当时的判断与踩坑。
- 原始裁图与一次性脚本留在本目录，不往上提成通用工具；教程正文只引用需要的图。

---

<sub>最后核对：2026-12-07 · 当前状态以应用 README 的实测表为准。</sub>
