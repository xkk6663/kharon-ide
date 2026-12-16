# zephyr-workspace-exp —— 推荐默认工作区骨架

这是 `kharon` 插件装好之后**给你直接开工的那份工作区**：`applications/` 里每颗受支持的芯片各一个能编、能烧、能看串口的最小工程，
`kharon-boards/` 与 `elab-app-common/` 是板级与公共层，`kharon-manifest/` 是清单与产品定义。

它**不含** Zephyr 源码（~1.1 G）、模块闭包与 SDK / 工具链（~1.4 G）——那些是可重建的、每台机器一份，
由 `kharon bootstrap` 现拉。所以这份骨架只有源文件，几十 KB 级，随插件一起发。

```
zephyr-workspace-exp/          ← 你正在看的：模板（入库）
        │  ① 复制成工作区
        ▼
../zephyr-workspace/           ← 你的工作区（不入库，改名/挪走都行）
        │  ② west init + bootstrap 补齐 zephyr/ modules/ .west/ SDK
        ▼
kharon run -p hello_f411 --steps doctor,build,report,flash,debug_verify,monitor
```

---

## 1. 一分钟上手

```powershell
# ① 把骨架复制成工作区（只拷不存在的文件，已有工程一个不动）
cd kharon-ide
.\kharon.cmd examples --check          # 只读：看会写哪些文件
.\kharon.cmd examples --init           # 落盘到 ..\zephyr-workspace

# ② 补齐 Zephyr / 模块 / SDK（首次约 2.5 G，可反复跑，已就绪的会跳过）
.\kharon.cmd bootstrap --check
.\kharon.cmd bootstrap --full

# ③ 跑一轮闭环（F411 + DAP-Link 是本文档的验收基线）
.\kharon.cmd run -p hello_f411 --steps doctor,build,report,flash,debug_verify,monitor
```

面板侧等价操作：`设置 → Kharon 开发环境 → 环境准备（一键准备）→ 示例工作区（写入示例）`。
**顺序是「环境准备」在前、「写入示例」在后**：`west init` 要在一个还空着的目录里跑，先落盘会挡路。

没有硬件也能做前两步；第 ③ 步的编译与用量报告同样不需要板子（`--steps doctor,build,report`）。

---

## 2. 目录与职责边界

| 路径 | 是什么 | 谁写 |
|---|---|---|
| `applications/<family>/<app>/` | 一个工程 = 一个目录（`CMakeLists.txt` + `prj.conf` + `app.yaml` + `src/`） | **你** |
| `kharon-manifest/products/kharon/*.yaml` | 产品定义：芯片、板、构建、烧录、串口、闭环判据 | **你**（新建工程时加一份） |
| `kharon-manifest/west.yml` | west 清单 + kharon 快照（zephyr revision / `pinned_modules`） | 升级 Zephyr 用 `kharon platform use <tag>` |
| `kharon-boards/` | 板级 module：自研板的 `board.yml` / devicetree / pinctrl / SoC 适配 | 接新板时改 |
| `elab-app-common/` | 公共层 module：跨工程复用的组件（`store` / `ota_engine` / `breath_sync`） | 确有第二个工程要复用时才动 |
| `zephyr/` `modules/` `bootloader/` `tools/` | 上游源码与模块闭包 | **只由 `west update` 写** |
| `.west/` `.kharon/` `build/` | west 元数据、bootstrap 状态、构建产物 | 工具自己写，**不入库** |

一句话：**左边三列是你的，右边一列是工具的。** 需要改上游就在 `patches/` 提补丁、在清单里钉 commit，不要去 `zephyr/` 里手改。

---

## 3. 架构约束（硬规则）

违反下面任何一条，都会让「换一颗芯片」从改两个文件变成改一堆代码 —— 这些规则不是风格偏好，是这套骨架能成立的前提。

> 其中 **C1 / C2 / C3 / C5 / C6 / C7 / C8 已由门禁机械校验**：
> `python scripts/constraints_check.py`（在 `kharon-ide/` 根目录跑，CI 必跑）。
> 规则名与文字条目的对照见 `ARCHITECTURE.md` §7；违反时脚本直接打印文件与修复方向。
> C4（公共层至少两个用户）需要人判断，暂留文字约束。

**C1 · 一个工程 = 一个目录，入口只有四个文件。**
`CMakeLists.txt`（`find_package(Zephyr)` + `target_sources`）、`prj.conf`、`app.yaml`（给人看的摘要）、`src/main.c`。
不允许在工程目录里放板级 overlay 的副本、不允许把 `zephyr/` 的源码拷进来改。

**C2 · 构建命令不进文档，进产品 yaml。**
`kharon-manifest/products/kharon/<product>.yaml` 是唯一构建入口：`chip`（走哪个芯片包）、`build`、`flash`、`serial`、`monitor`。
文档里写 `west build -b xxx ...` 只会和 yaml 漂移。任何「这条命令怎么来的」都应该能在 yaml 里查到。

**C3 · 芯片差异只进 `kharon-boards/` 与芯片包，应用代码里不许有芯片分支。**
`#ifdef CONFIG_SOC_*` 出现在 `applications/` 里就说明抽象漏了：把差异下沉到 `kharon-boards/boards/<vendor>/<board>/`（devicetree / pinctrl / `board.yml`）
或 `packs/official/zephyr/framework/chips/<chip>.yaml`（板名、三段 target、工具链）。

**C4 · 公共层只放「第二个工程真的要用」的东西。**
`elab-app-common` 里的每个组件都必须能被至少两个工程 `target_sources` 到。只有一个用户的东西留在工程里，别提前抽象。
公共层不许依赖具体板的外设节点（只依赖 Zephyr 的标准 API），否则它就不再公共。

**C5 · 目录按芯片家族分层。**
`applications/<family>/<app>/`，`family` ∈ `stm32f1` `stm32f4` `stm32g4` `nrf52` `esp32s3`。
新增家族就新增一层目录；同一家族内平铺，不再按功能分二级目录。工程名全小写 + 下划线，与产品 yaml 同名（`hello_f411.yaml` ↔ `applications/stm32f4/hello_f411/`）。

**C6 · 源码与产物分离。**
`build/`、`*.elf`、`*.hex`、`*.uf2`、`*.bin`、`*.log` 一律不入库（见 `.gitignore`）。
要留证据就留**文本**（行数、占用、判定），不要留二进制。

**C7 · 示例必须最小且可移植。**
示例代码只用 `printk` + `k_sleep`，**不引用任何板级设备树节点、不 include 板级头文件**：同一份 `main.c` 换芯片照跑。
这样它既是「hello world」，也是**板级与芯片包是否接对的探针**——示例编不过，通常不是示例的问题，是芯片包/板级没对齐。

**C8 · 闭环判据写在产品 yaml 里，且必须证明「主循环还活着」。**
`monitor.close_on` 认心跳行，不是上电横幅：

```yaml
monitor:
  close_on:
    - { kind: regex, pattern: "t=[ ]*[0-9]+ s hello_f411" }
```

固件每秒打一行 `t=  1 s hello_f411 alive`；只有主循环真的在转才会有这一行，
所以它同时证明「串口通」和「程序没卡死」。**启动横幅（`*** Booting Zephyr ***`）不能当判据**：它证明不了固件活着。

---

## 4. 开发规范

**命名**
- 工程名 `snake_case`，产品 yaml 同名，`monitor.close_on` 的正则里带工程名，便于在日志里认人。
- 产品 yaml 的产品名就是 `kharon run -p <product>` 的那个 `product`，不要另起别名。

**四件套的写法**
- `CMakeLists.txt`：`find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})` → `project(...)` → `target_sources(app PRIVATE src/main.c)`。需要公共层时加 `zephyr_library_sources_ifdef`，不要 `add_subdirectory` 到别人的工程。
- `prj.conf`：只放**本工程真的需要**的配置。示例只开 `CONFIG_PRINTK=y` 一类；不要拷贝别处的大段配置充数。
- `app.yaml`：给人看的摘要（一行说明 + 用到的外设）。它不是构建输入，别往里塞命令。
- `src/main.c`：一个 `main()`，能一眼看到"起了什么、循环里做了什么、怎么打证据"。

**串口**
- 波特率固定 `115200`；`serial.port` 在开发机上有蓝牙虚拟串口干扰时**显式写死**（`COM10`），不要依赖 `auto`。
- 日志输出格式固定 `t=<秒> s <工程名> ...`，闭环判据和人工看日志都用它。

**提交**
- 一个功能一个工程目录 + 一份产品 yaml，一起提。
- 不提交 `build/`、不上传本机配置（`kharon.local.yaml`、`host.local.yaml`）。
- 升级 Zephyr：`kharon platform use <tag>`（写 revision、刷 pinned 模块、生成 `platform.lock.json`、对齐 `requires.west_revision`），然后 `kharon bootstrap --pinned`。不要再手改多处。

---

## 5. 加法：新增一颗芯片 / 一个工程

| 场景 | 做法 |
|---|---|
| 换一块**已适配**的板 | 复制 `applications/_template` → `applications/<family>/<新工程>`，改 `prj.conf` 与 `main.c`；产品 yaml 复制 `hello_*.yaml` 改 `chip` / `product`。 |
| 接一颗**没适配**的芯片 | 面板「接入」页：输入型号 → 选候选板 → 一键接入（写芯片包、装 SDK、跑一次构建验证）。等价命令 `kharon chip onboard <型号>`。 |
| 接一块**自研板** | 在 `kharon-boards/boards/<vendor>/<board>/` 加 `board.yml` + devicetree + pinctrl，`kharon-boards/CMakeLists.txt` 不需要改（module 自动发现）。 |
| 跨工程复用代码 | 先有两个用户，再放进 `elab-app-common/src/`，加 `zephyr/module.yml` 的 `zephyr_library_sources` 暴露。 |

`_template` 目录本身不参与构建（没有产品 yaml），改它等于改所有新工程的起点。

---

## 6. 怎么验收

```powershell
kharon.cmd list                                          # 环境 + 芯片包 + 工作区里有哪些工程（含 chip）
kharon.cmd run -p hello_f411 --steps doctor,build,report --dry-run   # 零副作用看命令
kharon.cmd run -p hello_f411 --steps doctor,build,report
kharon.cmd run -p hello_f411 --steps flash,debug_verify,monitor   # 有板子时
```

判读口径：以 **`verdict` / 证据轨的「闭环判定」** 为准，不要只看单个步骤的 `ok`。
`monitor` 超时或没命中 `close_on` 会落 `inconclusive`（不计通过），先按「串口 0 字节」那一类排查：
固件在不在跑（`debug_verify` 能断到 main）→ USART 外设开没开 → 线序 → `close_on` 正则与波特率。

---

## 7. 这份骨架刻意**不含**什么

| 不含 | 为什么 | 什么时候有 |
|---|---|---|
| `zephyr/` `modules/` `bootloader/` | 上游源码，1.1 G，可重建 | `kharon bootstrap` 的 `west update` |
| `tools/`（SDK / gcc / cmake / ninja / openocd） | 每台机器一份，1.4 G | `kharon bootstrap --full` |
| `.west/` `.kharon/` | 每台机器的元数据与通道状态 | `west init` / `bootstrap` |
| `build/` | 产物 | 每次编译 |
| `kharon.local.yaml` `host.local.yaml` | 本机绝对路径 | `bootstrap --write-local` / 手工 |
| 任何二进制固件与日志 | 证据留文本就够 | 不产生 |

> 判据只有一条：**能在另一台机器上 `git clone` + `west update` + 一条命令重建出来的，就不入库。**

---

**许可**：MIT · 随 [DSH 插件](../README.md) / [kharon-ide](../../../README.md) 同仓发布
