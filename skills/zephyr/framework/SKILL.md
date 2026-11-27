---
name: framework
description: "framework 平台芯片（STM32F411CE、ESP32-S31、ESP32-S3、ESP32-S3、ESP32-S31、STM32F103C8T6、STM32F103C8T6）在 elab-Flow 下的编译/烧录/调试闭环。当需要在 STM32F411CE/ESP32-S31/ESP32-S3/ESP32-S3/ESP32-S31/STM32F103C8T6/STM32F103C8T6 上改动固件并验证、或遇到构建/烧录/调试问题时使用。触发词：framework、STM32F411CE、ESP32-S31、ESP32-S3、ESP32-S3、ESP32-S31、STM32F103C8T6、STM32F103C8T6、elab、elab build/flash/debug/monitor。"
agent_created: true
---

# framework 平台开发闭环（elab-Flow）

> 本文件由 `elab skill` 从 `chips/*.yaml` 自动生成，**请勿手改**——改芯片参数请改 YAML 后重跑 `elab skill`。同一平台多颗芯片聚合在本文件里，按章节区分。

## 0. 你只需要记住一句话

**业务代码不动，工作流用 `elab` 一条命令走完。**
elab 是「外骨骼」：它挂在既有工程外面负责 configure / build / flash / debug / monitor，
不改工程的任何文件（构建前后会用文件树快照自证零改动）。
加 `--json` 可拿到机器可读输出。**产物一律落在 `elab-flow/.work/<project>/`**，不会污染业务工程目录。

## 1. 平台接入的芯片

| 芯片 | 内核 |
|---|---|
| `STM32F411CE` | `?` |
| `ESP32-S31` | `?` |
| `ESP32-S3` | `?` |
| `ESP32-S3` | `?` |
| `ESP32-S31` | `?` |
| `STM32F103C8T6` | `?` |
| `STM32F103C8T6` | `?` |

---

## 芯片 STM32F411CE（数据源：`packs/installed/zephyr/framework/chips/blackpill_f411ce.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `STM32F411CE` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 ESP32-S31（数据源：`packs/installed/zephyr/framework/chips/esp32s31_function_coreboard.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `ESP32-S31` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 ESP32-S3（数据源：`packs/installed/zephyr/framework/chips/esp32s3_devkitc.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `ESP32-S3` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 ESP32-S3（数据源：`packs/installed/zephyr/framework/chips/esp32s3_korvo.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `ESP32-S3` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 ESP32-S31（数据源：`packs/installed/zephyr/framework/chips/korvo1.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `ESP32-S31` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 STM32F103C8T6（数据源：`packs/installed/zephyr/framework/chips/stm32f103_mini.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `STM32F103C8T6` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


---

## 芯片 STM32F103C8T6（数据源：`packs/installed/zephyr/framework/chips/stm32f103c8t6_bluepill.yaml`，适配包 `zephyr/framework`）

| 项 | 值 |
|---|---|
| 型号 | `STM32F103C8T6` |
| 内核 | `?` |
| 浮点 | `none` — ★ 无 FPU → 不产出 -mfloat-abi |
| FLASH | None @ `0x0` |
| RAM | None @ `0x0` |
| 链接脚本 | `?`（归工程所有） |
| openocd target | `?` |
| SVD | `（未声明）` |

### 接入的工程

（暂无工程引用本芯片）

### 闭环命令（以工程 `<project>` 为例）

```bash
elab loop  -p <project>            # ★ 一键闭环：doctor→build→flash→debug→monitor
elab doctor -p <project> --deep     # 体检 + 校验实际编译参数未漂移
elab build  -p <project> --clean    # 编译，产出 elf/hex/bin 到 .work/
elab flash  -p <project>            # openocd 烧录 + verify
elab debug  -p <project> --verify    # 断到 main 自检（非交互）
elab monitor -p <project>           # 串口闭环判据：ok / failed / inconclusive
```


## 通用验收清单（改完代码后逐条核对）

**工程 `<project>`**

- [ ] `elab doctor -p <project>` 全绿（含漂移校验）
- [ ] `elab build -p <project>` 通过，`guard.untouched == true`（业务工程零改动）
- [ ] `elab debug -p <project> --verify` 断到 `main`
- [ ] `elab monitor -p <project>` 判 **ok**（`^\[(boot|alive)\]` 判据命中）

## 通用定位顺序（出问题先走这条）

1. `elab doctor` 先跑一遍——它会把「主机路径不可达」「两源漂移」直接指出来。
2. 编译参数怪 → `elab doctor --deep`（它会真跑 configure，
   从 `compile_commands.json` 取**实际编译命令**作证据）。
3. 产物名不对/找不到 elf → 检查通用工具链的 `.elf` 后缀约定（约束 C5）。
4. 烧录失败 → `elab flash -p … --dry-run` 看 openocd 命令行，
   再确认探针已插好、`elab.host.yaml` 的 openocd 路径正确。
5. **串口能打开却 0 字节** → 两个已知原因：① MCU 停在 halt 态（debug 收尾没有 `reset run`）——重跑 `elab flash`（自带 Resetting Target）即可；② openocd/第三方串口工具占用 VCP（约束 N5，serial 与 debug 不可并行）。

