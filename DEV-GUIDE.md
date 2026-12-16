<div align="center">

# kharon-ide

**Zephyr 工作区的 IDE 与开发闭环**

一条命令，一份内核，四层事实源。CLI 与 Web 驾驶舱共用同一份状态与事件流。

![npm](https://img.shields.io/npm/v/dsh-kharon-cockpit?style=flat-square&label=dsh-kharon-cockpit)
![CI](https://img.shields.io/github/actions/workflow/status/xkk6663/kharon-ide/kharon-ci.yml?branch=main&style=flat-square&label=CI)
![Zephyr](https://img.shields.io/badge/Zephyr-4.5.99-6A5ACD?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square)
![Windows 11 + pwsh 7](https://img.shields.io/badge/Windows%2011-pwsh%207-0078D4?style=flat-square)
![HTTP ICD + SSE](https://img.shields.io/badge/HTTP%20ICD-SSE-16A34A?style=flat-square)

[它是什么](#它是什么) · [功能一览](#功能一览真实截图非示意图) · [能力地图](#能力地图) · [10 分钟跑通](#10-分钟跑通) · [驾驶舱](#驾驶舱) · [CLI 速查](#cli-一页速查) · [四层事实源](#四层事实源) · [文档](#文档)

</div>

<p align="center">
  <img src="docs/tutorials/assets/kharon/02-dash.png" alt="Kharon 驾驶舱：工程轨、闭环步骤、RAM/ROM 用量报告" width="960">
</p>

<p align="center">
  <sub>驾驶舱总览：左侧工程轨，中间闭环步骤，右侧 RAM/ROM 用量报告。所有面板读取同一份内核状态。</sub>
</p>

---

## 它是什么

`kharon-ide` 是给 **Zephyr 工作区** 用的 IDE / 开发闭环：把 **编译 → 烧录 → 串口 → 调试 → 验收报告** 收成一条可复现的链，CLI 和 Web 驾驶舱共用同一个内核、同一份运行事件。

它不是固件仓，也不是 west 工作区：**Zephyr 树、应用、板级都不在这里**，而在同级的 `zephyr-workspace/`。
工作区不用手搭 —— 本仓随包带一份**默认工作区骨架** [`zephyr-workspace-exp/`](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md)
（5 颗芯片各一个最小工程 + 板级 + 公共层 + west 清单），`kharon examples --init` 一份就是能开工的工作区。
它也不负责“所有芯片都能编”——芯片差异做成可安装的包，工具链做成声明式 provider，IDE 只做编排和展示。

| 是 | 不是 |
|---|---|
| Zephyr 专属 IDE / 开发闭环 | 多芯片 classic 构建器（旧仓 `dsh-elab-flow`，已冻结） |
| CLI + Web 驾驶舱，共用内核与事件流 | 两套各自实现的界面 |
| 应用可独立、产品可登记、工作区可识别 | 把所有人的工程塞进一个 `applications/` 大目录 |
| 芯片差异是包、工具链是 provider 数据 | 把每家 IDE 的私有构建脚本搬进来 |

### 一句话装进 DSH

```powershell
dsh plugin --profile web add dsh-kharon-cockpit@^1.2.0
```

装完重启 DSH，右栏 `开始 → 更多 → Kharon 驾驶舱`。插件随包带内核 + 默认工作区骨架，点两下
（**环境准备** → **示例工作区**）就能开工；面板和 CLI 读的是**同一份 run**，所以“agent 说烧好了”
和你屏幕上看到的是同一件事。插件细节见 [`packages/dsh-kharon-cockpit/README.md`](packages/dsh-kharon-cockpit/README.md)。

## 功能一览（真实截图，非示意图）

<p align="center">
  <img src="packages/dsh-kharon-cockpit/docs/assets/09-workspace.png" alt="主工作树：厂商→系列→型号→项目 / west 依赖 / 工具链 / 适配包的等宽分支图" width="820">
</p>

<p align="center"><sub><b>主工作树</b>：厂商 → 系列 → 型号 → 项目 / west 依赖 / 工具链 / 适配包，等宽分支图，可收起展开与缩放；只读，不改你的工作区。</sub></p>

| | |
|---|---|
| ![工程页：芯片、架构、构建状态、每步可用性](packages/dsh-kharon-cockpit/docs/assets/02-project.png) | ![串口页：live COM10 @ 115200 真实心跳](packages/dsh-kharon-cockpit/docs/assets/03-serial.png) |
| **工程页**：芯片 / 架构 / 构建状态 / 每步能不能点、为什么 | **串口页**：`live` 之后是真实活动会话，心跳逐行可回看 |
| ![设备树页：92 节点带 dtsi 来源](packages/dsh-kharon-cockpit/docs/assets/07-devicetree.png) | ![Kconfig 页：675/1119 已启用](packages/dsh-kharon-cockpit/docs/assets/08-kconfig.png) |
| **设备树**：读本次构建的 `zephyr.dts`，带 dtsi 来源行 | **Kconfig**：675 / 1119 已启用，只看启用的那一份 |
| ![接入页：型号→候选板→一键接入](packages/dsh-kharon-cockpit/docs/assets/11-chip-onboard.png) | ![调试页：断点、变量、寄存器、内存](packages/dsh-kharon-cockpit/docs/assets/04-debug.png) |
| **芯片接入**：输入型号 → 候选板 → 一键接入（自动生成适配包） | **调试**：断点 / 单步 / 变量 / 寄存器 / 内存 / 反汇编 |

## 一张图看清边界

<p align="center">
  <img src="docs/tutorials/assets/kharon/arch.svg" alt="Kharon 单链：CLI / 驾驶舱 → 内核 → 装配数据 → 应用与工作区" width="820">
</p>

<p align="center">
  <sub>CLI 与驾驶舱只是两个入口；真正的状态、编排、判据都在内核里。</sub>
</p>

调用链只有一条：

```text
kharon.cmd ───────────────┐
                          ▼
驾驶舱 ── HTTP ICD + SSE ──► services/elab 内核
                                   │
                                   ├──► provider（west / openocd / gdb / esptool …）
                                   │
                                   └──► 四层事实源
                                        应用 / 产品 / 工作区 / 板级
```

---

## 能力地图

按“每天都会用”和“需要时才会用”分三层。

### 每天都会用

| 能力 | CLI | 驾驶舱 | 说明 |
|---|---|---|---|
| 工程识别 | `ws -p <name>` | 工程轨 | 自动识别工作区应用 / west 树内样例 / 外来工程 |
| 构建 | `run -p <name> --steps doctor,build` | 构建 / 构建面板 | 走 provider 的 `west build`，ccache、Ninja、并行数统一 |
| 烧录 | `run -p <name> --steps flash`、`flash` | 烧录 | OpenOCD / DAP-Link、esptool 等 runner 按 target 选 |
| 串口 | `monitor -p <name>`、`serial` | 串口 | 行 / 字节 / 终端 / 波形四视图，断线自动重连 |
| 闭环判据 | `run -p <name> --steps doctor,build,flash,debug_verify,monitor` | 跑全闭环 | `close_on` 命中才算 ok，超时/无输出判 failed |
| 用量报告 | `run -p <name> --steps report` | 用量报告 | RAM/ROM 按符号/路径展开，构建完即出 |

### 深水区

| 能力 | 入口 | 说明 |
|---|---|---|
| 调试 | `debug -p <name>` / 调试页 | GDB 会话、断点、单步、变量、寄存器、内存、反汇编 |
| Zephyr 内核态 | 调试 → Zephyr 页 | 线程表、TCB、栈区间与水位、静态内核对象 |
| Kconfig | 构建产物 → Kconfig | 解析 `.config`，按菜单树浏览、搜索、看取值来源 |
| 设备树 | 构建产物 → 设备树 | 解析 `zephyr.dts`，按节点树浏览、搜索 compatible / alias |
| 协议 / 波形 | 串口 → 波形 / 帧协议 | 文本或二进制帧→通道→曲线；TCP 客户端/服务端/UDP |
| Modbus | `docs/tutorials/09`、`11` | 主站调试与 Zephyr 从站示例 |
| OTA | `docs/tutorials/13` | MCUboot + 局域网 OTA 的完整链路 |
| CI | `ci` | 按 `ci/matrix.yaml` 跑多产品/多 target 矩阵 |

### 扩展

| 能力 | 入口 | 说明 |
|---|---|---|
| 芯片包 | `pkg` | 搜索 / 安装 / 卸载 / 校验；芯片差异不进内核 |
| 自动配芯片 | `chip onboard <型号>` / `chip ensure` | 料号 → 候选板 → 生成芯片描述 / overlay 包 / 产品 → 预检 west/SDK/OpenOCD（`onboard` 一路跑到构建） |
| 工具链 | `provider` | 声明式数据包，列出命令模板与主机路径 |
| 版本锁 | `lock` | 按当前安装回填 / 校验 `elab.lock.yaml` |
| 外来工程 | `adapt <dir>` | 识别 `find_package(Zephyr)` / `prj.conf` / overlay，生成产品 yaml |
| 平台 Skill | `skill` | 从 `chips/*.yaml` 生成按平台聚合的 AI skill |
| Agent MCP | `mcp` | stdio **13 个**意图级工具（含 17 个串口动作、20 个调试动作），每个都标了写级 L0–L3；复用同一份 cockpit。能力表见[首页 README](README.md#给-agent-的-13-把扳手mcp) |
| 运行产物 | `runs prune --dry-run` | 盘点 / 清理历史 run 与事件流 |

> 能力边界：Windows 是唯一验收基线；Linux / macOS 未作为主路径验证。ESP32-S31 依赖工作区的 `pr-s31` 分支，IDE 本身不提供 SoC 支持。

---

## 10 分钟跑通

### 0. 前置

| 项 | 要求 |
|---|---|
| 系统 / Shell | Windows 11 + PowerShell 7 |
| Python | 3.10+，并安装 `west`（`pip install west`） |
| Git | 用来拉本仓（单仓，没有子模块） |
| Zephyr SDK | 1.0.1；按目标板装 `arm-zephyr-eabi` / `xtensa-espressif_esp32s3_zephyr-elf` / `riscv64-zephyr-elf` |
| 探针 | STM32 用 DAP-Link；ESP32 用板载 USB；nice!nano 用能传数据的 USB 线 |

### 1. 拿到两层（本仓 + 你的工作区）

本仓就是全部代码；工作区**不在仓里**，和它平级放着：

```text
kharon/
├── kharon-ide/          # 本仓（内核 + CLI + 插件 + 骨架）
└── zephyr-workspace/    # 你的工作区（west topdir，不入库）
```

```powershell
git clone https://github.com/xkk6663/kharon-ide.git
```

如果 `zephyr-workspace` 还没有（全新机器），先把它从随包骨架复制出来 —— `bootstrap` 会自己补 `.west`，
两条路都能成功（有本地清单时走 `west init -l`，不联网、不要求空目录）：

```powershell
.\kharon.cmd examples --check   # 只读：骨架会往工作区写哪些文件
.\kharon.cmd examples --init    # 落盘到 ..\zephyr-workspace（只写不存在的文件）
```

手搭也行：`cd ..\zephyr-workspace; west init -l kharon-manifest; west update`，然后回到本仓。

### 2. 写本机路径

```powershell
Copy-Item config\host.local.yaml.example host.local.yaml
notepad host.local.yaml      # SDK / gdb / openocd 的本机绝对路径
```

`host.local.yaml` 已被 gitignore；仓库里的 `config/host.kharon.profile.yaml` 只写 `${ELAB_ROOT}/...` 相对路径，换机器不用改。

### 3. 体检与初始化

```powershell
.\kharon.cmd where              # IDE / 工作区 / SDK 实际解析到哪
.\kharon.cmd bootstrap --check  # 只读体检：缺什么、下一步跑什么
```

首次拉工作区再执行：

```powershell
.\kharon.cmd bootstrap           # learning：跟随上游 + 全量 west update
.\kharon.cmd bootstrap --pinned  # pinned：钉 manifest commit + pinned_modules 闭包
```

### 3b. 一条命令补齐 SDK 与工具链（`--full`）

新机器装完 Python 之后，环境包由 `bootstrap` 自己下载，不必手动找 SDK 安装包：

```powershell
.\kharon.cmd bootstrap --full --dry-run   # 只打印计划：版本 / 直链 / 落点 / 已装没，零网络请求
.\kharon.cmd bootstrap --full             # 真下载：venv + west 工作区 + Zephyr SDK + 工具链
.\kharon.cmd bootstrap --sdk              # 只处理 SDK；--tools 只处理工具链
.\kharon.cmd bootstrap --env              # 只装环境包，不动 venv / 工作区
```

清单在 `services/kharon/envpacks.json`（官方上游直链 + sha256，与 DSH 插件的环境包同构），
解到 `%USERPROFILE%\.kharon\env\<平台>\<工具>`（`KHARON_ENV_ROOT` 可覆盖）：

| 工具 | 版本 | 体积 ≈ | 落点 |
|---|---|---|---|
| zephyr-sdk | 0.16.8 | 1000 MB | `zephyr-sdk/`（`.7z` 安装包，需人工运行安装器） |
| arm-gcc | 13.3.1 | 300 MB | `arm-gcc/bin/arm-none-eabi-gcc.exe` |
| cmake | 3.28.1 | 50 MB | `cmake/bin/cmake.exe` |
| ninja | 1.11.1 | 1 MB | `ninja/ninja.exe` |
| openocd | 0.12.0-3 | 30 MB | `openocd/bin/openocd.exe` + `openocd/openocd/scripts` |

下载后逐个校验 sha256（清单留空 = 首次记录 TOFU 并警告）、解压、跑一次 `--version` 探测，
最后把路径写进 `kharon.local.yaml`（已 gitignore、`Config` 里优先级最高），`elab` 直接吃到——
`host.local.yaml` 里你手写的 SDK / 探针路径不受影响。

> Zephyr SDK 是 `.7z` 安装包，**不会被硬解**：`bootstrap` 只做"下载 + 校验 + 提示"，打印
> "请运行该安装器"并把它记成"跳过"。清单当前钉 0.16.8；工作区基线是 SDK 1.0.1，换版本改
> `envpacks.json` 的 `version`/`url` 即可（`sha256` 留空 = 首次下载 TOFU 记录）。

> 当前工作区清单 `kharon-manifest/west.yml` 钉 7 个模块（含 `hal_nordic`）；仓内
> `manifests/zephyr.west.yml` 是 2026-11-19 的 6 模块历史快照。`bootstrap` 优先读工作区清单，
> 没有工作区时才回落到快照。
>
> 全新 clone 默认 `learning`；已有工作区沿用上次记录的通道。当前本机是 `pinned`，`--check` 不会因为切通道而误删模块。

### 3c. 选 Zephyr 版本与拉取模式（`platform`）

版本不再手改多处：一条命令把 `west.yml` revision、模块闭包、`platform.lock.json`、
`workspace.yaml` 一次写齐，并 `git checkout` 到目标 commit。

```powershell
.\kharon.cmd platform versions --json                    # 版本列表（缓存优先；--refresh 才联网）
.\kharon.cmd platform use v4.5.0 --full                   # 全量（默认，跟 Zephyr 教程一致）
.\kharon.cmd platform use v4.5.0 --chip weact/blackpill_f411ce  # 按需：只要这块板必需的模块
.\kharon.cmd platform use 25851fa15cdc... --pinned        # 复现：只刷 revision，给 CI / 回归
.\kharon.cmd platform use v4.5.0 --full --dry-run --json  # 影响预览：零写盘、零网络
.\kharon.cmd bootstrap                                    # 按 lock 通道拉模块（界面「一键拉取」等价）
```

- **默认全量**：lock 记 `channel=learning`，`bootstrap` 做全量 `west update`；要省盘再显式 `--chip`。
- **未实测版本**：必须加 `--accept-unverified`；doctor / run 证据里会标 `verified=false`。
- **写级**：`platform use` 是写操作（原子写 + 失败回滚）；`--dry-run` 只打印计划。
- **三方同源**：驾驶舱 Web 端、DSH 设置页、CLI 都调这套命令，不各写一份逻辑。
- **锁定文件**：`kharon-manifest/platform.lock.json` 是工作区的一部分，`workspace pack/pull` 会带上它。

没有代理时：SDK / 工具链下载可设 `KHARON_GITHUB_MIRROR`（GitHub 直链走镜像，官方源兜底）
或把包存成 `%USERPROFILE%\.kharon\env\<平台>\<toolId>.<ext>` 直接复用；
内网/离线清单用 `KHARON_ENVPACKS` 指向自己的 `envpacks.json`。`bootstrap --env --dry-run`
会先打印当前网络状态（检测到代理 / 只有 git 代理 / 都没有）。

### 4. 看事实、编译、判闭环

```powershell
.\kharon.cmd ws -p hello_f411
.\kharon.cmd run -p hello_f411 --steps doctor,build
.\kharon.cmd run -p hello_f411 --steps flash
.\kharon.cmd monitor -p hello_f411 --seconds 5
```

`hello_f411` 是第 1 步复制出来的**随包示例**（5 颗芯片各一个）——换成你自己的产品名同样成立；
`kharon list` 能列出工作区里全部可用产品名。

不确定命令会做什么时，先加 `--dry-run`：只打印即将执行的命令，不执行任何东西。

```powershell
.\kharon.cmd run -p hello_f411 --steps doctor,build --dry-run
```

### 5. 打开驾驶舱

```powershell
.\kharon.cmd cockpit
```

默认只监听 `127.0.0.1:8333`，前端产物已入库，不需要先 `npm build`。

### 6. 跑通判据

| # | 检查 | 通过标准 |
|---|---|---|
| 1 | `kharon where` | `ide_root` / `zephyr_root` / `sdk` 都指向真实路径 |
| 2 | `bootstrap --check` | 无 `[fail]`；模块缺口、SDK、west 都有明确结论 |
| 3 | `ws -p hello_f411` | 识别为 `workspace`，并打印 build cwd / 默认 build 目录 |
| 4 | `run --steps doctor,build` | doctor 全绿（或只剩串口 auto 歧义），生成 `zephyr.elf` |
| 5 | 驾驶舱 | 工程轨出现 `hello_f411`，用量报告有 RAM/ROM 数据 |

---

## 驾驶舱

驾驶舱不是“网页版按钮”，它读的是内核发出的事件流：每一步的开始/结束、命令、耗时、产物、串口判据都落在同一条 run 里。CLI 加 `--emit-events` 时，驾驶舱可以跟着看同一场运行。

### 闭环：一次点击跑完六步

<p align="center">
  <img src="docs/tutorials/assets/f411-ide/09-closed-loop-ok.png" alt="F411 DAC-ADC 全闭环：工具链探活、编译、用量报告、烧录、断到 main、串口判据 ok" width="960">
</p>

<p align="center">
  <sub>示例：F411 DAC-ADC 全闭环 19.69 s；编译 2.53 s、烧录 3.38 s、串口判据 2.56 s。绿色圆点是每步的判据，不是一个“成功”总按钮。</sub>
</p>

闭环步骤与退出码一一对应。串口没命中 `close_on` 时不会“看起来成功”：判据只有 `ok` / `failed` / `inconclusive` 三种。

### 用量报告：构建完就知道 RAM 花在哪

首屏右侧的 RAM/ROM 环图直接来自构建产物。点任意扇区可以下钻到路径/符号，下面列一级占用；不用另开 `size` / `nm` 手工对。

### Kconfig / 设备树：看实际编进去的那一份

<p align="center">
  <img src="docs/tutorials/assets/kharon/03-kconfig.png" alt="Kconfig 面板：739 项、325 项启用，按菜单树浏览" width="49%">
  <img src="docs/tutorials/assets/kharon/04-devicetree.png" alt="设备树面板：128 个节点，按树浏览 chosen / aliases / soc" width="49%">
</p>

<p align="center">
  <sub>左：Kconfig（示例工程 739 项，325 项启用）。右：设备树（128 个节点，chosen / aliases / SoC 全在树里）。</sub>
</p>

Kconfig 与设备树都从**本次构建产物**解析，不是编辑器里的静态推断；换 board、换 overlay，看到的就是实际编进去的那一份。

### 串口：行、字节、终端、波形是同一个会话

<p align="center">
  <img src="docs/tutorials/assets/f411-ide/12-serial-panel.png" alt="串口监视：close_on 判据、编码、行视图与实时输出" width="900">
</p>

<p align="center">
  <sub>串口监视（局部视图）：打开即显示 `close_on` / `fail_on`，收到 `wave t=1 ... PASS` 后判定 ok，并打印命中原因。</sub>
</p>

串口面板支持：

- **四种视图**：行、字节、终端、波形；同一份字节流不重复解析。
- **编码与帧**：HEX / 文本 / 自动识别；自定义帧协议可把字节拆成字段，绑定到波形通道。
- **网络串口**：TCP 客户端 / 服务端、UDP，适合无线设备或远程板。
- **断线重连**：闭环结束后串口保持常开，拔插自动恢复；panic / 复位有结构化诊断。
- **测量**：A/B 游标、通道坐标、冻结快照，适合看周期、占空比、采样抖动。

### 调试：从“停在哪”到“谁在跑”

<p align="center">
  <img src="docs/tutorials/assets/zephyr-debug/14-03-thread-select.png" alt="Zephyr 调试页：线程表、TCB、栈水位与静态内核对象" width="960">
</p>

<p align="center">
  <sub>调试 → Zephyr：线程表、TCB、栈区间与水位、静态内核对象。没有开 `CONFIG_THREAD_MONITOR` 时，面板会直接告诉你哪些结论不可见。</sub>
</p>

调试区是一条会话：停在 `main`、下断点、单步、看变量/寄存器/内存/反汇编，再切到 Zephyr 页看线程与内核对象。它不假装自己知道所有事——没开的 Kconfig 会明确标成“不可见”，而不是给一张空表。

### 工作区三种形态，一个入口

| 形态 | 例子 | `ws` 结果 |
|---|---|---|
| 工作区应用 | `zephyr-workspace/applications/stm32f4/hello_f411` | `app_role=workspace` |
| west 树内官方样例 | `zephyr-workspace/zephyr/samples/hello_world` | `app_role=repo` |
| 外来工程 | 任意含 `find_package(Zephyr)` 的目录 | `kharon adapt <dir>` 生成产品 yaml |

外来工程不用搬进 `applications/`，也不用改它的 CMake；确认生成的 YAML 后加 `--write`，就能用 `kharon run -p <name>` 接管。

---

## CLI 一页速查

```powershell
# 环境
.\kharon.cmd where
.\kharon.cmd bootstrap --check
.\kharon.cmd bootstrap --full --dry-run   # 环境包计划（零网络请求）
.\kharon.cmd bootstrap --full             # venv + 工作区 + SDK + 工具链（装到 ~/.kharon/env）
.\kharon.cmd platform versions --json     # Zephyr 官方 tag（缓存优先）
.\kharon.cmd platform use v4.5.0 --full   # 切版本（写清单 / lock + checkout）
.\kharon.cmd platform use v4.5.0 --chip <vendor/board>  # 按需：只拉该芯片必需模块
.\kharon.cmd bootstrap                    # 按 lock 通道拉模块
.\kharon.cmd doctor -p hello_f411
.\kharon.cmd doctor -p hello_f411 --workspace

# 工作区与工程
.\kharon.cmd ws -p hello_f411
.\kharon.cmd adapt D:\work\my_zephyr_app
.\kharon.cmd adapt D:\work\my_zephyr_app --write

# 自动配芯片（board 事实 → overlay 包 / 芯片 / 产品 / 环境预检）
.\kharon.cmd chip ensure nucleo_f411re --plan
.\kharon.cmd chip ensure nucleo_f411re --app zephyr/samples/hello_world --apply
.\kharon.cmd chip ensure nucleo_f411re --app zephyr/samples/hello_world --apply --install-tools
.\kharon.cmd chip scan --json       # 全部 board：已有描述 / 可自动生成 / 需人工

# 闭环
.\kharon.cmd run -p hello_f411 --steps doctor,build
.\kharon.cmd run -p hello_f411 --steps doctor,build,flash,debug_verify,monitor
.\kharon.cmd loop -p hello_f411
.\kharon.cmd monitor -p hello_f411 --seconds 5
.\kharon.cmd serial -p hello_f411 --data "PING"

# 产物与扩展
.\kharon.cmd runs prune --dry-run
.\kharon.cmd ci
.\kharon.cmd pkg list
.\kharon.cmd provider list
.\kharon.cmd lock --check

# Agent 接入（stdio MCP，13 个意图级工具；插件把它桥给 DSH）
.\kharon.cmd mcp                  # 默认复用/拉起 127.0.0.1:8334 的 cockpit
.\kharon.cmd mcp --no-autostart   # 只连现有 cockpit，不自动拉起
```

几个容易踩的点：

- `run --steps` 里的 `doctor` 是浅体检，`doctor_deep` 才真跑 configure 取编译命令。
- `--dry-run` 只读预览；`--clean` 会清 build 目录，别和“先看看”混用。
- `--dry-run --strict`：任一步骤有 blocker 时退出码为 2；默认仍是 0（兼容旧脚本）。
- 多 target 产品（如 `korvo_apps` 的 `s31` / `s3`）要加 `--target`，不要靠猜默认值；`build --all` 会自动展开所有 target。
- 串口 `auto` 找到多个候选时会拒绝猜；在 `host.local.yaml` 或产品 YAML 里写死 `serial.port`。
- MCP 工具先 `kharon_plan` 看 `executable` / `blockers`，再 `kharon_run`；工具说明见 [`docs/agent/MCP.md`](docs/agent/MCP.md)。

---

## 四层事实源

| 层 | 位置 | 只回答一个问题 |
|---|---|---|
| 应用 | `zephyr-workspace/applications/<family>/<app>/` | 这个工程编译什么（`CMakeLists.txt` + `prj.conf` + `src/` + overlay） |
| 产品 | `zephyr-workspace/kharon-manifest/products/kharon/<name>.yaml` | 这个 app 配哪块板、产物在哪、串口怎么判 |
| 工作区 | `zephyr-workspace/`（west topdir） | Zephyr 与 module 的版本事实 |
| 板级 | `zephyr-workspace/kharon-boards/` | 自研板长什么样、console / alias 是什么 |
| 工具链 | `providers/official/zephyr/**` + `config/host*.yaml` | 命令模板 / 主机路径 |

应用不保存“板子怎么烧”，产品不保存“Zephyr 是哪版”，provider 不保存“芯片是什么”。任何一层换掉，其余层不改。

> 常说的“四层”是应用 / 产品 / 工作区 / 板级；工具链 provider 是执行器，只读这些事实并生成命令，不另存一份芯片真相。

产品登记就是一个 `app × board × targets[]` 的契约：

```yaml
name: hello_f411
root: ${ZEPHYR_ROOT}/applications/stm32f4/hello_f411
pack: zephyr/framework
chip: blackpill_f411ce
archetype: zephyr
provider: zephyr/west@>=1 <2
```

`name` 必须与目录名逐字相同；同一份 APP 要跑两块板时写 `targets[]`，不要复制两份 YAML。

### 为什么 CLI 和驾驶舱不会漂

驾驶舱不是另一套实现：它通过 loopback HTTP ICD 调同一个内核，运行事件用 SSE 只追加推送。CLI 的 `--emit-events` 和驾驶舱看到的是同一条 run，因此“终端里 ok、网页上 failed”这种分裂不会发生。事件契约见 [`docs/design/ICD_cockpit_events.md`](docs/design/ICD_cockpit_events.md)。

### 为什么芯片差异是包

- **provider** 只描述工具链：命令模板、参数、主机路径。
- **pkg** 只描述芯片/板级适配包：装、卸、校验。
- **lock** 固定本次可复现的组合。

所以加一块新板，优先加包或加 `kharon-boards` 里的板级，而不是在核心里写 `if chip == ...`。

---

## 目录

| 路径 | 作用 |
|---|---|
| `services/elab/**` | 内核：闭环编排、构建、烧录、串口、调试、项目/工作区解析 |
| `services/kharon/**` | CLI 入口、bootstrap、run、doctor、runs |
| `cockpit/server.py` | 驾驶舱 HTTP 面 + SSE + 串口自描述 |
| `cockpit/web/**` | 驾驶舱前端（产物在 `dist/`） |
| `packages/cockpit-ui-core/**` | 驾驶舱前端共用组件 |
| `packages/dsh-kharon-cockpit/**` | DSH 右栏插件（宿主，不认识 Zephyr）；npm `dsh-kharon-cockpit@1.2.0` |
| `providers/official/zephyr/**` | Zephyr 工具链 provider（声明式数据） |
| `packs/official/zephyr/**` | Zephyr 框架包 / 芯片事实 |
| `manifests/zephyr.west.yml` | west 允许清单（zephyr commit + module revisions） |
| `docs/**` | 教程、设计、当前边界、学习线 |
| `packages/dsh-kharon-cockpit/zephyr-workspace-exp/**` | 默认工作区骨架（示例 + 板级 + 公共层 + 清单），随包发布 |
| `../zephyr-workspace/**` | 你自己的工作区：Zephyr 树、应用、板级、产品登记（**不入库**） |

`kharon-ide` 自身不装 Zephyr 树、不放 APP、不放板级；这些同级 `zephyr-workspace` 里，由骨架复制而来、由 `bootstrap` 补齐平台。

---

## 文档

| 想做什么 | 先读 |
|---|---|
| **教程总入口** | [`docs/tutorials/`](docs/tutorials/README.md)：Zephyr 101 / IDE 101 / Zephyr 主线 / CAN 专题 |
| 第一次学 Zephyr | [Zephyr 上手 101](docs/tutorials/zephyr-101.md) → [Zephyr 主线 00–28](docs/tutorials/zephyr/README.md) |
| 第一次用这个 IDE | [IDE 上手 101](docs/tutorials/ide-101.md) |
| 装完插件，第一次跑通 | [`packages/dsh-kharon-cockpit/README.md`](packages/dsh-kharon-cockpit/README.md)（首启两步 + 5 分钟上手 + 排障 Q1–Q9） |
| 写自己的工程 / 接自研板 | [`zephyr-workspace-exp/README.md`](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md)（架构约束 C1–C8 + 开发规范） |
| 第一次跑通（CLI 全量） | [00 项目全览与快速开始](docs/tutorials/00-项目全览与架构解读.md) |
| 串口 / 波形 / 帧协议 | [07 串口面板使用](docs/tutorials/07-串口面板使用.md) |
| Modbus | [09 协议上手](docs/tutorials/09-协议上手_Modbus.md) · [11 Zephyr Modbus 从站](docs/tutorials/11-Zephyr_Modbus从站.md) |
| 工作区三形态 | [12 三形态](docs/tutorials/12-Zephyr工作区三形态.md) |
| OTA | [13 Zephyr OTA 局域网升级](docs/tutorials/13-Zephyr_OTA局域网升级.md) |
| 调试区 | [14 Zephyr 调试区操作](docs/tutorials/14-Zephyr调试区操作.md) |
| 双根 / 板级 / 产品 | [15 双根与 Board / APP / Product](docs/tutorials/15-Zephyr工作区双根与板级APP产品.md) |
| 新建工程 / DAC-ADC | [16 F411 新建工程与 DAC-ADC](docs/tutorials/16-F411新建工程与DAC-ADC直连波形.md) |
| 实车 CAN 节点 | [CT117E · CAN 上车实战](docs/tutorials/can/CT117E-CAN总线-上车实战教程.md) |
| 现行边界与 ADR | [`docs/current/`](docs/current/README.md) |
| 设计约束 | [`docs/design/`](docs/design/) |
| 全部文档索引 | [`docs/README.md`](docs/README.md) |

外部入口：[npm](https://www.npmjs.com/package/dsh-kharon-cockpit) · [默认工作区骨架](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md) · [DSH 插件](packages/dsh-kharon-cockpit/README.md)

---

## 与旧仓的关系

- 旧仓 `dsh-elab-flow`：classic 多芯片 + DSH 插件发布线，已冻结；`v4.0.0` 及已有 tag / release 不动。
- 本仓：只保留 Zephyr / Kharon 能力，新增功能只进本仓；HTTP ICD 边界不变，DSH 若要接，只作为外部消费者。

---

<div align="center">
<sub>内核 0.1.x · DSH 插件 1.2.0 · 最后更新 2026-12-16 · 版本与边界以 <a href="docs/current/README.md">docs/current</a> 为准</sub>
</div>
