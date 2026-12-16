# AGENTS.md — kharon-ide 上手说明书（给 agent）

本仓是 **Zephyr 工作区的 IDE / 开发闭环**（编译 → 烧录 → 串口 → 调试 → 验收报告），
CLI 与 Web 驾驶舱共用同一个内核、同一份运行事件。
**先读 §1–§3，改完按 §6 验证**；文字约束里凡能机器判定的，都已收进 §6 的门禁，不用靠记忆。

---

## 1. 两个根，不要混

| 根 | 是什么 | 入库 |
|---|---|---|
| `IDE_ROOT`（本仓 `kharon-ide/`） | 内核 `services/elab/**`、驾驶舱 `cockpit/**`、插件 `packages/dsh-kharon-cockpit/**`、芯片包 `packs/official/**`、工具链 provider `providers/official/**`、默认工作区骨架 `packages/dsh-kharon-cockpit/zephyr-workspace-exp/**` | 是 |
| `ZEPHYR_ROOT`（默认 `../zephyr-workspace/`） | 用户的 Zephyr 工作区：`applications/` `kharon-boards/` `elab-app-common/` `kharon-manifest/` `zephyr/` `modules/` `build/` | **否** |

- `kharon.cmd` 自己推导这两个根；本机绝对路径只写进 `host.local.yaml`（gitignored）。
- 应用住在工作区，**不为每个应用建仓**。
- 本仓不含 DSH 宿主；唯一例外是 `packages/dsh-kharon-cockpit`（宿主适配 + UI，
  对外只走 loopback HTTP ICD，不直接 import 内核内部模块）。

## 2. 三分钟上手（没有板子也能走到第 5 步）

```powershell
.\kharon.cmd bootstrap --check        # 只读：venv / workspace / 模块 / SDK 缺什么
.\kharon.cmd bootstrap --full         # 补齐（首次约 2.5 G，可反复跑，已就绪的跳过）
.\kharon.cmd examples --check         # 只读：骨架会写哪些文件
.\kharon.cmd examples --init          # 落盘到 ZEPHYR_ROOT（只写不存在的文件，不覆盖、不合并）
.\kharon.cmd list                     # 环境 + 芯片包 + 工作区里有哪些工程（含 chip）
.\kharon.cmd ws --app applications/stm32f4/hello_f411
.\kharon.cmd run -p hello_f411 --steps doctor,build,report --dry-run   # 零副作用看命令
.\kharon.cmd run -p hello_f411 --steps doctor,build,report
```

有板子时把最后一步换成 `--steps doctor,build,flash,debug_verify,monitor`。

**换整个工作区**（登记簿 + 指针，CLI 下一条命令就生效）：

```powershell
.\kharon.cmd workspace add D:\my-ws --name my-ws   # 登记（不改当前）
.\kharon.cmd workspace use my-ws                   # 写 .kharon/active-workspace
.\kharon.cmd workspace current                     # 当前根 + 它从哪来
.\kharon.cmd workspace list                        # 已登记的全部工作区

.\kharon.cmd workspace init D:\new-ws --use        # 落官方骨架（5 个示例）并切过去
.\kharon.cmd workspace pack --out my-ws.zip        # 打包（白名单：只收源文件与清单）
.\kharon.cmd workspace pull my-ws.zip --use        # 拉别人的工作区（只写不存在的文件）
```

面板等价入口：Web 顶栏「工作区」、DSH 设置页「工作区」卡（选路径 / 浏览 / 导入示例 / 切换 /
扫描附近 / 拉入 zip / **在新端口打开**）。「在新端口打开」走 `POST /api/workspaces/launch`：
自动挑 8340–8399 空闲端口起一台独立驾驶舱，同一工作区复用已有实例——这是"切换后马上能用"的正路，
不要试图让运行中的实例热换根。
优先级：`WORKSPACE_ROOTS` > `WORKSPACE_ROOT` > `ZEPHYR_ROOT` > 指针 > 目录回落。
已在跑的驾驶舱 / DSH 实例**不会**自动换根（根在进程启动时固化）：换实例或重启才生效，
或者用「工作区」面板的「在新端口打开」（`/api/workspaces/launch`）。
登记簿默认在 `<IDE_ROOT>/.kharon/`；IDE 根只读时整体落到 `KHARON_STATE_DIR` 或
`%LOCALAPPDATA%/kharon`（读哪侧就写哪侧，不混用）。`discover` 的默认搜索根可用
`WORKSPACE_SEARCH_ROOTS`（pathsep 分隔）覆盖。

- `bootstrap --pinned` 才按 manifest 钉 commit + `pinned_modules` 闭包；CI / 回归一律显式 `--pinned`。
- `west` 是 junction 时**不得**跑联网更新（会改到目标仓）。
- 判读以 `verdict` 为准：`monitor` 没命中 `close_on` 会落 `inconclusive`（不计通过），
  单个步骤的 `ok` 不是结论。

## 3. 目录地图（谁写谁读）

| 路径 | 放什么 | 谁写 |
|---|---|---|
| `services/elab/**` | 内核：闭环步骤、判据、pack / provider 解析、bootstrap、adapt | 本仓维护者 |
| `services/kharon/**` | `kharon` 自有子命令：`deps` `bootstrap` `examples` `where` `env` `adapt` `cockpit` `mcp` | 本仓维护者 |
| `cockpit/` | standalone 驾驶舱（HTTP ICD + SSE）；前端源码在 `cockpit/web/` | 本仓维护者 |
| `packages/dsh-kharon-cockpit/` | DSH 插件：右栏面板 + MCP 桥 + 本地点端；**骨架 `zephyr-workspace-exp/` 随它发布** | 本仓维护者 |
| `packs/official/zephyr/**` | 芯片事实：board target、烧录、串口、闭环判据 | 加芯片时改这里 |
| `providers/official/zephyr/**` | 工具链声明（SDK / gcc / cmake / ninja / openocd），provider 是数据 | 工具链变化时改这里 |
| `zephyr_modules/elab-app-common/**` | 应用公共层 module | 有第二个工程复用时才改 |
| `docs/` | 教程（`tutorials/`）、现行口径（`current/`）、约束（`design/设计约束.md`）、验收（`验收/`）、agent（`agent/`） | 改行为就改文档 |
| `scripts/` | 门禁脚本（见 §6） | —— |
| `tests/` | pytest；`tests/fixtures/` 有最小工作区夹具 | 加约束就加测试 |

## 4. 命令速查（真实存在的子命令）

`kharon` 自有：`deps [--check]` · `bootstrap [--check|--full|--pinned|--learning|--dry-run|--write-local|--env|--sdk|--tools|--offline]` ·
`examples [--check|--init [--dry-run]]` · `workspace [list|add|use|current|remove|init|pack|pull]` · `where` · `env [--out P]` · `adapt APP [--write]` ·
`platform versions|use <tag|sha> [--full|--chip <vendor/board>|--pinned] [--dry-run] [--accept-unverified]` ·
`cockpit [--port N]` · `mcp [--url URL]` · `chip ensure|scan|resolve|onboard`。

转发给 `elab`：`list` · `doctor [-p <p>] [--deep] [--workspace]` · `ws [-p <p>|--app <dir>] [--modules]` ·
`setup` · `build [-p <p>] [--all] [--clean] [--dry-run]` · `flash -p <p> [--dry-run] [--reflash-boot]` ·
`debug -p <p> [--run|--verify]` · `loop -p <p> [--no-flash|--no-debug|--no-monitor]` ·
`monitor [-p <p>] [--port COMx] [--seconds N]` · `serial -p <p> --data ...` · `ci [--onhw]` ·
`run -p <p> --steps ...` · `runs prune` · `pkg ...` · `provider ...` · `lock` · `skill`。

没有 `kharon plan`：只读预览是 `run --dry-run` / `flash --dry-run` / `loop --dry-run`；
MCP 侧另有 `plan` 与 `workspace`（discover / list / inspect / register / switch / import）。

## 5. 事实源（改任何一处都要从这里出发）

1. **流程清单**：`services/elab/flow.py` 的 `STEP_META` / `KERNEL_PLANS` —— 驾驶舱只引用不复制。
2. **平台版本**：`kharon-manifest/west.yml` —— `manifest.projects[zephyr].revision` 与 `zephyr.commit`
   必须是同一串 40 位哈希。
3. **工程与命令**：`kharon-manifest/products/kharon/<name>.yaml`（`chip` / `build` / `flash` / `serial` /
   `monitor.close_on`）—— 文档只解释它，不重抄命令。
4. **芯片**：`packs/official/zephyr/framework/chips/<board>.yaml`；**板级**：`kharon-boards/boards/<vendor>/<board>/`。
5. **判据**：`monitor.close_on` 认心跳行（如 `t=  1 s hello_f411 alive`），不认启动横幅。

## 6. 门禁（先跑，再改）

下表前五条与 CI 的五个门禁步骤一一对应（`.github/workflows/kharon-ci.yml`，windows-latest，
不需要 Zephyr SDK / 探针）；最后一条按改动面本地跑。门禁是**可执行的门槛**：
只要一条约束能机器判定，就别把它写成"请注意"。

| 命令 | 覆盖 | 失败怎么修 |
|---|---|---|
| `python scripts/constraints_check.py` | 产物入库、平台钉两处同值、骨架四件套、产品 yaml、内核设备名分支、文档断链（规则表见 [ARCHITECTURE §7](ARCHITECTURE.md)） | 按脚本打印的 `规则 + 路径` 逐条改；可 `--rule NAME` 只跑一条、`--json` 机读 |
| `python scripts/app_boundary_check.py --root tests/fixtures/app_boundary_ws` | APP 层边界（板级真相、硬件常量硬编码、产品 target 两真相） | 板级下沉 `kharon-boards/`，产品只留一份 chip |
| `python scripts/patch_guard_check.py --root $env:ZEPHYR_ROOT` | zephyr 树脏改动必须恰好等于 `patches/zephyr/*` | 补丁进 `patches/`，不要手改上游树 |
| `node scripts/check-generated-contracts.mjs` | `contracts/` 与生成物逐字节一致 | `node scripts/generate-contracts.mjs` |
| `$env:PYTHONPATH='services'; python -m pytest tests -q` | 内核行为（事件、SSE、判据、bootstrap、chip、provider…） | 先看失败用例名对应的约束编号（C17–C37） |
| `cd cockpit/web; npm run build` | 前端类型 + 打包 | 改了 `cockpit/web/**` 就跑 |

## 7. 任务配方

**加一个示例工程（骨架内）**
1. 复制 `applications/_template` → `applications/<family>/<name>/`（`family` ∈ `stm32f1 stm32f4 stm32g4 nrf52 esp32s3`）。
2. 改 `prj.conf` 与 `src/main.c`：只依赖 `printk` + `k_sleep`，每秒一行 `t=%3u s <name> alive`。
3. 加 `kharon-manifest/products/kharon/<name>.yaml`：`name` = 目录名，`root: ${ZEPHYR_ROOT}/applications/<family>/<name>`，
   `serial.baud: 115200`，`monitor.close_on` 指向心跳行。
4. `python scripts/constraints_check.py` + `.\kharon.cmd examples --check`。

**接一颗没适配的芯片**
```powershell
.\kharon.cmd chip resolve STM32F401RET6          # 只读：料号 → SoC → board 候选（带理由）
.\kharon.cmd chip onboard STM32F401RET6          # 建 applications/user/<name> + products/user/<name>.yaml + doctor,build
```
通过不了就改**数据包**（`packs/**` 的 chips yaml、`kharon-boards/**` 的板级），不要改内核。

**改闭环流程 / 步骤语义**：改 `services/elab/flow.py`（唯一事实源）→ 跑 `pytest tests/test_flow_manifest.py tests/test_delegated_steps.py -q`；
驾驶舱若受影响，同步 `contracts/` 并重跑生成守卫。

**改芯片包 / provider**：只改数据，schema 由 `tests/test_pack.py`、`tests/test_provider.py` 覆盖；
不要在 `services/` 里按芯片名开分支（门禁 `kernel.device_literal` 会拦）。

**改文档**：索引在 [docs/README.md](docs/README.md)；教程在 `docs/tutorials/`；约束在
[docs/design/设计约束.md](docs/design/设计约束.md)。现行文档的相对链接由门禁校验。

## 8. 硬边界（违反即回退）

1. 业务代码只写业务层：闭环 / 构建 / 烧录 / 串口 / 调试 → `services/elab/**`。
2. 流程清单唯一事实源是 `services/elab/flow.py`；UI 只引用。
3. 不改 DSH；`packages/dsh-kharon-cockpit` 只做宿主适配 + UI，走 HTTP ICD。
4. 芯片 / 框架知识只写数据包（`packs/**`），内核不 import 包内文件、不为厂商开分支。
5. 工具链命令只写 provider；执行器只接受解析后的结果。
6. 应用公共层只进 module（`elab-app-common`）；应用不得用 `../../common` 引 C 源。
7. 应用可独立：一个目录 = 一个 freestanding app，目录名与产品 yaml 的 `name` 一致，且必须同时登记工程。
8. 本机路径只进 `host.local.yaml`；仓库文件只写 `${ELAB_ROOT}/...` 相对写法。
9. 产物与机器状态（`build/` `zephyr/` `modules/` `.west/` `.kharon/`）不入库；证据留文本。
10. 平台只钉一份（`west.yml` 两处同值）；`revision: main` 不是交付基线。

## 9. 提交

- 没有明确指令不 `git commit`；默认把改动留在工作区。
- 提交信息中文、按改动面加前缀：`feat(scope):` `fix(scope):` `docs(scope):` `chore(ci):` `test(scope):`。
- 一个改动一个主题：代码 + 对应门禁/测试 + 文档一起提，别把不相关目录混进同一提交。
