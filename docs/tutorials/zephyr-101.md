# Zephyr 上手 101 · 从 0 到心跳

> 目标读者：会写 C、摸过单片机，但没把 Zephyr 真跑起来的人。
> 读完你能：① 在自己的机器上编出第一个镜像并烧进去；② 看懂 board / DTS / Kconfig / 驱动四层各写在哪；③ 把同一份应用换到另一颗芯片上；④ 知道每一步的**判据**是什么，出错时能定位到层。
>
> 这是一条**索引式主线**：每一步给命令、给判据、给图，深挖时再跳到 `zephyr/` 下对应章节（每章都有实机证据）。
> IDE 侧的等价流程见 [IDE 上手 101](ide-101.md)；本页只讲 Zephyr 本身。

---

## 0. 先建立心智模型：四层各写在哪

Zephyr 上手卡住的绝大多数问题，不是不会写代码，而是**不知道某个改动该写在哪一层**。

![板级 / SoC / DTS 三层与"改在哪写"](zephyr/assets/board-soc-dts-layers.svg)

<p align="center"><sub>板（board）说"这块 PCB 上有什么"，SoC 说"芯片里有什么"，DTS 把两者拼成树；应用只关心拿到的 device 句柄。</sub></p>

一句话记法：

| 层 | 你改它的时候 | 典型文件 |
|---|---|---|
| **应用** | 写业务逻辑、开 Kconfig 开关 | `prj.conf` · `src/main.c` |
| **板级 overlay** | 这块板多/少了一个外设、引脚不一样 | `boards/<board>.overlay` |
| **设备树** | 描述硬件拓扑与属性 | `*.dts` / `*.dtsi` / `*.overlay` |
| **绑定 / 驱动** | 新 IP 核、新 compatible | `dts/bindings/**` · `drivers/**` |

工作区里这四层怎么摆、谁读谁，见 [`zephyr/00-简介.md`](zephyr/00-简介.md) 与
[`zephyr/assets/workspace-topology.svg`](zephyr/assets/workspace-topology.svg)。

---

## 1. 装环境：SDK 与工具链

| 项 | 要求 | 章节 |
|---|---|---|
| 系统 / Shell | Windows 11 + PowerShell 7（本仓唯一验收基线） | [02](zephyr/02-配置开发环境.md) |
| Python | 3.10+，装 `west` | [02](zephyr/02-配置开发环境.md) |
| Zephyr SDK | 1.0.1；按目标板装 `arm-zephyr-eabi` / `xtensa-espressif_esp32s3_zephyr-elf` / `riscv64-zephyr-elf` | [02](zephyr/02-配置开发环境.md) |
| 探针 | STM32 用 DAP-Link；ESP32 用板载 USB；nice!nano 用能传数据的 USB 线 | [05](zephyr/05-烧录-UF2与esptool.md) |

两种装法，选一种：

```powershell
# A. 已经 clone 了 kharon-ide：让 IDE 帮你补齐（下载 + sha256 校验 + 写路径）
.\kharon.cmd bootstrap --full --dry-run   # 只打印计划，零网络请求
.\kharon.cmd bootstrap --full             # venv + west 工作区 + SDK + 工具链

# B. 纯手工：自己装 SDK，把 west 装进 venv
pip install west
```

> 判据：`west --version` 有输出；`$env:ZEPHYR_SDK_INSTALL_DIR` 指向真实目录；
> `arm-zephyr-eabi-gcc.exe --version`（或对应架构的 gcc）能跑。
> 装环境的全部坑（国内镜像、PATH、`env.ps1` 已弃用等）见 [02](zephyr/02-配置开发环境.md)。

---

## 2. 拿代码：west 工作区与模块闭包

![工作区拓扑：zephyr / modules / applications / 清单](zephyr/assets/workspace-topology.svg)

```powershell
# 全新机器：从随包骨架起一个工作区（不联网、要求空目录）
.\kharon.cmd examples --init

# 或者手搭
cd ..\zephyr-workspace
west init -l kharon-manifest
west update
```

| 概念 | 含义 |
|---|---|
| **topdir** | west 工作区根，`west topdir` 可验证 |
| **manifest** | 版本事实源：`kharon-manifest/west.yml` 钉 `revision` 与模块闭包 |
| **modules** | 树外模块（HAL / mbedtls / mcuboot…），按 manifest 落盘 |

> 判据：`west topdir` 打出工作区根；`west list` 里 Zephyr 本体 `rev` 与清单一致。
> 细节与"钉住 vs 跟随上游"两条通道见 [03](zephyr/03-获取Zephyr代码.md) 与
> [01 当前使用的版本](zephyr/01-当前使用的版本.md)。

---

## 3. 编出第一个镜像

![构建到烧录的数据流](zephyr/assets/build-flash-flow.svg)

```powershell
west build -p always -b <board>/<soc>/<core> <app 路径> -d <build 目录>
```

| 板 | board target | 产物偏移 |
|---|---|---|
| STM32F411CE（DAP-Link） | `blackpill_f411ce/stm32f4` | `0x08000000` |
| ESP32-S3 | `esp32s3_devkitc/esp32s3/procpu` | `0x0000` |
| ESP32-S31 Korvo-1 | `esp32s31_function_coreboard/esp32s31/hpcore` | `0x2000`（见[附录 A](zephyr/附录A-ESP32-S31-Korvo-1.md)） |
| nice!nano v2 | `nice_nano_v2/nrf52840` | UF2 |

> 判据：`build/zephyr/zephyr.elf` 存在；`west build -t ram_report` 或
> `build/zephyr/zephyr.map` 能看出 RAM/ROM 占用。
> `west build` 的 20 个常用参数、ccache 与并行数见 [04 编译与运行](zephyr/04-编译与运行.md) 与
> [命令大全](zephyr/zephyr-cli-guide.md)。

---

## 4. 烧进去，看到它自己在跑

```powershell
west flash -d <build 目录> -r <runner>        # openocd / esp32 / uf2
```

| 芯片族 | runner | 判据 |
|---|---|---|
| STM32 | `openocd`（DAP-Link / ST-Link） | 串口出现 `*** Booting Zephyr OS ***` |
| ESP32 | `esp32`（esptool） | 同上；S31 偏移 `0x2000` |
| nRF52 | `uf2`（拖盘） | 盘符消失、设备自枚举 |
| 闭环判据 | — | **心跳行**（如 `[alive] tick=N`），不是启动横幅 |

> 为什么"看到 Booting"还不够：横幅只证明复位后跑了第一条指令，
> 不证明主循环还活着。判据要认心跳，见 [05](zephyr/05-烧录-UF2与esptool.md)。

---

## 5. 从 sample 到自己的应用（阶段 0–4）

[`zephyr/10-Zephyr应用-阶段0到4.md`](zephyr/10-Zephyr应用-阶段0到4.md) 把上手拆成四步，每一步都有可跑的工程：

| 阶段 | 做什么 | 你学会 |
|---|---|---|
| 0 | 拆一个 `blinky` | 工程最小骨架：`CMakeLists.txt` + `prj.conf` + `src/main.c` |
| 1 | `hello_world` | `printk` / 日志级别 / 控制台从哪来 |
| 2 | shell 工程 | 交互式调试：`device list`、`kernel thread list` |
| 3 | 用 shell 摸引脚 | GPIO / I2C / ADC 的**运行时**观察，而不是靠猜 |
| 4 | 线程 / 队列 / 定时器 / 日志 | RTOS 侧：`k_thread`、`k_msgq`、`k_timer`、`LOG_MODULE_REGISTER` |

> 判据：阶段 3 结束时，你能在 shell 里 `device list` 看到外设 `READY`，
> `i2c scan` 扫到真实器件地址 —— 这说明 DTS、驱动、时钟三件事都对上了。

---

## 6. 驱动：设备树 → 绑定 → device → 句柄

![驱动模型四概念](zephyr/11-Zephyr驱动/assets/driver-model.svg)

| 概念 | 一句话 | 在哪看 |
|---|---|---|
| **DTS 节点** | 硬件拓扑与属性 | `build/zephyr/zephyr.dts`（本次构建真用的那份） |
| **绑定** | 节点属性合法性与语义 | `dts/bindings/**` |
| **device** | 驱动实例（`DEVICE_DT_GET`） | `device_is_ready()` 判活 |
| **句柄** | 你手里的 API 入口 | `gpio_dt_spec` / `i2c_dt_spec` …… |

按外设练习，顺序别乱：**GPIO → I2C → ADC → WS2812**。

| 外设 | 章节 | 关键坑 |
|---|---|---|
| GPIO | [GPIO.md](zephyr/11-Zephyr驱动/GPIO.md) | 12 个接口逐个实测，含 3 处平台偏差 |
| I2C | [I2C.md](zephyr/11-Zephyr驱动/I2C.md) | `i2c_dt_spec` 与 `transfer` 的返回码 |
| ADC | [ADC.md](zephyr/11-Zephyr驱动/ADC.md) | 分辨率与通道映射 |
| WS2812 | [WS2812.md](zephyr/11-Zephyr驱动/WS2812.md) | `pulse_io` / RMT 两种实现 |
| 输入子系统 | [GPIO按键与输入子系统.md](zephyr/16-Zephyr外设进阶/GPIO按键与输入子系统.md) | 去抖写在 DTS 还是代码里 |

---

## 7. 系统层：持久化、看门狗、复位原因

| 能力 | 章节 | 判据 |
|---|---|---|
| NVS 持久化 | [NVS持久化.md](zephyr/14-Zephyr系统与进阶/NVS持久化.md) | 写 → 断电 → 上电读回，值还在 |
| 复位原因 / 温度 / 随机数 | [系统层.md](zephyr/14-Zephyr系统与进阶/系统层.md) | `sys info` 打出原因不是 `UNKNOWN` |
| 树内组件（shell / logging / settings / zbus） | [12-Zephyr组件.md](zephyr/12-Zephyr组件.md) | 日志能按模块分级过滤 |
| 树外模块（27 个） | [18-Zephyr树外模块/](zephyr/18-Zephyr树外模块/README.md) | `west list` 里能看到并成功编进镜像 |

---

## 8. 无线能力：Wi-Fi / BLE / USB

![BLE 广播结构](zephyr/28-Zephyr蓝牙与USB/assets/ble-adv-structure.svg)

| 主题 | 章节 | 你该先知道 |
|---|---|---|
| 配网门户 / 远程 shell / SNTP | [17-Zephyr无线能力/](zephyr/17-Zephyr无线能力/README.md) | 12 篇连成一条"联网设备"的完整线 |
| OTA 升级链路 | [17.5](zephyr/17-Zephyr无线能力/17.5-OTA升级链路（分层与实机验收）.md) · [17.6 断点续传](zephyr/17-Zephyr无线能力/17.6-OTA断点续传（段锚点与回读校验）.md) | 段锚点 + 回读校验才叫可续传 |
| Flash 布局与 mcuboot 换槽 | [17.7](zephyr/17-Zephyr无线能力/17.7-Flash布局与mcuboot换槽.md) | 扇区几何决定能不能双槽 |
| BLE 协议栈 / GATT / Notify | [28.1](zephyr/28-Zephyr蓝牙与USB/28.1-BLE协议栈与广播.md) · [28.2](zephyr/28-Zephyr蓝牙与USB/28.2-GATT服务与Notify.md) | 31 B 广播预算、CCCD、MTU |
| USB CDC-ACM | [28.3](zephyr/28-Zephyr蓝牙与USB/28.3-USB设备栈与CDC-ACM.md) | 新设备栈四步 + UF2 |
| BLE 抓包 | [28.6](zephyr/28-Zephyr蓝牙与USB/28.6-BLE抓包实战-Wireshark与HCI-Snoop.md) | HCI Snoop 落盘，Wireshark 直接开 |

---

## 9. 换芯片：把板子差异摘出代码

![三块板的跨芯片矩阵](zephyr/15-Zephyr跨芯片/assets/cross-chip-matrix.svg)

[`15-Zephyr跨芯片/`](zephyr/15-Zephyr跨芯片/README.md) 用三次真实迁移讲同一件事：

| 迁移 | 换的是什么 | 章节 |
|---|---|---|
| S31 RISC-V → S3 Xtensa | 同 SDK、换架构 | [换芯片实战.md](zephyr/15-Zephyr跨芯片/换芯片实战.md) |
| ESP32 → STM32F411 | 换厂商 + 换 HAL + 换探针 | [换芯片实战-STM32F411.md](zephyr/15-Zephyr跨芯片/换芯片实战-STM32F411.md) |
| F411 → F103 | 同厂商换系列 | [换芯片实战-STM32F103.md](zephyr/15-Zephyr跨芯片/换芯片实战-STM32F103.md) |

> 顺序反了会很难受：先有一份**确实在跑**的代码，再谈迁移。
> 新板的四件事永远是：board target、DTS overlay、HAL/module、烧录 runner。

---

## 10. 走完自检

| # | 检查 | 通过标准 |
|---|---|---|
| 1 | `west topdir` / `west list` | 工作区与清单一致，模块齐 |
| 2 | `west build` | 生成 `zephyr.elf`，无 Kconfig 警告刷屏 |
| 3 | `west flash` | 串口有 `*** Booting Zephyr OS ***` |
| 4 | 心跳 | 主循环仍在跑（`tick=N` 递增） |
| 5 | `device list` | 你要用的外设是 `READY` |
| 6 | NVS 跨复位 | 断电重上电读回同一值 |
| 7 | 换一块板 | 只改 `boards/<board>.overlay` 就能编过 |

---

## 接下来去哪

| 你现在的状态 | 下一步 |
|---|---|
| 想用 IDE 而不是手敲命令 | [IDE 上手 101](ide-101.md) |
| 想按章精读 | [Zephyr 教程目录](zephyr/README.md) |
| 想查具体事实（管脚 / 版本 / 坑） | [参考/](zephyr/参考/README.md) |
| 想把 CAN 节点做成成品 | [CT117E · CAN 上车实战](can/CT117E-CAN总线-上车实战教程.md) |
| 想让 agent 接管编译烧录 | 仓库首页 [13 个 MCP 工具](../../README.md#给-agent-的-13-把扳手mcp) |
