# CT117E-M4 CAN 节点：汽车电子总线上车实战教程

> 适用对象：会写 C、摸过 STM32，但没真正把 CAN 跑通过的人。
> 目标：从「CAN 是什么」一路做到「板子 100 ms 发一帧带语义的状态帧、收命令、有回执、有故障记录、掉电不丢参数」，并且**每一步失败都能自己定位到层**。
> 工程本体：`zephyr-workspace/applications/stm32g4/ct117e_can_node`
>
> **版本 v3（2026-12-07）**：在 v2 的 P1/P2 基础上，补齐 **P3 诊断栈（ISO-TP + UDS 14 服务 / 11 DID）**、**P4 A/B 升级（0x34/0x36/0x37 + Flash 擦写校验）**、**P5 低功耗（SLEEP + RTC 唤醒）**、**裸机寄存器版 M_CAN**、**AUTOSAR 分层收口**，全部在**单板内部回环**（不外接收发器）下上板取证：先 `RESULT 20/20 PASS` 连续 8 个上电周期，补齐 5 条用例后为 **`RESULT 25/25 PASS` 多周期**（§23.2）。裸机版从 3/7 收到 **7/7 PASS**（内部回环），接上真收发器后又补了两条外部用例，**9/9 PASS**；三个真根因在 §20.4，单节点总线的 ACK 语义在 §20.5。
> **v4 收尾（同日）**：补掉 §23.3 里最后一条"能验但没验"的增量——新增 **§23.5 片内自测**：`CONFIG_BL_SELFTEST` 让 bootloader 在 M_CAN 内部回环里同时当"诊断仪"和"ECU"，把 `10/27/31/34/36/37` 真帧跑通，写的是 4 KB scratch 而非应用区，上板实测 **`[blst] RESULT 10/10 PASS`** 后照常 `jump -> app`（`.work\blst_run5.txt`）。自测还揪出一个真 bug：UDS 响应在 CAN 中断里 `k_sem_take` 导致 `Kernel panic 4`，已改为 msgq + `bl_rx` 线程（常规 boot 30,832 B 也带此修复并复测）。
>
> **v3 收尾（同日）**：新增 **§22 单区升级**——bootloader 常驻 32 KB + 应用区 88 KB，`meta` 双副本 + CRC + 状态机兜住"写一半掉电"；同时新增 **§23 验收边界**——把"已上板取证 / 本硬件验不了"列成清单（附逐条原因），并把 P3 里已实现却未进用例的 5 个服务补成 `TC-P3-15..19`（用例 20 → 25）。25 条版镜像（83,280 B）与单区版（应用 82,296 B + boot 30,832 B）**均已上板跑通**：`[p3] RESULT 25/25 PASS` 多周期、`[bl] jump -> app @0x08008000` 后应用完整启动、`meta=REQUESTED` 时停在升级模式，证据与命令见 §22.8 / §23.2 / §23.4。
> **版本 v2（2026-12-07）**：在 v1「能把帧发出去」的基础上，补齐 P1 信号层（DBC + 位布局）与 P2 可靠性（NVM 双副本、DTC、看门狗、复位原因），并新增**单板回环自测体系**——12 个运行期用例 + 3 个跨复位阶段，全部在实板跑通。
> 文中的引脚、寄存器值、体积、日志均取自本仓库源码与 `COM24` 实抓，标注了日期与测法；**凡是没实测过的，正文里一律写明"未验证"**。

---

## 目录

1. [全景：这台"缩小版 BCM"到底做什么](#1-全景这台缩小版-bcm-到底做什么)
2. [为什么汽车电子用 CAN](#2-为什么汽车电子用-can)
3. [物理层：差分、显性隐性、终端电阻](#3-物理层差分显性隐性终端电阻)
4. [帧结构：一帧到底长什么样](#4-帧结构一帧到底长什么样)
5. [位定时与采样点：500 kbps 是怎么算出来的](#5-位定时与采样点500-kbps-是怎么算出来的)
6. [错误处理：TEC / REC 与 bus-off](#6-错误处理tec--rec-与-bus-off)
7. [硬件：PA11/PA12、收发器，以及真实踩到的坑](#7-硬件pa11pa12收发器以及真实踩到的坑)
8. [软件架构：五层，每层都能单独观测](#8-软件架构五层每层都能单独观测)
9. [信号层：DBC、位布局与 pack/unpack](#9-信号层dbc位布局与-packunpack)
10. [命令层与状态机：让节点"能解释自己"](#10-命令层与状态机让节点能解释自己)
11. [可靠性：NVM 双副本、DTC、看门狗、复位原因](#11-可靠性nvm-双副本dtc看门狗复位原因)
12. [单板回环自测：不外连线把 P1/P2 全跑一遍](#12-单板回环自测不外连线把-p1p2-全跑一遍)
13. [闭环调试六步法](#13-闭环调试六步法)
14. [故障案例库（都是本项目真实踩过的）](#14-故障案例库都是本项目真实踩过的)
15. [岗位视角：车载 MCU + RTOS 技术栈对照](#15-岗位视角车载-mcu--rtos-技术栈对照)
16. [自检清单、复用清单与参数速查](#16-自检清单复用清单与参数速查)

**第三部分　进阶（P3 / P4 / P5，全部单板回环上板取证）**

17. [ISO-TP 与 UDS：让一条诊断报文能"多帧来回"](#17-iso-tp-与-uds让一条诊断报文能多帧来回)
18. [Flash 与 A/B 升级：P4 的 70% 与两个"砖"](#18-flash-与-ab-升级p4-的-70-与两个砖)
19. [低功耗与唤醒：能验的和验不了的](#19-低功耗与唤醒能验的和验不了的)
20. [裸机直写 M_CAN：把"驱动做的事"自己写一遍](#20-裸机直写-m_can把驱动做的事自己写一遍)
21. [架构收口：用 AUTOSAR 的分层语言重讲一遍](#21-架构收口用-autosar-的分层语言重讲一遍)
22. [单区升级：把"槽 B 装不下"这件事真解决掉](#22-单区升级把槽-b-装不下这件事真解决掉)
23. [收尾：单板自环到底验到哪一步（能力矩阵与不可验证项）](#23-收尾单板自环到底验到哪一步能力矩阵与不可验证项)
24. [双节点闭环复盘：这一轮没打通，但把断点夹住了](#24-双节点闭环复盘这一轮没打通但把断点夹住了)
- [附：P3/P4/P5 一页速查](#附p3p4p5-一页速查)

---

## 1. 全景：这台"缩小版 BCM"到底做什么

一个 CAN 节点最少需要三部分：**控制器（MCU 内部）→ 收发器（外部 PHY）→ 总线**。CT117E-M4 板上只有控制器（STM32G431 的 FDCAN1），**没有收发器**。

本项目的定位是**车身控制器最小闭环（BCM-lite）**：按键是输入，LED 是执行器，LCD 是仪表，CAN 是与其他 ECU 的对话通道。

![CAN 台架拓扑](can-tutorial/01-topology.svg)

| 角色 | 硬件 | 软件 | 干什么 |
|---|---|---|---|
| 本节点（BCM） | CT117E-M4（STM32G431RBT6） | `ct117e_can_node`（Zephyr 4.5.99） | 100 ms 发 `0x080` 状态帧；收 `0x100` 命令并回 `0x081`；按键边沿发 `0x082` |
| 总线对端 | PCAN-USB / 另一块板 | `tools/p1_check.py`（python-can + cantools） | 发 `0x100`、按 DBC 解 `0x080`、比对 seq 与物理量 |
| 物理层 | SN65HVD230（3.3 V） | — | TTL ↔ 差分 |
| 终端 | 两端各 120 Ω | — | 吸收反射，阻抗匹配 |

**为什么必须有第二个节点**：CAN 的 ACK 槽要求有人应答。总线上只有自己时，每帧都被判"无人 ACK"，TEC 每次 +8，几十帧后进 bus-off。很多人第一次调 CAN 就是卡在这里，误以为代码有问题。

本项目这一轮的真实处境是：**收发器模块坏了（RXD 对地击穿），外挂 PHY 这条路暂时走不通**。所以先把"软件全链路"用芯片内部 loopback 验收完（第 12 章），把物理层留到换了新模块再补——这个顺序是对的，原因见 §12.4。

---

## 2. 为什么汽车电子用 CAN

先给结论，再说原因：

| 维度 | UART | RS485 | SPI | **CAN** |
|---|---|---|---|---|
| 拓扑 | 点对点 | 多点（半双工） | 板内、单主 | **多点、多主** |
| 仲裁 | 无 | 无（靠软件轮询） | 片选 | **硬件按 ID 逐位仲裁，无损** |
| 错误检测 | 奇偶校验（弱） | 无 | 无 | **CRC15 + 位填充 + ACK + 格式检查** |
| 故障隔离 | 无 | 无 | 无 | **TEC/REC 计数，自动降级/脱离总线** |
| 距离/速率 | 短 | 1200 m / 低速 | < 1 m | **40 m @1 Mbps，1000 m @50 kbps** |
| 成本 | 最低 | 低 | 低 | 略高（收发器 + 线束） |

关键差异是**仲裁**。车内几十个 ECU 共享一对双绞线，谁都能在任何时刻开口。CAN 的做法是：所有节点同时发 SOF，然后逐位比较 ID，**发隐性（1）却读到显性（0）的节点立刻退出**，赢家继续，全程不丢帧、不重发。ID 越小优先级越高——所以刹车、气囊用 `0x0xx`，车窗、氛围灯用 `0x6xx`，这是**设计约定，不是协议强制**。

另一个差异是**故障可退化**。CAN 节点出错不会把总线拉死：先 error passive（只发被动错误帧，不再干扰别人），错得太多才 bus-off（自己退出）。这种"坏节点自动闭嘴"的特性是车规网络能容忍单点故障的基础。

---

## 3. 物理层：差分、显性隐性、终端电阻

### 3.1 差分传的是"差"，不是"电平"

![差分电平](can-tutorial/02-differential.svg)

- **隐性（逻辑 1）**：CANH 和 CANL 都在 2.5 V 附近，差值 ≈ 0 V。
- **显性（逻辑 0）**：CANH 抬到 ≈ 3.5 V、CANL 拉到 ≈ 1.5 V，差值 ≈ 2 V。

用差分的好处：共模噪声（电机、点火、继电器抖动）同时叠加到两根线上，相减后抵消。这也是为什么 CAN 线必须**双绞**——绞距保证两根线拾取的干扰几乎相同。

显性覆盖隐性这条规则是仲裁的物理基础：多个节点同时发，只要有一个发 0，总线就是 0。

### 3.2 终端电阻：不是可选件

高频信号在电缆末端会反射，反射叠加到原信号上导致采样点电压畸变。CAN 的解决办法是在**总线物理两端各放一个 120 Ω**，让总线特征阻抗（约 60 Ω）与终端匹配。

- 断电用万用表测 CANH–CANL：两个 120 Ω 并联 → **约 60 Ω**。测到 120 Ω 说明只有一端有终端；测到 40 Ω 说明有人多接了一个。
- PCAN-USB 侧通常有可切换的 120 Ω（本项目模块用拨码开关），板侧要自己接一个。
- 终端电阻**只在两端**，中间节点不要接。

### 3.3 共地与 DB9 引脚

- 收发器必须与 MCU **共地**，否则差分共模电压漂出接收器共模范围（一般 −2 V ~ +7 V），帧错误率会飙升。
- PCAN-USB 的 DB9 定义：**pin 2 = CAN_L、pin 7 = CAN_H、pin 3 = GND**。接反了逻辑全反相，所有帧 CRC 错。

---

## 4. 帧结构：一帧到底长什么样

![标准帧结构](can-tutorial/03-frame.svg)

CAN 2.0A 标准数据帧依次是：

| 字段 | 长度 | 本项目的值 / 说明 |
|---|---|---|
| SOF | 1 bit | 固定显性，标志帧开始，也用于硬同步 |
| Identifier | 11 bit | `0x080` 状态 / `0x081` 回执 / `0x082` 按键 / `0x100` 命令 |
| RTR | 1 bit | 数据帧为显性（0） |
| IDE | 1 bit | 标准帧为显性（0） |
| r0 | 1 bit | 保留 |
| DLC | 4 bit | `0x080` 为 8、`0x081` 为 4、`0x082` 为 3 |
| Data | 0–64 bit | 见第 9 章的位布局 |
| CRC | 15 bit + 1 定界 | 硬件自动生成/校验 |
| ACK | 1 bit + 1 定界 | **接收方拉显性**，发送方读到隐性即判无应答 |
| EOF | 7 bit | 固定隐性 |
| IFS | 3 bit | 帧间最小间隔 |

两个容易忽略的细节：

1. **位填充**：SOF 到 CRC 之间，连续 5 个同极性位后自动插入 1 个反相位。所以逻辑分析仪上数出来的波形长度 ≠ 字段长度。这也是为什么"用示波器数位数"不可靠。
2. **DLC 的坑**：CAN 2.0 里 DLC > 8 时数据长度仍按 8 处理；CAN FD 里 DLC 才真正扩展到 64 字节。本工程固定 ≤ 8 字节。

### 4.1 报文设计约定（本项目已落地）

```
BCM  → 对端   0x080  DLC=8   BCM_Status：状态/故障等级/按键/LED/计数/错误位/传感器/负载率
BCM  → 对端   0x081  DLC=4   BCM_CmdAck：回显 seq + 结果码 + 执行后状态
BCM  → 对端   0x082  DLC=3   BCM_KeyEvent：按键号 + 按下/释放
对端 → BCM    0x100  DLC=8   Body_Cmd：目标 + 动作 + 参数 + seq
```

`seq` 用来去重（同一条命令重发不重复执行）和回执对号；`TxCounter` 每发一帧 +1，对端据此算丢帧率。真实项目里这里会换成 DBC 定义的信号（车速、转速、挡位……）——本项目已经这么做了，见第 9 章。

---

## 5. 位定时与采样点：500 kbps 是怎么算出来的

这是 CAN 最容易算错、也最容易"看起来能发但收不到"的地方。

![位定时](can-tutorial/04-bit-timing.svg)

### 5.1 位时间的构成

一个位被切成若干 **tq（time quantum）**，分成三段：

```
| Sync(1) | ←—— 段 1：传播段 + 相位缓冲 1 ——→ | ← 段 2 → |
                     ↑ 采样点在这里
```

- **Sync**：固定 1 tq，用于硬同步。
- **段 1**：吸收总线传播延迟 + 节点间相位差，长一点更稳。
- **段 2**：用于重同步（相位误差补偿），SJW 决定每次最多调整几个 tq。

### 5.2 本项目的实际数字

| 量 | 值 | 来源 |
|---|---|---|
| FDCAN 内核时钟 | 170 MHz | `can_get_core_clock()` 实测 `g_can_clock = 0x0A21FE80` |
| prescaler | 2 | `src/main.c` `timing.prescaler = 2U` |
| 请求 phase_seg1 | 148 | `src/main.c` |
| 请求 phase_seg2 | 21 | `src/main.c` |
| SJW | 10 | `src/main.c` |
| tq 数 | `1 + 148 + 21 = 170` | 计算 |
| 位速率 | `170 MHz / 2 / 170 = 500.000 kbps` | 计算 |
| 采样点 | `(1 + 148) / 170 = 87.65 %` | 计算 |
| 读回 NBTP | `0x12019314` | 2026-12-04 实机读回 |

### 5.3 必须知道的 −1 规则

`zephyr/drivers/can/can_mcan.c:210-213`：

```c
nbtp = FIELD_PREP(CAN_MCAN_NBTP_NSJW,   timing->sjw        - 1UL) |
       FIELD_PREP(CAN_MCAN_NBTP_NTSEG1, timing->phase_seg1 - 1UL) |
       FIELD_PREP(CAN_MCAN_NBTP_NTSEG2, timing->phase_seg2 - 1UL) |
       FIELD_PREP(CAN_MCAN_NBTP_NBRP,   timing->prescaler  - 1UL);
```

而 M_CAN 的位时间是 `1 + (NTSEG1+1) + (NTSEG2+1)` —— 寄存器里存的是"段长减 1"。两处 −1 一抵消，得到：

```
tq 数 = 1 + phase_seg1 + phase_seg2
```

**这里踩过一个真实的坑**：曾经按"寄存器 NTSEG1=147、NTSEG2=20，所以是 167 tq"去反推，把请求改成 `149/22`，结果实际是 172 tq ≈ **494.19 kbps（−1.16 %）**。这个偏差已经超出 PCAN 的接收容限，表现就是"PCAN TX 有计数、RX 永远 0"，而板端看起来一切正常。

三条经验：

1. **算完必须读回 NBTP 校验**，别相信"写进去就对了"。
2. `prop_seg` 在这个函数里**被忽略**，全部传播段必须并进 `phase_seg1`。所以本工程 `prop_seg = 0`。
3. 采样点选 87.5 % 是 CiA 推荐值；实际允许 75 %–87.5 %。采样点越靠后，对长线传播延迟越宽容，但重同步余量越小。

### 5.4 换板 / 改主频怎么重算

```
① tq = f_can / prescaler / bitrate      （取整数，且 8 ≤ tq ≤ 385）
② 采样点 = (1 + phase_seg1) / tq ≈ 0.875  → phase_seg1 ≈ 0.875·tq − 1
③ phase_seg2 = tq − 1 − phase_seg1
④ 读回 NBTP 用公式反算实际速率，误差必须 < 0.1 %
```

---

## 6. 错误处理：TEC / REC 与 bus-off

![错误状态机](can-tutorial/05-error-states.svg)

CAN 用两个计数器管理节点健康度：

- **TEC（发送错误计数）**：发送出错 +8，发送成功 −1。
- **REC（接收错误计数）**：接收出错 +1（特殊情况 +8），接收成功 −1。

加权不对称是有意的：**发送错更严重**（说明你正在污染总线），所以惩罚更重。

| 状态 | 条件 | 行为 |
|---|---|---|
| Error Active | TEC < 96 且 REC < 96 | 正常，可发主动错误帧（6 个显性位） |
| Error Warning | TEC ≥ 96 或 REC ≥ 96 | 只是警告，仍正常收发 |
| Error Passive | TEC ≥ 128 或 REC ≥ 128 | 只能发被动错误帧，不再干扰总线 |
| Bus Off | TEC > 255 | 收发器被移出总线，必须显式恢复 |

恢复条件：检测到 **128 次连续 11 个隐性位**（即总线空闲足够久），或调用 `can_recover()`。

本工程的选择（`src/main.c` 主循环）：

```c
if (bus_off && (k_uptime_get() - last_recover) > 1000U) {
        last_recover = k_uptime_get();
        (void)can_recover(CAN_DEV, K_MSEC(100));
}
```

配合 `CONFIG_CAN_MANUAL_RECOVERY_MODE=y`：不自动恢复，状态可观测、可计数，1 s 节流避免上电初期疯狂重试。bus-off 发生时还会**置 DTC `0x0002`**、把节点状态切到 `FAULT`、`err_flags` 的 bit2 置位——三处同时留痕，事后能复盘。

**调车现场一定要能看 TEC/REC**，否则你只知道"不通"，不知道"为什么不通"。

---

## 7. 硬件：PA11/PA12、收发器，以及真实踩到的坑

### 7.1 引脚与复用

CT117E-M4 的 FDCAN1 落在 PA11 / PA12，这两脚在板子上同时接到了 USB 连接器 CN5，靠两个跳线隔离：

| 网络 | 引脚 | 跳线 | CAN 模式要求 |
|---|---|---|---|
| FDCAN1_RX | PA11 | J13（CN5 D− ↔ PA11） | **断开** |
| FDCAN1_TX | PA12 | J14（CN5 D+ ↔ PA12） | **断开** |

设备树里由 `boards/nucleo_g431rb.overlay` 指定：

```dts
&fdcan1 {
        status = "okay";
        pinctrl-0 = <&fdcan1_rx_pa11 &fdcan1_tx_pa12>;
        bitrate = <500000>;
        sample-point = <875>;
};
```

同时 `zephyr_udc0: &usb { status = "disabled"; };`，`prj.conf` 里也没有任何 `CONFIG_USB*` —— 从设备树到 Kconfig 都没有第二个占用者。SWD 读 `GPIOA->AFR[1]` 得到 `0x00099770`，PA11/PA12 均为 **AF9**，与 FDCAN1 定义一致。

> **注意一个容易忽略的后果**：J13/J14 插回去（连通 USB）时，PA11/PA12 就挂到了 USB 连接器上。此时 PA11 是 FDCAN 的 RX 输入，与 USB 的 D− 是**同一根线**。这也是为什么调试 USB CDC 时"CAN 就收不到东西"——不是 CAN 坏了，是引脚被另一个功能占着。

### 7.2 收发器选型：本项目最大的硬件坑

![电平兼容](can-tutorial/07-level-shift.svg)

| 器件 | 供电 | TXD 判高门槛 | 能否直连 3.3 V MCU |
|---|---|---|---|
| TJA1050 | 5 V | ≈ 0.7 × VCC ≈ **3.5 V** | **不能**，余量 −0.2 V |
| TJA1051T/3 | 5 V + VIO | 按 VIO 电平 | 能（VIO 接 3.3 V） |
| SN65HVD230 | 3.3 V | ≈ 0.7 × 3.3 ≈ 2.3 V | **能**，推荐 |

实测（2026-12-04）：TJA1050 模块 VCC–GND = 5.0 V，MCU 空闲 PA12 = 3.3 V。3.3 V 打在 3.5 V 门槛上，属于"能用是运气"的设计。

更糟的是 **RXD 方向**：TJA1050 的 RXD 是 5 V 推挽输出，直连 PA11 会在 MCU 引脚上形成倒灌电流。正确做法要么换 3.3 V 器件，要么加 1 kΩ / 2 kΩ 分压 + 钳位。

如果非要用 5 V 的 TJA1050：

```
PA12 ──► 74HCT125（VCC=5 V，输入 TTL 阈值兼容 3.3 V）──► TXD
PA11 ◄── 1 kΩ 串阻 ──┬── 2 kΩ 到 GND ── RXD
                     └── 3.3 V 钳位（可选 BAV99）
```

### 7.3 本项目的硬件结论（2026-12-06/07，实测）

这一节不是教科书，是**排障记录**——它解释了为什么本项目最后选择"单板回环"这条路。

| 现象 | 测法 | 结论 |
|---|---|---|
| 收发器侧 TXD/RXD 静态只有 **1.5 V** | 万用表测静态电平 | 两个推挽输出对打：PA11/PA12 与 RXD/TXD 接反了 |
| 换正接线后 PA12 仍不是 3.3 V | 强制 GPIO：`MODER` 输出、`ODR` 拉高、读 `IDR` bit12，加内部上拉仍为 0 | **外部把线拽死**；拔掉 TXD 线后恢复 → PA12 完好，是模块 TXD 输入对地短路 |
| 换新模块后仍发不出去：`tx=0`、`TEC` 冲到 128、`can_send` 返回 −11/−114 | 读 ECR / PSR | 无 ACK + 总线无活动 → 物理层仍有问题 |
| 模块 GND 与 RXD 之间**短路** | 万用表通断 | **模块 RXD 输出级击穿**（此前 1.5 V 对打 + 线束把 PA11/PA12 并在一起的后遗症） |
| 模块 VCC–GND 量到 **8 V 多**，而板子只能给 3.3 V | 万用表 | 模块内部已损坏，不能再上电试 |
| 拔掉所有外接线后，板子 pin test / board_test 全 PASS | `ct117e_board_test` | **板子本身健康**（LCD/ADC/EEPROM/USB/按键/频率捕获全通过） |

**结论**：MCU 与外设无罪，问题在收发器模块本身。所以本轮的正确做法不是继续换模块、也不是动 PA11/PA12，而是**先把能验证的部分验证完**（第 12 章），物理层等新模块到货再补一轮。

> **后续（2026-12-07，新模块到货后重测，修正本节部分结论）**：换上一片新的 SN65HVD230（3.3 V）后，PA11 能正常跟随 PA12、收发器驱动与接收侧都在工作，说明**"模块 RXD 输出级击穿"只适用于当时那片模块**，不是这类模块的共性问题。但双节点闭环依然没通，断点被夹到"模块 CANH/CANL 端子 ↔ DB9 pin7/pin2"这两根线上，完整过程见 **§24**。

### 7.4 接线检查表（上电前逐条打勾）

| # | 检查项 | 期望 |
|---|---|---|
| 1 | 收发器 VCC | 与 MCU 3V3 同级（3.3 V 器件） |
| 2 | GND | 收发器 GND 与板子 GND 导通 |
| 3 | PA12 → TXD | 一一对应，不交叉 |
| 4 | PA11 ← RXD | 一一对应，不交叉 |
| 5 | J13 / J14 | 已断开 |
| 6 | CANH / CANL | 板侧 CANH 接 PCAN pin7，CANL 接 pin2 |
| 7 | 终端 | 断电测 CANH–CANL ≈ 60 Ω |
| 8 | 上电静态 | PA12 空闲应为 3.3 V（若被拉到 0，先断电查线） |
| 9 | 模块通断 | **上电前**先量 VCC–GND 不短路、RXD–GND 不短路 |

第 8 条是最有价值的"一眼诊断"：**PA12 空闲不是高电平，说明有东西把它拽住了**——要么接反了对打，要么收发器 TXD 输入坏了。第 9 条是本轮新增的：**坏模块会反过来害板子**，所以先量通断再上电。

第 10 条（2026-12-07 新增，本轮真正栽的地方）：**断电用万用表通断档，量"模块 CANH 端子 ↔ DB9 pin7""模块 CANL 端子 ↔ DB9 pin2"是否导通**。DB9 的针很细，鳄鱼夹/杜邦线经常"看着插好了、实际没接触"，而 CAN 收发器在隐性时两侧都是 VCC/2 附近的悬浮电平（实测 1.9 V），**用电压判断不了连没连上，只有通断档能**。详见 §24。

---

## 8. 软件架构：五层，每层都能单独观测

![BCM-lite 分层](can-tutorial/10-bcm-architecture.svg)

这个分层的意义不是"好看"，而是**每一层都能被单独验证**：

| 层 | 模块 | 怎么单独验证 |
|---|---|---|
| ① 输入 | GPIO / ADC / CAN RX | 按键日志、`mv=` 遥测、`rx=` 计数 |
| ② 应用 | `keys.c` `adc_scan.c` `can_cmd.c` `app_signals.c` | `app_signals_selftest()` 位布局自检；命令去重单测 |
| ③ 服务 | `node_state.c` `dtc.c` `nvm.c` `crc16.c` | 状态迁移日志、`dtc_count()`、EEPROM 哨兵读回 |
| ④ 输出 | `lcd_ct117e.c` `leds.c` + 三条发送路径 | LCD 版面、LED 掩码、`TxCounter` |
| ⑤ 驱动 | FDCAN / I2C / ADC / IWDG | `g_stage` 分级码、`can_get_state()`、`ECR` |

### 8.1 配置：只要能跑就别多开

`prj.conf` 全文 32 行：

```conf
CONFIG_GPIO=y
CONFIG_SERIAL=y
CONFIG_CONSOLE=y
CONFIG_UART_CONSOLE=y
CONFIG_PRINTK=y
CONFIG_LOG=n

CONFIG_CAN=y
CONFIG_CAN_STM32_FDCAN=y
CONFIG_CAN_MANUAL_RECOVERY_MODE=y
CONFIG_CAN_INIT_PRIORITY=80

# P1.7 传感器
CONFIG_ADC=y
CONFIG_ADC_STM32=y

# P2 NVM：M24C02 走 PB6/PB7 软件 I2C
CONFIG_I2C=y
CONFIG_I2C_GPIO=y

# P2 看门狗（IWDG 独立时钟，不复位外的依赖）
CONFIG_WATCHDOG=y
CONFIG_IWDG_STM32=y
CONFIG_IWDG_STM32_INITIAL_TIMEOUT=1000

# P2 复位原因
CONFIG_HWINFO=y
CONFIG_HWINFO_STM32=y

CONFIG_MAIN_STACK_SIZE=4096
CONFIG_SYSTEM_WORKQUEUE_STACK_SIZE=2048
CONFIG_ASSERT=y
```

`CONFIG_CAN_INIT_PRIORITY=80` 要低于 GPIO（40）——CAN 驱动初始化时会配置引脚，必须等 GPIO 子系统就绪。`CONFIG_LOG=n` 是刻意的：`printk` 已经够用，日志子系统会多吃几 KB RAM 和栈。

### 8.2 初始化顺序与分级码

```
LCD → LED → device_is_ready(fdcan1) → can_set_mode(NORMAL)
    → can_set_timing → can_start → can_add_rx_filter_msgq → 建 RX 线程
       → nvm_init → dtc_init → boot_record → 主循环
```

每一步的返回值都存进 `g_*_ret` 全局，配合 `g_stage` 分级码，出问题时读一个变量就知道死在哪：

| `g_stage` | 含义 |
|---|---|
| 1 / 2 / 3 | 进 main / LCD+LED 就绪 / FDCAN 设备就绪 |
| 4 / 5 / 6 / 7 | timing 成功 / started / 过滤器+线程就绪 / 主循环在跑 |
| 95 / 96 / 97 / 98 / 99 | LCD 失败 / timing 失败 / filter 失败 / start 失败 / device 未就绪 |

这个"分级码"模式可以直接抄到任何外设调试里：**一个整数定位到层**，比在每处打日志便宜得多。

### 8.3 发送：一定要用非阻塞回调

```c
ret = can_send(CAN_DEV, &tx_frame, K_NO_WAIT, can_tx_cb, NULL);
```

`zephyr/drivers/can/can_common.c:59-73`：

```c
if (callback == NULL) {
        struct can_tx_default_cb_ctx ctx;
        k_sem_init(&ctx.done, 0, 1);
        err = api->send(dev, frame, timeout, can_tx_default_cb, &ctx);
        if (err != 0) return err;
        k_sem_take(&ctx.done, K_FOREVER);   /* ← 总线无 ACK 时永不返回 */
        return ctx.status;
}
```

传 `NULL` 会走"等发送完成"的默认路径，用 `K_FOREVER` 等信号量。**总线没有 ACK 时这个信号量永远不会被 give**，主循环直接卡死：LCD 冻结、bus-off 恢复逻辑永远跑不到、看门狗会复位。

本项目曾用 GDB 回溯确认过这个现场：`z_impl_k_sem_take ← z_impl_can_send ← can_common.c:72`。

正确姿势：

```c
static void can_tx_cb(const struct device *dev, int error, void *user_data)
{
        if (error == 0) { tx_count++; }
        else            { tx_errors++; }
}
```

计数放在回调里做，主循环只负责组帧和调度，永不阻塞。

### 8.4 接收：msgq + 独立线程

一帧从"进入控制器"到"被主循环处理"，路径是这样的：

![单帧收发路径](can-tutorial/06-software-path.svg)

```c
CAN_MSGQ_DEFINE(rx_command_msgq, 8);
K_THREAD_STACK_DEFINE(rx_stack, 1024);
k_thread_create(&rx_thread_data, rx_stack, K_THREAD_STACK_SIZEOF(rx_stack),
                can_rx_thread, NULL, NULL, NULL, K_PRIO_PREEMPT(5), 0, K_NO_WAIT);
```

中断上下文只 `k_msgq_put()`，解析/计数/刷 LED 全在线程里。过滤器按 ID 精确匹配：

```c
struct can_filter filter = { .flags = 0U, .id = 0x100, .mask = CAN_STD_ID_MASK };
```

`CAN_STD_ID_MASK = 0x7FF`，标准帧 11 位全匹配。线程里再判一次 `frame.id` 作为防御，同时丢弃 RTR 帧。

### 8.5 周期与预算：把 100 ms 守住

主循环不是"睡 100 ms"，而是**补差**：

```c
uint32_t spent = k_uptime_get() - now;                     /* 本拍真正干活的时间 */
uint32_t wait  = (spent < TX_PERIOD_MS) ? (TX_PERIOD_MS - spent) : 1U;
k_sleep(K_MSEC(wait));
```

杂活（LCD、EEPROM）挤长了这一拍，睡眠就自动缩短，`0x080` 的周期不被拉长。实测稳态 `per=100ms`，单拍干活 `1 ms`（其中 LCD `1 ms`）。

#### 板子"一直在刷"是正常的：四个互不相干的周期源

上电后不用接任何东西，板子就会持续动起来，很多人第一反应是"是不是在重启"。其实这是四处独立的定时器在按各自节奏跑：

| 周期源 | 周期 | 代码位置 | 你会看到什么 |
|---|---|---|---|
| 主循环一拍 | **100 ms**（补差，不是死等） | `main.c`：`TX_PERIOD_MS 100` + `wait = 100 - spent` | `0x080 BCM_Status` 以 10 Hz 广播；LCD 按行判重刷新 |
| `[tick]` 遥测 | **2 s** | `main.c`：`(now - last_beat) >= 2000U` | 串口一行 `[tick] tx=9073(+20) per=100ms ...`；**`+20` 就是 2 s 里的 20 帧**，两个数字互为验算 |
| 看门狗 | 1000 ms 窗口，每拍喂一次 | `wdt_kick()` | 不喂就复位（`reset_cause` 会变，这点能用来分辨真假复位） |
| 状态机判超时 | **300 ms**（`NVM_PARAM_TIMEOUT_MS`，可用诊断改写） | `node_state.c`：`bcm_state_tick()` | 300 ms 收不到 `0x100 Body_Cmd` → `NORMAL → DEGRADED` |

实测（COM24，12 s 抓包，`.work\tick_period.txt`）：正好 6 行 `[tick]`，每行 `+20` 帧、`per=100ms`，`err=0 st=2`——**行数与帧数同时对得上，说明主循环没有被 LCD 或 EEPROM 拖长**。

怎么一眼区分"正常刷新"和"真在复位"：

- 正常：`*** Booting Zephyr OS ***` 和 `[bl]` 只出现一次，之后只有 `[tick]` 和 LCD 在变；
- 真复位：banner 反复出现、`[nvm] boot #` 每次 +1（例如 `boot #839 → #840`）；
- LCD 上 `TX 000123 RX 000045` 的计数每 100 ms 变一次是正常的，**变的只是数字，不是整屏重绘**（行缓存判重）。

LCD 也是同样思路：**行缓存**，内容+颜色都没变就跳过重绘（16 位 8080 并口全屏重绘是毫秒级开销）。

LED 有个硬件坑（`src/leds.c`）：74LS573 的 8 个输入接 PC8–PC15，必须**一次写整个端口**：

```c
gpio_port_set_masked_raw(led_data[0].port, 0xFF00U, ((gpio_port_pins_t)out) << 8);
gpio_pin_set_dt(&led_le, 1);
k_busy_wait(1);          /* LE 高透传，低锁存，脉宽 ≥1 µs */
gpio_pin_set_dt(&led_le, 0);
```

逐脚 `gpio_pin_set_dt()` 会让 PC14/PC15 停在复位低电平，导致 LD7/LD8 常亮——本项目实测过这个现象。

LED 语义（`leds_set()` 位掩码，**0 = 亮**，因为 Q 经 1 kΩ 接 LED 到 VDD）：

| 掩码 | 现象 | 含义 |
|---|---|---|
| LD1–LD7 | 跟 `LedMask` | 命令控制的应用执行器 |
| LD8 | 0.5 Hz 心跳 | 主循环还活着（不归命令管，`LED_APP_MASK=0x7F` 罩住它） |
| `0x00` | 全亮 | 初始化自检 |

### 8.6 LCD 版面（8 行 × 24 字符）

| 行 | 内容 | 颜色 |
|---|---|---|
| 0 | `CT117E BCM 500K` | 青 |
| 1 | `ST <状态名>` + 故障等级 | 绿=ACTIVE，其余黄 |
| 2 | `TX 000123 RX 000045` | 白 |
| 3 | `LED 01010101`（位图） | 青 |
| 4 | `SENSOR 2831 mV` | 青 |
| 5 | `LOAD 1% ERR 02` | 非 0 红 |
| 6 | `DTC 3 NVM B` | 灰 |
| 7 | `J13/J14 OPEN` | 绿 |

第 7 行是硬件提醒：看到这行就该确认跳线确实断开了。

---

## 9. 信号层：DBC、位布局与 pack/unpack

从"发 4 个固定字节"到"发信号"，是这一步的全部意义。做完之后，对端拿到的是 `Sensor_mV = 2831` 这种物理量，而不是"第 5、6 个字节是啥"。

![0x080 位布局](can-tutorial/11-signal-layout.svg)

### 9.1 DBC 是唯一事实来源

`dbc/bcm_lite.dbc`（`tools/dbc_lint.py` 做语法与位重叠校验）：

```
BO_ 128 BCM_Status: 8 BCM
 SG_ NodeState : 0|2@1+ (1,0) [0|3] "" BCM
 SG_ FaultLevel : 2|2@1+ (1,0) [0|3] "" BCM
 SG_ KeyMask : 4|4@1+ (1,0) [0|15] "" BCM
 SG_ LedMask : 8|8@1+ (1,0) [0|255] "" BCM
 SG_ TxCounter : 16|8@1+ (1,0) [0|255] "" BCM
 SG_ ErrFlags : 24|8@1+ (1,0) [0|255] "" BCM
 SG_ Sensor_mV : 32|16@1+ (1,0) [0|65535] "mV" BCM
 SG_ BusLoad_pct : 48|8@1+ (1,0) [0|100] "%" BCM
 SG_ Reserved_Status : 56|8@1+ (1,0) [0|255] "" BCM
```

`@1` 是 **Intel（小端）**：低字节在前，信号从起始位向高位生长。DBC 里 `32|16@1+` 的意思是"从 bit32 开始，长度 16，小端无符号"。

### 9.2 三个必须搞清的换算

1. **字节序**：Intel 与 Motorola 在字节内的排布相反。用 `@1` 时，`Sensor_mV = 0x0B0F`（2831）存成 `[0x0F, 0x0B]`；换成 Motorola 就是 `[0x0B, 0x0F]`，读出来是 `0x0F0B = 3851`。**这是最常见的"值差 256 倍"来源**。
2. **有符号**：`-1` 在 8 位里是 `0xFF`，解的时候要先判最高位再补码，不能直接当 `uint8_t` 用。
3. **物理值**：`physical = raw × factor + offset`。本项目全部 `factor=1, offset=0`，所以 DBC 里的物理值和原始值一样——但**代码里仍然走这个公式**，不要写死"raw 就是物理值"，将来加速度计一类信号会用到 `0.01` 这种系数。

### 9.3 代码侧：pack/unpack 与 DBC 一一对应

`app_signals.c` 是"协议的唯一实现"，且**不包含任何 Zephyr/驱动头文件**——这样它可以在 host 上单独编译验证，也不会被驱动改动牵连。

```c
void bcm_status_pack(const struct bcm_status *s, uint8_t out[BCM_STATUS_DLC]);
void bcm_status_unpack(const uint8_t in[BCM_STATUS_DLC], struct bcm_status *s);
```

改位布局的正确流程是三步，缺一步就会悄悄错位：

1. 改 `bcm_lite.dbc`；
2. 改 `app_signals.c`（以及 `.h` 里的位注释）；
3. 跑 `python tools/dbc_lint.py dbc/bcm_lite.dbc` + `app_signals_selftest()`（内置 4 组向量，pack→unpack 必须原值返回）。

**这一步的验收不在"我写了"，而在"对端能解出一样的值"**。第 12 章的 TC-P1-01 就是干这个的：节点把自己的 `0x080` 收回来、用 DBC 解包，比对 `Sensor_mV` 与内部值之差 < 120 mV。

### 9.4 负载率怎么算（别用里程表式估算）

```c
#define FRAME_BITS_WORST 130U   /* 8 字节标准帧最坏位数：含位填充余量 */
bits_per_s = frames * FRAME_BITS_WORST * 1000 / dt;
pct = ceil(bits_per_s * 100 / BITRATE_BPS);
```

用**最坏帧长**而不是理论位数，才是"够不够用"的判断依据：500 kbps 下 1 帧 130 bit ≈ 260 µs，100 ms 周期只占 0.26 %。真要做实时性分析，还要把**所有节点**的帧加起来，并考虑瞬时尖峰（多个报文同 tick 发出）。

---

## 10. 命令层与状态机：让节点"能解释自己"

### 10.1 命令语义：target / action / arg / seq

```
[0] Cmd_Target  0 NONE / 1 LED / 2 NODE_STATE / 3 DTC_CLEAR / 4 SAVE_PARAM
[1] Cmd_Action  0 OFF / 1 ON / 2 TOGGLE / 3 SET
[2] Cmd_Arg     参数（LED 用掩码，NODE_STATE 用状态值）
[3] Cmd_Seq     去重键，同一条命令重发不重复执行
```

三个设计决定值得说清楚，因为它们直接决定"能不能被测试"：

1. **seq 去重**：`can_cmd.c` 记住上一次执行的 seq，同 seq 再来直接忽略（也不回执）。没有这一条，总线重发或测试端手抖就会把同一条命令执行两遍，`TOGGLE` 类的动作会直接错乱。
2. **回执分级**：拒绝类（未知目标/动作非法/越界/忙）**每条立即回**；接受类**累计 10 条回一次**；`DTC_CLEAR` 与 `SAVE_PARAM` 立即回。这是真实 ECU 的常见折中——成功是常态，不必每帧都占带宽；异常必须马上让测试端知道。
3. **回执带状态**：`Ack_StateAfter` 把执行后的节点状态回显，测试端不必再等下一帧 `0x080` 就能判断"命令是否生效"。

> **实测得到的一个细节**：接受类计数是**全局累计**的，不按用例清零。所以自测里第 10 条命令触发回执时 `seq=0x58`（前面 `LED_EXEC` 已消耗 1 条）是**正确行为**，不是 bug。判据要写成"本窗口只回 1 条且 seq 落在 0x50…末条之间"，而不是"seq 必须等于 0x59"。

### 10.2 4 态状态机

![状态机](can-tutorial/12-state-machine.svg)

```c
enum bcm_state_id { BCM_STATE_INIT, BCM_STATE_NORMAL, BCM_STATE_DEGRADED, BCM_STATE_FAULT };
```

- **判定优先级**：bus-off > 人工强制（调试）> 命令超时 > 正常。顺序不可交换：总线都脱了，再谈"命令超时"没有意义。
- **每拍重算**，不靠事件驱动。状态是 `now` 的函数，漏帧、乱序、掉电都不会把它卡在错的地方。
- **超时用无符号差值** `(now - last_cmd)`，`k_uptime` 回卷也安全。
- **DEGRADED 下 LED 保持现值**，不是熄灭。车身件降级时执行器应该停在安全位置，而不是黑屏。

状态进出都打一条日志并落 DTC：

```
[state] NORMAL -> DEGRADED
[dtc] new 0x0001 at slot 0
```

### 10.3 `err_flags`：一次把"哪里坏了"说清

`ErrFlags` 每拍重建，是本项目最实用的一字节：

| bit | 含义 | 触发条件 |
|---|---|---|
| 0 | TX 错误 | `tx_errors > 0` |
| 1 | 命令超时 | 状态 == DEGRADED |
| 2 | 总线 bus-off | `can_state == CAN_STATE_BUS_OFF` |
| 3 | NVM 校验失败 | `g_nvm_bad` |
| 4 | 传感器贴轨 | `< 20 mV` 或 `> 3280 mV` |

上板实测（电位器拧到底）：`mv=3300` → bit4 置位 → 报 DTC `0x0004`。这不是故障，是"电位器到顶"的正常映射，但**必须能被看出来**，否则现场只会看到"有个 DTC"。

---

## 11. 可靠性：NVM 双副本、DTC、看门狗、复位原因

![EEPROM 布局](can-tutorial/13-nvm-layout.svg)

本板能用的非易失存储只有 **U2 M24C02（2 Kbit = 256 B，`0x50`）**。SPI NOR 那条路在这块板子上走不通：实板 V1.1 没装 U9；就算装了，PB12/PB15 也已被两路 ADC 占用。

### 11.1 256 B 怎么分

| 地址 | 大小 | 内容 | 说明 |
|---|---|---|---|
| `0x00` | 32 B | 参数块 A | `magic + ver + len + seq + crc16 + 业务字段` |
| `0x20` | 32 B | 参数块 B | A 的副本，**轮换写**，任一块 CRC 通过即可用 |
| `0x40` | 64 B | DTC 表 | 8 条 × 8 B：`code/status/count/first_tick` |
| `0x80` | 64 B | 事件日志 | 16 条 × 4 B 环形区 |
| `0xC0` | 16 B | 启动记录 A | `magic + boot_count + reset_cause + crc16` |
| `0xD0` | 16 B | 启动记录 B | 与 A 轮换 |
| `0xE0` | — | 自测 scratch | 仅 `CONFIG_APP_SELFTEST` 用，排队跨复位阶段 |
| `0xF0` | 4 B | 哨兵 | 自测写读校验 |

### 11.2 三条写策略 + 一条硬件约束

1. **变化才写**：值没变就不发起写。（实测：20 次同值写入 → 0 次落盘，`writes=20/20` 与 `+0` 两个判据都验了）
2. **写在线程里**：页写 `tWR ≈ 5 ms`，整块重写 20 ms+，放主循环必然把 100 ms 周期挤长。主循环只改 RAM 并置脏，`k_sem_give(nvm_wake)` 唤醒 NVM 线程。
3. **双副本轮换**：写 B 时 A 仍有效，写到一半掉电也还有一份能用。
4. **页间必须间隔**：AT24C02 页大小 **8 B**，跨页写会回卷覆盖页首；连续两页不加延时，第二页会收到 **NACK（`-EIO` / −5）**。这一条是自测里真踩出来的——第一次跑跨复位阶段时 `scratch` 写失败，就是因为它紧跟在上一次页写后面。

### 11.3 自测揪出的三个真 bug

这三个 bug 的共同点是：**不看日志永远发现不了，功能"看起来"是好的**。

**bug 1：NVM 线程被自己的信号量初始化踢死**

- 现象：`nvm_param_set()` 之后 `param_save()` 一次都没执行，参数槽 B 永远是 `FF`，槽 A 永远是首次上电的默认值。
- 根因：`K_THREAD_DEFINE` 启动阶段就把线程跑起来，它先 `k_sem_take(&nvm_wake)` **挂进等待队列**；随后 `nvm_init()` 里再 `k_sem_init(&nvm_wake, 0, 1)`，**重建等待队列把线程摘掉了**——线程活着，但再也不会被唤醒。
- 修复：`K_SEM_DEFINE(nvm_wake, 0, 1)`，删掉运行期的 `k_sem_init()`。
- 验证：`saved slot B seq 1` → 复位后 `params loaded (slot B, seq 17)`。

**bug 2：boot record 的 CRC 把自己算进去了**

- 现象：`boot #1` 永远不变，掉电计数形同虚设。
- 根因：`boot_crc()` 覆盖 `[0,10) + [12,16)`，而 `crc` 字段位于 offset 8–9，**CRC 覆盖了自身**，写入的校验值依赖上一次的校验值，下次上电必判无效 → 计数从 0 重来。
- 修复：改为覆盖 `[0,8) + [10,16)`（对照 `param_crc()` 的 `[0,8) + [10,32)` 本来是对的，属于同类函数的转录错误）。
- 验证：连续复位 `boot #2 → #4`，最终 `boot #19`。

**bug 3：连续页写没有间隔，scratch 写不进去**

- 现象：`STAGE-ARM FAIL e1=0 e2=-5`——第一块写成功，第二块返回 `-EIO`。
- 根因：AT24C02 每次页写后进入 5 ms 内部写周期，此期间任何访问都 NACK。
- 修复：两次写之间 `k_msleep(6)`。
- 验证：`12/12 STAGE-ARM PASS`。

### 11.4 看门狗与复位原因

```c
CONFIG_IWDG_STM32_INITIAL_TIMEOUT=1000   /* 1 s */
```

规则只有一条：**只在主循环末尾喂狗**，任何一处 `wdt_kick()` 之外的喂狗都会让"卡死检测"失效。自测里用 `st_wdt_block` 停喂狗，验证 1 s 内真的复位。

复位原因从 RCC 标志映射：

| 值 | 含义 | 怎么造出来 |
|---|---|---|
| 1 | WDT | 停喂狗 |
| 2 | SOFTWARE | OpenOCD `reset run` / `NVIC_SystemReset()` |
| 3 | PIN | 按复位键 |
| 4 | POR/BOR | 拔电再上电 |

**这一条的意义**：如果只看"复位了"，你永远分不清是狗咬的、还是调试器按的。P2-05 能成立，前提是能区分 `reset_cause=1` 与 `=2`。

### 11.5 DTC 策略

```c
#define DTC_CMD_TIMEOUT  0x0001U   /* 300 ms 内没收到 0x100 */
#define DTC_BUS_OFF      0x0002U   /* 进入 bus-off */
#define DTC_NVM_CRC      0x0003U   /* 参数双副本都校验失败 */
#define DTC_SENSOR_RANGE 0x0004U   /* AO1 贴轨 */
```

- **首次出现才落盘**（一次页写），重复出现只加计数——否则一条持续故障会把 EEPROM 写穿。
- 每个 DTC 占一个槽，带 `status`（bit0 当前 / bit1 历史）、`count`、`first_tick`。
- 清 DTC 走命令 `target=3`，清完必须能验证"再读为空"（自测 TC-P2-07 就是这么做的）。

---

## 12. 单板回环自测：不外连线把 P1/P2 全跑一遍

外部闭环在物理层卡死后（§7.3），改用**控制器内部自环 + 片内虚拟对端**做验收：不接收发器、不接总线、不接 PCAN。

![单板回环](can-tutorial/14-loopback-selftest.svg)

### 12.1 原理：把"PC 测试端"搬进芯片

`CONFIG_APP_CAN_LOOPBACK=y` 让 M_CAN 把自己发出的帧收回自己的 RX FIFO。于是：

```
发 0x100（虚拟对端） → 自己收回 → 过滤器 → 回调 → msgq
   → 主循环解析执行 → 发 0x081 回执 / 0x080 状态
   → 又被自己收回 → 自测回调统计 seq / result / 帧数
```

这一圈跑通，等价于 `tools/p1_check.py` 那台 PC 干的事，全部在片内完成。构建：

```
west build -p always -d build\ct117e_selftest -b nucleo_g431rb ^
  applications\stm32g4\ct117e_can_node -- ^
  -DCONFIG_APP_CAN_LOOPBACK=y -DCONFIG_APP_SELFTEST=y
```

`Kconfig` 里 `APP_SELFTEST` 显式 `depends on APP_CAN_LOOPBACK`，防止"忘了开回环却以为在测"。

### 12.2 12 个运行期用例

| # | 用例 | 判据 |
|---|---|---|
| 1 | P1-01 PERIOD | 1 s 内 9–11 帧 `0x080`；同时把自家状态帧按 DBC 解回来，回收 ≥9 帧且 `Sensor_mV` 差 < 120 mV（顺带验"组帧→解帧"位布局一致） |
| 2 | P1-02 LED_EXEC | `SET 0x0F` 后 `led_mask == 0x0F`（命令真的被执行，不要求立即回执） |
| 3 | P1-03 ACK_BATCH | 10 条不同 seq 的 `SET 0x55` → 掩码生效、本窗口只回 1 条、`result=ACCEPTED` |
| 4 | P1-03b DEDUP | 同 seq 连发 5 次 → 掩码不变、ack 不增 |
| 5 | P1-04 BAD_TGT | `target=0x7F` → 立即 `UNKNOWN_TARGET`，LED 不变 |
| 6 | P1-05 TIMEOUT | 停发命令 → `DEGRADED`、`fault_level=WARN`、`err_flags & CMD_TIMEOUT`、LED 保持 |
| 7 | P1-06 RECOVER | 发心跳命令 → ≤2 帧回到 `NORMAL`，err bit1 清零 |
| 8 | P1-07 KEY_EVT | 注入 24 个按键边沿（4 键 × 3 次按下/抬起）→ 出 24 帧 `0x082` |
| 9 | P2-07 DTC_3 | 清空后注入 `CMD_TIMEOUT / BUS_OFF / NVM_CRC` → `dtc_count()==3` |
| 10 | P2-08 WAMP | 20 次真变化 → 恰好 20 次参数落盘；再 20 次同值写 → 0 次 |
| 11 | EE_RW | EEPROM `0xF0` 写 4 B 哨兵并读回（区分"写不进"与"跨复位丢"） |
| 12 | STAGE-ARM | 双副本写有效后故意写坏 A 槽，并把 `scratch=1` 排入下一阶段 |

### 12.3 三个跨复位阶段：靠 EEPROM 里的"接力棒"

![跨复位](can-tutorial/15-cross-reset.svg)

复位会清掉所有 RAM，所以跨复位用例必须把"下一步该验什么"写进 EEPROM。`selftest_boot_stage()` 在 `nvm_init / dtc_init / boot_record` 之后调用，读 `0xE0`：

| scratch | 验什么 | 判据 | 之后 |
|---|---|---|---|
| 1 | TC-P2-04 副本切换 | `!g_nvm_bad && nvm_active_slot()==1` | 双槽擦成 `0xFF`，scratch=2 |
| 2 | TC-P2-01 双槽失效回落 | `g_nvm_bad`、默认值（timeout=300/led=00）、`dtc_count()>=1` | scratch=3，停喂 IWDG |
| 3 | TC-P2-05 看门狗复位 | `reset_cause==1`、`boot_count` 递增 | scratch=0xFF，恢复正常启动 |

### 12.4 实板结果（2026-12-07，COM24，115200）

```
[st] ack filter id=1
[st] stat filter id=2
[st] key filter id=3
[st] start: loopback + in-chip peer, 12 cases
[st] 1/12 P1-01 PERIOD  PASS  9f/s 0x080=9 mv=2831
[st] 2/12 P1-02 LED_EXEC PASS  led=0F
[st] 3/12 P1-03 ACK_BATCH PASS  led=55 ack=1 seq=58
[st] 4/12 P1-03b DEDUP  PASS  led=55 ack=+0
[st] 5/12 P1-04 BAD_TGT PASS  ack=1 res=1
[st] 6/12 P1-05 TIMEOUT PASS  st=2 fl=1 err=02
[st] 7/12 P1-06 RECOVER PASS  st=1 frames=2
[st] 8/12 P1-07 KEY_EVT PASS  24/24 frames
[st] 9/12 P2-07 DTC_3   PASS  dtc=3
[st] 10/12 P2-08 WAMP   PASS  writes=20/20
[st] 11/12 EE_RW        PASS  w=0 r=0 A55A1234
[st] 12/12 STAGE-ARM    PASS  A 槽已写坏, scratch=1
[st] RESULT 12/12 ALL PASS
[st] TC-P1-08: 以上全部在 loopback 构建下完成，不依赖外部 PHY
```

> **复跑一致性**：清掉临时调试打点后整链又跑了一遍，仍是 `RESULT 12/12 ALL PASS`，阶段链走到 `boot #24 → #26`（其中 #26 是 `reset_cause=1` 的看门狗复位）。两次唯一的差别是电位器位置——第二次拧到底，`mv=3300`，于是 `P1-05` 的 `err_flags` 变成 `12`（bit1 超时 + bit4 传感器贴轨）；判据只看 bit1，仍然 PASS。


紧接着三次复位（阶段链）：

```
*** Booting Zephyr OS build 25851fa15cdc ***
[nvm] params loaded (slot B, seq 237, timeout 300 ms)
[nvm] boot #17 reset_cause=2
[stg] TC-P2-04 PASS: A 槽已写坏, 启动读到 slot=B (timeout=300)
[stg] TC-P2-01 armed: 双槽已擦成 FF, 复位验证回落默认
---
[nvm] params DEFAULTED (slot A, seq 0, timeout 300 ms)
[nvm] boot #18 reset_cause=2
[stg] TC-P2-01 PASS: nvm_bad=1 defaults(timeout=300 led=00) dtc=4
[stg] TC-P2-05 armed: 停止喂狗, 预期 1 s 内 IWDG 复位
---
[nvm] params loaded (slot A, seq 0, timeout 300 ms)
[nvm] boot #19 reset_cause=1
[stg] TC-P2-05 PASS: reset_cause=1(1=WDT) boot=#19
[stg] cross-reset stages complete (P2-01/P2-04/P2-05)
```

### 12.5 这套自测能证明什么、不能证明什么

这一节比上面所有 PASS 都重要，因为它决定了你汇报时的**边界**。

**能证明**（且都已实测）：
- 位定时、过滤器、中断 → msgq → 线程调度这条链路；
- `pack/unpack` 与 DBC 位布局一致（按 DBC 解回来与内部值比对）；
- 命令解析、seq 去重、回执策略（立即/累计 10 条）；
- 4 态状态机与超时降级/恢复；
- DTC 落盘与跨复位保留；
- NVM 双副本轮换、CRC 校验、掉电默认值回落、参数写入次数；
- 看门狗真的能复位，且复位原因可区分；
- 按键边沿 → `0x082` 事件路径（**注入电平**，不是物理按键）。

**不能证明**（必须等真总线）：
- 收发器供电与电平兼容性、CANH/CANL 极性、终端电阻、线束短路；
- 真实总线上的仲裁、ACK、错误帧、bus-off 恢复；
- 与第三方节点（PCAN/其他 ECU）的互操作。

**必须人工做、套件内没有的两条**：
- **P2-03 保存中拔电**：写参数的一瞬间断 VCC，重启后应回落默认并报 NVM_CRC；
- **P2-06 复位键 → PIN**：按板上复位键，`reset_cause` 应为 3。

> 汇报时的正确说法：「单板回环 + 片内虚拟对端，12 个运行期用例与 3 个跨复位阶段全部 PASS；物理层待新收发器到货后另行验证。」——而不是「CAN 通了」。

### 12.6 正式固件在没有总线时长什么样（别被吓到）

烧正式版（`build\ct117e_can_node`）但不接任何总线，完整启动日志是这样（COM24，2026-12-07）：

```
[sig] selftest PASS (4 vectors)
[key] idle raw B1=1 B2=1 B3=1 B4=1
[nvm] params loaded (slot B, seq 23, timeout 300 ms)
[nvm] boot #28 reset_cause=2
[bcm] boot=28 reset_cause=0x02 nvm=OK
[can] rx filter id=0, bitrate=500000
[can] after start: state=0 txerr=0 rxerr=0 coreclk=170000000
[wdt] iwdg 1000 ms
[pad] idle n=20000 tx_low=0 tx_edges=0 rx_low=0 diff=0
[can] state=0 tx_err=0 rx_err=0
[state] INIT -> NORMAL
[dtc] new 0x0004 at slot 3
[can] txcb err=-114 (0xFFFFFF8E) total=1
[state] NORMAL -> DEGRADED
[tick] tx=0(+0) per=0ms work=25ms lcd=22ms rx=0 err=12 st=2 nvm=1 dtc=4 mv=3300
[tick] tx=0(+0) per=0ms work=0ms lcd=0ms rx=0 err=32 st=2 nvm=1 dtc=4 mv=3300
```

逐行读，这 16 行就是一张自检表：

| 行 | 说明 | 判断 |
|---|---|---|
| `[sig] selftest PASS` | `app_signals_selftest()` 用 4 组 DBC 向量验位布局 | 信号层一致 |
| `[key] idle raw B1..B4=1` | 按键上拉，未按下为 1 | 输入电路正常 |
| `params loaded (slot B, seq 23)` | A/B 双副本里 B 的 seq 更大 | NVM 工作 |
| `boot #28 reset_cause=2` | 第 28 次启动，这次是调试器复位 | 启动记录有效 |
| `[can] rx filter id=0` | 过滤器注册成功 | 驱动就绪 |
| `coreclk=170000000` | 内核时钟 170 MHz | 时序计算的前提成立 |
| `[wdt] iwdg 1000 ms` | 看门狗已开 | 1 s 不喂就复位 |
| `[pad] idle ... diff=0` | 空闲时 TX/RX 同相、无翻转 | 引脚没被外部拽住 |
| `[state] INIT -> NORMAL` | 第一拍按"有命令"初始化 | 状态机起转 |
| `[dtc] new 0x0004` | 电位器拧到底，贴轨 | 传感器判据生效 |
| `txcb err=-114` | 无 ACK，控制器报发送失败 | **物理层缺失的直接证据** |
| `NORMAL -> DEGRADED` | 300 ms 没收到 `0x100` | 超时降级生效 |
| `tx=0 ... err=12 st=2` | 一帧没发出去、错误在涨、状态=2 | 与上面全部吻合 |

所以 `tx=0`、`err` 每拍 +1、`st=2` **不是 bug**，而是"总线不存在"时本该有的样子。反过来看，这一屏日志恰好把 `err_flags`、状态机、DTC、NVM、看门狗全证明了一遍——**没有示波器也能读出系统在干什么**，这正是遥测日志的价值。

> 单区（boot + 应用）这套也一样：跳转进应用后 300 ms 内收不到 `0x100`，状态机照样 `INIT → NORMAL → DEGRADED`，LCD 停在 DEGRADED。**DEGRADED 是"没接总线"的正常结论，不是跳转失败**；判断跳转成功要看 `[bl] jump -> app` 之后应用自己的 `[lcd] / [nvm] / [uds]` 有没有出现。周期刷新本身见 §8.5。


---

## 13. 闭环调试六步法

这套流程的价值在于：**每一步只验证一层，失败就能立刻定位**。不要一上来就接总线。

### 第 0 步：只编译，先看资源

```powershell
$env:ZEPHYR_SDK_INSTALL_DIR='C:/Users/xiao1/zephyr-sdk-1.0.1'
west build -p always -d build\ct117e_can_node -b nucleo_g431rb applications\stm32g4\ct117e_can_node
```

当前基线（2026-12-07）：

| 构建 | FLASH | RAM |
|---|---|---|
| `build\ct117e_can_node`（正式） | **62,476 B（47.67 %）** | **11,328 B（34.57 %）** |
| `build\ct117e_selftest`（自测） | **67,352 B（51.39 %）** | **11,392 B（34.75 %）** |

零 warning（仅 Zephyr 自带 `__ASSERT() statements are globally ENABLED` 的 CMake 提示）。

### 第 1 步：不接总线，只读 `g_stage`

```powershell
openocd -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg `
  -c "adapter speed 1000" -c "init" -c "halt" -c "mdw <g_stage 地址> 1" -c "exit"
```

`g_stage = 7` 且 `g_can_clock = 0x0A21FE80`（170 MHz）→ 初始化和时钟都对。`95/96/97/98/99` → 直接跳到对应章节查。

### 第 2 步：读回 NBTP，验证时序

```powershell
# FDCAN1 基址 0x40006400，NBTP 偏移 0x1C
-c "mdw 0x4000641C 1"    # 期望 0x12019314
```

拿到值自己反算一遍：

```
NBRP   = (nbtp >> 16) & 0x1FF   → +1 = prescaler
NTSEG1 = (nbtp >>  8) & 0xFF    → +1 = 段 1
NTSEG2 =  nbtp        & 0x7F    → +1 = 段 2
tq     = 1 + (NTSEG1+1) + (NTSEG2+1)
rate   = 170000000 / prescaler / tq
```

### 第 3 步：内部 loopback —— 把"软件"和"硬件"彻底切开

这是整个流程里**最重要的一步**，现在已经升级成一个可复用的自测套件（第 12 章）：

```
west build -p always -d build\ct117e_selftest -b nucleo_g431rb ^
  applications\stm32g4\ct117e_can_node -- -DCONFIG_APP_CAN_LOOPBACK=y -DCONFIG_APP_SELFTEST=y
```

- 通过（`RESULT 12/12 ALL PASS`）→ 控制器、过滤器、回调、msgq、时序、时钟、信号层、状态机、NVM **全部无罪**，问题一定在 PHY / 接线 / 终端。
- 不通过 → 别碰硬件，回去看具体哪一条 FAIL，它已经告诉你死在哪一层。

### 第 4 步：listen-only —— 只看不说

把 mode 改成 `CAN_MODE_LISTENONLY`，PCAN 持续发帧。此时板子不会 ACK、不会报错、不会影响总线，只被动收。

**判据**：

- `rx_count` 增长 → 物理层通了，问题在发送方向（ACK、TXD）。
- `rx_count = 0` 但 `REC` 快速涨到 250 以上（`ECR = 0x0000ff00`）→ **能看到边沿但帧全错**，查 CANH/CANL 极性、波特率、采样点。
- `REC = 0` 且 PSR 无活动 → 根本没看到边沿，查线、查收发器供电。

### 第 5 步：强制 GPIO —— 判断引脚死活

当怀疑"PA12 是不是被烧了"，别猜，直接写寄存器：

```
MODER  ← PA12 设为输出
ODR    ← PA12 拉高
读 IDR bit12
```

本项目实测：`MODER = 0xa9a9ffff`、`ODR = 0x1100` 后读回 `IDR = 0xdf00`，bit12 仍为 0；再加内部上拉 `PUPDR = 0x65040000`，读回 `IDR = 0x5f00`，还是 0 —— 说明 PA12 被**外部低压硬拽**。

然后拔掉 PA12→TXD 那根线，再读，bit12 变 1 —— **PA12 完好，是外部 TXD 把线拉死了**。

这一招 30 秒就能把"MCU 引脚坏"和"外部器件坏"分开，比换板子试快得多。

### 第 6 步：接上 PCAN，跑闭环

```powershell
python applications\stm32g4\ct117e_can_node\tools\p1_check.py --duration 15
```

判据：

| 脚本返回 | PCAN TX/RX | 板端 TX/RX | 结论 |
|---|---|---|---|
| 0 | TX↑ RX↑ | 双涨 | 闭环成功 |
| 3 | TX↑ RX=0 | tx=0 | 板端没发出去（PHY/接线） |
| 3 | TX↑ RX=0 | tx↑ rx=0 | 板端在发但没人收（极性/终端/波特率） |
| 2 | — | — | PCAN 打不开（驱动/占用） |

---

## 14. 故障案例库（都是本项目真实踩过的）

### 案例 1：`can_send` 传 NULL 导致主循环卡死

- **现象**：程序跑起来 LCD 不刷新，GDB 一停就停在信号量等待。
- **定位**：回溯 `z_impl_k_sem_take ← z_impl_can_send ← can_common.c:72`。
- **原因**：`callback = NULL` 走默认回调 + `K_FOREVER` 等发送完成，总线无 ACK 时永不返回。
- **修复**：改非阻塞回调 `can_send(..., K_NO_WAIT, can_tx_cb, NULL)`。

### 案例 2：TX/RX 接反，两个推挽输出对打

- **现象**：收发器侧 TXD/RXD 只有 **1.5 V**（正常空闲应为 VCC 电平）。
- **定位**：万用表测静态电平，1.5 V 是两个输出一高一低对打的典型值。
- **原因**：PA11/PA12 与 RXD/TXD 交叉接错。
- **修复**：改回 PA12→TXD、PA11←RXD，恢复 3.3 V。
- **教训**：**1.5 V 这种"中间值"几乎必然是对打**，发现后要立刻断电，长时间对打会烧引脚。本项目这片收发器的 TXD 就是在这之后对地短路的。

### 案例 3：PA12 被外部拉死（TXD 对地短路）

- **现象**：板端 `tx_count = 0`、`tx_errors` 猛涨，PA12 静态不是 3.3 V。
- **定位**：强制 GPIO 测试（§13 第 5 步），PA12 拉不高；拔掉 TXD 线后恢复。
- **原因**：收发器 TXD 输入对 GND 短路，总线被长期拉在 dominant。
- **修复**：换模块。PA12 引脚本身完好。

### 案例 4：位定时算错 1.16 %

- **现象**：PCAN `TX=100 / RX=0`，板端 `rx_count=0`、`tx_errors` 增长，`ECR = 0x80`（TEC=128, passive）。
- **定位**：读回 `NBTP` 按公式反算，发现是 172 tq 而非 170 tq。
- **原因**：误把寄存器值（已减 1）当成段长，导致请求值多加了 1。
- **修复**：改回 `phase_seg1 = 148 / phase_seg2 = 21`，170 tq，精确 500.000 kbps。

### 案例 5：CANH / CANL 接反

- **现象**：对调后 PCAN 立刻进 bus-off。
- **原因**：逻辑全反相，CRC 全错，节点互相报错直到脱离。
- **判据**：**接反的那一组必然导致 bus-off，正确的那一组至少能进 error-active**。这是个很快的二分判据。

### 案例 6：PCAN 驱动没装对

- **现象**：设备管理器显示 `XCAN-USB` + 黄色感叹号，`CM_PROB_FAILED_INSTALL`，`PCANBasic.dll` 不存在。
- **修复**：装 PEAK 官方驱动，装完应显示 `PCAN-USB`、`Class=CAN-Hardware`、`CM_PROB_NONE`，并在 `C:\Windows\System32\PCANBasic.dll`。
- **注意**：安装需要管理员权限，且在交互式桌面点 UAC；命令行 `Start-Process -Verb RunAs` 在无桌面会话里会被取消。

### 案例 7：收发器模块 RXD 对地击穿（只适用于当时那一片模块）

- **现象**：换新模块后仍然 `tx=0`、TEC 冲 128、`can_send` 返回 −11/−114；总线 0 帧 0 错误帧。
- **定位**：万用表通断 → 模块 **GND 与 RXD 短路**；再量 VCC–GND 得 **8 V 多**（板子只能给 3.3 V）。
- **原因**：此前 1.5 V 对打 + 线束把 PA11/PA12 并在一起，把模块输出级打穿；坏模块又反过来把 VCC 网络拉到异常电压。
- **教训**：**先量通断再上电**。模块坏了不是"换个模块试试"这么简单，它会把板子的电源也拖下水。
- **后续（2026-12-07）**：换第三片 SN65HVD230 后，模块本体是好的（PA11 跟随 PA12、驱动与接收侧都正常），但双节点仍不通。**别把这条当成"这类模块都坏"**，真正卡住的是模块端子到 DB9 的连线，见 §24。

### 案例 8：NVM 线程被自己的信号量初始化踢死

- **现象**：参数永远不落盘，但 `nvm_write_count()` 在涨（那是 DTC 在写）。
- **定位**：加打印发现 `param_save()` 一次没进。
- **原因**：`K_THREAD_DEFINE` 先跑，线程 `k_sem_take` 挂进等待队列；`nvm_init()` 又 `k_sem_init()` 重建队列，把它摘掉了。
- **修复**：`K_SEM_DEFINE` + 删运行期 init。
- **教训**：**内核对象的"定义"和"初始化"只能有一次**，混用 `K_SEM_DEFINE` 与 `k_sem_init` 是经典陷阱。

### 案例 9：EEPROM 连续页写 NACK

- **现象**：`STAGE-ARM FAIL e2=-5`，第一块写成功第二块失败。
- **原因**：AT24C02 页写后有 5 ms 内部写周期，期间访问返回 NACK。
- **修复**：页间 `k_msleep(6)`。
- **教训**：EEPROM 的 `tWR` 不是"建议值"，是**必须等**的硬约束；驱动封装里应该内建，不要指望调用方记得。

---

## 15. 岗位视角：车载 MCU + RTOS 技术栈对照

前 14 章解决的是"能通、能解释"。这一章回答另一个问题：**通的这一层，在车载岗位的技术栈里排第几层，上面还压着什么。**

> 本章的能力项来自行业岗位要求与学习路线的整理材料，属于"行业口径"。
> 但表里"本项目现状"一列的每一条，都能在源码或实测记录里找到对应；找不到对应的，一律写"未开始"，不拿"了解过"充数。

### 15.1 能力栈：五层，每层得拿得出证据

![车载 MCU 能力栈](can-tutorial/08-capability-stack.svg)

这张图说明一件容易被忽略的事：**"会 CAN"不是一个点，是两层。**

- **L1 外设 + RTOS** 是地基。地基不实的典型表现：LCD 刷屏把主循环拖住、中断里做重活、队列满了不知道丢帧。
- **L2 CAN 数据链路** 是现在这一层。产出是"帧能进出、时序对、错误状态看得懂"。
- **L3 信号层与可靠性** 才是**分水岭**。L2 只证明你会用控制器；L3 之后你才有"ECU"的样子：报文有语义、超时有对策、故障有记录、掉电有保护。
- **L4 诊断与升级** 是加分项，也是最能体现工程完整度的一项。
- **L5 架构与业务** 不是靠这个项目"做"出来的，是靠"能把自己的代码映射进去"讲出来的。

### 15.2 岗位要求逐条对照（2026-12-07 更新）

| # | 行业要求（要点） | 本项目现状 | 差距与下一步 |
|---|---|---|---|
| 1 | 独立完成外设开发、多任务调试 | ✅ `ct117e_board_test` 里 LCD 8080 并口、74LS573 锁存、ADC（2 路）、频率捕获、I2C（AT24C02 + MCP4017）、USB CDC 全部独立跑通 | 无。CAN 应用直接复用了 LCD/LED 驱动。**SPI NOR 例外**：实板 V1.1 未装 U9 |
| 2 | 车载通信（重点 CAN）：仲裁、帧格式、位时序、采样点、终端、错误状态、bus-off | ✅ 位时序可算可读回（`NBTP=0x12019314`，500.000 kbps，87.65 %）；TEC/REC 与 bus-off 恢复在代码里；**P1 信号层已落地** | 物理层闭环待新收发器（模块 RXD 击穿，已定位）；CAN FD 用同一颗 FDCAN 就能开 |
| 3 | 按 DBC 解析信号：字节序、符号、缩放、超时与异常数据 | ✅ `dbc/bcm_lite.dbc` + `app_signals.c` + `tools/dbc_lint.py`；TC-P1-01 实测"组帧→解帧"一致（`mv=2831`，差 < 120 mV）；超时 → DEGRADED（TC-P1-05） | 补更多信号类型（有符号、factor≠1）；把 DBC 换成更接近真实车型的一份 |
| 4 | 收不到报文时分层排查 | ✅ **本项目最强项**：六步法 + 9 个真实案例，每层都有可观测手段（PA12 电平、NBTP 读回、ECR、loopback、listen-only） | 缺的是"更多故障模式样本量" |
| 5 | 诊断与 Bootloader：UDS / ISO-TP / Flash 分区 / 镜像校验 | ⚠️ 只做了 DTC 这一块（4 个码、落盘、可清）；UDS 服务未开始 | P3（0x10/0x22/0x19/0x14），先只读不写 |
| 6 | AUTOSAR Classic：SWC/RTE/BSW、MCAL、COM/DCM/DEM | ❌ 未开始，且**不建议现在学** | 先把 P3 做完，再花一周做"代码→AUTOSAR 分层"的映射图（§15.4 已有映射表） |
| 7 | 可靠性、休眠唤醒、故障处理：看门狗、复位原因、故障记录、NVM、超时降级 | ✅ **P2 已落地并实测**：NVM 双副本 + CRC、DTC 8 槽、IWDG、复位原因映射、DEGRADED 降级；TC-P2-01/04/05/07/08 全 PASS | 休眠唤醒（P5）未开始 |
| 8 | 工程规范与工具：MISRA、ASPICE、26262 定位；Git / CMake / 抓包 | ⚠️ 工具链具备：Zephyr + west + CMake + OpenOCD 全流程，Git 在用；python-can + cantools 能抓包发帧 | MISRA/ASPICE 属认知项；工具侧用 §15.5 的替代方案补 CANoe 空缺 |
| 9 | 业务方向：车身 / BMS / 电驱 | ✅ **已锁车身**：按键=输入、LED=执行器、LCD=仪表、CAN=对话，就是一台缩小版 BCM | BMS/电驱需功率级硬件，短期不现实 |

一句总结：**第 1、2、3、4、7 项已经有硬证据，第 5 项是下一个分水岭，第 6、9 项取决于目标岗位。**

### 15.3 从 demo 到车规：技术缺口清单

| 要补的东西 | 落地方式 | 过门标准 |
|---|---|---|
| 诊断 | ISO-TP + UDS 的 `0x10/0x22/0x19/0x14` | 能手算多帧请求的 PCI/SN/FS，并解释任意 `0x7F` 的 NRC |
| 刷写 | Bootloader + `0x34/0x36/0x37` | 三个破坏性用例全过：传输中断、CRC 错、擦写中掉电 |
| 网络管理 | 休眠唤醒、NM 报文、总线睡眠检测 | 用电流表证明休眠电流下降，唤醒后通信自动恢复 |
| 实时性 | 总线负载率统计、任务优先级与最坏响应时间 | 能报出 500 kbps 下的实际负载率与余量（`BusLoad_pct` 已有一半） |
| CAN FD | BRS、64 字节、CRC17/21 | G431 硬件支持，DTS 开 FD 即可；注意与经典 CAN 混跑 |

**顺序上的硬约束**：信号层和可靠性（P1、P2）必须先于诊断（P3）。诊断用例失败时，如果信号层有超时抖动、NVM 还会丢数据，你根本分不清是 ISO-TP 流控错了还是底层没送到。

### 15.4 深挖路线

![深挖路线](can-tutorial/09-roadmap.svg)

P1 与 P2 已经**做完并实测**（本文第 9–12 章），接下来按 P3 → P4 → P5 推进。每个阶段的详细任务分解见 [`docs/CT117E-CAN节点-P1P2执行计划.md`](CT117E-CAN节点-P1P2执行计划.md)。

**本工程 → AUTOSAR 的位置映射**（不写一行 AUTOSAR 代码也能做）：

| 本工程里的东西 | 对应 AUTOSAR 里的位置 |
|---|---|
| FDCAN 寄存器操作、时钟、引脚 | MCAL（`Can` / `Mcu` / `Port`） |
| `can_send` / `can_receive` 的封装与缓冲 | CAN 驱动 + `CanIf` |
| `app_signals.c` 的 pack/unpack | `PduR` + `Com` |
| 周期发送与线程调度 | `Rte` / `SchM` / OS Task |
| `dtc.c` | `Dem` |
| `nvm.c` | `NvM` |
| LCD / 按键 / LED | `IoHwAb` |
| （P3 之后）UDS 服务 | `Dcm` |

### 15.5 没有 CANoe 的工具链替代

| 需求 | 免费用法 | 与 CANoe 的真实差距 |
|---|---|---|
| 抓包、发单帧、看错误帧 | PCAN-View（随驱动装） | 基本够用 |
| 周期报文仿真、信号级收发 | `python-can` + `cantools`（本项目 `tools/p1_check.py`） | 没有图形面板，改参数要改代码 |
| 自动化测试报告 | pytest + 上面几件拼起来（或片内自测套件） | 这正是 CANoe 最值钱的部分 |
| 诊断控制台 | `udsoncan` + `can-isotp` | 没有现成的服务序列管理 |

### 15.6 表述边界：学习项目就说学习项目

| 可以写 | 不要写 | 推荐句式 |
|---|---|---|
| 在 STM32G431 上实现 BCM-lite：DBC 信号层、4 态状态机、DTC、双副本 NVM、IWDG | "量产项目"、"车载 ECU 开发经验" | "台架学习项目：…" |
| 单板回环 + 片内虚拟对端，12 用例 + 3 跨复位阶段全 PASS | "CAN 总线闭环已验证" | "软件全链路已验证；物理层待收发器更换后验证" |
| 用 loopback / listen-only / 强制 GPIO 逐层定位到收发器故障 | "负责整车 CAN 网络设计" | "独立完成从物理层到应用层的排障" |
| 基于 DBC 的信号打包/解包，位布局与对端一致 | "熟悉 AUTOSAR 通信栈" | "按 AUTOSAR 分层理解并映射自研模块" |

一个判断标准：**你说的每句话，都要能在源码、抓包记录或测试记录里找到证据。** 找到的，放开写；找不到的，删掉。

---

## 16. 自检清单、复用清单与参数速查

### 16.1 出问题时的五分钟自查

```
□ PA12 空闲是不是 3.3 V？          不是 → 线接反 / 收发器 TXD 坏（强制 GPIO 验证）
□ 模块 VCC–GND、RXD–GND 通断？      短路 → 模块已坏，先别上电
□ J13 / J14 断开了吗？              LCD 第 7 行应显示 J13/J14 OPEN
□ 断电测 CANH–CANL 是 60 Ω 吗？     120 Ω → 只有一端终端；40 Ω → 多接了一个
□ g_stage 是 7 吗？                 95/96/97/98/99 → 查对应初始化步骤
□ NBTP 读回是多少？                 反算 tq 和速率，误差 < 0.1 %
□ ECR 的 TEC / REC 各是多少？       TEC=128 → 无 ACK；REC=255 → 帧全错
□ 跑 selftest 是 12/12 吗？         不是 → 别碰硬件，按 FAIL 的那条查软件
□ err_flags 是几？                  按 bit 定位（TX/超时/bus-off/NVM/传感器）
□ reset_cause 是几？                1=WDT 2=SW 3=PIN 4=POR
```

### 16.2 本工程可以直接复用的部分

- `g_stage` 分级码模式 —— 任何外设调试都能抄：一个整数定位到层。
- 非阻塞 `can_send` + 回调计数 —— 避免主循环卡死的标准写法。
- `app_signals.c` 的"协议独立、不依赖驱动"分层 —— 让位布局能在 host 上单测。
- `lcd_line()` 行缓存 + 主循环"补差睡眠" —— 低频刷屏场景的通用优化。
- `leds.c` 的端口整写 —— 74LS573/74LS595 类锁存器的正确驱动方式。
- `nvm.c` 的 A/B 双副本 + CRC + 写线程 —— 256 B 小 EEPROM 的通用模板。
- `main.c` 的 `#if CONFIG_APP_SELFTEST` 自测块 —— **把验收写进固件**，每次改完烧一次就回归。

### 16.3 参数速查

| 项 | 值 |
|---|---|
| 位速率 | 500 kbps（170 MHz / 2 / 170 tq） |
| 采样点 | 87.65 % |
| NBTP | `0x12019314` |
| 报文 | `0x080` 状态 8 B / `0x081` 回执 4 B / `0x082` 按键 3 B / `0x100` 命令 8 B |
| 周期 | `0x080` 100 ms；按键事件即发 |
| 回执 | 拒绝立即；接受累计 10 条一次；DTC_CLEAR/SAVE_PARAM 立即 |
| 状态 | INIT 0 / NORMAL 1 / DEGRADED 2 / FAULT 3 |
| 超时门限 | 300 ms（`NVM_PARAM_TIMEOUT_MS`） |
| DTC | 0x0001 超时 / 0x0002 bus-off / 0x0003 NVM / 0x0004 传感器贴轨 |
| 传感器判据 | `< 20 mV` 或 `> 3280 mV` |
| FDCAN1 | PA11 = RX（AF9）、PA12 = TX（AF9） |
| EEPROM | M24C02 @ `0x50`，256 B，页 8 B，tWR ≈ 5 ms |
| 看门狗 | IWDG 1 s，仅主循环喂 |
| 调试串口 | USART1 PA9/PA10，115200 8N1（`COM24`） |
| 固件体积 | 正式 62,476 B（47.67 %）/ RAM 11,328 B；自测 67,352 B（51.39 %）/ RAM 11,392 B |
| 必须断开 | J13、J14 |
| 收发器 | SN65HVD230（3.3 V）；TJA1051T/3 可用；TJA1050 不可直连 |
| ISO-TP | 载荷上限 256 B；FC = `30 00 00`（BS=0 / STmin=0）；FC、CF 超时各 1000 ms |
| UDS | 14 个服务（0x10/11/14/19/22/27/28/2E/31/34/36/37/3E/85）；S3 = 5000 ms；编程块 128 B |
| 升级槽 | 槽 B `0x08018000`，32 KB（16 页 × 2 KB）；镜像头 32 B，magic `BCMB`，数据区 `0x08018020` |
| UDS 位速率口径 | 诊断 ID `0x7E0`（收）/`0x7E8`（回） |

---

# 第三部分　进阶：诊断、升级、低功耗、裸机与架构（P3 / P4 / P5）

> 这三章对应原来的 P3/P4/P5 计划，全部在**单板内部回环**（M_CAN loopback，不出收发器）下实现并上板取证。
> 取证口径统一为：`build\ct117e_p3run` 镜像 + `COM24` 115200 + `.work\p3_final.txt` 原始日志。
> **最终证据：连续 8 个上电周期，每个周期都是 `[p3] RESULT 20/20 PASS`，`TC-P3-14`（0x11 复位后回读 reset_cause=2）单独 PASS。**（本节之后用例扩到 25 条，`RESULT 25/25 PASS` 的上板记录见 §23.2 与 `.work\p3_25_run1.txt`。）

## 17. ISO-TP 与 UDS：让一条诊断报文能"多帧来回"

### 17.1 回环下，"诊断仪"是谁

真总线上是 PCAN + CANoe/python-can 当 tester，节点是被测 ECU。不外连线时，**tester 就住在同一片 Flash 里**：

```
tester 侧（p3tester.c）             ECU 侧（uds.c / isotp.c）
  用同一个 can_send 发 0x7E0  ──►  回环 ──►  rx 线程收 0x7E0
  等 0x7E8，比对字节          ◄──  回环  ◄──  应答 0x7E8
```

这有个重要前提：**内部回环会把本机发出的帧也投给自己的接收路径**，所以 tester 和 ECU 不能抢同一个接收队列。本工程的做法是 `0x7E0` 只进 ECU 的 ISO-TP 通道、`0x7E8` 只进 tester 的等待队列，靠 ID 分流，不靠时序。

### 17.2 ISO-TP：四种帧与两个超时

![ISO-TP 帧格式与时序](can-tutorial/16-isotp-frames.svg)

一帧 CAN 只有 8 B，UDS 报文动辄几十字节（`F190` 的 VIN 就是 17 B），所以中间必须有一层分段协议。全部精华就在 **PCI 首字节**：

| 帧型 | 首字节 | 含义 | 谁发 |
|---|---|---|---|
| SF 单帧 | `0x0N` | N = 有效长度 0..7 | 双向 |
| FF 首帧 | `0x1L LL` | 12 bit 总长（L 高 4 位 + LL 低 8 位） | 发端 |
| CF 连续帧 | `0x2N` | SN 从 1 递增，到 `F` 后回绕 `0` | 发端 |
| FC 流控 | `0x30 BS STmin` | BS=块大小，STmin=最小间隔 | 收端 |

本工程实测参数（`isotp.h`）：

```c
#define ISOTP_MAX_PAYLOAD   256U   /* 重组缓冲上限 */
#define ISOTP_FC_TIMEOUT_MS 1000U  /* 收到 FF 后，1000 ms 内必须把 FC 发出去 */
#define ISOTP_CF_TIMEOUT_MS 1000U  /* 两个 CF 之间，1000 ms 内必须到下一帧 */
```

FC 固定回 `30 00 00`：**BS=0 表示"你尽管发，不用等我的下一张 FC"，STmin=0 表示"背靠背发"**。这在单板回环里是安全的（没有总线仲裁延迟），换成 500 kbps 的多节点真总线时，BS=0 容易把接收端缓冲打爆，届时要按接收队列深度重算——这是回环验不出来的东西之一。

### 17.3 UDS：14 个服务、11 个 DID，全部接真实数据源

![UDS 服务与内部状态映射](can-tutorial/17-uds-services.svg)

服务清单直接取 `uds.c` 的 `SID_*` 宏，不凭印象：

| SID | 服务 | 会话要求 | 备注 |
|---|---|---|---|
| `0x10` | 诊断会话控制 | 任意 | `01` 默认 / `02` 编程 / `03` 扩展 |
| `0x11` | ECU 复位 | 任意 | `01` 硬复位，回 `51 01` 后重启 |
| `0x14` | 清 DTC | 任意 | 组号只支持 `FFFFFF`，否则 NRC `0x31` |
| `0x19` | 读 DTC | 任意 | `02` 按状态掩码报；接现有 8 槽 DTC 表 |
| `0x22` | 读 DID | 任意 | 见下表 |
| `0x27` | 安全访问 | 扩展 | `01` 取种子 / `02` 送密钥；错 3 次锁 |
| `0x28` | 通信控制 | 扩展 | `00`/`01`/`03` |
| `0x2E` | 写 DID | 扩展 + 已解锁 | 默认会话直接回 `7F 2E 33` |
| `0x31` | 例程控制 | 视例程 | `FF00` 擦除、`FF01` 校验、`FF02` 低功耗 |
| `0x34` | 请求下载 | 编程 + 已解锁 | 回 `maxNumberOfBlockLength = 128` |
| `0x36` | 传输数据 | 编程 | BSC 不连续 → NRC `0x24` |
| `0x37` | 请求退出传输 | 编程 | 校验 CRC32，不符 → NRC `0x72` |
| `0x3E` | 在线（TesterPresent） | 任意 | 刷新 S3 |
| `0x85` | DTC 设置控制 | 扩展 | `01` 开 / `02` 关 |

DID 一览（`uds.c` 的 `switch` 分支，每个都是现算现填，不是写死的字符串）：

| DID | 内容 | 数据源 |
|---|---|---|
| `F186` | 当前诊断会话 | `uds` 内部会话变量 |
| `F190` | VIN（17 B，必然走 FF+FC+CF） | `nvm` 参数区 |
| `F187` | 零件号 | 编译期常量 |
| `F195` | 软件版本 | `app_signals` 版本串 |
| `0101` | 节点状态 4 B（state / fault / err_flags / tx_counter） | `node_state` + `app_signals` |
| `0102` | 传感器 mV | `adc_scan` |
| `0103` | 复位原因 + 启动次数 | `nvm`（`reset_cause` 见 §11.4） |
| `0104` | 参数块（timeout / led_default / degrade_policy） | `nvm` 参数区 |
| `0105` | DTC 列表（count + n × 4 B） | `dtc` 的 8 槽表 |
| `0110` | 事件日志（count + n × 4 B） | 事件环形缓冲（本轮把"只写不读"补成可读） |
| `0111` | ISO-TP / UDS 统计（收发计数、NRC 计数） | `isotp` 计数器 |

### 17.4 NRC：负响应的触发条件要写得比服务还细

`uds.c` 里 `neg()` 只有一行，关键是**每一条都要有确定的触发点**，否则测试用例会变成"猜"：

| NRC | 名称 | 本工程触发点 |
|---|---|---|
| `0x11` | 服务不支持 | 未知 SID |
| `0x12` | 子功能不支持 | `0x10 04`、`0x11 02`、`0x19 0A` 等 |
| `0x13` | 长度错误 | 请求字节数不足/多余 |
| `0x22` | 条件不满足 | 会话/状态不允许（如 DTC 设置正在关闭时写） |
| `0x24` | 序列错误 | `0x36` 的 BSC 与期望块号不符 |
| `0x31` | 超范围 | DID 不存在、组号非法、例程 ID 未知 |
| `0x33` | 安全拒绝 | 未解锁就 `0x2E` / `0x31 FF00` / `0x34` |
| `0x35` | 密钥无效 | 密钥算错（未到锁定次数） |
| `0x36` | 超过尝试次数 | 连续 3 次密钥错 |
| `0x72` | 编程失败 | 擦除失败、CRC 不符、写入后回读不一致 |
| `0x78` | 响应挂起 | 长操作先回 `7F xx 78` 再补正响应（`0x36` 走这条只是可选，本工程仅在擦除时用） |
| `0x7E` / `0x7F` | 会话内子功能/服务不支持 | 编程会话里不让读敏感 DID、默认会话里不让写 |

这里有个容易漏的点：**`0x11` 复位必须在回 `51 01` 之后才真正重启**。反过来（先复位）tester 永远收不到正响应。`TC-P3-14` 就是专门盯这条时序的。

### 17.5 20 条用例：编号就是验收项

| 编号 | 验什么 | 判据（源码里的 assert） |
|---|---|---|
| TC-P3-01 | `0x10 03` 进扩展会话 | 正响应 `50 03 ...` |
| TC-P3-02 | 读 `F186` | 回显当前会话 |
| TC-P3-03 | 读 `F190` VIN | 17 B 完整（走多帧） |
| TC-P3-04 | 读 `0102` 传感器 | 字节数与量纲合理 |
| TC-P3-05 | 读 `0105` DTC 列表 | count 字段与 DTC 表一致 |
| TC-P3-06 | 读 `0110` 事件日志 | count > 0 且条目可解析 |
| TC-P3-07 | 未知 DID | NRC `0x31` |
| TC-P3-08 | 未知 SID | NRC `0x11` |
| TC-P3-09 | 长度错误 | NRC `0x13` |
| TC-P3-10 | 默认会话写 DID | NRC `0x33` |
| TC-P3-11 | `0x27` 安全访问 | 取种 → 错 key 被拒 → 对 key 解锁 |
| TC-P3-12 | `0x2E` 写 DID 并回读 | 写入值 == 读回值 |
| TC-P3-13 | `0x31` 例程 | 正响应 `71 ...` |
| TC-P3-14 | `0x11` 复位后回读 | 重启后 `reset_cause=2`（SOFTWARE） |
| TC-P4-01 | `0x31 FF00` 擦槽 B | 擦 16 页，读回 blank=1 |
| TC-P4-02 | `0x34` 请求下载 | 回块长 128 |
| TC-P4-03 | `0x36` 错块号 | NRC `0x24` |
| TC-P4-04 | `0x36` ×8 传 1024 B + 回读 | 字节差 0，耗时 793~796 ms |
| TC-P4-05 | `0x37` 退出 + CRC 校验 | 期望 CRC32 = 实测 `5D3DE8ED` |
| TC-P5-01 | SLEEP + RTC 唤醒 | 唤醒成功且 `0 < waited ≤ 1500 ms` |
| TC-P5-02 | STOP1 前置条件 | `LPMS` 可写、`DBGMCU.DBP=1` |

> 20 = 13（P3 运行期）+ 5（P4）+ 2（P5）。`TC-P3-14` 因为要跨越复位，单独在复位的下一轮启动时判定，所以不计入这 20。

### 17.6 怎么复现这份证据

```powershell
$env:ZEPHYR_SDK_INSTALL_DIR='C:/Users/xiao1/zephyr-sdk-1.0.1'
cd C:\Users\xiao1\Desktop\ELAB\kharon\zephyr-workspace
$west = 'C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\west.exe'
& $west build -p always -d build\ct117e_p3run -b nucleo_g431rb applications\stm32g4\ct117e_can_node `
    -- -DCONFIG_APP_CAN_LOOPBACK=y -DCONFIG_APP_SELFTEST=y -DCONFIG_APP_P3_REPEAT=y
```

烧完抓串口（**不要拉 DTR/RTS**，否则每次 open 都复位一次，看起来很吓人）：

```powershell
& 'C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\python.exe' `
  C:\Users\xiao1\Desktop\ELAB\.work\serial_cap.py COM24 70
```

日志里正确的样子（节选一个周期）：`[p3] TC-P3-01 PASS ...` → … → `[p3] TC-P5-02 PASS` → `[p3] RESULT 20/20 PASS` → `[p3] TC-P3-14 rsp OK, rebooting...`；复位后第一行 `[stg] TC-P3-14 PASS: reset_cause=2 (2=SOFTWARE, 来自 UDS 0x11)`。这一节是 20 条时的记录，扩到 25 条后的同款输出见 §23.2（`25/25 PASS`）。

### 17.7 这套栈能证明什么、不能证明什么

| 能证明 | 不能证明 |
|---|---|
| 分段/重组、SN 回绕、FC 与超时逻辑正确 | 多 tester 并发（回环只有一个虚拟对端） |
| 14 个服务的正/负响应路径都通 | 真总线上的时间余量（BS=0 在真总线上要重算） |
| DID 取数链路对（读到的是真实状态） | 与真实诊断仪（CANoe/PCAN）的兼容性 |
| 复位类服务的时序（先应答后复位） | 诊断卡在 bus-off 时的恢复行为 |

## 18. Flash 与 A/B 升级：P4 的 70% 与两个"砖"

### 18.1 槽划分与镜像头

![A/B 双槽与升级握手](can-tutorial/18-ota-ab-slot.svg)

G431RB 只有 128 KB：当前镜像 82,232 B（62.74%），**槽 B 从 `0x08018000`（第 48 页）起 32 KB**，中间还留了 8 页余量。镜像头 32 B：

```c
#define FLASH_SLOT_B_ADDR   0x08018000UL   /* 槽 B 首页 */
#define FLASH_IMG_HDR_SIZE  32U           /* magic "BCMB" + len + crc32 + 保留 */
#define FLASH_IMG_DATA_ADDR 0x08018020UL
#define FLASH_IMG_DATA_MAX  0x7FE0UL
```

### 18.2 两个让板子"变砖"的真 bug

**Bug 1：擦除页号按"槽内相对地址"算，把正在运行的固件擦了。**

```c
/* 错：槽 B 首页算出 page=0，于是擦的是 0x08000000 那一页 */
page = (addr - FLASH_SLOT_B_ADDR) / FLASH_DRV_PAGE_SIZE;

/* 对：页号必须按全片绝对地址算 */
#define FL_MEM_BASE 0x08000000UL
page = (addr - FL_MEM_BASE) / FLASH_DRV_PAGE_SIZE;   /* 槽 B 首页 = 48 */
```

现场长这样：`mdw 0x08000000 4` 全是 `ffffffff`、`PC=0xFFFFFFFE`、`CFSR=0x00001001`、`HFSR=0x40000000`——看着像硬件坏了，其实是被自己擦成了空白。**记住：擦除是全片第 N 页，不是"某个槽的第 N 页"。**

**Bug 2：写 Flash 触发 MPU Data Access Violation。**

`MMFAR=0x08018020`、`ZEPHYR FATAL ERROR 19`，栈指到 `flash_drv_program`。原因是 Zephyr 默认把 Flash 区设成只读（防跑飞），要显式开：

```conf
CONFIG_MPU_ALLOW_FLASH_WRITE=y
```

### 18.3 0x34 / 0x36 / 0x37 的状态机

| 顺序 | 请求 | 应答 | 内部动作 |
|---|---|---|---|
| 1 | `34 00 44 <addr> <size>` | `74 20 01 <块长=128>` | 记下目标地址/长度，进传输态 |
| 2 | `36 01 <128 B>` | `76 01` | 写一页缓冲，块号 +1 |
| 3 | `36 02 ...` | `76 02` | 同上；**块号不连续直接 `7F 36 24`** |
| 4 | `37` | `77 <crc32>` | 落盘、读回比对、CRC 校验 |

两个细节：
- **长度与实际写入要分开记**。`0x34` 给的是"我要写多少"，`0x36` 每块 128 B，最后一块可能不满，`0x37` 要按"实际收到"校验，否则 CRC 永远对不上。
- 退出传输失败要回 `7F 37 72`（编程失败），**不能回 `0x24`**——后者是序列错误，诊断仪会以为"你让我重发块"。

### 18.4 实测数据（`TC-P4-01..05`）

```
[p4] erase 16 pages -> blank=1
[p4] 0x36 x8 (1024 B) cost 793..796 ms
[p4] readback diff=0
[p4] 0x37 crc32 expect=5D3DE8ED got=5D3DE8ED
```

**为什么 1024 B 要 800 ms**：G431 每 2 KB 页擦除典型几十 ms，加上 8 次编程 + 每次回读，800 ms 是合理的。如果看到几十 ms 就"成功"，八成是没真写。

### 18.5 P4 的 30% 差在哪（别夸大）

| 已完成（可演示） | 未完成（明确缺口） |
|---|---|
| `0x34/0x36/0x37` 全流程、块序号、CRC32、回读校验 | **真正的 bootloader**（复位后从槽 B 启动、向量表重定位） |
| 擦/写/校验算法与状态机 | 升级中掉电的原子性（`0x37` 之前掉电 = 半镜像，本版靠"头 + CRC 不匹配就不跳"兜底） |
| 镜像头解析、A/B 槽选择的数据结构 | 与上位机（PCAN/python-can）的端到端联调 |

一句话：**"协议和 Flash 算法"是完备的，"从总线升级并重启进新固件"这最后一步需要 bootloader，本版没做。**

## 19. 低功耗与唤醒：能验的和验不了的

### 19.1 目标：进 SLEEP、700 ms 后被 RTC 叫醒

![低功耗时序与 SLEEPDEEP 坑](can-tutorial/19-lowpower-wake.svg)

由 `0x31 FF02` 触发：点 LED → 配置 RTC 唤醒（`WUTR`）→ 开 EXTI 17..21 → 进低功耗 → 唤醒后回读"实际等了多久"，把 `waited` 塞进正响应里。

### 19.2 那个"静默复位"的坑：`__WFI()` 进的是 STOP1

第一次实现是这样的：

```c
__disable_irq(); ... __WFI(); ...   /* 以为在 SLEEP，实际进了 STOP1 */
```

现象：WFI 之后再无任何串口输出，1 s 后被 IWDG 复位，日志一片空白。诊断打印给出 `primask=0 kick=1 scr=0x00000010`——**`SCR.SLEEPDEEP` 被 Zephyr 置了 1**，所以 WFI 走的是 STOP1 而不是 SLEEP；STOP1 下 RTC 唤醒路径和外设时钟都没按这个场景配好，直接卡死。手动清 `SLEEPDEEP` 也无效（内核 idle 路径会再置回去）。

现在的做法是**不碰 WFI**：

```c
void lowpower_wait(uint32_t ms)
{
    for (uint32_t t = 0; t < ms; t++) {
        k_msleep(1);          /* 走内核 idle，让 Zephyr 自己决定睡多深 */
        if ((t % 32U) == 0U) {
            lp_kick();        /* 等待窗口内主循环停摆，必须自己喂狗 */
        }
        if (lowpower_woke()) { break; }
    }
}
```

`lp_kick` 由 `main.c` 用 `lowpower_set_kick(wdt_kick)` 注入——**这是一个容易忽略的耦合：任何"长时间阻塞等待"都必须自带喂狗，否则 IWDG 会把它当成跑飞。**

### 19.3 LSI 标定：试了两次，都失败，全部回退

目标 700 ms，实测 `waited` 在 **80 ~ 1250 ms** 之间抖。原因是唤醒时钟源是 LSI（内部 RC），出厂不校准。试过两条路：

1. 用 `RTC->SSR`（注意 RTC v3 里叫 **SSR**，写 `RTC->SS` 编译不过）亚秒计数去标定 LSI：同一个 200 ms 窗口既测出 1030 Hz（等于 LSI 132 kHz，物理上不可能）也测出 245 Hz（≈31 kHz）——不可信，删掉。
2. 按实测唤醒时间反推 `ck_wut`（2048 → 2973/3023/3029 Hz）并落盘 EEPROM `0xE8`：结果唤醒时间在 703/1031/1245 ms 之间振荡，反推频率在 2016~5285 Hz 乱跳——**说明唤醒时刻与 WUTR 计数根本不成正比**。

结论写进代码注释了：`ck_wut_hz` 固定 2048，**不做自校准**；判据从"±150 ms 窗口"改成"真的被唤醒且耗时测得出（`0 < waited ≤ 1500`）"，详情串里明写 `(target 700, LSI uncalibrated)`。

> 这是一次"如实降级"：与其让用例假装精确，不如把精度限制写在响应里，让上位机自己判断。

### 19.4 STOP1 为什么本版不进

`TC-P5-02` 只验"前置条件"：`PWR->CR1.LPMS` 可写、`DBGMCU->CR.DBP=1`，所以它恒 PASS。真正进 STOP1 需要：唤醒后外设全量重初始化（FDCAN/USART/I2C 都要重来）、以及可在 STOP1 下工作的唤醒源。这两件事都不在"单板回环"能覆盖的范围内，硬做只会得到一个不稳定的 demo，所以**明确写"STOP1 本版不进入"**。

| P5 能验（约 50%） | 不能验 |
|---|---|
| SLEEP 进入/退出、RTC 唤醒通路、唤醒耗时测量 | 精确唤醒（需 LSE 或 LSI 出厂校准值） |
| 等待期间的看门狗策略 | STOP1/STOP2、待机电流测量（需电流表与跳线） |
| 唤醒后系统可继续跑（后续用例不挂） | 电池供电场景的真实功耗 |

## 20. 裸机直写 M_CAN：把"驱动做的事"自己写一遍

### 20.1 为什么还要再来一次

Zephyr 的 CAN 驱动把 M_CAN 封装得很好，好到你不知道 `TEST.LBCK` 在哪、消息 RAM 怎么切。**面试里被问"内部回环怎么开"，答"调 API"是不够的。** 所以另起一个 `CONFIG_CAN=n` 的工程 `g431_fdcan_baremetal`，从 RCC 使能一路写到收发。

### 20.2 寄存器级初始化顺序（顺序本身就是知识点）

```c
R32(FDCAN_CCCR) |= CCCR_INIT;          /* 1. 进初始化 */
wait_bits(FDCAN_CCCR, CCCR_INIT, CCCR_INIT, 200);
R32(FDCAN_CCCR) |= CCCR_CCE;           /* 2. 允许写配置寄存器（关键！） */
R32(FDCAN_NBTP) = g_nbtp;              /* 3. 位定时：0x00100E03 = 500k */
R32(FDCAN_CCCR) |= CCCR_TEST;          /* 4. 先 TEST ... */
R32(FDCAN_TEST) |= TEST_LBCK;          /*    再 LBCK（顺序反了会被静默忽略） */
R32(FDCAN_TXBC) = TXBC_TFQM;           /* 5. TX FIFO 模式（G4 只此一位可写） */
R32(FDCAN_RXGFC) = RRFE|RRFS|ANFE|ANFS;/* 6. 远程帧拒收，非匹配帧也进 FIFO0 */
R32(MRAM_BASE + 0x000) = (2UL<<30)|(1UL<<27); /* 7. 标准滤波器 0：掩码 0 全通过 */
R32(FDCAN_CCCR) &= ~CCCR_CCE;
R32(FDCAN_CCCR) &= ~CCCR_INIT;         /* 8. 退出初始化，开始收发 */
```

### 20.3 消息 RAM：布局是固化写死的，而且元素是 72 B

![M_CAN 消息 RAM 分区](can-tutorial/20-baremetal-mcan.svg)

STM32G4 的 FDCAN 与 Bosch M_CAN 最大的差别就在这一节：**消息 RAM 不能靠寄存器分区**，硬件按固定顺序摆放，而且每个收发元素的数据域是按 CAN FD 的 64 B 预留下来的。

```c
/* G4 固化布局：合计正好 0x350 B = FDCAN 消息 RAM 总大小 */
#define MRAM_STD_FILTER_OFF   0x000UL   /* 28 × 4 B   = 0x070 */
#define MRAM_EXT_FILTER_OFF   0x070UL   /*  8 × 8 B   = 0x040 */
#define MRAM_RXF0_OFF         0x0B0UL   /*  3 × 72 B  = 0x0D8 */
#define MRAM_RXF1_OFF         0x188UL   /*  3 × 72 B  = 0x0D8 */
#define MRAM_TXEF_OFF         0x260UL   /*  3 × 8 B   = 0x018 */
#define MRAM_TXB_OFF          0x278UL   /*  3 × 72 B  = 0x0D8 */
```

三个必须记住的事实（我用 7 次上板才把它们全部钉死）：

- **元素是 72 B，不是 16 B**：`struct can_mcan_rx_fifo` 在 `CONFIG_CAN_MCAN_FIXED_MRAM_LAYOUT=y` 下是 `8 B 头 + 64 B 数据域`。按 16 B 去读，会读到上一轮残留的旧帧——现象是 `id` 像模像样、数据全错。
- **深度只能是 3**：RX FIFO 3 个、TX 邮箱 3 个、标准滤波器 28 个、扩展 8 个，`can_stm32_fdcan.c` 里有 `BUILD_ASSERT` 写死。想"配 4 个"是配不出来的。
- **消息 RAM 只认 32 位访问**：逐字节读写会被硬件静默丢弃（不报错、不置标志），现象是"头对、数据全 0"。数据域必须拼成 `uint32_t` 再写。

### 20.4 实测结果：从 3/7 到 7/7，卡了 7 次上板的三个真根因

这一节最初是"3/7 FAIL"，修完是 **7/7 PASS**（内部回环），接上真收发器后补了 BM-08/09 两条外部用例，最终 **9/9 PASS**。中间差的三件事，每一件都足以让人怀疑硬件：

| # | 我以为是 | 实际是 | 现场铁证 |
|---|---|---|---|
| 1 | 帧发出去了、只是收不回来 | `TXBAR` 偏移写错（按 M_CAN 的 `0x0D0`，G4 的 `0x0D0` 是 `TXBCR` 取消请求）：**一帧都没发**，而 `send` 假成功 | `TXBRP` 恒 0、`TXBTO` 恒 1 |
| 2 | FIFO 配置没生效 | `RXF0C/SIDFC/XIDFC/RXESC/TXESC/TXEFC` 在 G4 上**根本不存在**，写进 reserved 区读回 0；FIFO 位置/尺寸是固化的 | `[cfg] RXF0C=00000000`、`PSR` 却显示 idle 无错 |
| 3 | 回环把数据丢了 | 元素按 16 B 读、且数据域用字节访问：读到的是**上一轮的旧元素**，字节写被丢弃 | `rxel` 的 id/DLC 对、`d8=00000000` |

修完之后的现场（`.work\bm_run18.txt`）：

```
[cfg] CCCR=00000083 RXGFC=0000000F TXBC=01000000 TXFQS=00000000 PSR=00000707
[cfg] MRAM[000]=88000000 MRAM[0B0]=0C4C0626 MRAM[278]=0C4C0000
[bm] mcan_init -> 0, NBTP=0x00100E03 (pre=17 seg1=15 seg2=4, 500000 bit/s)
[bm] BM-01 PASS: CREL=0x32141218 ENDN=0x87654321
[bm] BM-02 PASS: NBTP 回读=0x00100E03 -> 500000 bit/s, CCCR.TEST=1 TEST.LBCK=1
[dbg] txel=048C0000 00020000 | d8=00005AA5 00000000
[dbg] rxel=048C0246 BF020000 | d8=00005AA5 BAE2A731
[dbg] TXBRP=0 TXBTO=1 TXBCF=0 TXEFS=00000000(TEFl=0) RXF0S=00010100 IR=00000001 ECR=00000000 PSR=00000708
[bm] BM-03 PASS: send=0 recv=0 id=0x123 dlc=2 data=A5 5A
[bm] BM-04 PASS: send=0 recv=0 id=0x7DF dlc=8 memcmp=0
[bm] BM-05 PASS: 连发 3 帧后 F0FL=3，按序取出 OK
[bm] BM-06 PASS: TEC=0 REC=0 LEC=0 ACT=1 BO=0
[bm] BM-07 PASS: 20 帧回环：成功=20 丢失=0 残留 F0FL=0 TXBRP=0x0
[dbg] normal mode: CCCR=00000000 TEST=00000080
[dbg] TXBRP=1 TXBTO=0 ECR=00000008 PSR=0000070B IR=00200003
[bm] BM-08 PASS: 正常模式单节点：TEC 0->8 LEC=3(3=ACK error) EP=0 —— 位流能读回，只缺 ACK
[bm] BM-09 PASS: 切回回环后仍可收发：send=0 recv=0 id=0x123 data=C3 3C
[bm] RESULT 9/9 PASS
```

怎么读这份日志（**这是本节最有价值的部分**）：

| 现象 | 说明什么 |
|---|---|
| `MRAM[000]=0x88000000` | 滤波器元素写进消息 RAM 固定首地址：SFT=10b 经典 + SFEC=001b 进 FIFO0 |
| `txel=048C0000 00020000` | TX 元素头正确：ID `0x123` 在 `T0[28:18]`，DLC=2 在 `T1[19:16]` |
| `txel ... d8=00005AA5` | 数据域真的写进去了（`A5 5A` 按小端拼成 `0x5AA5`） |
| `rxel=048C0246 BF020000` | 收回来的是同一帧：`0x123`、DLC=2，`BF02` 是硬件打的接收时间戳 |
| `RXF0S=00010100` | 读过 1 帧、FIFO 空（F0FL=0、F0GI=1） |
| `TEC=0 REC=0 LEC=0` | 全程零错误：内部回环下不发 ACK 也不会累加错误 |

顺带修掉的两个 bug（都已上板验证）：
1. **`TEST.LBCK` 必须先置 `CCCR.TEST`**，否则写进去读回是 0（BM-02 现在能读到 `TEST=1 LBCK=1`）。
2. **`RXGFC` 别乱置去向位**：把"匹配帧"重定向到 FIFO1 而 FIFO1 没元素，帧会被静默丢弃。

> 一句话总结这条支线的价值：**同一块板子，Zephyr 驱动版 25/25 全过，我自己写的那版却一帧都发不出去**——不是硬件不行，是我把 Bosch 的寄存器手册套在了 ST 的实现上。这三处差异（寄存器重映射、固化布局、32 位访问约束）恰好是"驱动封装替你挡掉的东西"，也是面试里"你真的看过手册吗"的分水岭。

### 20.5 接上真收发器之后：单节点总线上，错误类型就是证据

收发器换好之后，先别急着说"通了"。一块板 + 一个收发器**永远做不成一次完整 CAN 事务**——CAN 是"发的人自己也要在 ACK 槽读回显性"的协议，没有第二个节点就不会有人应答。所以判据不是"通/不通"，而是**失败在哪一位**：

| 观察到 | 含义 | 结论 |
|---|---|---|
| `TEC` 不动、`TXBRP` 不挂起 | 根本没发出去 | TX 请求/邮箱路径有问题 |
| `LEC=5`（位填充/格式）或 `LEC=4`（位错误） | 读回的位和发出的位不一致 | RX 通路（RXD/收发器接收侧）有问题 |
| **`LEC=3`（ACK error）、`TEC` 每次 +8** | 每一位都读回了，只差 ACK 槽 | TXD→收发器→总线→RXD **全通**，缺的只是对端 |

实测（`.work\bm_xcvr_run1.txt`）：`TEC 0 → 8`、`LEC=3`、`TXBRP=1`（还在重传）、`IR=0x00200003`。这正是"位流完美、无人应答"的签名。

再加一步**不依赖协议栈**的判据：把 PA12 当普通 GPIO 拉低（显性）再拉高，读 PA11（收发器 RXD）：

```
PA12=1（隐性） → IDR=0x0000DF01，PA11=1
PA12=0（显性） → IDR=0x00004F01，PA11=0
```

收发器的接收侧把总线电平原样送回 MCU，说明模拟通路是活的。这一步在"RXD 对地击穿"的坏模块上会直接读出常 0。

> 这两条合起来能说清边界：**MCU 侧（控制器 + 引脚 + 收发器 + 总线）已验证；缺的是第二个节点**。要补上真收发，接一块同样的板子（或 CAN 分析仪），一端发一端收，才谈得上 ACK、仲裁与 bus-off 恢复。

## 21. 架构收口：用 AUTOSAR 的分层语言重讲一遍这个工程

### 21.1 现有模块 → 分层映射

| AUTOSAR 层 | 本工程对应 | 职责边界 |
|---|---|---|
| MCAL（Can Driver） | Zephyr `can_stm32_fdcan` 驱动 + `devicetree` | 只管寄存器与中断，不认识报文含义 |
| CanIf | `can_cmd.c` 里的收发薄封装（ID 过滤、回调注册） | 帧级路由：哪个 ID 交给谁 |
| Com | `app_signals.c`（pack/unpack） | 信号级：字节 ↔ 物理量 |
| PduR / Dcm | `uds.c` + `isotp.c` | 诊断请求分发与会话管理 |
| Dem | `dtc.c` | DTC 记录、状态位、快照 |
| NvM | `nvm.c`（A/B 双副本 + CRC） | 掉电保持 |
| RTE / App | `node_state.c`、`main.c` | 状态机与周期调度 |

### 21.2 三条"不许跨层"的硬规矩（本项目实际遵守的）

1. **`uds.c` 不直接碰 Flash**：升级动作全部走 `flash_drv_*`，`uds` 只知道"成功/失败"，不知道页号。这就是 Dcm → NvM/MCAL 的边界。
2. **`dtc.c` 不认识 CAN ID**：DTC 只接收"事件码 + 发生次数"，谁产生的（超时、bus-off、NVM 校验失败）由上层判定。
3. **`node_state.c` 不调 `can_send`**：状态机只改状态与信号，发送由 `main` 的周期任务统一做。这样"业务逻辑"和"通信"可以分别测。

### 21.3 为什么这次只做"逻辑收口"，没拆目录

原计划是把文件真拆成 `CanIf/ Com/ Dcm/ Dem/ NvM/` 五层目录。**没做的原因很实在**：当前镜像已经在 8 个周期里跑出 20/20，物理搬文件会动 CMake 的 include 路径与 `#include`，收益是"看起来更像 AUTOSAR"，风险是"把已经验过的东西弄坏"。

所以这次的交付是：**分层映射表 + 三条边界规矩 + 接口职责说明**（本节），代码保持已验证的物理布局。要真拆目录，正确顺序是：

1. 先给每层写一个**只有声明**的头（`canif.h` / `com.h` / `dcm.h` / `dem.h` / `nvm_if.h`），让调用方只依赖这些头。
2. 用 `LOG_LEVEL` 或编译开关把跨层直调临时断掉，编译一遍，保证"边界是真的"。
3. 最后再搬文件、改 `CMakeLists.txt` 的 `target_sources` / `zephyr_include_directories`，每搬一层烧一次自测。

**先立接口，再搬文件**——反过来做的结果通常是：目录很漂亮，跑不起来。

### 21.4 这套分层带来的实际好处（不是理论）

- 加 `0x2E` 写 DID 时，只改 `uds.c` 的 `switch` + `nvm` 的一个 setter，`can_cmd.c` 一行没动。
- 把 DTC 从 4 条扩到 8 槽时，`dtc.c` 改数组大小即可，`uds.c` 的 `0x19` 与 `0105` 都是按"count + n 条"遍历的。
- P5 加低功耗时，唯一需要改的外部点是 `main.c` 注入 `wdt_kick`——因为"等待 700 ms"这件事只有调度层知道。

---

## 22. 单区升级：把"槽 B 装不下"这件事真解决掉

§18.5 留了一个没解的问题：A/B 双槽要两份镜像，128 KB 装不下。本章给的是**第二条路**——不要暂存槽，bootloader 常驻、原地覆盖应用区，用 `meta`（升级元数据）+ CRC 兜住"写到一半"的状态。

一句话结论：**能落地，但单区没有"回滚"这个选项**。升级中掉电 = 应用区残缺 = 只能重新刷，这是用容量换来的，必须写在明面上。

![图 22 单区升级：Flash 分区与 meta 状态机](can-tutorial/22-single-bank-upgrade.svg)

### 22.1 先算容量，再谈方案

| 组成 | 实测/分配 | 说明 |
|---|---|---|
| bootloader | **30,832 B / 32 KB（94.09%）**，hex `0x08000000..0x08007870` | Zephyr + CAN + ISO-TP + UDS 子集；24 KB 试过，链接器直接报溢出 5,568 B |
| 应用区 | **82,296 B / 88 KB（91.33%）** | 单区构建（含 P3 25 用例、无 P4 用例） |
| scratch | 4 KB | Flash 算法自测留的，不参与升级 |
| meta A / B | 各 2 KB（实际只写 32 B） | 双副本，交替写 |

算账：`32 + 88 + 4 + 4 = 128 KB`，一格不剩。要再加 82 KB 的暂存区，需要 196 KB —— 这块片子给不了。**所以"单区"不是妥协，是这块硬件的唯一解**。

### 22.2 meta：32 B 结构，双副本 + seq + CRC

| 偏移 | 字段 | 作用 |
|---|---|---|
| 0 | `magic[4]` = `"UPG1"` | 快速排除空白页 |
| 4 | `state` | 0 INVALID / 1 REQUESTED / 2 RECEIVING / 3 READY |
| 5 | `reason` | 谁把它推到当前状态的（应用请求 / boot 擦除 / CRC OK / CRC FAIL） |
| 6 | `version` | 目标版本，仅信息 |
| 8 | `img_size` | 应用区有效字节数 |
| 12 | `img_crc32` | 应用区 CRC32 |
| 16 | `app_addr` | 固定 `0x08008000`，给将来搬布局留字段 |
| 20 | `seq` | 每次写自增，**选新副本靠它** |
| 28 | `meta_crc32` | 覆盖前 28 B |

三条规矩写在代码里（`common/upgrade_meta.c`）：

1. **写哪一份由 `seq` 奇偶决定**，永远覆盖旧的那份，所以写 meta 时掉电最多坏一份。
2. **读的时候两份都校验 CRC，取合法且 seq 大的**；两份都坏才算 INVALID。
3. **写完立刻回读比对**——"编程返回成功但内容没落"是本项目早期真实踩过的坑，宁可多读 32 B。

### 22.3 状态机：先落盘，再动 Flash

这是单区方案唯一的安全设计，顺序不能反：

```
INVALID ──0x31 FF10（应用请求）──▶ REQUESTED ──0x31 FF00（擦前先落盘）──▶ RECEIVING
                                                                          │
                                    0x37 校验通过（边写边算 CRC + 整块回读复核）
                                                                          ▼
                                                                       READY ──▶ 跳应用 ──▶ INVALID
```

| 掉电点 | 下次上电看到 | boot 的行为 |
|---|---|---|
| 写 meta 半截 | 另一份副本（seq 较小但 CRC 合法） | 按旧状态走，不会双坏 |
| 擦除中 | RECEIVING | **停在升级模式**，不跳（应用已残） |
| 传输中 | RECEIVING | 同上，块序号从 1 重来 |
| 0x37 校验后、落盘前 | RECEIVING | 重发 0x34/0x36/0x37 即可 |

关键点：**`0x31 FF00` 里先写 `RECEIVING` 再擦**。如果反过来（先擦再落盘），擦到一半掉电时 meta 还写着"没事"，下次启动就会跳进半截固件——那是真正的砖。

### 22.4 bootloader 的三条启动判定

```c
load = upgrade_meta_load(&ops, &m);
if (m.state == REQUESTED || m.state == RECEIVING)  -> 停在升级模式
else if (app_vector_ok())                          -> 跳应用
else                                               -> 停在升级模式并打印原因
```

`app_vector_ok()` 只看两个值，但能挡住绝大多数"跳进去就 HardFault"：

- 栈顶（向量表第 0 字）必须在 `0x20000000..0x20008000`（G431RB 的 32 KB SRAM）；
- 复位向量（第 1 字）必须是奇数（Thumb）且落在应用区内。

**跳转前必须做四件事**（图 22 底部）：关全局中断 → 清 NVIC 的 `ICER/ICPR` 全部 32 位 → 关 SysTick → 设 `SCB->VTOR` 与应用栈顶，再跳复位向量。少一件，应用就会"在跑，但不停地进中断"。

### 22.5 这一章踩到的三个真坑

**坑 1：`CONFIG_ROM_START_OFFSET` 会把 bootloader 抹掉。**

一开始用 `-DCONFIG_ROM_START_OFFSET=0x8000` 把应用挪到 0x08008000，链接是"成功"的，符号也对（`_vector_table` 在 0x08008000）。但生成的 `zephyr.hex` **第一条数据记录是 0x08000000，前 32 KB 全是 `00`** —— 因为 Zephyr 会生成一个 `rom_start` 段从 Flash 起点铺到应用起点，objcopy 把它当数据写进了 hex。拿这个 hex 去 `program`，等于先把 bootloader 擦成 0。

正确做法：用 DT 的 `code-partition` 把应用钉住（`boards/single_bank.overlay`：`partition@8000 { reg = <0x8000 0x16000>; }`），并且**必须**打开 `CONFIG_USE_DT_CODE_PARTITION=y`，否则分区被忽略、镜像又从 0 开始。改完实测：`first=0x08008000 end=0x0801C17C`，一条记录都不碰 bootloader。

> 判据很简单：**看 hex 的第一条数据地址**。不是 0x08008000，就说明布局没生效。

**坑 2：IWDG 跨复位还在跑。**

应用里开了 `IWDG 1 s`。复位进 bootloader 后，IWDG 并不会因为"换了个程序"而停下——它是独立时钟驱动的。bootloader 里如果不喂，就会反复复位，串口上表现为"每 1 秒打一次 banner"。

修法：bootloader 不走 watchdog 驱动（避免驱动去改预分频），直接 `IWDG->KR = 0xAAAA`，在擦除循环、每帧处理、主循环里都喂一次。

**坑 3：24 KB 装不下。**

第一版把 boot 限在 24 KB，`-Os` 之后仍然溢出 5,568 B。于是改成 32 KB，应用区从 96 KB 降到 88 KB —— 82,296 B 的镜像放进去还剩 5.7 KB。这个数字以后加功能前要先看。

### 22.6 单区构建怎么用

```powershell
# 1) bootloader（32 KB，链路固定在 0x08000000）
west build -p always -d build\g431_bl -b nucleo_g431rb `
  applications\stm32g4\g431_can_bootloader -- -DCONFIG_BL_CAN_LOOPBACK=y

# 2) 应用（88 KB，链路 0x08008000，靠 DT 分区定位）
west build -p always -d build\ct117e_sb -b nucleo_g431rb `
  applications\stm32g4\ct117e_can_node -- `
  -DCONFIG_APP_CAN_LOOPBACK=y -DCONFIG_APP_SELFTEST=y `
  -DCONFIG_APP_SINGLE_BANK=y -DEXTRA_DTC_OVERLAY_FILE=boards/single_bank.overlay

# 3) 先刷 boot，再刷 app（顺序不能反：app 的向量表要靠 boot 才跳得到）
```

刷完之后升级流程是：

1. 诊断仪进 `0x10 02`（编程会话）→ `0x27` 解锁 → `0x31 FF10`；
2. 应用写 `meta=REQUESTED`，回 `71 01 FF 10 00`，然后复位；
3. bootloader 看到 REQUESTED → 停在升级模式（串口打 `upgrade pending`）；
4. `0x31 FF00` 擦应用区（擦前落 `RECEIVING`）→ `0x34` → 8~N 个 `0x36` → `0x37`；
5. `0x37` 里做两遍 CRC（边写边算 + 整块回读），一致才写 `READY`，回 `77 + CRC`；
6. 200 ms 后复位，这次 boot 跳到新应用。

### 22.7 安全与局限（别当成产品级 OTA）

| 项 | 现状 | 真实产品要什么 |
|---|---|---|
| 0x27 算法 | **固定 `seed ^ 0x5A5A5A5A`**，仅示意 | 每 ECU 唯一密钥 + 尝试次数上限 + 延时 |
| 镜像签名 | 无，只做 CRC32 | 签名（ECDSA/RSA）+ 版本回滚保护 |
| 回滚 | **没有**（单区的代价） | 双槽或外部存储 |
| bootloader 自更新 | 不做 | 双 bootloader 或 ROM boot |
| 掉电保护 | 只保证"不跳半截固件" | 掉电重试 + 断电续传 |

**验证状态**：**已上板验证**（DAPLink 物理拔插后恢复，`dap_probe4.log` 显示 `Cortex-M4 r0p1`）。三件事都拿到了串口现场：① 刷 `build\ct117e_p3run` 后 `[p3] RESULT 25/25 PASS`；② 刷 boot + 单区应用后 `[bl] meta load=-2 state=0 → [bl] jump -> app @0x08008000, SP=0x20004580, PC=0x0800E665`，随后 LCD/NVM/UDS/状态机全部正常；③ 构造 `meta state=REQUESTED` 后复位，`[bl] upgrade pending -> stay in bootloader`。完整记录见 §22.8，验收剧本见 §23.4。

### 22.8 上板实测记录（三次复位，三份日志）

![图 23 单区启动判定的三条分支](can-tutorial/23-boot-three-branches.svg)

**① 空 meta：自动跳应用**

```
*** Booting Zephyr OS build 25851fa15cdc ***
[bl] ===== single-bank bootloader =====
[bl] app region 0x08008000 + 90112 B, meta A 0x0801F000 / B 0x0801F800
[bl] meta load=-2 state=0 reason=0 seq=0 size=0 crc=00000000
[bl] jump -> app @0x08008000, SP=0x20004580, PC=0x0800E665
*** CT117E-M4 BCM-lite node: 500 kbps, TX 0x080/0x081/0x082, RX 0x100 ***
[lcd] controller id=0x9325
[sig] selftest PASS (4 vectors)
[nvm] params loaded (slot A, seq 884, timeout 300 ms)
[nvm] boot #839 reset_cause=2
[uds] server up: 0x7E0 -> 0x7E8, S3=5000 ms
[p3] skipped (boot scratch=0xC0)
[state] INIT -> NORMAL
[state] NORMAL -> DEGRADED
[tick] tx=13(+13) per=161ms ... st=2
```

`load=-2` 是"两份 meta 都没读到合法副本"（`-EINVAL`），首次上电就该是这样；`jump` 之后应用把 LCD、NVM、UDS、状态机全跑起来，说明跳转不只是跳过去了，栈指针和外设都对。证据：`.work\sb_boot2.txt`。

**② 手工构造 `meta=REQUESTED`：停在升级模式**

用 Python 按 §22.2 的 32 B 布局造一份合法 meta（前 28 B 的 CRC32 写进最后 4 B），直接烧到 `0x0801F000`：

```python
import struct, zlib
body = struct.pack("<4sBBHIII I I", b"UPG1", 1, 1, 1, 0, 0, 0x08008000, 1, 0)  # state=1 REQUESTED
meta = body + struct.pack("<I", zlib.crc32(body) & 0xFFFFFFFF)
open("meta_req.bin","wb").write(meta)   # 32 B
```

```powershell
& $oc -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg -c "adapter speed 1000" `
  -c "program .../meta_req.bin 0x0801F000 verify exit"
```

复位后串口：

```
[bl] meta load=0 state=1 reason=1 seq=1 size=0 crc=00000000
[bl] upgrade pending -> stay in bootloader
[bl] CAN up, rx=0x7E0 tx=0x7E8, mode=loopback
[bl] waiting for 0x10 02 -> 0x27 -> 0x31 FF00 -> 0x34/0x36/0x37
```

`load=0` 说明固件把我手写的 meta 认了下来——**CRC32 算法、字段偏移、字节序全对**，不是"能编译"而是"解析对得上"。这一条同时验掉了 §22.3 状态机里 `REQUESTED` 这个分支：不擦应用区、不跳应用，就地转成一个 UDS 服务端等指令。证据：`.work\sb_pending.txt`。

**③ 清掉 meta：回到 ①**

```powershell
& $oc ... -c "init; reset halt; flash erase_address 0x0801F000 0x800; shutdown"
```

再次复位，`meta load=-2 state=0` → `jump -> app` → 应用正常。这条证明"升级标志清掉就恢复启动"不会卡死——万一升级失败，最坏情况是把 meta 页擦掉即可回退到旧应用（旧应用还在应用区里，因为单区只在 `0x31 FF00` 之后才真正擦它）。

> 坑：`flash erase_address` 前必须 `reset halt`，否则报 `Error: Target not halted / failed erasing sectors`（第一次就踩了，见 `.work\erase_meta.log`）。

---


这一章是全篇的"结算"。规矩只有一条：**只有串口日志里能指着行号念出来的，才算验过**；这块板子里根本没有的东西，写清楚为什么验不了。

![图 21 单板自环验收边界](can-tutorial/21-verification-boundary.svg)

### 23.1 已上板取证（可复现，日志可查）

| 能力 | 结论 | 证据 |
|---|---|---|
| P3 ISO-TP 全栈 | 单帧/首帧/连续帧/流控 `30 00 00`/序列回绕全过，**25 条运行期用例，多周期 `RESULT 25/25 PASS`** | `.work\p3_25_run1.txt`（1,542 行，含 `TC-P3-15..19` 逐条 PASS）、更早的 `.work\p3_final.txt`（20/20 × 8 周期） |
| P3 复位语义 | `0x11 01` → 重启后 `reset_cause=2`（软件复位） | `p3_final2.txt` 中 `[stg] TC-P3-14 PASS` |
| DID 内容 | 11 个 DID 全部接真实数据源（VIN/版本/mV/复位原因/DTC/事件日志…） | `src\uds.c` + `TC-P3-02..06` |
| P4 Flash 驱动 | 擦 16 页 blank=1、8×1024 B 编程 **793~796 ms**、回读 diff=0、CRC `5D3DE8ED` 双向一致 | `TC-P4-01..05` |
| P5 低功耗 | SLEEP 进入 + RTC 唤醒 290~700 ms（LSI 未校准，故不设窗口） | `TC-P5-01/02` |
| 裸机 FDCAN | **9/9 PASS**：初始化/位定时回读/错误计数 + 内部回环收发（7 条）+ 真收发器正常模式 ACK 语义（2 条） | `.work\bm_run18.txt`、`.work\bm_xcvr_run1.txt` |
| 架构收口 | 分层映射 + 三条边界规矩，代码保持已验证布局 | §21 |

### 23.2 本轮补做的 5 条用例与单区升级（都已上板）

P3 里原先"实现了但没进用例"的五个服务，已经补成 `TC-P3-15..19`（`src\p3tester.c`，运行期用例 20 → **25** 条），并拿到了上板结果：

| 用例 | 断言 | 为什么要它 |
|---|---|---|
| `TC-P3-15` | `0x19 01` → `59 01 FF hi lo` | 读 DTC 计数，接现有 8 槽表 |
| `TC-P3-16` | `0x14 FF FF FF` → `54`，随后 `0x19 01` 计数归零 | 清 DTC 真的清掉了，不是只回个正响应 |
| `TC-P3-17` | `0x28 03`→`68 03`、`0x28 00`→`68 00`、`0x28 04`→`7F 28 12` | 通信控制三态 + 非法子功能 NRC，且**必须恢复收发**否则后续用例全聋 |
| `TC-P3-18` | `0x85 02`→`C5 02`、`0x85 01`→`C5 01`、`0x85 07`→`7F 85 12` | DTC 设置开关，同样带恢复 |
| `TC-P3-19` | `0x3E 00`→`7E 00`，随后 `0x22 F186` 仍回 `62 F1 86 03` | 心跳只刷 S3、不切会话 |

**上板结果**：`build\ct117e_p3run\zephyr\zephyr.hex` 刷入（`Verified OK`）后抓 55 s，出现多轮 `[p3] RESULT 25/25 PASS`，且 `TC-P3-15/16/17/18/19` 逐条打印 `PASS`、`TC-P3-14 PASS: reset_cause=2`（见 `.work\p3_25_run1.txt`）。体积：**FLASH 83,280 B / 128 KB（63.54%）**，RAM 20,676 B（63.10%）。

单区升级那套也一并刷入并跑通（见 §22.8），三份镜像的地址与体积都核对过：

| 镜像 | 起始地址 | 结束地址 | 体积 | 上限 |
|---|---|---|---|---|
| `build\g431_bl`（bootloader） | 0x08000000 | 0x08007870 | 30,832 B | 32 KB |
| `build\g431_bl_st`（boot 自测版，仅取证） | 0x08000000 | 0x08007FD8 | 32,728 B | 32 KB |
| `build\ct117e_sb`（单区应用） | **0x08008000** | 0x0801C17C | 82,296 B | 88 KB |
| `build\ct117e_p3run`（取证应用） | 0x08000000 | 0x08014550 | 83,280 B | 128 KB |

判据：单区应用的 hex **第一条数据地址必须是 0x08008000**，否则一刷就把 bootloader 抹了（§22.5 坑 1）。

**当时卡住的原因（已解决，留作教训）**：上一轮连续跑 openocd 后强制 `Stop-Process openocd`，把 4T DAPLink 的固件搞进了坏状态——`init` 一律报 `Error: CMSIS-DAP command CMD_INFO failed`，降速、`transport select swd`、`cmsis-dap backend hid` 全部一样；设备管理器里 `USB\VID_0D28&PID_0204\4T_DAPLINK_` 仍是"工作正常"，但 `pnputil /restart-device` 需要管理员。**只能物理拔插一次 USB 线**，拔插后 `dap_probe4.log` 立刻恢复到 `SWD DPIDR 0x2ba01477 / Cortex-M4 r0p1`。

> 教训：调试器不是普通进程，`Stop-Process -Force` 会把 DAP 固件的命令队列留在半截状态。要中断 openocd，用 `-c "shutdown"` 或让它自己 `exit`。

### 23.3 这块板子 + 自环，验不了的（附原因）

| 项 | 为什么验不了 | 要补什么才能验 |
|---|---|---|
| 多节点仲裁 / ACK 时序 / bus-off 真实恢复 | 2026-12-07 换新 SN65HVD230 后**仍未打通**：MCU 引脚、控制器、位定时、过滤器、收发器芯片、PCAN 配置全部自证正常，但模块端子与 DB9 之间量不到联动（强制显性时两侧仍 1.9 V / 1.9 V），两侧各自"自说自话"（§24）。M_CAN 自环则把帧直接收进自己的 RX FIFO，**不经过收发器、不经过总线**，同样没有第二个节点来竞争、来给 ACK | 先修好/量通"模块端子 ↔ DB9 pin7/pin2"这两根线，再接第二个节点（或 CAN 分析仪） |
| 总线物理层（差分电平、终端电阻、CANH/CANL 极性） | 板上没有 PHY，且无示波器 | 收发器 + 示波器/分析仪 |
| 升级后"真跳进新固件" | **已验**：boot + 单区应用上板，`[bl] jump -> app @0x08008000` 后应用完整启动（§22.8 ①）。剩下的局限是**没有回滚**——单区方案升级中掉电只能重刷 | （已满足；要回滚得换硬件或外部存储） |
| bootloader 侧 `0x34/0x36/0x37` 真帧写入 | **已验（§23.5）**：`CONFIG_BL_SELFTEST` 让 boot 自己当诊断仪，内部回环跑 `10/27/31/34/36/37`，`10/10 PASS`。**原缺口是"没有收发器，外部真帧进不来"**；剩下的局限是回环不经总线，验不到 ACK/仲裁 | 真实总线 + 外部诊断仪，才能补 ACK 与并发 |
| STOP1/STOP2 与待机电流 | 需要电流表与跳线改接；且唤醒后外设重初始化不在自环覆盖内 | 电流表 + 可切换供电 |
| 精确 700 ms 唤醒 | 唤醒源是 LSI（RC 振荡器，未校准），实测 290~700 ms 漂 | LSE 晶振，或读出厂校准值 |
| 裸机 M_CAN 回环"收回"（BM-03/04/05/07） | **已收回（§20.4）**：三个真根因——`TXBAR` 偏移按 Bosch 写成了 G4 的 `TXBCR`（一帧没发）、`RXF0C/SIDFC/RXESC` 等在 G4 上不存在、元素是 72 B 且消息 RAM 只认 32 位访问。修完 9/9 PASS | 已闭环，不再遗留 |

### 23.4 收尾步骤（已全部执行，命令留作复现）

```powershell
# 1) 物理拔插一次 USB 线（DAPLink 与 COM24 会重新枚举）
# 2) 刷刚构建好的 25 用例镜像
& 'C:\xpack-openocd-0.12.0-7\bin\openocd.exe' -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg `
  -c "adapter speed 1000" `
  -c "program C:/Users/xiao1/Desktop/ELAB/kharon/zephyr-workspace/build/ct117e_p3run/zephyr/zephyr.hex verify reset exit"

# 3) 抓 60 s，期望连续多个周期 [p3] RESULT 25/25 PASS
& 'C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\python.exe' `
  C:\Users\xiao1\Desktop\ELAB\.work\serial_cap.py COM24 60
```

单区升级的上板验收（同一次拔插之后就能做，不需要收发器，**只看串口**）：

```powershell
$oc='C:\xpack-openocd-0.12.0-7\bin\openocd.exe'
$base='C:\Users\xiao1\Desktop\ELAB\kharon\zephyr-workspace\build'

# 1) 先刷 bootloader，再刷应用（顺序不能反，但两把 hex 互不重叠，先后都对）
& $oc -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg -c "adapter speed 1000" `
  -c "program $base/g431_bl/zephyr/zephyr.hex verify reset exit"
& $oc -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg -c "adapter speed 1000" `
  -c "program $base/ct117e_sb/zephyr/zephyr.hex verify reset exit"

# 2) 抓 20 s，验收三段打印
& 'C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\python.exe' `
  C:\Users\xiao1\Desktop\ELAB\.work\serial_cap.py COM24 20
```

期望串口（依次出现，缺任何一段都算没通）：

```
[bl] ===== single-bank bootloader =====
[bl] meta load=-2 state=0 ...            ← 首次是空 meta
[bl] app SP/PC 合法 → [bl] jump -> app @0x08008000
（接着是应用自己的 [can]/[st] 日志，证明跳转后外设完整）
```

**实测就是这么出来的**（`.work\sb_boot2.txt`），`SP=0x20004580 / PC=0x0800E665` 之后紧跟着 `[lcd] controller id=0x9325`、`[nvm] boot #839 reset_cause=2`、`[uds] server up 0x7E0 -> 0x7E8`、`[tick] tx` 递增。

再验"进得去、停得住"：构造 `meta state=REQUESTED`（造法与命令见 §22.8 ②）后复位，**实测输出**：

```
[bl] meta load=0 state=1 reason=1 seq=1 size=0 crc=00000000
[bl] upgrade pending -> stay in bootloader
[bl] CAN up, rx=0x7E0 tx=0x7E8, mode=loopback
[bl] waiting for 0x10 02 -> 0x27 -> 0x31 FF00 -> 0x34/0x36/0x37
```

清掉 meta（`reset halt` + `flash erase_address 0x0801F000 0x800`）再复位，又回到 ①，应用照常起来。至此单区状态机三个分支（无标志 / 待升级 / 清标志）都点过一遍。

判定标准：`RESULT 25/25 PASS` 且 `TC-P3-15..19` 逐条 PASS；任意一条 FAIL，先把它的 `[p3]` 行贴出来再改代码——**不要因为"其它都过了"就放过它**。

### 23.5 片内自测：让 bootloader 自己当诊断仪（已上板 10/10 PASS）

§23.3 里最后一格"boot 侧 `0x34/0x36/0x37` 真帧写入"原本是这个项目唯一还想做、却被硬件卡住的增量。做法不是去借收发器，而是**把诊断仪搬进片内**：M_CAN 的 loopback 能把发出去的帧收回自己的 RX FIFO，那就让 bootloader 同时扮演两个端点。

![图 24 片内自测：一块板、一颗 M_CAN，两个 UDS 端点](./can-tutorial/24-bl-selftest-loop.svg)

图 24 里有三处是这套自测的全部机关：① 两个 `isotp_ctx`（诊断仪 `rx=0x7E8/tx=0x7E0`、ECU `rx=0x7E0/tx=0x7E8`），帧靠 M_CAN 内部回环自己收回来；② 中断只把帧塞进 `bl_rxq`，真正跑 ISO-TP 和 UDS 的是 `bl_rx` 线程——这条是自测第一天炸出来的 bug 逼出来的（见本节末尾的"真 bug"）；③ 擦写目标被 `bl_uds_set_target()` 挪到 4 KB scratch，meta 一律不写。

**为什么要切目标区**：`0x34` 在单区实现里只接受"地址 == 目标区起点"。自测若沿用应用区，`0x31 FF00` 会先把正在运行的代码擦掉——板子当场变砖。所以自测开始前调 `bl_uds_set_target(UM_SCRATCH_ADDR, UM_SCRATCH_SIZE)`，把擦/写/校验的目标整体挪到 page 60–61 的 4 KB scratch；`0x37` 在非应用目标下不写 READY meta、不置 `exit_pending`，跑完启动判定照旧。

**构建与体积**：

```powershell
$env:ZEPHYR_SDK_INSTALL_DIR='C:/Users/xiao1/zephyr-sdk-1.0.1'
cd C:\Users\xiao1\Desktop\ELAB\kharon\zephyr-workspace
& '...\kharon-ide\.deps\venv\Scripts\west.exe' build -p always -d build\g431_bl_st `
  -b nucleo_g431rb applications\stm32g4\g431_can_bootloader `
  -- -DCONFIG_BL_CAN_LOOPBACK=y -DCONFIG_BL_SELFTEST=y
```

32,728 B / 32 KB（**99.88%**，只剩 32 B）。这是"把用例名压成两位编号、自测源文件按 Kconfig 条件编译"之后的结果——第一版带着长用例名直接链接失败（`region FLASH overflowed by 168 bytes`）。自测只是取证构建，量产 bootloader 不开这个开关：30,832 B（94.09%）。

**用例与实测**（`.work\blst_run5.txt`，一条不漏地贴原样）：

| 用例 | 请求 | 期望 | 实测 |
|---|---|---|---|
| BL-ST-01 | `10 02` | `50 02 ..`（带 P2 参数） | PASS |
| BL-ST-02 | `27 01` | `67 01` + 4 B 种子 | PASS（种子 `11223364`） |
| BL-ST-03 | `27 02` + key | `67 02` | PASS |
| BL-ST-04 | `31 01 FF 00` | `71 01 FF 00 00` 且 scratch 空白 | PASS（`erase OK blank=1`） |
| BL-ST-05 | `34` 指向应用区 | `7F 34 31` | PASS（`NRC 34 31`） |
| BL-ST-06 | `34` 指向 scratch、1024 B | `74 20 00 82` | PASS |
| BL-ST-07 | `36 09`（块号跳号） | `7F 36 24` | PASS（`NRC 36 24`） |
| BL-ST-08 | `36 01..08` 各 128 B | `76 01..76 08` | PASS（8 块 296 ms） |
| BL-ST-09 | `37` | `77` + CRC32 | PASS（`6FEA9368`，与固件内 `bl_crc32()` 现算一致） |
| BL-ST-10 | 回读 1024 B | 逐字节相同 | PASS（`diff=0`） |

串口原文（节选，完整见 `.work\blst_run5.txt`）：

```
[bl] ===== single-bank bootloader =====
[bl] app region 0x08008000 + 90112 B, meta A 0x0801F000 / B 0x0801F800
[bl] CAN up, rx=0x7E0 tx=0x7E8, mode=loopback
[blst] ===== bootloader selftest (target scratch 0x0801E000) =====
[bl] session=2
[blst] 01 PASS
[bl] 0x27 seed=11223364
[blst] 02 PASS
[bl] 0x27 unlocked
[blst] 03 PASS
[bl] erase 0x0801E000 (4096 B)...
[bl] erase OK blank=1
[blst] 04 PASS
[bl] NRC 34 31
[blst] 05 PASS
[bl] 0x34 addr=0801E000 size=1024
[blst] 06 PASS
[bl] NRC 36 24
[blst] 07 PASS
[blst] 08 PASS
[bl] 0x37 OK crc=6FEA9368 size=1024 -> ready to jump
[blst] 09 PASS
[blst] crc expect=6FEA9368 got=6FEA9368, 8 blocks in 296 ms
[blst] 10 PASS
[blst] readback diff=0
[blst] RESULT 10/10 PASS
[bl] selftest PASS
[bl] meta load=-2 state=0 reason=0 seq=0 size=0 crc=00000000
[bl] jump -> app @0x08008000, SP=0x20004580, PC=0x0800E665
```

注意最后三行：自测跑完 meta 仍是 `state=0`，启动判定照旧把控制权交给应用——这正是"写 scratch 不写 meta"要达到的效果。

#### 自测第一天就炸出来的真 bug：UDS 响应在中断里发

第一版自测跑到 `0x10 02` 就 `Kernel panic`：

```
r3/a4:  0x00000004 r12/ip:  0x08006055 r14/lr:  0x08003df3
Faulting instruction address (r15/pc): 0x080044f0
>>> ZEPHYR FATAL ERROR 4: Kernel panic on CPU 0
Fault during interrupt handling
```

`addr2line` 一查就清楚了：`0x080044f0 = z_pend_curr (sched.c:363)`，`0x08003df3 = z_impl_k_sem_take (sem.c:181)`，`0x08006055 = can_stm32fd_write_mram`。调用链是

```
CAN RX 中断 → isotp_feed → bl_uds_handle → reply → isotp_send → can_send → k_sem_take  ✗
```

`can_send()` 要等 TX 完成信号量，而 `k_sem_take` 在 ISR 里是非法的。**这不是自测代码的毛病**——真实升级时外部诊断仪发 `0x10 02` 打进来，一样会炸，只是之前没有收发器，这段从来没被真帧触发过。自测的价值在这里体现得最直接。

修法沿用主应用的做法：中断里只拷贝入队，再起一个线程处理。

```c
static void can_rx_cb(const struct device *dev, struct can_frame *frame, void *user_data)
{
	struct bl_rx_frame f = { .id = frame->id, .dlc = frame->dlc };

	memcpy(f.data, frame->data, frame->dlc);      /* 中断里只做 10 字节拷贝 */
	(void)k_msgq_put(&bl_rxq, &f, K_NO_WAIT);     /* 队列满就丢，N_Cr 超时兜底 */
}

K_THREAD_DEFINE(bl_rx_tid, 1024, bl_rx_thread, NULL, NULL, NULL, 5, 0, 0);
```

`bl_rx_thread` 按 `frame->id` 分派：`0x7E8` 交给自测的 tester ctx，其余给服务端 ctx；`uds_ready` 标志保证线程不会在 `isotp_init()` 之前跑起来。修完重编，常规 bootloader 30,832 B，重新烧回板子复测，`[bl] jump -> app` + 应用 `[tick] tx=113(+20) per=100ms` 全部正常（`.work\sb_boot3.txt`）。

#### 这一格验到什么、没验到什么

| 验到了 | 没验到（原因） |
|---|---|
| boot 侧 UDS 服务端对 `10/27/31/34/36/37` 的完整处理、NRC、块序列检查 | 真实总线上的 ACK 位与错误帧——回环不经收发器 |
| ISO-TP 多帧请求（130 B）的分片/重组、FC 握手、STmin | 第二节点并发带来的仲裁与优先级反转 |
| Flash 擦 4 KB / 写 1024 B / 回读 diff=0 / CRC32 与现算一致 | 真实 88 KB 应用镜像走 `0x34/0x36/0x37` 的端到端（自测只搬 1 KB，避免擦应用区） |
| 目标区守卫：指向应用区的 `0x34` 被 `7F 34 31` 拒掉 | 掉电中断的真实时序（可加继电器做，本轮无） |

最后一条"1 KB 而不是 88 KB"是有意的：scratch 只有 4 KB，而"真把 82 KB 应用写进应用区"这件事已经由 §22.8 的整片烧录 + 跳转验证覆盖，自测不重复做，也就不冒把板子写坏的风险。

---



| 项 | 结论 | 证据 |
|---|---|---|
| P3 ISO-TP + UDS | 100%，**25/25 PASS 多周期** | `.work\p3_25_run1.txt` |
| DID 内容 | 100%，11 个 DID 全接真实数据源 | `uds.c` + `TC-P3-02..06` |
| P4 升级协议 | 100%（协议/算法完备 + bootloader 已上板跳转 + **boot 侧 `0x34/0x36/0x37` 片内自测 10/10 PASS**）；唯一未覆盖的是真实总线的 ACK/仲裁与单区无回滚 | §22、§22.8、§23.5 |
| P4 Flash 驱动 | 100%（擦/写/回读/CRC 全过） | `TC-P4-04/05`、`BL-ST-04/08/09/10` |
| P5 低功耗 | 约 50%（SLEEP + RTC 唤醒可验，STOP1 不进） | `TC-P5-01/02` |
| 裸机 FDCAN | **9/9 PASS**（初始化/位定时/错误计数 + 内部回环 2 B/8 B/FIFO 深度 3/20 帧连发 + 真收发器 ACK 语义/回环可逆） | `.work\bm_run18.txt`、`.work\bm_xcvr_run1.txt` |
| 架构收口 | 分层映射 + 边界规矩（未物理拆目录） | 本章 §21 |
| 单区升级 | **已上板 PASS**：boot 30,832 B + 应用 82,296 B；`jump -> app`、`REQUESTED` 停住、清标志恢复 三条分支全验 | `.work\sb_boot2.txt`、`sb_pending.txt`、`sb_jump_after_clear.txt`、`sb_boot3.txt` |
| boot 片内自测 | **已上板 10/10 PASS**：`10/27/31/34/36/37` 真帧经内部回环跑通，擦 scratch、写 1024 B、CRC `6FEA9368`、回读 `diff=0` | `.work\blst_run5.txt` |
| 无法验证项 | 5 类，逐条原因与前置条件（原第 4 条已由 §23.5 补掉） | §23.3 |
| 双节点闭环（板 ↔ PCAN） | **未通过（2026-12-07）**：软件侧（控制器/位定时/过滤器/引脚）、收发器芯片、PCAN 配置逐项自证正常，两侧各自"自说自话"；断点锁定在"模块端子 ↔ DB9"的两根线上，非软件缺陷 | §24、`.work\canbus\` 全套日志 |
| 镜像体积 | 25 用例版 83,280 B / 128 KB（63.54%），RAM 20,676 B（63.10%）；单区应用 82,296 B / 88 KB（91.33%）；boot 30,832 B / 32 KB（94.09%）；boot 自测版 32,728 B（99.88%） | `build\ct117e_p3run`、`build\ct117e_sb`、`build\g431_bl`、`build\g431_bl_st` |

---

## 24. 双节点闭环复盘：这一轮没打通，但把断点夹住了

![图 25 双节点闭环的断点](can-tutorial/25-two-node-debug.svg)

这一节记录的是一次**没有成功的验收**。写它的理由有两个：一是别把"软件全对"和"总线通了"混成一件事；二是这轮推翻了四个看起来很专业的判断，过程本身比结论值钱。

### 24.1 台架与构建

| 项 | 配置 |
|---|---|
| 板侧 | CT117E-M4 + 第三片 SN65HVD230（VCC 3.3 V；**绝对不能接 5 V**，该器件绝对最大 4 V） |
| PC 侧 | PEAK PCAN-USB（`VID_0C72 PID_000C`）+ `python-can`（PCANBasic 后端） |
| 固件 | 正常模式构建 `build\ct117e_bus`：`-DCONFIG_APP_SINGLE_BANK=y`、默认 `APP_CAN_LOOPBACK=n`、`APP_SELFTEST=n`；71,944 B / 88 KB，RAM 50.79%，烧录 `Verified OK` |
| 接线 | PA12→TXD、PA11←RXD、共地；模块 CANH→DB9 pin7、CANL→pin2、GND→pin3；J13/J14 断开 |
| 波特率 | 500 kbps，采样点 87.65%（与自环、裸机工程同一套参数） |

### 24.2 现场现象与活寄存器

```
[can] send id=0x080 ret=-11 (0xFFFFFFF5)     ← -EAGAIN
（每 100 ms 一拍，err 每拍 +20，tx 始终为 0）
```

| 寄存器（基址 0x40006400） | 读数 | 含义 |
|---|---|---|
| `CCCR` 0x018 | `0x00000000` | INIT=0、MON=0，确实是正常模式 |
| `ECR` 0x040 | `0x000000D0` | TEC=208，已进入 error-passive |
| `PSR` 0x044 | `0x0000077B` | LEC=3，**ACK error** |
| `TXBRP` 0x0C8 | `0x7`（早期）→ `0x0`（后期） | 三个邮箱先全挂起，后来一个都不挂 |
| `TXBTO` 0x0D4 | `0` | 从来没有帧完成仲裁 |

`TXBRP=0` 同时 `TXBTO=0` 是这轮最关键的一次读数：它说明控制器**一次都没有真正把帧推上总线**，而不是"发出去了没人应答"。所以 `can_send` 恒返回 `-EAGAIN` 只是 bus-off 之后 TX 完成信号量被耗干的**次生现象**，不是根因。

### 24.3 四个被现场推翻的判断（都写下来）

| 当时看起来成立的判断 | 为什么错 |
|---|---|
| "`LEC=3` 是 ACK error，说明位流全通、只缺对端" | 只在**真的发出了帧**时成立。`TXBRP/TXBTO` 全 0 时，`LEC=3` 是历史错误位，不能当"位流完美"的证据 |
| "PCAN `status=OK` 说明有人在 ACK" | `BUSOFF_AUTORESET=0xFF`，bus-off 几毫秒内自动复位；250 ms 轮询几乎永远读到 OK。**status 不能作"是否被应答"的判据** |
| "强制显性 9 s，PCAN 毫无反应，说明总线断开" | 纯接收端看到持续显性只会当成"一帧正在进行"，不报错、不计错误。**沉默不是证据** |
| "`bus.send()` 返回成功，所以帧已经上总线了" | python-can 的 `send()` 只代表进入驱动队列；有没有被 ACK 要看板侧寄存器 |

还有一条自己踩的：**用 GPIO 直驱判断 TX/RX 是否接反时读错了十六进制位**。`MODER=0xAAA9FFFC` 里的 `9` 是 PA9/PA8 那两位，不是 PA12；PA11/PA12 对应的是 `0xFF`。误读直接导致过一次"接反了"的错误结论，后来读回 `0xAAA9FFFC` 才纠正。

### 24.4 三条互相独立的判据，指向同一个结论

| 判据 | 做法 | 结果 |
|---|---|---|
| 反证接收 | `RXGFC` 读回 `0x081C002B`（含 `ANFS=1`，非匹配标准帧也进 FIFO0），PCAN 连发 60 帧 `0x100` | 板侧 `ECR=0`、`RXF0S=0`、`RXF0A=0`：一帧没进来，也没有任何接收错误 |
| 反证发送 | 读 `TXBRP / TXBTO / TEC` | 全 0：控制器一帧都没仲裁出去 |
| 反证物理层 | `halt` 后把 PA12 改成普通输出并拉低（`MODER=0xA9A9FFFC`、`ODR=0x00000100`），此时 `IDR=0x00004F01` | PA11=0：收发器把显性回声给 MCU，**驱动级与接收侧都是活的**；但此时模块端子与 DB9 量到的 CANH/CANL 仍是 **1.9 V / 1.9 V**（SN65HVD230 隐性电平，VCC/2 附近） |

三条合起来只有一种解释：**两侧根本不在同一条差分对上**。MCU 侧到收发器芯片是一条通的路，PCAN 侧配置也正常，断在"模块 CANH/CANL 端子"与"DB9 pin7/pin2"之间。

顺带排除掉的：CANH/CANL 对调（现象完全不变）、模块供电（3.3 V 正常）、PCAN 用法（`LISTEN_ONLY=0`、`FILTER=0`、`DEVICE_ID=0x2`、init/status 均 0）、板子引脚（PA11 跟随 PA12，三次读数 `0xDF01 / 0x4F01 / 0xC701`）。

### 24.5 结论

- **不能宣称闭环。** 至今没有任何一帧真正从板子发到总线上，也没有任何一帧从 PCAN 进入板子。
- **也不能归因于软件。** 控制器、位定时、过滤器、收发器芯片、PCAN 配置逐项自证正常；失败点在"显性保持 + 四点电压"这一步被夹住。
- **真正的欠账只有一条**：那两根线到底有没有接在同一条差分对上。断电用通断档量"模块 CANH ↔ DB9 pin7""模块 CANL ↔ DB9 pin2"就能定论——这是下次开工的第一个动作，不是最后一个。

### 24.6 下次的五分钟顺序（别再从头试）

1. **断电**，通断档量两根信号线 + 一根地线（模块端子 ↔ DB9 针脚），不导通则一切免谈。
2. 上电，量模块 VCC（3.3 V）与 PA12 空闲电平（应约 3.3 V）。
3. `halt` + `PA12=0` 保持显性，读 `IDR`（PA11 应为 0），同时量 CANH≈3.0 V / CANL≈1.0 V。
4. 恢复 `MODER=0xAAA9FFFC`、`reset run`，读 `TXBRP/TXBTO`：只有这两个开始动，才谈得上"发出去了"。
5. 板侧 `TXBRP` 动了而 PCAN 仍 0 帧 → 再查终端电阻与极性；两边都动 → 才轮到 ACK/仲裁。

### 24.7 复现与日志

```powershell
# 正常模式构建
$env:ZEPHYR_SDK_INSTALL_DIR='C:/Users/xiao1/zephyr-sdk-1.0.1'
cd C:\Users\xiao1\Desktop\ELAB\kharon\zephyr-workspace
& '...\kharon-ide\.deps\venv\Scripts\west.exe' build -p always -d build\ct117e_bus `
  -b nucleo_g431rb applications\stm32g4\ct117e_can_node -- `
  -DCONFIG_APP_SINGLE_BANK=y "-DEXTRA_DTC_OVERLAY_FILE=boards/single_bank.overlay"

# 烧录
& 'C:\xpack-openocd-0.12.0-7\bin\openocd.exe' -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg `
  -c "adapter speed 1000" `
  -c "program C:/Users/xiao1/Desktop/ELAB/kharon/zephyr-workspace/build/ct117e_bus/zephyr/zephyr.hex verify reset exit"
```

证据都在 `C:\Users\xiao1\Desktop\ELAB\.work\canbus\`：`live1..4.txt`（活寄存器）、`gpio1..5.txt`（引脚直驱）、`dom10.txt`（显性保持）、`hold_dom2.txt`（最后一次显性保持的三个寄存器）、`txbto.txt`、`params2.txt`（PCAN 参数）、`pcanside_check.txt`（PCAN 侧核对）、`final5_*.txt`（闭环尝试）。

> 一句话：**"软件全对"和"总线通了"是两件事。** 这轮的收获不是打通，而是把"通不了"精确地缩到两根线上，并且顺手拆掉了四个看起来很专业的错误判据。
