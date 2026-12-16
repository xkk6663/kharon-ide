# dsh-kharon-cockpit

**一个插件，让 agent 接管任意芯片的嵌入式开发。**

agent 时代的 Zephyr 开发插件 —— 自然语言开发嵌入式硬件，一句话完成任意芯片的环境与工程配置。
装完插件、点两下「一键准备 → 写入示例」，右栏里就有 5 颗芯片的工程能编、能烧、串口有心跳。

**在 DeepSeek Harness（DSH）的右栏，开一把 Zephyr / Kharon 驾驶舱。** 选工程、看步骤可用性、预览命令、编译、烧录、盯串口、断点调试——一处完成。

它是一块 DSH 插件：agent 在会话里调 `mcp__kharon__kharon_*` 工具干活，你在右侧面板看得见、点得动，两边共享同一个 Kharon 内核、同一份 run 和同一份证据。
**整个工作区也能切**：设置页「工作区」卡里选路径（可弹出系统目录框）、把官方示例导入到任意目录，或在本机已登记的工作区之间切换；
想把工作区交给别人，`kharon workspace pack` 打包、对方 `pull` 后登记即可。切换只改本机指针，正在跑的实例会明确标注「重启后生效」。
面向**在本机跑 Zephyr 工作区的嵌入式开发者**（当前验收基线 Windows 11 + DSH 桌面版）：不用另开 WebUI、不用记 CLI 参数；要脚本化时仍可直接用 kharon 的 CLI / standalone cockpit，面板只是它的外部消费者。

> **定位：本插件不认识 Zephyr。** HTTP 面只认 `/api/workspaces/{id}/views|actions` 这种形状（`src/allowlist.mjs`），工作区是什么生态、有哪些视图和动作，由 **provider** 认领；只有根解析 `src/roots.mjs` 在「兄弟目录里唯一带 `.west/config` 的那个」这一步仍以 Zephyr 的标记文件兜底（标记常量见 `src/kernel.mjs`）。换一套 provider，面板一行不用改。

![封面：DSH 右栏 Kharon 面板里六步闭环跑完，run r-9ff44ad2 · ok · 21.87s](https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/01-run.png)

> **实机验收状态（2026-12-15）**
> 真实硬件 **STM32F411CE（Black Pill）+ DAP-Link（CMSIS-DAP，CDC = COM10）** 上，在 DSH 桌面右栏 `Kharon` 面板里选择 `f411_breath`，勾选六步并点击 **运行**：
> **工具链探活 ✅ → 编译 ✅ → 用量报告 ✅ → 烧录 ✅ → 断到 main ✅ → 串口闭环 ✅**，整轮 **`run r-9ff44ad2 · ok · 21.87s`**（actor = human）。串口收到真实心跳并命中 `close_on`，`late=0`、`frames` 持续递增。不是设计稿，也不是模拟数据。
>
> 插件离线单测 **153 项通过**（1 项按宿主条件跳过）；更细的验收数据见 [实机验收记录](#-实机验收记录2026-12-15)。

<p>
  <a href="https://www.npmjs.com/package/dsh-kharon-cockpit"><img src="https://img.shields.io/npm/v/dsh-kharon-cockpit?label=npm&color=2f6fed" alt="npm version"></a>
  <img src="https://img.shields.io/badge/license-MIT-3a7d44" alt="MIT">
  <img src="https://img.shields.io/badge/node-%E2%89%A520-339933" alt="node >=20">
  <img src="https://img.shields.io/badge/DSH-%E2%89%A50.2.3%20%7C%200.3-5b5bd6" alt="DSH >= 0.2.3 / 0.3">
  <img src="https://img.shields.io/badge/unit%20tests-153%20passed-2ea043" alt="unit tests 153">
  <img src="https://img.shields.io/badge/hardware-STM32F411CE%20%2B%20DAP--Link-blue" alt="hardware verified">
  <img src="https://img.shields.io/badge/examples-5%20chips-orange" alt="5 chip examples">
</p>

---

## 面板长什么样（真实 DSH 宿主截图）

下面四张全部取自 **DSH 桌面版右栏里的真实面板**（深色主题，2026-12-15，STM32F411CE + DAP-Link、串口 `COM10`），
图片走绝对地址，DSH 内、npm 包页与插件市场都能直接渲染。

### 工程自动发现：一个工作区的工程全在，每行都是同一份摘要

**这张图在证明：面板不用手填任何路径** —— 工作区开在哪，`工程` 页就把里面的工程连同芯片、架构、`已构建 / 未构建`、`步骤 5/7` 一起列出来；
每行格式统一（不再对选中项额外展开步骤条），点任意一行切到它，再到「运行」页看每一步能不能用、为什么不能用。

<img src="https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/02-project.png" width="330" alt="工程页：芯片、架构、构建状态与步骤摘要">

### 结构视图：设备树 / Kconfig / 用量读的是本次构建产物

**这张图在证明：这些视图不是设计稿** —— 92 个设备树节点全部来自这一轮构建生成的 `zephyr.dts`，每个节点都标着来源 `dtsi` 文件与行号；
同一页的 `Kconfig` 子页显示 `675 / 1119 已启用`，`内存` 子页给出各 RAM/FLASH 段的实际占用。

<img src="https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/07-devicetree.png" width="330" alt="设备树页：92 节点，带 dtsi 来源行">

### 串口：`live` 后面是真实的活动会话

**这张图在证明：串口不是「打印了个日志框」** —— 状态条写的是当前**活动**会话 `COM10 @ 115200 · pyserial`，
下面是固件心跳逐行滚动（`duty` 随呼吸曲线变化、`late=0`、`frames` 持续递增）。

<img src="https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/03-serial.png" width="330" alt="串口页：live COM10 @ 115200，真实心跳">

### 工作区只读树：芯片 / 依赖 / 工具链的事实源

**这张图在证明：面板把「这套环境到底有什么」摆出来了** —— 4 厂商 9 型号、`就位 31 / 缺 40` 的 west 依赖、8 项工具链版本、适配包总览；
树干 + 等宽分支区，一屏看全所有支线：点分区标题收起/展开整条支线，`− / 100% / + / 适应` 缩放，窄栏自动单列。
这一页是只读投影，拉模块等写动作只挂在设置页的「Kharon 开发环境」里。

<img src="https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/09-workspace.png" width="330" alt="工作区页：等宽分支图（厂商→系列→型号、west 依赖、工具链、适配包），带收起展开与缩放">

### 芯片接入：输入型号 → 候选板 → 一键接入

**这张图在证明：新芯片不用手写板级文件** —— 输入 `esp32s3` 就解析出 42 个候选板，命中 `esp32s3_devkitc`（`已适配`，可直接复用）；
没适配的打「已适配/未适配」标记，勾上「缺环境就拉 / 构建并断言」后一键接入：拉模块、装 SDK、写适配包、跑一次构建验证。

<img src="https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/docs/assets/11-chip-onboard.png" width="330" alt="接入页：esp32s3 解析出 42 个候选板，命中 devkitc 并标记已适配，底部一键接入">

## 安装

三条路，装完都要**重启 DSH**（插件在宿主启动时加载）。包名与命令以本目录 `package.json` 为准。
**要求 DSH ≥ 0.2.3**：更早的宿主会忽略面板路由的 `auth` 字段，`engines.dsh` 因此把下限卡在
0.2.3，旧版本会在安装阶段被平台拒绝，而不是"装上了但没鉴权"。

### 1. DSH 插件市场（推荐）

市场条目指向 `kharon-ide` 仓的子目录 `packages/dsh-kharon-cockpit`（插件与 IDE 内核同仓，一次安装两样都到手），对应的安装命令是：

```bash
dsh plugin --profile web add github:xkk6663/kharon-ide#path:/packages/dsh-kharon-cockpit
```

装完在右栏 `开始 → 更多 → Kharon 驾驶舱` 打开面板。

### 2. npm

```bash
npm install dsh-kharon-cockpit
```

### 3. 本地目录装进 DSH profile（开发 / 隔离验证）

`link:` 到本目录，不拷贝源码：

```powershell
dsh plugin --profile <profile> add link:<绝对路径>\kharon-ide\packages\dsh-kharon-cockpit
```

桌面版也可以走应用内入口：**插件 → 本地安装 / link → 选择本目录**。

> 运行还需要本机有一套 kharon 环境（`kharon-ide/` + 工作区）。面板探活 `http://127.0.0.1:8334` 失败时会按需拉起内核，
> 数据源、手动启动与 `bootstrap` 见下文 [数据源与按需托管](#数据源与按需托管)。

### 首次打开：环境准备 → 示例工作区（两步）

重启 DSH 后，第一次进 **设置 → Kharon 开发环境**，从上往下按顺序做两件事：

| 步骤 | 卡片 | 做什么 | 写不写盘 |
|---|---|---|---|
| ① | **环境准备** | 看四行状态 → 一键补齐 Zephyr 工作区与工具链 | 「查看计划」只读；「一键准备」是 L2 |
| ② | **示例工作区** | 把默认工作区骨架写进工作区：5 颗芯片各一个最小工程 + 板级 + 公共层 + 产品定义 | 「重新检查」只读；「写入示例」是 L2 |

两步都做完，右栏 `Kharon` 的工程下拉里就有 `hello_f411` / `hello_f103` … 可以立刻编、烧、看串口。

「环境准备」把「我到底还缺什么」摊成四行（**缺哪行就在那一行下面直接写修法**）：

| 一行状态 | 判据 |
|---|---|
| **内核** | IDE 根解析到了没有（`services/elab/core/config.py`），以及能不能找到跑 bootstrap 的 Python |
| **Python** | `kharon-ide\.deps\venv` 里的解释器（全新 clone 一定缺，这正是要补的） |
| **工作区** | west 工作区根（`.west\config`）在不在 |
| **环境包** | `services/kharon/envpacks.json` 里本平台的工具，`n/m 就绪` |

- **「查看计划」只读**：宿主跑 `kharon bootstrap --full --dry-run`，把逐行输出原样展开。内核保证这一步**不发网络请求、不写任何文件**，随便点。
- **「一键准备」是写（L2）**：先弹一张确认卡，写明下载体积与「会写 `kharon.local.yaml`」；确认后才真跑 `kharon bootstrap --full`：
  1. 建 `.deps\venv` 并装 west；
  2. 初始化 / 增量补齐 west 工作区（venv + 模块；`west` 是 junction 时内核会拒绝联网更新）；
  3. 下载环境包 → **流式校验 sha256** → 解压：**Zephyr SDK 0.16.8、arm-none-eabi-gcc 13.3.1、CMake 3.28.1、Ninja 1.11.1、OpenOCD 0.12.0-3**，全量约 **1.4 GB**（已就绪的会跳过），落到 `%USERPROFILE%\.kharon\env\<packId>\<toolId>`；
  4. 把解压后的路径写进 **`kharon-ide\kharon.local.yaml`**（本机覆盖，优先级最高，已在 `.gitignore`）；
  5. 再跑一遍体检，把仍缺的项打出来。
- 进度就是内核的**逐行中文输出**（宿主侧合并 stdout/stderr，只留最近 200 行，实时滚动）；结束后自动重拉一次计划。失败时给**最后 5 行 + 退出码**，并附等价的 CLI 命令：`cd kharon-ide && kharon.cmd bootstrap --full`。
- `KHARON_OFFLINE=1` 时「一键准备」直接拒绝（只读计划仍可用）；同一时间只允许跑一轮（第二轮返回 `busy`）。

**Zephyr 版本与拉取模式（同卡片内的版本区）**

「环境准备」里还带一个版本选择器，解决"版本被写死在四个地方"：

| 控件 | 行为 |
|---|---|
| 版本下拉 | 首项是**作者实测基线 4.5.99**；下面是官方 tag（RC 折叠、LTS 标记）。首次只读缓存，「刷新列表」才联网 |
| 模式 | **默认全量**（跟 Zephyr 教程一致）；切「按需」再选芯片，只拉该芯片必需模块 + 公共最小集 |
| 影响预览 | 选中即算：列出要改的 `west.yml` / `platform.lock.json` / `workspace.yaml`、模块条数、SDK 映射；不写盘、不联网 |
| 切版 | 写清单与 lock 并 `git checkout`；失败按 `.bak` 回滚，同一时间只允许一轮 |
| 未实测版本 | 必须勾「作者未实测，自行承担兼容风险」，否则切不了；doctor / run 证据标 `verified=false` |

对应的 CLI 是同一套事实：`kharon platform versions` / `kharon platform use <tag|sha> --full|--chip|--pinned`，
切完再 `bootstrap` 按 lock 通道拉模块。Web 驾驶舱的工作区弹窗也有同样的版本区（见
[上手教程 §2.5](../../docs/tutorials/10-Zephyr模式上手.md)）。

> **最后一公里仍是手动的（如实说）**：Zephyr SDK 是 `.7z`，标准库解不了，bootstrap 只做「下载 + 校验」，然后打印「请运行安装器」。
> 你要自己解压 `zephyr-sdk-0.16.8_windows-x86_64.7z`、跑其中的 `setup.cmd`，再把目录写进 host 的 `tools.zephyr.sdk`（或设 `ZEPHYR_SDK_INSTALL_DIR`）。
> 这一步不做完，面向 `arm-zephyr-eabi` 的构建仍会报找不到工具链——**面板会把它标成「需人工运行安装器」，不会假装已装完**。
> 也正因为如此，第一次「一键准备」很可能以**退出码 1** 收尾（其它都装好了，只差 SDK）：内核最后的体检会把缺项列出来，面板照实显示最后 5 行 + 退出码，别当成全盘失败。
> 另外 bootstrap 不会把 SDK 的**安装目录**写进 `kharon.local.yaml`（人工项的路径它不猜），装完请自己写进 `host.local.yaml` 的 `tools.zephyr.sdk`，或设 `ZEPHYR_SDK_INSTALL_DIR` 后跑 `kharon bootstrap --write-local`。

### 示例工作区：每颗芯片一个最小工程

「环境准备」把 Zephyr 与工具链备齐，但**工作区里还没有工程也没有板级**——全新安装时 `applications/`、
`kharon-boards/`、`kharon-manifest/products/` 都是空的，工程下拉也就是空的。第二张卡片补的就是这段：
把随包发布的默认工作区骨架 [`zephyr-workspace-exp/`](zephyr-workspace-exp/README.md) 落到位。

- **重新检查（只读）**：宿主跑 `kharon examples --json`，列出骨架目录、落点、每个文件在磁盘上的状态；
- **写入示例（L2）**：先弹确认卡，确认后跑 `kharon examples --init`，**只写不存在的文件**（不删、不改、不合并）；
  写完会重启插件托管的那台内核，好让新工程立刻出现在列表里（**正在跑的 run 会被中断**，卡上写明了）。

| 芯片 | 示例工程 | 板 / 芯片包 | 串口闭环判据 |
|---|---|---|---|
| STM32F4 | `hello_f411` | `blackpill_f411ce`（Black Pill + DAP-Link） | `t=N s hello_f411` |
| STM32F1 | `hello_f103` | `stm32f103c8t6_bluepill`（Blue Pill） | `t=N s hello_f103` |
| STM32G4 | `hello_g431` | `nucleo_g431rb`（CT117E-M4） | `t=N s hello_g431` |
| nRF52 | `hello_nrf52840` | `promicro_nrf52840`（Pro Micro / nice!nano，UF2） | `t=N s hello_nrf52840` |
| ESP32-S3 | `hello_s3` | `esp32s3_devkitc`（三段 target） | `t=N s hello_s3` |

每个示例只有 4 个文件（`CMakeLists.txt` / `prj.conf` / `app.yaml` / `src/main.c`），代码只用
`printk` + `k_sleep`，**不引用任何板级设备树节点**：同一份代码换芯片照跑，芯片差异全在芯片包里。
落盘与命令行等价操作：

```powershell
kharon.cmd examples              # 列骨架（只读）
kharon.cmd examples --check      # 体检：哪些文件还缺（只读）
kharon.cmd examples --init       # 落盘（不覆盖已存在文件）
kharon.cmd run -p hello_f411 --steps doctor,build,report,flash,debug_verify,monitor
```

> **包里到底带什么（如实说）**：插件包里带的是**默认工作区骨架**（`zephyr-workspace-exp/**`，随 npm 包发布：`applications/` 每颗芯片一个最小工程 +
> `kharon-boards/` + `elab-app-common/` + `kharon-manifest/`，几十 KB 的源文件）+
> 内核代码；**不带** Zephyr 源码（~1.1 G）与 SDK / 工具链（~1.4 G）——那些由「一键准备」（`kharon bootstrap --full`）
> 现下，因为它们是可重建的、且各机器一份。骨架与工作区数据分开发，是为了让"换一台机器"只花一次下载，
> 而不是把 2.5 G 二进制塞进 npm 包。

---

## ✨ 它能做什么

| 能力 | 你用起来是什么感觉 |
|---|---|
| **工程总览** | 顶栏选工程；工程页一眼看清芯片/架构、是否已构建、哪些步骤当前可用、哪些被阻断以及原因 |
| **闭环运行** | 勾选要跑的步骤 → 运行；阶段轨显示每步状态与耗时，证据轨实时滚动真实输出，可单步重跑或一键取消整轮 |
| **命令预览** | 动手前先点 `预览命令`，零副作用地看清每一步的 `$ 命令`、cwd 与作用 |
| **真实串口** | 打开/关闭监视、暂停、清空、发一条；实时看到 `live COM10 @ 115200 · pyserial` 与固件输出 |
| **交互调试** | 调试页启动会话，看寄存器、调用栈、变量、内存、反汇编、断点；`调试校验` 可一键验证“能断到 main” |
| **不止代码** | 串口日志之外还有 Modbus 点表、设备树 / Kconfig / 内存分区 / 工作区只读树 |
| **与 agent 同源** | 13 个 `mcp__kharon__kharon_*` 工具与面板共享同一个 Kharon cockpit；agent 起的 run 面板自动认领，进程内面板触发也走同一份审计 |
| **人在回路** | 写操作经过平台原生审批或人在面板里点击；`L0` 只读工具直接可用，不会偷跑烧录 |
| **首启引导** | 设置页两步走：环境准备（四行状态 + 一键补齐）→ 示例工作区（5 颗芯片各一个最小工程，写入前弹确认） |

它是 **Kharon cockpit 的外部消费者**：不内建内核、不接管 west、不重写驾驶舱前端。右栏是插件自带的 **原生 React 面板**，不是内嵌独立网页、不是 iframe，颜色跟随 DSH 主题。

---

## 🧭 5 分钟上手教程

> 下面每一步都对应真实截图。没接板子也能先做第 1–3 步和只读页面；烧录、串口、调试需要真实硬件。

### 第 1 步：打开右栏的 `Kharon` 面板

1. 在 DSH 桌面窗口右上角点击 **打开右侧边栏**（图标像分栏的小矩形）。
2. 右栏回到「开始」页后，滚到底部点 **更多**。
3. 在弹出的菜单里点 **Kharon 驾驶舱**（芯片图标）。
4. 右栏出现名为 **Kharon** 的页签，顶栏有绿色状态点、工程下拉框与 `刷新`，下方是六个页签：`工程 / 运行 / 串口 / 调试 / Modbus / 设备树`。

| ① 找入口：`开始 → 更多 → Kharon 驾驶舱` | ② 工程页：构建状态与步骤可用性一眼看清 |
|---|---|
| ![打开 Kharon 驾驶舱入口](docs/assets/10-open-panel.png) | ![工程页：工程卡与步骤可用性](docs/assets/02-project.png) |

> 第一次打开如果内核刚刚被按需拉起，稍等片刻或点一次 `刷新`。绿色圆点 = 内核在线。

### 第 2 步：选工程，先看能做什么

1. 顶栏工程下拉框选择要做的工程（例如 `f411_breath`），点 `刷新`。
2. 在 `工程` 页看该工程卡片：芯片/架构、`已构建` 或 `未构建`、以及每个步骤的可用性徽标。
3. **灰色带原因的步骤先别硬点**：例如未构建时 `烧录 / 调试校验` 会提示“ELF 未生成”；串口未配置或 `monitor.close_on` 未声明时，`串口闭环` 也会给出具体原因。按提示先编译或补配置即可。

### 第 3 步：在 `运行` 页发起一次闭环

1. 切到 `运行` 页。步骤按钮的文字来自工程自己的 `step_labels`，所以不同工程显示略有差异。以 `f411_breath` 为例是：
   `工具链探活`、`深度体检`、`编译（west build）`、`用量报告（ram/rom）`、`烧录（openocd + DAP-Link）`、`断到 main`、`串口闭环（呼吸灯心跳）`。
2. **点步骤按钮切换勾选**：亮边框 = 已选中。想完整验收就勾满六步；想快速验证只勾 `工具链探活` 或 `编译`。
3. 可选：`clean` 勾选后做干净构建；`jobs` 留空为自动。不确定会跑什么时先点 **预览命令**（只读，不执行）。
4. 点右下角 **运行**。运行期间按钮变成 **取消 run**，顶部出现 `run r-xxxx · running`。
5. 看两条轨：
   - **阶段轨**：每步的等待 / 运行中 / 成功 / 失败与耗时；点某一步右侧的 `▶` 可以只重跑这一步。
   - **证据轨**：实时日志，按流分类着色；`全部日志` 下拉可过滤，`清空` 只清显示不清结果。
6. 跑完看总结：`run r-9ff44ad2 · ok · 21.87s`，证据轨出现 `闭环判定：ok（...）` 与 `run 结束 · ok`。

上面文首那张主图就是这一步的真实结束态：六步全绿，`monitor` 命中 `close_on` 的绿色正则行清晰可见。

> 判定颜色看 `ok / failed / inconclusive` 与证据轨的 `闭环判定`，不要只看单个步骤的 `ok` 布尔值（见 [常见问题](#-常见问题与排障)）。

### 第 4 步：在 `串口` 页看真实输出

1. 切到 `串口` 页。顶部是端口下拉（留空 = 跟随工程/宿主默认，`auto` 由内核选口）、波特率（默认 `115200`）和 `打开 / 关闭`。
2. 点 **打开**。状态徽标会从 `未打开` 变为 `live`，并显示**实际活动会话**：`COM10 @ 115200 · pyserial`。
3. 设备输出实时滚动：`暂停` / 继续、`清空` 只清显示；底部输入框可手动发一条（是否被固件消费取决于固件）。
4. 跑 `串口闭环` 步骤时，插件会让出监视会话给 run，run 结束后自动恢复监视，不需要先手动关。

![实机串口页：live COM10 @ 115200，真实心跳逐行滚动](docs/assets/03-serial.png)

上图来自实机 `f411_breath` 运行中：`t=102 s ...` 到 `t=121 s ...` 是真实固件心跳（包含之前一轮烧录/复位前后的输出），duty 随呼吸曲线变化、`late=0`、`frames` 持续增长。**状态条里的 `COM10 @ 115200` 才是当前活动会话。**

### 第 5 步：在 `调试` 页开一个交互会话

1. 切到 `调试` 页，点 **启动调试会话**。连上探针与目标后，会话会停在 `main`，页面展示寄存器、调用栈、变量、断点、内存/反汇编等视图。
2. `运行` 页的 `调试校验（断到 main）` 是一次性自检；需要单步、读外设、设断点时用本页的交互会话。
3. 关闭调试会话默认恢复目标运行；不要让板子停在 halt 态，否则串口心跳会停。

> **注意互斥**：串口监视和调试会话会争用探针/串口。若启动调试时提示 `串口监视正占用 COM10`，先在 `串口` 页点 `关闭`，或等当前 run 结束。

### 第 6 步：让 agent 当你的搭子

自然语言直接说就行，例如：

| 你说 | agent 会做什么 |
|---|---|
| “用 kharon 看下现在工程状态” | 调 `kharon_status / kharon_projects`，只读，不弹审批 |
| “给 `f411_breath` 预览烧录和串口闭环的命令” | `kharon_plan`，零副作用列出命令、cwd、阻断项 |
| “跑 `f411_breath`：doctor → build → report → flash → debug_verify → monitor” | `kharon_run` 起闭环，你在右栏实时看到同一个 run |
| “把最近一轮的串口证据和闭环判定读给我听” | `kharon_log / kharon_run_status` |
| “打开 `f411_breath` 的调试会话，读一下 PC、SP 和 USART1 寄存器” | `kharon_debug` |
| “看下 `f411_modbus` 的工程状态和构建步骤” | `kharon_projects` / `kharon_plan`；Modbus 点表在右栏 `Modbus` 页看 |

插件把 Kharon 的 **13 个意图级 MCP 工具**原样桥接给 DSH（名字带 `mcp__kharon__` 前缀）：

| 意图 | 工具 | 写级 / 说明 |
|---|---|---|
| 状态 / 工程 | `kharon_status`、`kharon_projects` | 只读 |
| 板级 / 矩阵 | `kharon_board`、`kharon_matrix` | 只读 |
| 命令预览 | `kharon_plan` | 只读；先 plan 再 run |
| 闭环执行 | `kharon_run`、`kharon_cancel` | 写；含 `flash/debug_verify/monitor` 时按 L2 审批 |
| 运行查询 | `kharon_run_status`、`kharon_log` | 只读 |
| 串口 | `kharon_serial` | 读 action 只读；写 / 监视控制按 L2 |
| 调试 | `kharon_debug` | 读 action 只读；`open/control/写寄存器等`按 L2 |
| 芯片接入 | `kharon_ensure` | 默认只读；`apply=true` 写盘属于 L3 |
| 工作区 | `kharon_workspace` | 读动作只读；登记 / 切换 / 导入 / 打包 / 新端口启动按 L2 |

**权限与审批（重要）**

- 插件按工具描述里的写级标记做闸：**L2 / L3 返回平台原生审批卡**，选「拒绝」即不执行，选「允许一次」才放行；`L0` 只读调用不弹卡。
- 如果 DSH 当前是 **完全权限 / `approval=never`**（`danger-full-access`），平台**不会弹审批卡**，agent 的 L2/L3 写调用会被自动拒绝。这不是插件坏掉——要么切回默认权限模式，要么由**人在右栏面板里点按钮**执行。
- 面板里的请求统一是 `actor=human`，agent 走工具的是 `actor=agent`；审计一行一条、不记参数与串口数据。

### 第 7 步：其它页面顺便逛一逛

| 调试页（未开会话的空态，点按钮即启动） | Modbus 点表（`f411_modbus` 19 项，读 / 写表单就位） |
|---|---|
| ![调试页](docs/assets/04-debug.png) | ![Modbus 点表](docs/assets/05-modbus.png) |
| **内存 / 分区占用**（无 footprint 数据时给出编译提示） | **设备树**：92 节点，带 dtsi 来源行 |
| ![内存分区](docs/assets/06-memory.png) | ![设备树](docs/assets/07-devicetree.png) |
| **Kconfig**：675 / 1119 已启用，可只看启用 | **工作区树**：等宽分支图，收起展开 + 缩放 |
| ![Kconfig](docs/assets/08-kconfig.png) | ![工作区](docs/assets/09-workspace.png) |
| **接入**：型号 → 候选板（42 个）→ 一键接入 | **面板入口**：开始 → 更多 → Kharon 驾驶舱 |
| ![芯片接入](docs/assets/11-chip-onboard.png) | ![打开入口](docs/assets/10-open-panel.png) |

- **Modbus 页**：点表来自工程配置，支持选串口、单次读写（写需二次确认）；实际总线返回值需要接上从机后才会出现数值。
- **设备树页**：四个子页 `内存 / 设备树 / Kconfig / 工作区`，数据来自真实构建产物与工作区。
- **设置页**：DSH 设置中的 **Kharon 开发环境** 一节提供环境总览、芯片依赖矩阵、主工作区树（唯一写入口）、环境深检、工具能力页 A–D（查看 agent 实际可见工具与写级，人工热插拔桥）；当前验收 profile 未开启 `ui-settings`，所以这里没有它的截图。

---

## 🧪 实机验收记录（2026-12-15）

| 项 | 结果 |
|---|---|
| 环境 | Windows 11 + DSH 桌面版；驾驶舱 `127.0.0.1:8334`（v4.0.0，python 3.12.4，pyserial 3.5） |
| 目标 | `f411_breath` · STM32F411CE（Black Pill V2.0）· CMSIS-DAP / DAP-Link |
| 串口 | DAP-Link CDC `COM10`，`USB VID:PID=0D28:0204`，115200 8N1；其余 COM3–COM8 为蓝牙虚拟口 |
| 触发方式 | **DSH 桌面右栏 `Kharon` 面板**：选 `f411_breath`，勾选六步，点击 `运行`；`actor=human` |
| 整轮结果 | **`run r-9ff44ad2 · ok · 21.87s`**，`run/end ok=true verdict=ok` |

| 步骤 | 耗时 | 真实证据 |
|---|---|---|
| 工具链探活 `doctor` | 1.68s | `West version: v1.5.0` |
| 编译 `build` | 4.39s | `ninja: no work to do.`（增量复用已有 ELF，构建配置 / 产物未改动） |
| 用量报告 `report` | 5.54s | 输出 25528 字节用量数据 |
| 烧录 `flash` | 2.69s | `device id = 0x10006431`、`flash size = 512 KiB`、Programming Finished、Verified OK、Resetting Target |
| 断到 main `debug_verify` | 3.39s | `Breakpoint 1, main () at f411_breath/src/main.c:70`、`ELAB_STOP pc=0x8000670` |
| 串口闭环 `monitor` | 4.17s | 命中 `regex:t=[ ]*[0-9]+ s duty=`，`verdict=ok` |

实机串口收到的真实输出：

```text
self-test: LED blink 3x done
breathing ON (press KEY/PA0 to toggle)
t=   2 s duty= 817 us frame avg=1006 min=1004 max=1023 us late=0 frames=1972
```

验收后继续观察：串口监视保持 `live`，累计收到 **12,270+ 字节 / 155+ 行**，`late=0`、`frames` 持续递增。同一天的上机验收还通过同一个驾驶舱调试 API（面板调试页与工具共用）验证了断点、寄存器/调用栈/内存读取、`continue / pause` 与关闭恢复；`f411_breath` 的外设寄存器显示 `USART1 CR1=0x200C（UE/TE/RE）、BRR=0x341`，`GPIOA PA9/PA10=AF7`。

**复跑方式**：在带上板的机器上打方案同款环境，照 [5 分钟上手教程](#-5-分钟上手教程) 第 3–4 步操作即可；也可对 agent 说“按 README 的 f411_breath 六步验收跑一轮并在右栏看结果”。

---

## 📦 安装与启用

### DSH 桌面版（推荐）

1. 先按[仓库 README](../../README.md) 准备 Kharon 工作区（`kharon-ide/` 与 `zephyr-workspace/` 平级，工具链和 Python 依赖已 bootstrap）。
2. 打开 DSH 桌面 → **插件** → **本地安装 / link** → 选择本目录：
   `packages\dsh-kharon-cockpit`（绝对路径，例如 `C:\Users\xiao1\Desktop\ELAB\kharon\kharon-ide\packages\dsh-kharon-cockpit`）。
3. 确认 `dsh-kharon-cockpit` 已启用，**重启 DSH**。
4. 按 [教程第 1 步](#第-1-步打开右栏的-kharon-面板) 打开右栏面板。

> 桌面 profile 由 Electron 独占，优先走应用内插件入口；装完必须重启 DSH 才加载插件。

### 命令行（开发 / 隔离 profile）

```powershell
dsh plugin --profile <profile> add link:<绝对路径>\kharon-ide\packages\dsh-kharon-cockpit
```

本机 PATH 里可能没有 `dsh`；桌面版自带 CLI，隔离验证可用 [`docs/验收/handoff/README.md`](../../docs/验收/handoff/README.md) 里的验证台。**不要**在 Electron 正在使用的桌面 profile 上强行 CLI 写入。

### 数据源与按需托管

- 面板和工具读写的是本机 **`http://127.0.0.1:8334`** 的 Kharon cockpit。
- 插件探活失败时会按需拉起内核（只用 `kharon-ide/.deps/venv` 的 Python 跑 `python -u -m kharon cockpit --port 8334`），空闲 1800 秒回收；MCP 桥自己恒带 `--no-autostart`，不会抢着再起一个内核。
- 如果按需启动失败，可手动起数据源做诊断，再点面板 `刷新`：

```powershell
cd kharon-ide
.\kharon.cmd cockpit --port 8334
```

- 需要首次准备工具链/依赖时：`kharon-ide\kharon.cmd bootstrap`、`.\kharon.cmd deps --check`、`.\kharon.cmd env --check`（见 `kharon-ide/AGENTS.md`）。

---

## 🔧 常见问题与排障

### Q1. 右栏找不到 `Kharon 驾驶舱` / 面板空白？

- 先确认右栏是打开的：右上角 **打开右侧边栏**；入口藏在「开始 → **更多**」里，不在首页卡片前五个。
- 只有 `dsh-kharon-cockpit` 在 DSH 插件里 **enabled** 且重启过才会出现；旧的 `dsh-elab-cockpit` 与本插件无关。
- 面板空白或报内核不可达：看 `http://127.0.0.1:8334/api/capabilities` 是否有 JSON；确认 8334 没被别的服务占用，或按上一节手动启动后点 `刷新`。

### Q2. `serial.port: auto` 选错口 / 报“auto 有歧义”？

本机可能同时存在蓝牙虚拟串口。最稳的是在工程 YAML 里**显式固定端口**，例如 F411 的 DAP-Link CDC：

```yaml
serial:
  port: COM10        # 以实际设备管理器 / pyserial 枚举为准；换 USB 口可能变号
  baud: 115200
```

本工作区的 `f411_breath / f411_hwpwm / f411_dac_adc / f411_modbus / f411_rtt` 已将 `serial.port` 从 `auto` 固定为 `COM10`。修改后重启驾驶舱内核（或触发配置重载）再点 `刷新`，顶栏/端口配置才会读到新值。

### Q3. 串口显示 `live` 但 `monitor` 一直是 0 字节 / `inconclusive`？

这是真机上最值得先排查的一类。按顺序：

1. **先确认固件真的在跑**：`运行` 页点 `调试校验` 能断到 main 只是第一步；用调试会话 `continue` 后再 `pause`，看调用栈是否回到主循环。本机首轮排查时 PC 在 `timer_driver_cycle_get`、调用栈回到 `f411_breath/src/main.c:130 k_busy_wait`，证明固件没卡死。
2. **确认串口外设真的开了**：通过调试内存读寄存器（F411 USART1 基址 `0x40011000`、GPIOA `0x40020000`）。正常应看到 `USART1 CR1=0x200C（UE/TE/RE）`、`BRR≈0x341`（115200）、`GPIOA PA9/PA10` 复用 AF7。如果这些没开，是固件/overlay 问题；如果都正常但仍 0 字节，继续往下看接线。
3. **查物理接线**：DAP-Link CDC 的 RX 接 MCU 的 TX、TX 接 MCU 的 RX、GND 共地。对默认 `f411_breath` 是 **PA9(TX) / PA10(RX)**。如果实际板子按别的方案把 USART1 重映射到了 **PB6/PB7**，默认固件输出不会到 DAP-Link，需要对应 overlay 或工程。
4. **复位目标再判断**：调试会话关闭后如果目标还停在 halt，串口自然没有输出；先重新烧录/复位并确认目标运行，或直接在 `运行` 页跑一轮 `flash → ... → monitor`。
5. **检查 `close_on` 判据**：`monitor` 不是“收到任何字节就过”，要匹配工程配置的正则（如 `t=[ ]*[0-9]+ s duty=`）。波特率不符会乱码，固件没打这条日志也会超时 `inconclusive`。

> 以上第 1–3 条来自 2026-12-15 的真实排障：首轮面板 `monitor` 30s 收到 0 字节，调试读出固件在主循环且 USART1/PA9/PA10 配置正确；用户纠正线序后，同一份配置立刻收到真实心跳，六步全绿。

### Q4. 启动调试会话报 `串口监视正在占用 COM10` / 有闭环正在跑？

串口监视、交互调试、run 的 `monitor/debug_verify` 不能同时占用同一探针/串口：

- 在 `串口` 页点 `关闭`，再回 `调试` 页启动会话；
- 或在 `运行` 页等当前 run 结束 / 点 `取消 run`；
- 调试用完点关闭，默认恢复目标运行，避免串口心跳停掉造成“板子挂了”的假象。

### Q5. 我让 agent 烧录/调试，为什么调用被拒绝且没弹审批卡？

检查当前 DSH 的权限/审批模式：默认 `workspace-write` 下，L2/L3 会弹原生审批卡；**完全权限 / `approval=never`** 下平台不弹卡，agent 的写调用会被自动拒绝。这是平台安全策略，不是插件绕过。可切回默认模式后让 agent 重试，或直接在右栏面板用 **人** 的身份点 `运行` / `启动调试会话`。

### Q6. `run` 显示 `ok`，但证据轨写 `inconclusive`，到底过没过？

以 **`verdict` / 证据轨的“闭环判定”** 为准。目前当 `monitor` 没收到任何字节或没命中 `close_on` 时，UI 最终会显示 `inconclusive`（不计通过）；但底层 `run/end` 的 `ok` 布尔值目前仍可能为 `true`，两个字段语义尚未完全对齐，后续版本会统一。看到 `inconclusive` 请按 Q3 排查，不要当成成功。

### Q7. 内存旭日为什么是空的 / Modbus 读出来是 `—`？

- 内存旭日需要构建产生 `size_report` 的 footprint JSON；还没生成时分区占用条仍会显示，旭日给出“先编译一次”的提示。
- Modbus 点表来自工程配置（如 `f411_modbus` 19 项），没接从机或还没连接时值为 `—`；实际读写在连上总线后生效。

### Q8. 设置页「示例工作区」检查报「骨架缺失」/ 写入后工程列表没变？

- **骨架缺失**：说明这次安装不完整（缺 `zephyr-workspace-exp/**`，它随本包发布）。重装插件（`dsh plugin add dsh-kharon-cockpit@^1.2.0`）后点 `重新检查`。
- **写入成功但列表没变**：内核的工程清单是**进程内缓存**。卡片默认会在写完请宿主停掉托管内核，下一次请求按需拉起；若你在确认时选了不重载（或内核是手动起的），点一次面板 `刷新`，仍不变就重启 DSH。
- **只想先看会写什么**：命令行 `kharon.cmd examples --init --dry-run` 只打印清单，磁盘不动。

### Q9. 示例能编过，但烧录/串口那几步是灰的？

示例只保证「编 + 串口 + 闭环判据」，不保证你的板子上有 DAP-Link、也不保证 `auto` 选口能命中。
按工程页给的**阻断原因**处理：`ELF 未生成` → 先编译；`串口未配置` → 在串口页选口（`auto` 有歧义时它会给候选）；
`探针不可用` → 换 CMSIS-DAP 探针或在 `product yaml` 里补 `debug.probe`。

---

## 📌 边界与已知限制

| 边界 | 说明 |
|---|---|
| 平台 | 验收基线 Windows 11 + PowerShell 7 + DSH 桌面版；不承诺 Linux / macOS |
| 不自带工具链 | 复用 `kharon-ide/.deps/venv`、west / cmake / ninja / OpenOCD / gdb；缺依赖请先 `kharon.cmd bootstrap` |
| 不是通配反向代理 | 宿主 `/kharon/api` 仅放行 **方法 + 路径双白名单**（含 6 条 `pkg/*` 写端点）；`bootstrap` / `examples` 是插件本地端点（宿主自己执行，不转发内核，也不进内核白名单）；非白名单 404，且只连 loopback |
| 不内嵌独立网页 | 右栏全部是插件自己的原生 React 组件；不打包 `kharon-ide/cockpit/web`，不带 iframe，不污染宿主 CSS |
| 主工作区树写入口只在设置页 | 右栏「设备树 → 工作区」是只读投影；拉模块等写动作只挂 `Kharon 开发环境` 设置页 |
| 不重复造工具契约 | 契约唯一事实源是 kharon MCP server 的 13 个工具；只有无 `mcp-manager` 时临时兜底 2 个只读原生工具，桥回来即下线 |
| 不给 agent 改工具面的入口 | `restrict / register / bridge-off` 等热插拔动作只在人工设置页，agent 调 `toolface` 返回 403 并留痕 |
| 实机覆盖范围 | 记录内真机验收完成到 **F411 / f411_breath**（烧录、断到 main、实时串口、调试 API）；其它芯片家族与 Modbus 真实总线读写未纳入本轮记录 |
| 示例工程覆盖 | 骨架只给 **5 颗上游支持芯片各 1 个最小工程**（F4 / F1 / G4 / nRF52 / S3），且只保证「编 + 串口心跳」；其中 F4 与 S3 两个示例在本机实编通过，其余按同一份代码与芯片包生成，换板请走「接入」页 |
| 设置页 | 当前桌面验收 profile 没开 `ui-settings`，设置页由源码、单测与隔离运行时验证覆盖，README 里没有它的实机截图 |
| 路线尾项 | M0–M4 功能代码与 F411 上机闭环已完成；M4 上架材料（商店图标/截图/capabilities/catalog）尚未提交 |

---

## 🏗 工作原理（给开发与评审）

一套工具、两侧同源；面板走宿主同源代理，agent 走 MCP 桥，最终都落到同一个 Kharon cockpit。

```text
DSH agent ── mcp__kharon__kharon_*（13 个）──► kharon MCP server ──► Kharon cockpit :8334
    ▲                                              ▲                     │
    │ tools/pre-execute 写级闸（L2/L3 → 审批卡）      │                     ├─ west / cmake / ninja
    │ tools/result 审计（一行一条，不记参数）          │                     ├─ OpenOCD / gdb（SWD）
    └──────────────────────────────────────────────┘                     └─ pyserial（串口 / Modbus）

右栏 Kharon tab（原生 React：六页 + 设置页）
    │ fetch('/kharon/api/*')（同源相对路径）
    ▼
DSH webServer prefix 路由 /kharon/api ── 方法+路径白名单 / actor 注入 / SSE 字节透传 ──► 同一个 :8334
```

- **桥**：`ctx.mcpManager.register('kharon', { transport:'stdio', command:<kharon-mcp.cmd>, args:['--no-autostart','--url',…] })`，其它 MCP 客户端直连同一个 server 时 `tools/list` 逐字一致。DSH 侧不写 `defineTool`；桥不在时才临时注册 2 个兜底只读工具。
- **写级闸**：策略来自工具描述末尾的 `【只读】/【写 L1】/【写 L2】/【写 L3】` 标记并可按 args 细化（如 `run` 含 `flash` 升为 L2、`ensure apply` 为 L3、`debug open` 为 L2）；解析不到标记保守按 L2。`tools/pre-execute` 返回 `ask` 交给平台审批，`tools.guard` 硬拒，`tools/result` 写一行审计。
- **根绑定**：会话打开在 `…/kharon` 或 `…/kharon/zephyr-workspace` 都归到同一个 **IDE 根**（`ELAB_ROOT` 唯一锚，`WORKSPACE_ROOTS` 默认由 IDE 根派生、可用环境变量覆盖）；多会话同根复用同一实例，不同根按稳定哈希分到 8340–8399 的其它端口。解析不出就报 `no-ide-root`，不猜。
- **内核托管**：插件是 cockpit 的唯一拥有者。探活失败才按需拉起，空闲 1800s 回收，卸载时按进程树清理；MCP server 用 `--no-autostart` 避免双开。
- **环境冗余保险**：设置页/宿主侧从工作区树派生环境健康度，fail 时在弹审批卡之前直接拒 L2/L3 的 `kharon_run`；判定不出时 fail-open，不误伤正常用户。
- **SSE 透传**：宿主 `/kharon/api` 对事件流字节级透传，保留 `id:` 与 `Last-Event-ID` 续传；运行页因此能实时归约七态并认领 agent 起的 run。

### 目录地图

| 路径 | 职责 |
|---|---|
| `src/index.mjs` | cordis 入口：根解析 → MCP 桥 → 写级闸 → `/kharon/api` 路由 / 设置页注册 |
| `src/bridge.mjs` · `src/policy.mjs` · `src/gate.mjs` | 桥、写级解析与审批闸、审计 |
| `src/routes.mjs` · `src/allowlist.mjs` · `src/route-guard.mjs` | 前缀路由 / 白名单 / 幂等注册守卫 |
| `src/kernel.mjs` · `src/roots.mjs` | 内核探活、按需拉起、空闲回收；会话根解析与多实例端口哈希 |
| `src/env.mjs` · `src/toolface.mjs` · `src/contracts.mjs` · `src/cockpit.mjs` | 环境判定、工具能力页、兜底契约、cockpit HTTP 客户端 |
| `src/bootstrap.mjs` | 「环境准备」：`bootstrap --full` 的只读计划 / 一键执行 / 200 行进度尾（本地端点，不转发内核） |
| `src/client/entry.ts` · `KharonPane.tsx` | 右栏入口卡 / 页签 / 原生六页 + 设置页 UI 装配 |
| `src/client/api.ts` · `event-stream.ts` · `run-store.ts` · `logs.ts` · `theme.ts` | `/kharon/api` 客户端、自管游标 SSE、事件归约、日志环形缓冲、主题令牌映射 |
| `src/client/components/*` · `KharonSettings.tsx` · `WorkspaceTreeView.tsx` | 六页组件与设置页四块（环境总览 / 芯片矩阵 / 主树唯一入口 / 工具能力页 A–D） |
| `lib/client.js` | `npm run build` 生成的浏览器产物（只编译本包 `src/client/**`） |
| `scripts/build-client.mjs` · `scripts/verify-client-contract.mjs` | 构建外壳与契约校验（原生形状、作用域 CSS、无 iframe 等） |
| `test/*.test.mjs` | 153 项离线单测：策略 / 闸 / 桥 / 路由 / 根 / 内核托管 / 工具面 / 环境准备 / 版本与切版 / 客户端契约 |
| `tools/platform-survey.mjs` | 只读测绘桌面 `app.asar` 的平台契约（slot、路由、模块加载器） |
| `cordis.patch.yml` · `docs/assets/*` | 插件配置补丁与 README 真实截图 |

### 开发与测试

```powershell
cd kharon-ide\packages\dsh-kharon-cockpit
npm run check         # node --check 全部源文件
npm test              # 153 项（1 项按宿主条件跳过；无需 DSH 宿主，假 ctx / 假 HTTP / 假 spawn）
npm run build         # 重新编译 lib/client.js 并校验客户端契约
npm run verify:contract
```

kharon MCP 侧契约测试（29 项）：

```powershell
cd kharon-ide
.\.deps\venv\Scripts\python.exe tests\test_kharon_mcp.py
```

示例骨架的内核侧入口（只读体检，不写盘）：

```powershell
cd kharon-ide
.\.deps\venv\Scripts\python.exe -m kharon examples --check
```

修改 UI 后请重新 `npm run build` 并刷新/重启 DSH 验证；提交前不要忘记本仓长期约定：**没有明确指令不 git commit**。

---

## 🗺 路线

| 阶段 | 内容 | 状态 |
|---|---|---|
| M0 | 脚手架 + 只读工具 + 单测 | ✅ |
| M1 / K1 | MCP 桥 + 写级闸 + 宿主前缀路由 + 按需托管；kharon MCP 扩充为 12 工具并带写级标记 | ✅ 隔离 DSH 运行时与桌面真会话验证 |
| M2 | 原生右栏 `Kharon` 页签：工程 / 运行 / 阶段轨 / 证据轨 / SSE / 根绑定 | ✅ 桌面实机验收 |
| M3 | 六页全量（串口 / 调试 / Modbus / 设备树·Kconfig·内存）+ 设置页环境总览 / 芯片矩阵 / 主树 / 深检 + 工具能力页 A–C | ✅ 代码 + 离线；主要页面真会话验收；设置页受 profile 限制未截图 |
| M4 | 工具能力页 D 区热插拔（restrict 软 / register 硬 + 审计 + 幂等） | ✅ 代码与单测；热插拔 UI 待人工点验；⏳ 上架材料 |
| 真机 | F411 六步闭环：构建 / 烧录 / 断到 main / 真实串口 / 调试 API | ✅ 2026-12-15，`run r-9ff44ad2 · ok · 21.87s` |
| 首启 | 环境准备（四行自检 + 一键补齐）→ 示例工作区（6 芯片骨架，写入前确认） | ✅ 代码 + 单测；F4 / S3 示例本机实编通过 |

更多设计背景与平台契约研究见 [`docs/design/DSH插件-Zephyr驾驶舱-可行性调研_2026-12-14.md`](../../docs/design/DSH插件-Zephyr驾驶舱-可行性调研_2026-12-14.md) 及 [`docs/验收/handoff/README.md`](../../docs/验收/handoff/README.md)。

---

**许可**：MIT
