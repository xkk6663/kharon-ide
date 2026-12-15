# CT117E-M4 BCM-lite：P1 信号层 + P2 可靠性 执行计划

> 版本 v1.0 ｜ 2026-12-06 ｜ 状态：待评审
> 范围：`ct117e_can_node` 从「裸数据链路层示例」演进为「车身控制节点雏形」，只做 P1 + P2。
> 前置：工程已能编译、`NBTP` 已实机读回验证；**SN65HVD230 是否到货不阻塞本计划**（见 §9.1）。
> 事实来源：全部取自 `zephyr-workspace/applications/stm32g4/ct117e_can_node` 与 `ct117e_board_test` 源码、`docs/CT117E-实板验收记录.md`、`docs/CT117E-硬件引脚总表.md`。文中标注「源码依据」的条目可直接核对。

---

## 0. 范围：做什么，不做什么

**做**：报文有语义（DBC）、状态机、命令执行、按键输入、超时降级；参数与故障记录的掉电保存、看门狗、复位原因。

**不做**（留给后续阶段，别混进来）：

- ⚠️ ISO-TP / UDS 任何服务（P3）—— **本轮已落地并上板取证，见文末第 10 章**
- ⚠️ Bootloader / 刷写（P4）—— **本轮落地 70%（协议 + Flash 算法），见第 10 章**
- ⚠️ 休眠唤醒（P5）—— **本轮落地约 50%（SLEEP + RTC 唤醒），见第 10 章**
- ⚠️ AUTOSAR 工具链（P6，且只做映射图）—— **本轮做逻辑分层收口，未拆目录**
- ❌ 换 RTOS、换芯片、换板子

一条纪律：**这四周内不新增任何硬件依赖。** 所有 P1/P2 功能都落在现有板子的 LCD、LED、按键、M24C02、ADC 上。

---

## 1. 基线：现在这块板到底有什么

| 项 | 现状 | 证据 / 源码依据 |
|---|---|---|
| MCU / 主频 | STM32G431RBT6，170 MHz，128 KB Flash / 32 KB SRAM | `boards/nucleo_g431rb.overlay` + 构建输出 |
| 固件体积 | FLASH 47,528 B（36.26 %）、RAM 9,728 B（29.69 %）→ T1.3 后 **48,204 B（36.78 %）**，RAM 不变 | 构建输出 |
| CAN 时序 | 500.000 kbps，`NBTP=0x12019314`，采样点 87.65 % | 2026-12-04 实机读回 |
| CAN 报文 | `0x080` 发 4 字节计数，`0x100` 收不解析，100 ms 周期 | `src/main.c` L11-13、L248-281 |
| LCD | 8 行 × 24 字符，带行缓存判重 | `src/main.c` L34-56、L117-140 |
| LED | `leds_set(mask)`，**低电平点亮**（`0xFD` 点亮 LD2） | `src/main.c` L264-268、`src/leds.h` |
| 按键 | 板测里有驱动：B1=PB0、B2=PB1、B3=PB2、B4=PA0，上拉、低有效、2 次去抖 | `ct117e_board_test/src/keys.c` |
| 模拟输入 | AO1/R38 → PB12 → `ADC1_IN11`，读 mV 接口现成 | `ct117e_board_test/src/adc_scan.c` |
| EEPROM | U2 M24C02，256 B，`0x50`，**实板 PASS**（读出 `1c 42 00 02`） | `docs/CT117E-实板验收记录.md` |
| EEPROM 总线 | PB6/PB7 位翻转 I2C（`gpio-i2c`），节点已在 overlay 里定义好 | `boards/nucleo_g431rb.overlay` L18-37 |
| SPI NOR | **不可用**：实板 V1.1 未装 U9（读 `FF/FF/FF`）；且 PB12/PB15 已给 ADC，`&spi2` 是 `disabled` | `docs/CT117E-硬件引脚总表.md` §2.6 |
| 看门狗 / 复位原因 | 未启用；`iwdg` 节点在 DTS 里存在 | `zephyr/dts/arm/st/g4/stm32g4.dtsi` L243 |

**结论**：P1/P2 需要的硬件，除了「I2C 驱动没在 Kconfig 里打开」以外，全部就绪。这是这份计划能压到 4 周的前提。

---

## 2. 目标态：四周后这块板是什么

### 2.1 功能定义

一个**车身控制节点**（BCM-lite）：

- **输入**：4 个按键（B1–B4）、1 路模拟量（AO1 电位器，模拟光照/温度类传感器）、CAN 命令帧 `0x100`。
- **输出**：8 个 LED（LD1–LD7 作为应用执行器，LD8 作 1 Hz 心跳）、LCD（本地仪表）、CAN 状态帧 `0x080`、命令回执 `0x081`、按键事件 `0x082`。
  > LED 分工是 T1.4 定的：LD8 留给心跳，避免"发送活动指示"和"命令控制 LED"互相抢同一个位（现有代码用 `0xFD` 点亮 LD2，T1.4 会整体接管 `leds_set()`）。
- **存储**：参数、故障码（DTC）、事件日志、启动记录，全部在 256 B EEPROM 里。
- **守护**：看门狗、复位原因记录、通信超时降级。

### 2.2 状态机（4 态）

```
        ┌──────────┐  LCD+LED 就绪, FDCAN start 成功
        │  INIT    │──────────────────────────────┐
        └──────────┘                              ▼
                                            ┌──────────┐
        收到 0x100（连续 2 帧）且总线正常 ──►│  NORMAL  │
                                            └────┬─────┘
                     300 ms 无 0x100              │  bus-off
                                    ┌─────────────┴────────┐
                                    ▼                      ▼
                              ┌──────────┐          ┌──────────┐
                              │ DEGRADED │          │  FAULT   │
                              └────┬─────┘          └────┬─────┘
                    连续 2 帧 0x100 │                     │ can_recover 成功
                                    └──► NORMAL           └──► NORMAL
```

| 状态 | 值 | 输出行为 | 上报 |
|---|---|---|---|
| INIT | 0 | LED 全灭，只刷 LCD | `NodeState=0` |
| NORMAL | 1 | 执行 CAN 命令，LED 跟随 `LedMask` | `FaultLevel=OK` |
| DEGRADED | 2 | **保持最后一次有效输出**，仍发 `0x080` | `FaultLevel=WARN`，`ErrFlags.bit1=1` |
| FAULT | 3 | LED 全灭（安全态），只发状态帧 | `FaultLevel=MAJOR`，`ErrFlags.bit2=1` |

设计要点（也是面试会被问的点）：**超时后「保持旧值」还是「进安全态」是产品决策，不是代码细节。** 这里默认选「保持」，因为车身灯光类执行器突然全灭比保持更危险；策略做成参数 `degrade_policy`（附录 A），存在 EEPROM 里，可现场切换、掉电保持。

### 2.3 报文清单

| ID | 名称 | 方向 | 周期/触发 | DLC | 说明 |
|---|---|---|---|---|---|
| `0x080` | `BCM_Status` | BCM → 总线 | 100 ms | 8 | 状态、按键、LED、计数器、故障标志、模拟量、负载率 |
| `0x081` | `BCM_CmdAck` | BCM → 总线 | 事件（命令被接受/拒绝） | 4 | 回显 `Cmd_Seq` + 结果 |
| `0x082` | `BCM_KeyEvent` | BCM → 总线 | 事件（去抖后边沿） | 3 | 按键索引 + 按下/释放 |
| `0x100` | `Body_Cmd` | 测试端 → BCM | 100 ms | 8 | 目标 + 动作 + 参数 + 序号 |

### 2.4 `0x080` 位布局（Intel / 小端，源码 `app_signals.c` 按此实现）

| 字节 | 位 | 信号 | 类型 | 说明 |
|---|---|---|---|---|
| 0 | 0–1 | `NodeState` | 2 bit | 0 INIT / 1 NORMAL / 2 DEGRADED / 3 FAULT |
| 0 | 2–3 | `FaultLevel` | 2 bit | 0 OK / 1 WARN / 2 MAJOR / 3 CRITICAL |
| 0 | 4–7 | `KeyMask` | 4 bit | bit0=B1…bit3=B4，1=按下 |
| 1 | 0–7 | `LedMask` | 8 bit | bit0=LD1，**1=点亮**（写硬件时要取反，见 §4 T1.4） |
| 2 | 0–7 | `TxCounter` | 8 bit | 每发一帧 +1，回卷到 0，用于对端算丢帧率 |
| 3 | 0–7 | `ErrFlags` | 8 bit | bit0 TX 错误 / bit1 命令超时 / bit2 bus-off / bit3 NVM 校验失败 / bit4 模拟量越界 |
| 4–5 | — | `Sensor_mV` | 16 bit | AO1 电位器，单位 mV，factor 1 |
| 6 | 0–7 | `BusLoad_pct` | 8 bit | 估算总线负载百分比，0–100 |
| 7 | — | `Reserved_Status` | 8 bit | 恒 0，留给 P3 放诊断状态 |

> `LedMask` 的 bit7（LD8）在硬件输出时被 1 Hz 心跳覆盖，命令写这一位不生效；协议仍保留 8 bit，是为了以后把心跳改成可配置时不改 DBC。

### 2.5 `0x100` 位布局

| 字节 | 信号 | 说明 |
|---|---|---|
| 0 | `Cmd_Target` | 0 NONE / 1 LED / 2 NODE_STATE / 3 DTC_CLEAR / 4 SAVE_PARAM |
| 1 | `Cmd_Action` | 0 OFF / 1 ON / 2 TOGGLE / 3 SET |
| 2 | `Cmd_Arg` | LED 时是位掩码（bit0=LD1）；NODE_STATE 时是目标状态；SET 时是值 |
| 3 | `Cmd_Seq` | 序号，**只有变化才执行**，防止 100 ms 周期重复执行同一条命令 |
| 4–7 | `Cmd_Reserved` | 恒 0 |

> 已确认（2026-12-06）：**采用"变化才执行"**。同一个 `Cmd_Seq` 连发 N 次只执行一次，`seq` 变才视为新命令。代价是对端必须维护序号，收益是天然免疫周期重发。

### 2.6 事件帧与回执策略

- `0x081`：`Ack_CmdSeq`(b0)、`Ack_Result`(b1，0 ACCEPTED / 1 UNKNOWN_TARGET / 2 BAD_ACTION / 3 OUT_OF_RANGE / 4 BUSY)、`Ack_StateAfter`(b2)、保留(b3)。
- `0x082`：`Evt_KeyIdx`(b0，1–4)、`Evt_KeyAction`(b1，0 释放 / 1 按下)、保留(b2)。

回执策略（已确认，2026-12-06 修订）：

| 情况 | 是否回 `0x081` | 说明 |
|---|---|---|
| 命令被拒绝（未知目标 / 动作不合法 / 参数越界 / 忙） | **立即回，每条都回** | 拒绝是异常，不能攒；调试时最需要这条 |
| 命令被接受 | **累计 10 条回一次** | `accepted_since_ack >= 10` 时回一条，`Ack_CmdSeq` 取第 10 条的 seq |
| 一次性重要命令（`DTC_CLEAR`、`SAVE_PARAM`） | **立即回** | 这类命令对结果敏感，不能等攒够 10 条 |

这样总线负载不会被回执撑起来：正常 10 条命令/秒时，`0x081` 只有 1 帧/秒。

### 2.7 DBC 已落地并校验

文件：`applications/stm32g4/ct117e_can_node/dbc/bcm_lite.dbc`

已用 `cantools 45.3.1` 做过编解码往返验证（不是只"能打开"）：

```
0x080 BCM_Status   dlc=8 sigs=9
0x081 BCM_CmdAck   dlc=4 sigs=4
0x082 BCM_KeyEvent dlc=3 sigs=3
0x100 Body_Cmd     dlc=8 sigs=5

BCM_Status  raw: 31 0F 11 00 C0 30 0C 00
  → NodeState=NORMAL FaultLevel=OK KeyMask=3 LedMask=15
    TxCounter=17 ErrFlags=0 Sensor_mV=12480 BusLoad_pct=12
Body_Cmd    raw: 01 02 03 09 00 00 00 00   → LED / TOGGLE / arg=3 / seq=9
```

> 注意 `byte0=0x31` 的来历：`KeyMask(0x3)<<4 | FaultLevel(0)<<2 | NodeState(1)`。这条手算要在 T1.2 的单测里断言，防止以后改位序悄悄改坏协议。

---

## 3. 代码结构

### 3.1 文件清单（`applications/stm32g4/ct117e_can_node`）

| 文件 | 动作 | 职责 |
|---|---|---|
| `dbc/bcm_lite.dbc` | ✅ 已建 | 协议定义，唯一事实来源 |
| `src/app_signals.h/.c` | ✅ 已实现（T1.2） | 4 条报文的 pack/parse + 位布局自检，不依赖任何驱动 |
| `src/node_state.h/.c` | 新增（T1.6） | 4 态状态机与迁移条件 |
| `src/keys.c/.h` | **已在源码树，只需加进 CMakeLists** | 按键扫描：`keys_init()` / `keys_scan()` 返回稳定掩码，B1–B4 = `BIT(0..3)` |
| `src/adc_scan.c/.h` | **已在源码树，只需加进 CMakeLists** | `adc_scan_init()` / `adc_scan_read_mv(0, &mv)`，通道 0 = AO1/PB12 |
| `src/i2c_test.c/.h` | **已在源码树，只需加进 CMakeLists** | 已有 `eeprom_board_test()` 读前 16 B，可直接当 T2.1 验证 |
| `src/freq_capture.c`、`src/usb_cdc_test.c`、`src/spi_nor_test.c` | **不编译** | 本阶段用不到；NOR 在 V1.1 上不可用（§1） |
| `src/nvm.h/.c` | 新增 | EEPROM 布局、双副本、CRC 校验、写队列 |
| `src/crc16.h/.c` | 新增 | CRC-16/CCITT-FALSE，纯函数 |
| `src/dtc.h/.c` | 新增 | DTC 表与事件日志的读写封装（底层走 `nvm`） |
| `src/can_cmd.h/.c` | 新增 | 命令解析、执行、回执 |
| `src/main.c` | 改造 | 只留初始化、100 ms 调度、LCD 渲染 |
| `tools/p1_check.py` | 新增 | PCAN 侧：发 `0x100`、解 `0x080`、校验回执、复现降级 |
| `tools/dbc_lint.py` | 新增 | 校验 DBC 与固件位布局一致（枚举、DLC、字节序） |
| `Kconfig` | 新增 | `APP_CAN_LOOPBACK` 开关，供无 PHY 验证 |
| `boards/nucleo_g431rb.overlay` | 微调 | 只加 `iwdg`（可选，看门狗默认已使能） |

`CMakeLists.txt` 的 `target_sources` 从 3 个文件扩到 12 个（`main.c`、`lcd_ct117e.c`、`leds.c` + `keys.c`、`adc_scan.c`、`i2c_test.c` + `app_signals.c`、`node_state.c`、`nvm.c`、`crc16.c`、`dtc.c`、`can_cmd.c`）。**不要**把 `spi_nor_test.c`、`freq_capture.c`、`usb_cdc_test.c` 加进来——加了只会占 Flash。

### 3.2 关键接口（先定签名，再写实现）

```c
/* app_signals.h —— 纯数据，无硬件依赖，可在 host 上单测 */
struct bcm_status {
	uint8_t  node_state;      /* 0..3 */
	uint8_t  fault_level;     /* 0..3 */
	uint8_t  key_mask;        /* bit0..3 */
	uint8_t  led_mask;        /* bit0..7, 1 = on */
	uint8_t  tx_counter;
	uint8_t  err_flags;
	uint16_t sensor_mv;
	uint8_t  bus_load_pct;
};
void bcm_status_pack(const struct bcm_status *s, uint8_t out[8]);
void bcm_status_unpack(const uint8_t in[8], struct bcm_status *s);

struct body_cmd {
	uint8_t target, action, arg, seq;
};

/* node_state.h */
enum bcm_state { BCM_INIT = 0, BCM_NORMAL = 1, BCM_DEGRADED = 2, BCM_FAULT = 3 };
void bcm_state_on_cmd_rx(uint32_t now_ms);
void bcm_state_on_cmd_timeout(uint32_t now_ms);
void bcm_state_on_bus(uint32_t now_ms, enum can_state st);
enum bcm_state bcm_state_get(void);
uint8_t bcm_state_fault_level(enum bcm_state st);

/* nvm.h —— 全部阻塞写都发生在 nvm 线程里，调用方只入队 */
int  nvm_init(void);                       /* 读双副本、选有效块、填默认值 */
int  nvm_get_param(uint8_t id, uint32_t *value);
int  nvm_set_param(uint8_t id, uint32_t value);   /* 标记脏，异步落盘 */
int  nvm_flush(k_timeout_t timeout);        /* 掉电前/测试时强制刷盘 */
uint32_t nvm_write_count(void);             /* 累计写次数，用于寿命观测 */

/* dtc.h */
int dtc_report(uint16_t code, uint8_t status);    /* 首次出现才写 NVM */
int dtc_clear_all(void);
int dtc_count(void);

/* can_cmd.h */
bool body_cmd_parse(const struct can_frame *f, struct body_cmd *out);
void can_cmd_execute(const struct body_cmd *cmd, struct bcm_status *st);
```

写代码时的三条硬规矩：

1. `app_signals.c` 里**不许出现 `#include <zephyr/drivers/...>`**，只有 `stdint.h`。这样能在 PC 上编译跑单测。
2. 任何 EEPROM 写都只能由 `nvm` 线程发起；主循环只调 `nvm_set_param()`。
3. `main.c` 主循环保持 100 ms 节拍，不做阻塞操作（现有 `can_send(..., K_NO_WAIT, cb, NULL)` 已经是这个写法，别退回 `K_FOREVER`）。

### 3.3 配置增量

`prj.conf` 追加（现有 16 行不动）：

```conf
# --- P1 ---
CONFIG_ADC=y                 # AO1/PB12，模拟量
CONFIG_ADC_STM32=y
# --- P2 ---
CONFIG_I2C=y                 # PB6/PB7 位翻转 I2C
CONFIG_I2C_GPIO=y            # compatible = "gpio-i2c"
CONFIG_WDT=y                 # 看门狗框架
CONFIG_IWDG_STM32=y          # STM32 独立看门狗（DTS 里 iwdg@40003000 已存在）
CONFIG_IWDG_STM32_INITIAL_TIMEOUT=1000
CONFIG_HWINFO=y              # 复位原因
CONFIG_HWINFO_STM32=y
# --- 应用 ---
CONFIG_APP_CAN_LOOPBACK=n    # 默认正常模式；验证时改成 y
```

> 这几行的符号名不是猜的：`ADC_STM32`/`I2C_GPIO` 与 `ct117e_board_test/prj.conf` 完全一致（那份已经实板跑通）；`IWDG_STM32`、`HWINFO_STM32` 在 `zephyr/drivers/{watchdog,hwinfo}/Kconfig.stm32` 里均为 `default y`。
> 现有 `CONFIG_MAIN_STACK_SIZE=4096` 已够用（主循环只做打包 + LCD），**不要**为了"保险"加到 8 KB，RAM 只剩 22 KB 余量，留着给 NVM 缓冲。

`Kconfig`（新增，工程根目录）：

```
mainmenu "ct117e_can_node"

source "Kconfig.zephyr"

config APP_CAN_LOOPBACK
	bool "CAN loopback mode (no external transceiver required)"
	default n
```

overlay 只需一行（I2C 节点、eeprom 节点已经在 L18-37 里定义好了，**不用重写**）：

```dts
&iwdg { status = "okay"; };
```

### 3.4 构建命令

```powershell
cd C:\Users\xiao1\Desktop\ELAB\kharon\zephyr-workspace

# 正常模式
west build -p always -d build\ct117e_can_node -b nucleo_g431rb `
  applications\stm32g4\ct117e_can_node

# loopback 模式（无收发器时验证 P1/P2 逻辑）
west build -p always -d build\ct117e_can_node_lb -b nucleo_g431rb `
  applications\stm32g4\ct117e_can_node -- -DCONFIG_APP_CAN_LOOPBACK=y

# 体积门禁（每次改完都跑）
west build -d build\ct117e_can_node -t ram_report
west build -d build\ct117e_can_node -t rom_report
```

> loopback 模式下 `can_set_mode(CAN_DEV, CAN_MODE_LOOPBACK)`，过滤器改全通，`0x080` 能被自己收到——这样"信号打包/解包/状态机/超时/NVM"全部可验，不需要总线。

---

## 4. P1 信号层：任务分解（10 个工作日）

| 编号 | 任务 | 工时 | 改动 | 完成判据 |
|---|---|---|---|---|
| T1.1 | DBC 定稿 + `tools/dbc_lint.py` | ✅ 已完成 | DBC 已建；lint 比对报文/DLC/21 个信号位布局 + 4 组编解码向量 | `dbc_lint.py` 已跑通：`PASS 4 条报文 / 21 个信号 / 4 组向量` |
| T1.2 | `app_signals.c` 打包/解包 + 自检 | ✅ 已完成 | `src/app_signals.{h,c}`：4 条报文的 pack/parse + `app_signals_selftest()`（与 `dbc_lint.py` 同 4 组向量） | 自检函数随固件启动执行，失败停在 `g_stage=95` 并打印 `SIGNAL SELFTEST FAIL` |
| T1.3 | 主循环接 `bcm_status_pack` | ✅ 已完成 | `main.c` 去掉手写 `data[0..7]`，改由 `fill_status()` + `bcm_status_pack()` 生成 | 编译通过：FLASH 48,204 B（36.78 %）、RAM 9,728 B（29.69 %） |
| T1.4 | LED 命令执行 + 回执策略 | 1.5 d | `can_cmd.c`：LED ON/OFF/TOGGLE，**写硬件前取反**；`Cmd_Seq` 变化才执行；拒绝立即回、接受每 10 条回一次、`SAVE_PARAM`/`DTC_CLEAR` 立即回 | 发 `01 01 0F 01` → LD1–LD4 亮；连发 10 条不同 seq → 收到 1 条 `ACCEPTED`；发非法目标 → 立即 `UNKNOWN_TARGET` |
| T1.5 | 接入按键 + `0x082` 事件 | 0.5 d | 把已有 `keys.c` 加进 CMakeLists；边沿触发发送 | 按 B4 → 收到 `0x082: 04 01`，松手 `04 00` |
| T1.6 | 状态机 + 超时降级 | 1.5 d | `node_state.c`；主循环每拍 compare `last_rx_ms` | 停发 `0x100` 300 ms 后 `NodeState=2`，恢复后 2 帧内回 1 |
| T1.7 | 模拟量采集 + 负载率 | 1 d | 打开 `CONFIG_ADC`，把已有 `adc_scan.c` 加进 CMakeLists，只读通道 0；负载率按 §4.1 公式 | 转 R38 → `Sensor_mV` 变化；负载率显示 0–1 % |
| T1.8 | LCD 版面改造 | 1 d | 8 行内容重排（见 §4.2） | 每行 ≤ 24 字符，无截断、无闪烁 |
| T1.9 | `tools/p1_check.py` | 1.5 d | python-can + cantools：发命令、解状态、算丢帧、复现降级 | 一条命令跑完 TC-P1-01…08，输出 PASS/FAIL |
| T1.10 | 联调 + 记录 | 0.5 d | 测试记录写进 `docs/CT117E-实板验收记录.md` | 有截图/抓包文件，不只是口头"跑通了" |

### 4.1 负载率怎么算（别用里程表式估算）

标准帧 8 字节最坏情况约 130 bit（含位填充余量）。500 kbps 下：

```
load% = 帧数/秒 × 130 / 500000 × 100
```

本项目 20 帧/秒 → `20×130/500000 = 0.52 %`。数值很小是对的，写进文档比空谈"实时性"有说服力。

### 4.2 LCD 版面（8 行 × 24 字符）

| 行 | 内容（2026-12-06 实际实现） | 颜色规则 |
|---|---|---|
| 0 | `BCM-LITE 500K B07`（B=启动次数） | 青 |
| 1 | `ST NORMAL  CMD 12/s` | 状态色（绿/黄） |
| 2 | `TX042 RX000 Q017`（Q=最近收到的 Cmd_Seq） | 灰 |
| 3 | `KEY 0000 LED 00001111` | 白 |
| 4 | `SENSOR 12480 mV` | 青 |
| 5 | `LOAD   1% ERR 00` | 有错变红 |
| 6 | `NVM 00012 DTC 01` | NVM 坏变红 |
| 7 | `RST 04 J13/J14 OPEN` | 绿（复位原因 + 接线提醒） |

说明：负载率按 §2.4 是整数向上取整，低负载最小显示 1 %，所以是 `LOAD   1%` 而不是 `0.5%`。
启动次数 B 和复位原因 RST 是给看门狗验证用的：注入死循环后应看到 `B` 加一、`RST 01`。

第 7 行那条"J13/J14 OPEN"别删——它是现场最省事的一条自检。

---

## 5. P2 可靠性：任务分解（10 个工作日）

### 5.1 EEPROM 布局（256 B，与教程 §11.4 P2 一致）

| 地址 | 大小 | 内容 | 关键字段 |
|---|---|---|---|
| `0x00` | 32 B | 参数块 A | `magic='B''C''M''1'`、`ver`、`len`、`seq`、`crc16`、`led_default`、`timeout_ms`、`degrade_policy` |
| `0x20` | 32 B | 参数块 B | A 的镜像，轮换写 |
| `0x40` | 64 B | DTC 表 | 8 条 × 8 B：`code(u16)`、`status(u8)`、`count(u8)`、`first_tick(u32)` |
| `0x80` | 64 B | 事件日志 | 16 条 × 4 B 环形：`code(u8)`、`arg(u8)`、`tick_low(u16)` |
| `0xC0` | 16 B | 启动记录 A | `boot_count`、`last_reset_cause`、`upgrading`、`crc16` |
| `0xD0` | 16 B | 启动记录 B | 同上，轮换 |
| `0xE0` | 32 B | 预留 | P3 诊断 / P4 升级标志 |

**两个必须写进代码注释的 EEPROM 坑**：

1. **页写会回卷**：M24C02 页大小 8 B，一次写超过页边界会绕回本页开头，把前面的数据覆盖掉。所有块写必须按 8 B 对齐切分，`0x00`/`0x20`/`0x40`/`0x80`/`0xC0`/`0xD0` 都是 8 的倍数正是为此。
2. **写周期 5 ms**：32 B = 4 页 ≈ 20 ms 阻塞。放主循环会直接影响 100 ms 报文节拍，必须线程化（`prio 10`、栈 1024）。

### 5.2 任务分解

| 编号 | 任务 | 工时 | 完成判据 |
|---|---|---|---|
| T2.1 | 打开 I2C 配置，用已有 `i2c_test.c` 读 EEPROM 前 16 B | 0.3 d | 串口打印 `1c 42 00 02 …`（与实板记录一致） |
| T2.2 | `crc16.c` + 3 组已知向量 | 0.5 d | `crc16("123456789") == 0x29B1` |
| T2.3 | `nvm.c`：读双副本、选有效块、默认值 | 2 d | 空白 EEPROM 上电 → 自动初始化并回读一致 |
| T2.4 | NVM 写线程 + 脏标记 + 20 ms 最小间隔 | 1 d | 连续改 100 次参数，`nvm_write_count()` 远小于 100 |
| T2.5 | 参数项定义 + B4 长按 2 s 手动保存 | 1 d | 长按 → LCD 第 6 行 `NVM W+1` |
| T2.6 | DTC 表 + 事件日志 API | 1.5 d | 注入 3 类故障，重启后 `dtc_count()==3` |
| T2.7 | 看门狗 + 复位原因 | 1.5 d | 注入死循环 → 1 s 内复位，`boot_count` +1，`last_reset_cause=WDT` |
| T2.8 | 三个破坏性测试 + 记录 | 1.5 d | 见 TC-P2-03/04/05，全部有证据 |
| T2.9 | LCD 第 6 行显示 NVM/DTC | 0.5 d | `NVM W00012 DTC 01` 实时更新 |

### 5.3 CRC16 参数（写死，别自创）

```
算法：CRC-16/CCITT-FALSE
poly=0x1021  init=0xFFFF  refin=false  refout=false  xorout=0x0000
check("123456789") = 0x29B1
```

### 5.4 看门狗喂狗点（只允许一处）

```c
/* 主循环末尾，且必须所有分支都能到达 */
if (k_sem_take(&loop_done, K_NO_WAIT) == 0) { wdt_feed(wdt_dev, 0); }
```

反例（本项目踩过的坑）：现有 `can_send` 用 `K_NO_WAIT` 是对的，但如果哪天改回 `callback=NULL` 的阻塞写法，主循环会卡在 `k_sem_take(..., K_FOREVER)` 上，看门狗一开就是无限复位——所以 T2.7 的顺序必须是「先确认主循环无阻塞点，再开狗」。

---

## 6. 测试用例（可执行的验收清单）

### P1

| 编号 | 步骤 | 期望 | 证据形式 |
|---|---|---|---|
| TC-P1-01 | 正常运行 10 s | PCAN 解 `0x080`：`TxCounter` 递增无跳变，`Sensor_mV` 与 LCD 一致，`BusLoad_pct` 与脚本独立估算一致 | `p1_check.py` 输出 + 串口日志 |
| TC-P1-02 | 发一次 `01 01 0F 01`（LED ON） | LD1–LD4 亮；接受类回执按"每 10 条一次"策略，**不要求立即回** | 录像 + 抓包 |
| TC-P1-03 | 连发 10 条不同 seq 的 LED 命令 | 收到 1 条 `ACCEPTED`，`Ack_CmdSeq` = 第 10 条的 seq；`0x081` 计数远小于 `0x100` | 抓包计数 |
| TC-P1-03b | 同一个 seq 连发 5 次 | 只执行 1 次（LED 只翻转一次），证明"变化才执行" | 抓包 + 录像 |
| TC-P1-04 | 发 `07 01 00 xx`（`Cmd_Target=7`，未定义） | **立即**回 `UNKNOWN_TARGET`（拒绝不攒），LED 不变 | 抓包 |
| TC-P1-05 | 停止发 `0x100` 并等待 500 ms | `NodeState=2`、`FaultLevel=1`、`ErrFlags.bit1=1`，LED 保持 | 抓包 + LCD 照片 |
| TC-P1-06 | 恢复发 `0x100` | 2 帧内回 `NORMAL`，`ErrFlags.bit1` 清零 | 抓包 |
| TC-P1-07 | 按 B1…B4，各按 3 次 | 每次边沿一条 `0x082`，无抖动重复帧 | 抓包计数 = 24 |
| TC-P1-08 | loopback 构建跑 TC-P1-01/05/06 | 全部通过（证明逻辑不依赖外部 PHY） | 串口日志 |

### P2

| 编号 | 步骤 | 期望 | 证据形式 |
|---|---|---|---|
| TC-P2-01 | 擦除 EEPROM 后上电 | 自动初始化，参数为默认值，`DTC=0`，`NVM CRC` 无错 | LCD 第 6 行 + 串口 |
| TC-P2-02 | 改参数 → B4 长按保存 → 断电 10 s → 上电 | 参数保持，`seq` +1 | 三次循环记录 |
| TC-P2-03 | 保存过程中拔电（拔 DC 插头） | 重启后 CRC 失败 → 回落默认 + 报 `NVM_CRC_ERR` DTC，**不砖** | 视频 + 串口日志 |
| TC-P2-04 | 人为把 A 块首字节改成 `0x00`（断电后用跳线/测试固件） | 自动从 B 块恢复，`seq` 取较大者 | 串口日志 |
| TC-P2-05 | 精度测试：在保存循环里插 `while(1)` | 1 s 内 IWDG 复位，`boot_count`+1，复位原因=`WDT` | 串口打印 `boot=7 cause=WDT` |
| TC-P2-06 | 手动按复位键 | 复位原因=`PIN`，与 WDT 区分得开 | 串口打印 |
| TC-P2-07 | 注入 CMD_TIMEOUT / BUS_OFF / NVM_CRC_ERR 三类故障 | LCD 第 6 行 `DTC=3`，重启后仍是 3（P3 之前靠 LCD 与串口读，不走 `0x19`） | 记录 |
| TC-P2-08 | 连改参数 100 次 | `nvm_write_count()` ≤ 变化次数 ×2（双副本轮换），不随循环次数线性增长 | 串口计数 |

> 全部 P1/P2 用例都不需要 SN65HVD230：TC-P1-01…08 在 loopback 下可跑，TC-P2-* 完全是本地行为。**到货后只需补跑 TC-P1-01/02 两条总线级用例。**

---

## 7. 验收门禁（Definition of Done）

| # | 门禁 | 判据 |
|---|---|---|
| 1 | 功能 | P1 9 条 + P2 8 条用例全过；失败项必须有"原因 + 修复 + 复测"三行记录 |
| 2 | 协议一致性 | `dbc_lint.py` 通过；PCAN 侧 `cantools` 解出的 6 个字段与 LCD 逐字段一致（抽 10 帧） |
| 3 | 数据完整性 | 掉电 20 次，参数不丢、不砖、不出现"半新半旧"参数 |
| 4 | 资源 | FLASH ≤ 56 KB（当前 47.5 KB）、RAM ≤ 12 KB（当前 9.7 KB）；超了先裁功能不裁断言 |
| 5 | 实时性 | 100 ms 节拍抖动 ≤ ±5 ms（用 `TxCounter` 时间戳统计 1000 帧） |
| 6 | 可复现 | 任何人按 README 三条命令能在 10 分钟内复现 TC-P1-01 |

---

## 8. 排期（4 周，20 个工作日）

| 周 | 内容 | 周末产出 |
|---|---|---|
| W1 | T1.1–T1.5 | 报文有语义、命令能控制 LED、按键事件上总线 |
| W2 | T1.6–T1.10 | 状态机 + 超时降级 + 脚本 + P1 验收 |
| W3 | T2.1–T2.5 | EEPROM 读写稳、参数掉电不丢 |
| W4 | T2.6–T2.9 | DTC、看门狗、复位原因、三个破坏性测试 + 总验收 |

时间不够时的裁剪顺序（从后往前砍）：先砍 T1.7 负载率统计 → 再砍 T2.6 事件日志（DTC 保留）→ 绝不砍 T2.3/T2.4（NVM 结构性错误，后面全返工）。

---

## 9. 风险与对策

### 9.1 收发器还没到货

**不阻塞。** P1/P2 共 16 条用例里 14 条可在 loopback 下验证；剩下 2 条（真实 ACK、总线错误）等硬件。这段时间正好把 NVM 和状态机这种"最容易写错又最不容易发现"的部分做扎实。

### 9.2 EEPROM 写寿命

M24C02 标称 100 万次/字节。按"变化才写 + 双副本轮换"，日常操作（改参数、记故障）一年也就几千次，安全。**唯一要防的是把"每 100 ms 记录一次状态"写进代码**——这会在 3 天内写穿。测试里 TC-P2-08 就是拦这个的。

### 9.3 资源预算

| 项 | P1 前 | 预计增加 | 预计总量 |
|---|---|---|---|
| FLASH | 47,528 B | +6~8 KB（nvm/dtc/keys/adc/cmd 尚未加；signals 已用 +676 B） | ≈ 54–56 KB（42–44 %） |
| RAM | 9,728 B | +2~2.5 KB（NVM 缓冲、msgq、日志环形） | ≈ 12 KB（37 %） |

**注意**：这个预算意味着 P4 若走 A/B 双区（单份 App ≤ 50 KB）会比较紧，届时要么瘦身，要么走"单区 + 标志"方案。现在不必决定，但别把体积浪费在没用的驱动上。

> 事后核对（2026-12-07）：P1+P2 全部落地后正式版实测 **62,476 B / 11,328 B**，比上表上限还高约 6 KB。这直接印证了上一条：P4 的 A/B 双区必须先把体积压回来。详见 §C.9。

### 9.4 PA12 历史损伤

上电前先做一次强制 GPIO：`MODER` 置输出、`ODR` 拉高、读 `IDR` 的 bit12 应为 1。这是第 9 章第 5 步的现成做法，别跳。

### 9.5 状态机的"隐形 bug"

超时判定如果用 `k_uptime_get()` 差值且中途有 `int` 截断，会表现为"偶尔不降级"。统一用 `uint32_t` 并写成 `(now - last) > timeout` 的形式（无符号差值，回卷安全）。

---

## 10. 并行小任务：裸机最小 FDCAN 收发（2 天，不阻塞 P1）

**目的**：证明"我知道寄存器怎么动"，对冲"只会用 Zephyr"的质疑。做完不必进主线，作为一个独立工程存档。

位置：`applications/stm32g4/g431_fdcan_baremetal/`

| 文件 | 内容 |
|---|---|
| `src/fdcan_regs.h` | 寄存器偏移与位定义（参照 `zephyr/drivers/can/can_mcan.h`） |
| `src/main.c` | 时钟 → GPIO AF9 → FDCAN init → 500 kbps → 100 ms 发 `0x080` → 轮询收 `0x100` |
| `boards/nucleo_g431rb.overlay` | 只留 fdcan1 + usart1，其余全关 |
| `prj.conf` | 仅 `CONFIG_GPIO`、`CONFIG_SERIAL`、`CONFIG_PRINTK`（**不用 CAN 驱动**） |

寄存器顺序（这条顺序本身就是考点）：

```
1. RCC->APB1ENR1 |= FDCANEN
2. GPIOA->AFR[1] 置 AF9（PA11/PA12），MODER 置 AF
3. CCCR: INIT=1, CCE=1   （进初始化/配置使能）
4. NBTP = 0x12019314     （与 Zephyr 版同一个值，可交叉验证）
5. CCCR: CCE=0, INIT=0   （回正常模式）
6. TXBC/TXFQS 配置发送缓冲；RXF0C/RXF0S 配置接收 FIFO0 与过滤器
7. TXBAR 置位触发发送；轮询 TXBRP 清 0 表示发完
8. 轮询 RXF0S.RF0L 非 0 → 读 RXF0A/RXF0D 取帧
```

验收：接上 SN65HVD230 后，PCAN 能收到裸机版的 `0x080`；`NBTP` 读回与 Zephyr 版一致（`0x12019314`）。**两版同一个值**，就是最有力的"时序没算错"证据。

---

## 11. 文档同步点

| 文档 | 改哪里 | 时机 |
|---|---|---|
| `ct117e_can_node/README.md` | 第 2 节状态表加「P1/P2 完成」行；第 12 节已知限制删掉"无 DBC/无 NVM" | 每阶段结束 |
| `docs/CT117E-CAN总线-上车实战教程.md` §11.4 | P1/P2 段落补"落地见执行计划"+ 实测数字 | 验收后 |
| `docs/CT117E-实板验收记录.md` | 追加 P1/P2 用例结果与日期 | 每次实板测试 |
| 根 `README.md` | `ct117e_can_node` 描述从"数据链路层示例"改为"BCM-lite 雏形" | 全部完成 |

---

## 附录 A：EEPROM 参数块字段顺序（32 B）

| 偏移 | 长度 | 字段 | 说明 |
|---|---|---|---|
| 0 | 4 | `magic` | `'B''C''M''1'` = `0x314D4342` |
| 4 | 1 | `ver` | 结构版本，改布局就 +1 |
| 5 | 1 | `len` | 有效负载长度（= 22，即 32−10） |
| 6 | 2 | `seq` | 每次写 +1，用于选较新副本 |
| 8 | 2 | `crc16` | 覆盖 [0,8) + [10,32) |
| 10 | 1 | `led_default` | 上电默认 LED 掩码 |
| 11 | 2 | `timeout_ms` | 命令超时，默认 300 |
| 13 | 1 | `degrade_policy` | 0 保持 / 1 安全态 |
| 14 | 18 | `reserved` | 置 0 |

## 附录 B：命令速查

```powershell
# 构建 / 体积
west build -p always -d build\ct117e_can_node -b nucleo_g431rb applications\stm32g4\ct117e_can_node
west build -d build\ct117e_can_node -t rom_report

# 烧录（DAPLink 在线时）
openocd -f interface/cmsis-dap.cfg -f target/stm32g4x.cfg -c "adapter speed 1000" `
  -c "program build/ct117e_can_node/zephyr/zephyr.hex verify reset exit"

# DBC 校验
C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\python.exe `
  applications\stm32g4\ct117e_can_node\tools\dbc_lint.py

# P1 用例
C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\.deps\venv\Scripts\python.exe `
  applications\stm32g4\ct117e_can_node\tools\p1_check.py --channel PCAN_USBBUS1 --case all
```

## 附录 C：本计划已落地的文件

| 文件 | 状态 |
|---|---|
| `applications/stm32g4/ct117e_can_node/dbc/bcm_lite.dbc` | ✅ 已创建，`cantools` 编解码往返通过 |
| `docs/CT117E-CAN节点-P1P2执行计划.md` | ✅ 本文档 |
| `zephyr-workspace/applications/stm32g4/ct117e_can_node/tools/dbc_lint.py` | ✅ 已创建并跑通：`PASS 4 条报文 / 21 个信号 / 4 组向量全部一致` |
| `zephyr-workspace/applications/stm32g4/ct117e_can_node/src/app_signals.h`、`.c` | ✅ T1.2：4 条报文 pack/parse + `app_signals_selftest()` |
| `src/crc16.h`、`crc16.c` | ✅ T2.2：CRC-16/CCITT-FALSE，`"123456789" → 0x29B1` |
| `src/nvm.h`、`nvm.c` | ✅ T2.3/T2.4/T2.6：双副本参数块、8 B 页对齐写 + 6 ms tWR、写线程、DTC 表、事件环形、启动记录 |
| `src/dtc.h`、`dtc.c` | ✅ T2.6：4 类 DTC、RAM 缓存、首次落盘、`dtc_clear_all()` |
| `src/node_state.h`、`node_state.c` | ✅ T1.6：4 态状态机，bus-off > override > 超时，无符号差值抗回卷 |
| `src/can_cmd.h`、`can_cmd.c` | ✅ T1.4：seq 去重、LED 四动作、NODE_STATE 强制、DTC_CLEAR/SAVE_PARAM 立即回执、接受满 10 条回一次 |
| `src/main.c` | ✅ T1.5/T1.7/T1.8/T2.7/T2.9：按键边沿 → `0x082`、ADC 每 5 拍、LCD 新版面、IWDG、复位原因、全量重写循环 |
| `prj.conf` / `Kconfig` / overlay | ✅ ADC、I2C_GPIO、WATCHDOG+IWDG、HWINFO、`&iwdg`、`&clk_lsi`（IWDG 需要 LSION）、`APP_CAN_LOOPBACK` 开关 |
| `src/keys.c`、`src/adc_scan.c` | ✅ 已在源码树，本轮加入 CMakeLists 并实际参与编译 |
| `tools/p1_check.py` | ✅ T1.9：python-can + cantools，6 个用例（status/cmd/dedup/ack/ack_immediate/degrade），退出码 0/1/2 |

### C.1 编译基线（2026-12-06，未烧录）

| 项 | 值 |
|---|---|
| 命令 | `west build -d build\ct117e_can_node`（`-b nucleo_g431rb`） |
| 结果 | 成功，无 warning（LCD 增量刷新版：62,252 B，见 §C.6） |
| FLASH | 61,292 B / 128 KB（46.76 %）→ 62,252 B（47.49 %，含 §C.6 改动与诊断打点） |
| RAM | 10,304 B / 32 KB（31.45 %） |
| 相比 T1.3 基线 | FLASH +13,088 B、RAM +576 B（I2C/GPIO、WDT、HWINFO、ADC 驱动 + 6 个新编译单元） |
| 已链接符号 | `nvm_init` `nvm_param_get` `nvm_flush` `dtc_init` `dtc_report` `bcm_state_tick` `can_cmd_handle` `crc16_ccitt_false` `can_rx_dispatch` |
| 最新基线 | 见 §C.8 表：正式 62,468 B / selftest 65,340 B（含 NVM 两个 bug 的修复） |

### C.2 本轮踩到的三个真实坑（写进文章很有用）

1. **`CONFIG_WDT` 不存在**。Zephyr 的看门狗子系统符号是 `CONFIG_WATCHDOG`，`CONFIG_IWDG_STM32` 依赖它；写错会得到 `attempt to assign the value 'y' to the undefined symbol WDT`，而且 Kconfig 警告被 `-Werror`-式的 `Aborting due to Kconfig warnings` 直接终止 configure。
2. **`param_block` 结构体对齐**。`uint8_t led_default` 插在 `uint16_t timeout_ms` 前面，会让编译器在 offset 11 补 1 字节，32 B 变成 34 B；`BUILD_ASSERT(sizeof(...) == 32)` 在编译期就拦住，比上板后发现 EEPROM 布局错位便宜得多。
3. **自己的 `wdt_feed()` 和驱动 API `wdt_feed(dev, ch)` 重名**。C 没有命名空间，静态函数同名会直接 `conflicting types`。改名 `wdt_kick()`。

### C.3 现在还不能做的事（等硬件）

- 烧录与实机跑：用户未授权烧录，且 CAN 闭环仍等 SN65HVD230。
- TC-P1-01…08 的真机结果：`p1_check.py` 已就绪但需要总线对端。
- TC-P2 的破坏性测试（拔电、写坏 CRC、注入死循环）：要上板。
- loopback 变体（`build\ct117e_can_node_loop`）只能证明 TX 通路和计数器，不能证明收发器与差分电平。

### C.4 2026-12-06 首测记录（SN65HVD230 已接、未通）

现象链（串口日志实测，非推测）：

```
[can] after start: state=0 txerr=0 rxerr=0 coreclk=170000000   ← 配置/时钟正确，总线空闲
[can] probe 0x0AA ret=-114, after: state=3 txerr=248 rxerr=0   ← 发不出去，TEC 冲到 248
[can] state=3 tx_err=0 rx_err=52                              ← bus-off
[can] send id=0x080 ret=-114 (0xFFFFFF8E)                     ← 每拍都失败
```

同时 PCAN 侧 3 s 嗅探：`frames=0 error_frames=0`，PCAN 自收测试正常（说明 PCAN 接收通路没坏）。

结论：**MCU 确实在尝试发送（TEC 涨），但差分总线上没有任何边沿**。TEC 每失败一次 +8，说明控制器发出的显性位在 RXD 上读回为隐性 —— 也就是“TXD 出去了、收发器没把差分线拉低”。空白总线上不该有 `rxerr=52` 也在同一侧。

因此问题在 MCU-TXD 到差分对之间，按概率排序：

1. **J13/J14 没断开**：这两颗跳线把 PA11/PA12 接到 USB 口，闭合会把 CAN 的收发脚挂上 USB 的 D-/D+ 负载/电容，边沿被吃掉。
2. **SN65HVD230 的 Rs（pin 8）没接 GND**：Rs 悬空/拉高 = standby，驱动器关断、接收器降速；症状就是“MCU 在发、总线没动静、TEC 涨到 bus-off”。
3. CANH/CANL 没接到 PCAN 的 pin7/pin2，或两端没共地；两端各 120 Ω。

排除项：位定时（coreclk=170 MHz、state 起始为 0、总线上无流量时无错误）、固件启动流程（selftest/过滤器/看门狗都正常）、PCAN 接收（自收通过）。

复测顺序：断开 J13/J14 → Rs 接地 → 量模块 RXD 空闲应约 3.3 V（隐性）→ 再跑 `p1_check.py --case all`。

### C.5 同一晚的 loopback 对照（关键排除项）

换成 `CONFIG_APP_CAN_LOOPBACK=y` 的固件（控制器内部自环，不需要收发器、不需要任何接线）：

```
[can] probe 0x0AA ret=0, after: state=0 txerr=0 rxerr=0
[tick] tx=84(+13) per=156ms rx=0 err=0 st=2 nvm=0 dtc=4 mv=3300
[tick] tx=97(+13) per=156ms rx=0 err=0 st=2
[tick] tx=110(+13) per=156ms rx=0 err=0 st=2
```

结论：**软件发送链路 100 % 正常**——入队、TX 事件、完成回调、计数器、看门狗、NVM 全部工作。故障范围被压到"MCU 引脚 → 收发器 → 差分对"这一段，可以完全不怀疑代码。

顺带测到的两个事实：

1. ~~**实测循环周期 156 ms，不是设计的 100 ms**~~ → **已修复为 100 ms**。8 行 LCD 每拍"清整行 + 重写整行"（一行 40 个字符、约 40 ms）是主因。改法是把 diff 下沉到驱动：`lcd_show_line()` 按 20 列字符逐个比对影子缓存，只重画真正变化的 1~2 个字符；主循环末尾再按"本拍已用时间"补睡眠（`k_sleep(100 - spent)`）。复测数据见 §C.6。
2. **`dtc=4` 是真实历史故障，不是脏数据**：四个码正好是本工程定义的四类（命令超时 / bus-off / NVM CRC / 传感器轨到轨），是前面几轮 bus-off 循环累积下来的。之前看到的 `dtc=5` 里多出来的那条才是 EEPROM 陈旧字节，已加"码段 + 状态位 + 计数"三重校验滤掉。
3. `mv=3300` 满量程：AO1 电位器拧到底或被 J12 选到了别的网络，会触发 `DTC_SENSOR_RANGE`，属预期行为，不是 ADC 代码问题（数值稳定、无跳变）。

### C.6 LCD 增量刷新：把循环周期压回 100 ms

**改动（3 处，全在应用侧，不动板级驱动语义）**

1. `lcd_ct117e.c/.h` 新增两个 API：
   - `lcd_show_line(line, text, color)`：固定 20 列（右对齐，列号 319-16*i，与面板一致），按字符与影子缓存 `shadow_chars[8][20]` 比对，**只重画变化的字符**；文本与颜色都没变时只花一次 `memcmp` 就返回。
   - `lcd_invalidate()`：丢弃影子缓存，`lcd_clear()` 内自动调用（整屏被覆盖后必须失效）。
2. `main.c` 的 `lcd_line()` 从"清整行 + `lcd_display_string_line`（每行 40 个字符）"改为直接转调 `lcd_show_line()`，应用层的 `line_cache/color_cache/cache_valid` 三个数组一并删除。
3. 主循环末尾加周期补偿：`wait = 100 - spent`，`k_sleep(K_MSEC(wait))`；杂活超过 100 ms 才退化为 1 ms 空转。

**为什么原来慢**：一个字符 = 24 行 ×（设光标 + 16 个像素写）≈ 1000 次 GPIO 端口写，实测约 1 ms/字符。原来每拍 `TX` 计数一变就要清整行再写整行 = 40 字符 ≈ 40 ms，8 行全走一遍就是 156 ms。

**复测（loopback 固件，实板 COM24）**

```
[bcm] boot=1 reset_cause=0x02 nvm=OK
[can] probe 0x0AA ret=0, after: state=0 txerr=0 rxerr=0
[tick] tx=12(+12) per=167ms work=24ms lcd=23ms ...   ← 含启动探针的窗口，不算稳态
[tick] tx=33(+20) per=100ms work=1ms lcd=1ms  rx=0 err=0 st=2 nvm=0 dtc=4 mv=3300
```

正式固件（总线仍处在 bus-off，发送全失败）同样稳定 100 ms/拍、`work=0ms`：

```
[tick] tx=0(+0) per=0ms work=0ms lcd=0ms rx=0 err=132 st=2 nvm=0 dtc=4 mv=3300
[tick] tx=0(+0) per=0ms work=0ms lcd=0ms rx=0 err=152 st=2 nvm=0 dtc=4 mv=3300
```

`err` 每 2 s 涨 20（10 次/s、即 100 ms 一拍），反证周期确实是 100 ms。

**结果**：稳态 `per=100ms`，单拍干活 `1 ms`（其中 LCD `1 ms`），`0x080` 不再需要改 DBC 周期。`[tick]` 里新增的 `work=` / `lcd=` 两个字段保留为常驻遥测，闭环打通后与其余诊断打印一起清理。

**编译基线（更新）**：正式版 FLASH **62,252 B（47.49%）** / RAM **10,304 B（31.45%）**；loopback 版同尺寸，零 warning。

### C.7 单板回环自测：不外连线，把 P1/P2 全跑一遍

外部闭环在物理层卡死后，改用**控制器内部自环 + 片内虚拟对端**做验收，完全不接收发器、不接 PCAN。

**原理**：`CONFIG_APP_CAN_LOOPBACK=y` 让 M_CAN 把自己发出的帧收回自己的 RX FIFO。本节点发 `0x100` 命令 → 自己收回 → 过滤器 → 回调 → msgq → 解析 → 执行 → 回执 `0x081` → 再被自己收回。等于把 `p1_check.py` 里那台 PC 搬进了片内。

**构建**（`Kconfig` 里 `APP_SELFTEST` 依赖 `APP_CAN_LOOPBACK`）：

```
west build -p always -d build\ct117e_selftest -b nucleo_g431rb ^
  applications\stm32g4\ct117e_can_node -- ^
  -DCONFIG_APP_CAN_LOOPBACK=y -DCONFIG_APP_SELFTEST=y
```

**12 个运行期用例**（`main.c` 内 `#if defined(CONFIG_APP_SELFTEST)`，`selftest_tick()` 状态机 + `selftest_render()` LCD 进度）

| # | 用例 | 判据 |
|---|---|---|
| 1 | P1-01 PERIOD | 1 s 内 9–11 帧 `0x080`；并用新挂的 `0x080` 过滤器按 DBC 解回来，回收 ≥9 帧且 `Sensor_mV` 与内部值差 < 120 mV（顺带验位布局） |
| 2 | P1-02 LED_EXEC | `SET 0x0F` 后 `led_mask==0x0F`，不要求立即回执 |
| 3 | P1-03 ACK_BATCH | 10 条不同 seq 的 `SET 0x55` → 掩码生效、本窗口只回 1 条、`result=ACCEPTED`、seq 落在 0x50…末条之间 |
| 4 | P1-03b DEDUP | 同 seq 连发 5 次 → 掩码不变、ack 不增 |
| 5 | P1-04 BAD_TGT | `target=0x7F` → 立即 `UNKNOWN_TARGET`，LED 不变 |
| 6 | P1-05 TIMEOUT | 停发命令 → `DEGRADED`、`fault_level=WARN`、`err_flags & CMD_TIMEOUT`、LED 保持 |
| 7 | P1-06 RECOVER | 发 NONE 心跳 → ≤2 帧回 `NORMAL` 且 err bit1 清零 |
| 8 | P1-07 KEY_EVT | 注入 24 个按键边沿（4 键 × 3 次按下/抬起）→ 出 24 帧 `0x082` |
| 9 | P2-07 DTC_3 | `dtc_clear_all()` 后注入 `CMD_TIMEOUT / BUS_OFF / NVM_CRC` → `dtc_count()==3` |
| 10 | P2-08 WAMP | 20 次真变化 → 恰好 20 次参数落盘；再 20 次同值写 → 0 次 |
| 11 | EE_RW | EEPROM `0xF0` 写 4 B 哨兵并读回 |
| 12 | STAGE-ARM | 双副本写有效后写坏 A 槽，并把 `scratch=1` 排队给下一阶段 |

**3 个跨复位阶段**（scratch 存 EEPROM `0xE0`，`selftest_boot_stage()` 在 `nvm_init/dtc_init/boot_record` 之后调用）

| scratch | 用例 | 判据 | 之后 |
|---|---|---|---|
| 1 | TC-P2-04 | `!g_nvm_bad && nvm_active_slot()==1` | 双槽擦成 `0xFF`，scratch=2 |
| 2 | TC-P2-01 | `g_nvm_bad`、默认值（timeout=300 / led=00）、`dtc_count()>=1` | scratch=3，停喂 IWDG |
| 3 | TC-P2-05 | `reset_cause==1`（WDT）且 `boot_count` 递增 | scratch=0xFF，恢复正常启动 |

**实板结果（COM24，2026-12-07）**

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
```

```
# 复位 1
[nvm] params loaded (slot B, seq 237, timeout 300 ms)
[nvm] boot #17 reset_cause=2
[stg] TC-P2-04 PASS: A 槽已写坏, 启动读到 slot=B (timeout=300)
# 复位 2
[nvm] params DEFAULTED (slot A, seq 0, timeout 300 ms)
[nvm] boot #18 reset_cause=2
[stg] TC-P2-01 PASS: nvm_bad=1 defaults(timeout=300 led=00) dtc=4
# 复位 3（看门狗）
[nvm] boot #19 reset_cause=1
[stg] TC-P2-05 PASS: reset_cause=1(1=WDT) boot=#19
[stg] cross-reset stages complete (P2-01/P2-04/P2-05)
```

**这套自测的边界（写进汇报必须带）**

- 能证明：位定时 / 过滤器 / 中断→msgq→线程调度 / pack-unpack 位布局 / 命令去重 / 回执策略 / 4 态状态机 / DTC 落盘 / NVM 双副本 / 看门狗 / 复位原因。
- 不能证明：收发器供电与电平、CANH-CANL 极性、终端电阻、线束短路、真实仲裁与 ACK、与第三方节点互操作。
- 需人工做：TC-P2-03（保存中拔电）、TC-P2-06（按复位键→PIN=3），套件内无自动化。
- P1-07 是**注入按键电平**，不是物理按键；物理按键路径在 `ct117e_board_test` 里验过。
### C.8 自测揪出的三个真 bug（NVM 从来没真正落过盘）
自测的价值不在"全 PASS"，而在**它把两个一直藏着的问题逼了出来**。此前所有 loopback 日志里 `[bcm] boot=1`、`params loaded (slot A, seq 0)` 反复出现，正是这两个 bug 的指纹。

**bug 1：NVM 线程被自己的信号量初始化踢死**

- 现象：`nvm_param_set()` 之后 `param_save()` 一次都没执行（`nvm_write_count()` 却在涨，那是 DTC 写入在计数），EEPROM 参数槽 B 永远是 `FF`，槽 A 永远是首次上电的默认值。
- 根因：`K_THREAD_DEFINE` 在启动阶段就把 `nvm_thread_fn` 跑起来了，它先 `k_sem_take(&nvm_wake)` **挂进等待队列**；随后 `nvm_init()` 里再调 `k_sem_init(&nvm_wake, 0, 1)`，**重建等待队列把这个线程从队列里摘掉了**——线程还活着但再也不会被唤醒。
- 修复：`static struct k_sem nvm_wake;` → `K_SEM_DEFINE(nvm_wake, 0, 1);`，删掉运行期的 `k_sem_init()`。
- 验证：`saved slot B seq 1` → 复位后 `params loaded (slot B, seq 17)`，A/B 轮换与 seq 递增都正常。

**bug 2：boot record 的 CRC 把自己算进去了**

- 现象：`boot #1` 永远不变。
- 根因：`boot_crc()` 覆盖 `[0,10)` + `[12,16)`，而 `crc` 字段位于 offset 8–9，**CRC 覆盖了自身**，写入的校验值依赖上一次的校验值，下次上电必判无效 → 计数从 0 重来。
- 修复：改为覆盖 `[0,8)` + `[10,16)`。对照 `param_crc()` 的 `[0,8)` + `[10,32)` 本来就对，属于同类函数的转录错误。
- 验证：连续复位得到 `boot #2 → #4`，`[bcm] boot=4`。

**掉电保持最终证据**

```
*** Booting Zephyr OS build 25851fa15cdc ***
[nvm] params loaded (slot B, seq 17, timeout 300 ms)
[nvm] boot #4 reset_cause=2
[st] NVM PERSIST PASS (led_default=0x2A survived reset)
```

上一轮自测把 `LED_DEFAULT` 写成 `0x2A` 并 `nvm_flush()`，复位后仍能读回 `0x2A`，读完立即清零避免重复报。**P2 的"NVM 掉电保持"从"代码写完"变成"实板验证通过"。**

**编译基线（本轮最终，2026-12-07）**

| 构建 | FLASH | RAM | 说明 |
|---|---|---|---|
| `build\ct117e_can_node`（正式） | 62,476 B（47.67 %） | 11,328 B（34.57 %） | 正式固件，不含自测块 |
| `build\ct117e_selftest` | 67,352 B（51.39 %） | 11,392 B（34.75 %） | 含 12 用例状态机 + 3 阶段 + EEPROM 哨兵 |

零 warning（仅 Zephyr 自带 `__ASSERT() statements are globally ENABLED` 的 CMake 提示）。

### C.9 第三个 bug：连续页写没有间隔，scratch 写不进去

- **现象**：跨复位阶段的最后一步 `STAGE-ARM FAIL e1=0 e2=-5` —— 第一次页写成功，紧接着的第二次返回 `-EIO`。
- **根因**：AT24C02 每次页写后进入约 5 ms 内部写周期（tWR），此期间任何访问都会 NACK。此前所有写路径都是"改一个参数 → 等脏 → 线程写一次"，天然有间隔，所以从未暴露。
- **修复**：所有相邻的 EEPROM 写之间加 `k_msleep(6)`（`main.c` 的 STAGE-ARM 与阶段 1 擦除处）。
- **验证**：`12/12 STAGE-ARM PASS`，随后 `RESULT 12/12 ALL PASS`。
- **教训**：EEPROM 的 tWR 是硬约束，不该指望每个调用点都记得 —— 正式做法是在 `nvm.c` 的页写函数里内建等待，把"调用方必须知道硬件时序"这件事消掉。

---

## 10. P3 / P4 / P5 落地结果（单板内部回环，2026-12-07）

> 背景：外接 CAN 收发器模块 `RXD` 对地击穿、`VCC-GND` 曾量到 8 V，模块判死，不再上电。因此 P3 之后全部改走 **M_CAN 内部回环**（`CONFIG_APP_CAN_LOOPBACK=y`），tester 由片内虚拟对端扮 `0x7E0`，ECU 回 `0x7E8`。

### 10.1 状态总表

| 计划项 | 承诺 | 实际 | 证据 |
|---|---|---|---|
| P3 ISO-TP 全栈 | 100% | ✅ 100% | `TC-P3-01..13` 全绿 |
| P3 UDS 服务 | 100% | ✅ 14 个服务 | `uds.c` 的 `SID_*` + `TC-P3-01..14` |
| DID 内容 | 100% | ✅ 11 个 DID，全接真实数据源 | `TC-P3-02..06` |
| P4 升级协议 | 约 70% | ✅ 约 70%（缺 bootloader 跳转） | `TC-P4-01..05` |
| P4 Flash 驱动 | 100% | ✅ 100%（擦/写/回读/CRC） | `TC-P4-04/05` |
| P5 低功耗 | 约 50% | ✅ 约 50%（STOP1 明确不进） | `TC-P5-01/02` |
| 裸机最小 FDCAN | 100% | ✅ **9/9 PASS**（内部回环 7 条 + 真收发器正常模式 ACK 语义 2 条；三个 G4 专属坑见教程 §20.4、§20.5） | `.work\bm_xcvr_run1.txt` |
| 架构收口 | 100% | ✅ 分层映射 + 3 条边界规矩（未物理拆目录） | 教程 §21 |

**最终取证**：`build\ct117e_p3run` 连续 **8 个上电周期**，每个周期均 `[p3] RESULT 20/20 PASS`；`TC-P3-14`（`0x11` 复位 → 回读 `reset_cause=2`）随之 PASS，boot 计数 #694→#700 递增。（此后用例扩到 25 条，25/25 的上板结果见 10.5 ① 与教程 §23.2。）

### 10.2 本轮修掉的 4 个真 bug（写在这里，避免下次重犯）

| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| 1 | 擦槽 B 后板子"变砖"（`mdw 0x08000000` 全 `ff`、`PC=0xFFFFFFFE`） | 页号按"槽内相对地址"算，槽 B 首页得 0 → 实际擦第 0 页 | 新增 `FL_MEM_BASE 0x08000000`，页号改全片绝对地址 |
| 2 | 写 Flash 触发 `ZEPHYR FATAL ERROR 19`（MPU） | Flash 区被 MPU 设只读 | `prj.conf` 加 `CONFIG_MPU_ALLOW_FLASH_WRITE=y` |
| 3 | P5 进低功耗后整机静默、1 s 后复位且无日志 | 手写 `__WFI()` 落到 STOP1（`SCR.SLEEPDEEP=0x10`），且等待窗口内没人喂狗 | 改 `k_msleep(1)` 轮询 + 每 32 ms `lp_kick()` |
| 4 | 裸机 FDCAN 发得出去收不回来 | `TEST.LBCK` 写在 `CCCR.TEST` 之前，被硬件静默忽略 | 先 `CCCR.TEST |=`，再 `TEST.LBCK |=` |

第 4 条修完 BM-02 转 PASS，但 RX 通路仍未打通（详见教程 §20.4 的寄存器现场与四个待查点）。

### 10.3 P3/P4/P5 后的体积基线（2026-12-07）

| 构建 | FLASH | RAM | 说明 |
|---|---|---|---|
| `build\ct117e_p3run\zephyr\zephyr.hex` | **82,232 B（62.74 %）** | 20,676 B（63.10 %） | 取证主力：ISO-TP + UDS + P4 + P5 + 20 用例 + 重复循环 |
| `build\g431_bm\zephyr\zephyr.hex` | 27,132 B（20.70 %） | 7,552 B（23.05 %） | 裸机 M_CAN 对照工程（`CONFIG_CAN=n`，9/9 PASS；旧目录 `g431_fdcan_bm` 为 3/7 的历史构建） |

**余量结论**：镜像尾约 `0x08013FFF`，槽 B 起点 `0x08018000`（第 48 页）未被占用，槽 A 与槽 B 之间还有 8 页（16 KB）余量。但要注意：**槽 B 自身只有 32 KB，装不下当前 80 KB 的镜像** —— 见 10.4。

### 10.4 一个必须写明的风险：槽 B 装不下当前镜像

槽 B 只有 **32 KB**，而当前镜像已 **80 KB**。所以本轮的 P4 只验证了"协议 + Flash 算法"（用 1024 B 的测试块走完 `0x34/0x36/0x37`），**并没有做"把整份固件写进槽 B"**。真正做 A/B 升级有两条路：

1. **瘦身**：把 P3/P4/P5 拆成可选编译单元，正式镜像压到 ≤ 30 KB（去掉自测块与重复循环，只留诊断栈）。
2. **改方案**：单区升级 + "升级标志 + 校验值"，靠 bootloader 原地覆盖（风险是升级中掉电需重刷）。

这个结论必须留在文档里，否则后面会有人以为"槽 B 已经能装下固件"。

> 后续：第 2 条已落地，见 **10.6 单区升级**（boot 32 KB + 应用 88 KB，meta 双副本 + CRC，无回滚）。

### 10.5 收尾：还差什么、什么永远验不了

这一段是项目收口时的"欠账清单"，只有三类，不允许出现第四类"说不清"。

**① 已完成（上板取证，2026-12-07）**

| 项 | 结果 | 证据 |
|---|---|---|
| `TC-P3-15..19`（0x19 读 DTC / 0x14 清 DTC / 0x28 通信控制 / 0x85 DTC 设置 / 0x3E+S3） | 已写入 `src\p3tester.c`，运行期用例 20 → 25；**上板 `[p3] RESULT 25/25 PASS` 多周期，5 条新增逐条 PASS**，`TC-P3-14 PASS: reset_cause=2` | `.work\p3_25_run1.txt`（1,542 行）、`.work\flash_p3run_25.log` |
| 单区升级（boot 30,832 B + 应用 82,296 B） | 双刷 `Verified OK`；`[bl] jump -> app @0x08008000` 后应用完整启动；`meta=REQUESTED` 时停在升级模式；清 meta 后恢复跳转 | `.work\sb_boot2.txt`、`sb_pending.txt`、`sb_jump_after_clear.txt`、`sb_boot3.txt` |
| boot 片内自测（`CONFIG_BL_SELFTEST`） | `10/27/31/34/36/37` 真帧经 M_CAN 内部回环跑通，写 scratch 4 KB：`[blst] RESULT 10/10 PASS`，CRC `6FEA9368`、回读 `diff=0`，跑完 `jump -> app` | `.work\blst_run5.txt`（自测构建 32,728 B / 99.88%） |

DAPLink 卡死与恢复（已解决，留作教训）：`Stop-Process -Force` 打断 openocd 会把 DAP 固件留在坏状态，之后所有 `init` 都报 `CMD_INFO failed`；降速 / `cmsis-dap backend hid` / `pnputil` 都无效，**只能物理拔插一次 USB**，拔后 `dap_probe4.log` 立刻恢复 `Cortex-M4 r0p1`。

**② 需要补硬件才能验（不自环）**

| 项 | 缺什么 |
|---|---|
| 多节点仲裁 / ACK 时序 / bus-off 真实恢复 | **不再只是"缺硬件"**：2026-12-07 已换好 SN65HVD230 并在正常模式下接了 PCAN-USB，仍未闭环——软件侧与 PCAN 侧均自证正常，断点落在"模块 CANH/CANL 端子 ↔ DB9 pin7/pin2"的连线上（教程 §24）。所以这一步要补的是**先量通那两根线**，再接第二个节点或分析仪 |
| 总线物理层（差分、终端、极性） | 同上 + 示波器；**至少要有通断档**：隐性时两侧都是 1.9 V 左右，用电压判不了连没连上 |
| 裸机 M_CAN 回环收回（BM-03/04/05/07） | **已收回**：`RESULT 9/9 PASS`（`.work\bm_xcvr_run1.txt`）。三个真根因——TX 侧寄存器按 Bosch 偏移写（`TXBAR 0x0D0` 在 G4 是 `TXBCR`，一帧未发却假成功）、`SIDFC/RXF0C/RXESC/TXESC/TXEFC` 在 G4 上不存在、元素是 72 B 且消息 RAM 只认 32 位访问。真收发器上的 ACK 语义见教程 §20.5 |
| bootloader 侧 `0x34/0x36/0x37` 在真实总线上 | **逻辑侧已验**（片内自测 10/10，见上表），剩下要验的只有"外部诊断仪 + 真收发器"那一层的 ACK 与并发；这需要好的收发器 + 第二个节点 |
| STOP1/STOP2 与待机电流 | 电流表 + 可切换供电 |
| 精确 700 ms 唤醒 | LSE 晶振或 LSI 出厂校准值 |

**③ 有意不做（写清理由，不算欠账）**

- 架构目录物理拆分：只做映射表 + 边界规矩，理由见教程 §21.3（先立接口再搬文件，避免把已验证的布局弄坏）。
- 按键唤醒：需要人按，无法进自动用例；且不如 RTC 唤醒更能证明"低功耗通路通了"。

### 10.6 单区升级落地结果（替代 10.4 的两条出路）

10.4 给了两条出路（镜像瘦身到 ≤30 KB / 单区 + 校验）。本轮按决定走**单区 + 校验**：

| 项 | 结果 |
|---|---|
| Flash 布局 | `0x08000000` boot 32 KB（page 0–15）／`0x08008000` 应用 88 KB（16–59）／`0x0801E000` scratch 4 KB（60–61）／`0x0801F000`+`0x0801F800` meta A/B 各 2 KB（62/63） |
| bootloader | 新工程 `applications/stm32g4/g431_can_bootloader`，**30,832 B / 32 KB（94.09%）**；CAN + ISO-TP（复用应用 `isotp.c`）+ UDS 子集 `0x10/0x27/0x22/0x31/0x34/0x36/0x37/0x3E/0x11`；收帧改走 `k_msgq` + `bl_rx` 线程（§10.7） |
| 应用（单区构建） | `CONFIG_APP_SINGLE_BANK=y` + `EXTRA_DTC_OVERLAY_FILE=boards/single_bank.overlay`，**82,296 B / 88 KB（91.33%）**，hex 起始 **0x08008000**（已核对） |
| meta | 32 B（magic/state/reason/version/size/crc/app_addr/seq/自身 CRC32），双副本按 seq 奇偶交替写，坏副本自动回落 |
| 状态机 | `INVALID→REQUESTED`（应用 `0x31 FF10`）`→RECEIVING`（boot 擦前先落盘）`→READY`（`0x37` 校验通过）→ 跳转后清回 INVALID |
| 三个真坑 | ① `CONFIG_ROM_START_OFFSET` 会生成 32 KB 零填充段，hex 从 0x08000000 起、刷下去抹掉 boot；② IWDG 跨复位继续计数，boot 必须喂狗；③ boot 24 KB 装不下（溢出 5,568 B）→ 改 32 KB |
| 上板结果 | **已上板 PASS**：boot + 应用双刷 `Verified OK`；`meta load=-2 → jump -> app @0x08008000, SP=0x20004580, PC=0x0800E665`，应用 LCD/NVM/UDS/状态机全部正常；构造 `state=REQUESTED` 后 `upgrade pending -> stay in bootloader`；清 meta 后恢复跳转 |
| 未做/未验 | `0x27` 固定算法、无签名；**无回滚**；boot 侧 `0x34/0x36/0x37` 已由 §10.7 片内自测验通逻辑，只剩真实总线上的 ACK/并发未验 |

结论：**"槽 B 装不下"被容量分配解决了，代价是没有回滚。**单区 ≠ 可以随便升，升级中掉电就是重刷——这句要一直留在文档里。

三条启动分支的图解与现场日志：教程 §22.8（`docs\can-tutorial\23-boot-three-branches.svg`；证据 `.work\sb_boot2.txt` / `sb_pending.txt` / `sb_jump_after_clear.txt`）。

### 10.7 boot 片内自测：把"最后一条能验但没验"的补掉

§10.5 ① 之外还剩一条"单板自环能验、只是没做"的：boot 侧 `0x34/0x36/0x37`。做法不是等收发器，而是 `CONFIG_BL_SELFTEST`——boot 在 M_CAN 内部回环里同时当诊断仪（`0x7E8` 收 / `0x7E0` 发）和 ECU。

| 项 | 结果 |
|---|---|
| 开关 | `Kconfig` 新增 `BL_SELFTEST`（依赖 `BL_CAN_LOOPBACK`）；`src/bl_selftest.c/.h` 只在开关打开时编译 |
| 目标区 | `bl_uds_set_target()` 把擦/写/校验从应用区改到 scratch `0x0801E000`（4 KB，page 60–61）；**非应用目标下所有 meta 写入被跳过**，`0x37` 也就不会置 `exit_pending` |
| 覆盖 | `10 02` / `27 01`+key / `31 FF00`（擦 scratch + blank）/ `34` 错地址 `7F 34 31` / `34` 正址 `74 20 00 82` / `36 09` 跳号 `7F 36 24` / `36 01..08`（8×128 B）/ `37`+CRC32 / 1024 B 回读 |
| 实测 | **`[blst] RESULT 10/10 PASS`**，CRC `6FEA9368`（与固件内现算一致）、8 块 296 ms、`readback diff=0`；跑完 `meta load=-2 state=0 → jump -> app` |
| 体积 | 自测构建 **32,728 B / 32 KB（99.88%，剩 32 B）**；常规 boot 30,832 B（94.09%） |
| 证据 | `.work\blst_run5.txt`；图解 `docs\can-tutorial\24-bl-selftest-loop.svg` |

**自测揪出的真缺陷**：第一版在 `0x10 02` 就 `Kernel panic 4`，`addr2line` 给出 `z_impl_k_sem_take ← can_stm32fd_write_mram`——UDS 在 CAN 接收中断里回响应，`can_send()` 要等 TX 信号量，`k_sem_take` 在 ISR 里非法。真实升级（外部诊断仪打第一帧）同样会踩，只是此前没有收发器没暴露。修法：中断里只 `k_msgq_put`，由 `bl_rx_tid`（栈 1024 B）线程跑 `isotp_feed`，服务端的 `reply` 落在线程上下文。修复后常规 boot 重新上板复测 `jump -> app` 正常（`.work\sb_boot3.txt`）。

到这里，"单板自环能做的"全部做完：P3 25/25、单区三分支、boot 侧 UDS 10/10。剩下的只有必须换硬件才能碰的物理层与并发项（见 §10.5 ②）。

### 10.8 双节点闭环补测（2026-12-07）：没通，但边界一次收窄到位

新 SN65HVD230（3.3 V）+ PCAN-USB 已就位，固件切回正常模式（`build\ct117e_bus`，71,944 B / 88 KB，`Verified OK`）后做了一轮完整排查。结论先写：**仍未闭环，但可以确认不是软件缺陷**。

| 检查 | 结果 | 排除掉的嫌疑 |
|---|---|---|
| `CCCR=0`、位定时 170 tq / 500 kbps、`RXGFC=0x081C002B`（ANFS=1 放行全部标准帧） | 全部符合预期 | 控制器配置、过滤器 |
| `ECR=0x000000D0`（TEC=208 error-passive）、`PSR` LEC=3 → 后期 `TXBRP=0`、`TXBTO=0`、`TEC=0` | 控制器**一帧都没仲裁出去** | "发出去了没人 ACK"这条解释 |
| `halt` + PA12 拉低，`IDR=0x00004F01`（PA11=0）；重插后 PA11 跟随 PA12（`0xDF01/0x4F01/0xC701`） | 收发器驱动级与接收侧都活着 | MCU 引脚、收发器芯片 |
| PCAN 参数：`LISTEN_ONLY=0`、`BUSOFF_AUTORESET=0xFF`、`FILTER=0`、`DEVICE_ID=0x2` | 不是只听模式、过滤未拦 | PCAN 用法 |
| PCAN 连发 60 帧，板侧 `RXF0S=0`、`RXF0A=0`、`REC=0` | 一帧没进来，也没有接收错误 | 板侧接收路径 |
| 同一时刻模块端子/DB9 的 CANH、CANL = **1.9 V / 1.9 V**（隐性） | 板子明明在驱动显性，两侧却都不动 | 只剩"两根线没接通" |

**四个被现场推翻的判断**（写在这里，避免下次重犯）：① `LEC=3` 不等于"位流完美只缺 ACK"，要先看 `TXBRP/TXBTO` 是否在动；② PCAN `status=OK` 不等于"有人在 ACK"（`BUSOFF_AUTORESET` 几毫秒清零）；③ 强制显性时接收端沉默不等于"总线断开"；④ `bus.send()` 返回成功只代表入队。

**下一次开工的第一个动作**（不是最后一个）：断电，通断档量"模块 CANH ↔ DB9 pin7""模块 CANL ↔ DB9 pin2""GND ↔ pin3"。完全过程、图解与日志索引见教程 **§24**（图 `docs\can-tutorial\25-two-node-debug.svg`）。

> 这一条也顺手刷新了 §10.5 ② 的表述：原来写的是"缺一块好的收发器"，现在是"收发器已就位且自证正常，缺的是两根线真的接在一起"。

---





