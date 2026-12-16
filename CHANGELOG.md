# 更新日志（Changelog）

所有显著变更记录于此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

---

## [1.2.0] — 2026-12-16

**DSH 插件 `dsh-kharon-cockpit` 1.2.0。** Zephyr 版本可选、拉取可分模式，CLI / 插件设置页 / Web 驾驶舱三方同源。

### 新增 / 变更

- 新增 `kharon platform versions` / `kharon platform use <tag|sha>`：前者列「作者实测基线 +
  官方 tag（RC 折叠、LTS 标记，缓存 24h，离线标 stale）」，后者把所选版本一次写进
  `manifest.projects[zephyr].revision`、pinned 模块 revision、`platform.lock.json` 与
  `workspace.yaml#requires.west_revision`，再 `fetch --tags` + `checkout`；原子写、失败回滚，
  `--dry-run` 零写盘零网络，`--accept-unverified` 才允许装未实测版本。
- `zephyr.commit` 改为派生（`manifest.projects[zephyr].revision`，有 lock 时以 lock 为准）；
  `bootstrap` 认锁不认手写，`--tag <tag>` 可一步「切版本 + 补齐」；写操作用
  `.kharon/write.lock` 单飞，避免 bootstrap 与 platform use 互相踩。
- 默认骨架移除 ESP32-S31：`applications/esp32s31`、`hello_s31`、`esp32s31_function_coreboard`、
  `korvo1`、外挂 SoC/DTS/dt-bindings 与 `hal_espressif` fork 覆盖全部删除；S31 适配只留在
  自有工作区与芯片包/测试里。默认骨架变为 5 颗上游支持芯片（F103 / F411 / G431 / nRF52840 / S3）。
- `envpacks.json` 每条 pack 增加 `zephyr` 兼容范围（当前 `>=4.4 <4.6` → SDK 0.16.8）；
  doctor 输出 `platform.zephyr` 证据，未实测版本报 `platform.unverified` warning。
- 门禁放宽：`west.single_platform` 允许 `zephyr.commit` 缺失（只校验写了要合法）；
  `workspace.manifest` 不再要求 `requires.west_revision` 与清单同值（降级为建议值），
  同值检查移到 doctor 的 `platform.mismatch` warning。
- 新增拉取模式：**默认全量**（`channel=learning`，跟 Zephyr 教程一致）、按需
  （`--chip <vendor/board>`，按 `wszephyr.SOC_MODULES` 的确定性映射只拉芯片必需模块 +
  公共最小集）、`--pinned`（CI / 复现）。lock 记 `scope` / `chips` / `channel`，
  `bootstrap` 优先按 lock 的通道走。
- 设置页「环境准备」新增 Zephyr 版本下拉（作者实测基线 + 官方 tag、LTS 标记、RC 折叠）、
  拉取模式与芯片选择、影响预览、未实测勾选与切版 job；接口 `GET/POST /kharon/api/platform`
  （GET L0 / POST L2），默认全量、只增不删旧模块。
- 驾驶舱 Web 端同步：工作区弹窗新增「当前工作区 · Zephyr 版本」（版本 / 全量或按需芯片 /
  预览 / 切版），后端新增 `GET /api/platform/versions`、`GET /api/platform/preview`、
  `POST /api/platform/use`（必须 `confirm:true`），按**当前活动工作区**起 `kharon platform`
  子进程；与 DSH 插件共用同一套 CLI，不复制逻辑。
- 网络失败可诊断：下载 / `git ls-remote` / `git fetch` 失败会带一句代理提示
  （检测 `HTTPS_PROXY` 等环境变量与 `git http.proxy`；没检测到就给可直接复制的设置步骤），
  `bootstrap --env --dry-run` 先打印网络提示；面板与 Web 端同步展示。
- Web 端「一键拉取 Zephyr」：切版后按 lock 通道拉模块（job 化 + 实时日志尾，
  子进程 `PYTHONUNBUFFERED=1`），接口 `POST/GET /api/platform/prepare`；
  上手教程新增图文实测章节 `docs/tutorials/10-Zephyr模式上手.md#25`。
- 无代理储备通道：`KHARON_GITHUB_MIRROR`（GitHub 直链走镜像，官方源兜底）、
  `KHARON_ENVPACKS`（内网 / 离线清单，URL 可写 `file://`）、手动归档复用
  （把包存成 `<toolId>.<ext>` 即跳过下载，仍校验 sha256）、整目录拷贝
  `~/.kharon/env` 并用 `KHARON_ENV_ROOT` 指向、`bootstrap --offline` 只体检不联网。
- 插件版本 **1.1.3 → 1.2.0**；文档同步：根 README / DEV-GUIDE（新增「3c. 选 Zephyr 版本与拉取模式」）/
  `docs/README.md` 索引 / 插件 README（版本区与拉取模式表、单测 153 项）；安装命令统一为
  `dsh-kharon-cockpit@^1.2.0`，骨架示例计数统一为 5 颗芯片。

---

## [1.1.3] — 2026-12-16

### 变更

- `engines.dsh` 收紧为 **`>=0.2.3`**：0.2.2 及更早的宿主会忽略路由的 `auth` 字段，而本插件的
  面板路由声明的是 `auth: 'required'`——在旧宿主上等于"装上了但没鉴权"。现在这类宿主会在
  安装阶段被平台直接拒绝，不会静默降级。市场条目里那条"registers HTTP routes without DSH
  route admission"的披露也据此撤销。

---

## [1.1.2] — 2026-12-15

### 修复

- `npm test` 在 Node 20 下不展开 glob（CI plugin job 首跑抓出：`Could not find test\*.test.mjs`）。
  改为 `node --test`（无参递归发现），Node 20/24 行为一致。

---

## [1.1.1] — 2026-12-15

1.1.0 的收尾：把「切换」做成**马上能用**，并把插件纳入 CI。

### 新增

- 工作区面板（Web + DSH）新增 **扫描附近工作区**（`/api/workspaces/discover`，有界只读）
  与 **拉入 zip / 目录**（`/api/workspaces/pull`，只写不存在的文件）。
- **在新端口打开**：`POST /api/workspaces/launch` 自动挑 8340–8399 空闲端口起一台独立驾驶舱，
  同一工作区复用已有实例；MCP `kharon_workspace` 同步新增 `launch`。切换不再只有
  "重启后生效"一条路。
- 骨架新增 `kharon-manifest/workspace.yaml`（`name` / `entry.product` / `requires.west_revision`）；
  `workspace init` 默认按目录名登记；新门禁 `workspace.manifest` 校验 `entry.product` 真实存在、
  平台版本与 `west.yml` 同值。

### 变更

- CI 新增 `plugin` job：插件 `npm run check` / `npm test` / client 重建 + Web 构建，
  插件改动不再裸奔。
- 插件「缺平台包兜底」用例改为环境无关：平台包在场时 skip，真正的拒绝契约由 bridge 单测覆盖。

---

## [1.1.0] — 2026-12-15

工作区从「一个固定目录」变成**可切换、可分发**的对象：面板上选路径、导入示例，打包给别人，
agent 也能自己发现并切过去。

### 新增

- **工作区登记与切换**：`<IDE_ROOT>/.kharon/workspaces.json` 登记簿 + `.kharon/active-workspace`
  指针；CLI `kharon workspace add|use|current|list|remove`。DSH 设置页新增「工作区」卡
  （已登记列表 / 路径输入 / `浏览…` 系统目录框 / `登记并切换` / `导入示例…`），
  Web 驾驶舱顶栏与首屏各有入口。
- **工作区分发**：`kharon workspace pack|pull|init`。打包白名单只收
  `applications/ kharon-boards/ elab-app-common/ kharon-manifest/` 与 README/.gitignore，
  产物、本机配置、上游树一律不进包；包内自带 `kharon-manifest/workspace.yaml`
  （`name` / `description` / `entry.product` / `requires.west_revision`），源里没有就只往包里生成。
  `pull` 默认只写不存在的文件（不覆盖用户改动）、拒绝 zip slip，平台版本不一致只告警不静默升级。
  对应 HTTP 面 `/api/workspaces`、`/active`、`/init`、`/pull`、`/remove`、`/check`、`/discover`。
- **MCP 第 13 个意图工具 `kharon_workspace`**：`discover`（有界扫描 `.west/config`）/
  `list` / `inspect` 只读；`register` / `switch` 写登记簿与指针；`import` 落骨架或拉包（L3，
  `KHARON_MCP_REQUIRE_CONFIRM=1` 时需 `confirm=true`）。
- 插件启动内核时显式传入骨架路径（`KHARON_WORKSPACE_TEMPLATE`），插件装在
  `node_modules` 时「导入示例」仍能找到 `zephyr-workspace-exp/`。

### 变更

- 工作区根解析补一层「登记簿指针」：`WORKSPACE_ROOTS` > `WORKSPACE_ROOT` > `ZEPHYR_ROOT`
  > 指针 > 目录回落。环境变量是本次覆盖，指针是这台机器的默认。
- **切换只改指针，不等于当前实例换根**：内核在启动时固化根，接口与界面统一返回/标注
  `restartRequired`（CLI 下一条命令即生效，驾驶舱与面板需换实例或重启）。

---

## [1.0.1] — 2026-12-15

1.0.0 发布后 10 分钟内的随包文档修正（代码无变化，骨架里的源文件与 1.0.0 逐字节相同）。

### 修复

- `zephyr-workspace-exp/README.md` 验收段落里两条命令名写错：`kharon.cmd projects` → `kharon.cmd list`、
  `kharon.cmd plan -p X` → `kharon.cmd run -p X --steps … --dry-run`（CLI 从来没有 `projects` / `plan` 子命令）。
- 骨架里删掉 `elab-app-common/.gitignore` 与 `kharon-boards/.gitignore`（`build/ *.o *.obj` 三条）：
  npm 打包会剥掉任何 `.gitignore`，两份清单必须与包内一致；这几条在 `gitignore` 根规则里已覆盖。

---

## [1.0.0] — 2026-12-15

**DSH 插件 `dsh-kharon-cockpit` 首个正式版。** 一个插件，让 agent 接管任意芯片的嵌入式开发：
装完点两下（环境准备 → 写入示例），右栏里就有 6 颗芯片的工程能编、能烧、串口有心跳。

### 新增

- **插件随包带默认工作区骨架**：`packages/dsh-kharon-cockpit/zephyr-workspace-exp/**`
  （6 颗芯片各一个最小工程 + `kharon-boards/` 板级 + `elab-app-common/` 公共层 + `kharon-manifest/` 清单），
  npm / 市场 / `dsh plugin add` 三条安装路都能拉齐；内核按 `KHARON_WORKSPACE_TEMPLATE`
  找骨架（实测 `--init` 落 168 个文件、6 个示例）。
- **首次安装引导**：设置页两步 —— ① 环境准备（内核 / Python / 工作区 / 环境包四行自检 + 一键补齐）
  → ② 示例工作区（只读体检 + 写入，L2 弹确认，写完重载内核）。
- **芯片接入**：`kharon chip onboard <型号>` / `POST /api/chip/ensure`，从 Zephyr 板定义解析候选板、
  已适配直接复用、未适配现场生成适配包并跑一次构建验证。
- **工作区树**：厂商 → 系列 → 型号 → 项目 / 依赖 / 工具链 / 适配包，等宽分支图，5 分钟缓存 + 手动刷新。

### 修复

- 服务层不再反向 `import cockpit.*`：`workspace_tree` 改为由驾驶舱注入 `cards_fn=project_cards`
  （架构守卫 `test_business_layer_does_not_import_tool_layer` 重新变绿）。
- `cockpit/api` 只 import `elab` 公开 facade：`routes/project.py` 的 `elab.core.config` → `elab.config`。
- provider / 工程自带工具接管 `build` 时，不再被本地 `CMakeLists.txt` 判据误判为不可用。
- 骨架里存 `gitignore`（无点）并在落盘时还原 `.gitignore`：npm 打包会剥掉点文件，否则新工作区缺 ignore 规则。

### 验证

- 内核 pytest：**925 passed / 3 skipped**（`TEMP` 可写时；沙箱只读临时目录下唯一失败项是该用例自建临时文件）。
- 插件：`npm run check` ✅、单测 **141/141** ✅、`npm run build` + `verify:contract` ✅。
- 实编：`kharon build -p hello_f411` → `exit=0`，FLASH `23,748 B (4.53%)`、RAM `5,568 B (4.25%)`。
- 打包：`npm pack --dry-run` → 225 文件 / 4.1 MB，含骨架 166 文件，不含 `test/` `scripts/` `tools/`。

---

## [Unreleased]

### 2026-12-07 · 工作区树模块预览与手动拉取

- 「共享工作区 → 全部 west 依赖」增加 `全部 71` / `已拉取 30` 两种模块预览；
  未拉取叶子在全部模式下显示「拉取」按钮，失败后按钮变「重试」并给出原因。
- 新增 `POST /api/workspace/modules/pull`：校验模块在 `west list` 清单里、工作区
  不是 junction/symlink 后，串行执行 `python -m west update <name>`（540 s 超时）；
  成功刷新工作区树，网络/命令失败返回 `ok=false`、`rc`、`error` 和尾部输出。
- 模块预览计数只统计共享清单，避免把芯片环境里重复引用的 HAL 算成 83/42；
  芯片环境的 HAL 提示不受预览模式影响。
- 验证：`py_compile`、`tsc --noEmit`、`npm run build` 通过；`hal_stm32` 返回
  `already=true`，非法模块名返回 HTTP 400；截图见
  `docs/验收/assets/2026-12-06-workspace-tree-vendor-hierarchy/08-module-preview-all.png`
  与 `09-module-pull-failed.png`（后者为模拟失败）。

### 2026-12-06 · 工作区树与设备树双视图

- 新增 `/api/workspace/tree` 只读聚合：以 `zephyr-workspace` 为根，聚合 Zephyr 内核 /
  板级真相 / 23 个产品与 target / 71 个 west 依赖 / 工具链版本 / 芯片适配包 /
  工作区配置；产品与 target 节点携带原驾驶舱入口，不复制执行链。
- 驾驶舱首屏改为全屏工作区树；点产品卡片进入原 `AppFrame` 驾驶舱，顶栏「工作区树」
  原路返回。树节点支持展开/折叠、搜索、展开全部与折叠到一级。
- 工具链环境按工具自身 `--version` 显示版本号（Zephyr SDK 1.0.1 / west 1.5.0 /
  CMake 3.30.2 / Ninja 1.12.1 / Python 3.12.4 / OpenOCD / GCC / GDB）。
- 芯片适配包作为独立分支：`zephyr/framework`（active）与 `zephyr/local`（overlay）；
  展开后显示每个包的芯片数，芯片包就是树上的适配分支。
- 项目「构建面板 → 设备树」增加「可视化树 / 当前设备树栏」双视图；可视化树按
  `zephyr.dts` 的父子关系递归渲染节点卡片与连接线，保留搜索、属性展开与来源文件。
- 工作区树与设备树改为纵向树：根在顶部向下生长，单一主干 + L 形肘线；首屏默认
  全部折叠，每个分支独立展开互不影响；产品/target 长路径收进悬停事实，避免 23 个
  产品撑满分支。设备树从并排卡片改为父卡片 + 下方缩进子层，深树只纵向滚动。
- 实机截图归档：`docs/验收/assets/2026-12-06-workspace-tree-vertical/`；
  初版横向树截图保留在 `docs/验收/assets/2026-12-06-workspace-tree/` 作对照。

### 2026-12-06 · 工作区树改为芯片厂商层级

- 工作区树从六个平级分类改为严格层级：`芯片厂商 → 系列 → 芯片型号 →
  项目 / 环境依赖 / 工具链 / 适配包`；共享事实源收进独立的「共享工作区」根分支。
- 厂商/系列/型号由已安装芯片描述聚合：Espressif（ESP32-S3、ESP32-S31）、
  ST（STM32F1/F4/G4）、Nordic（nRF52）；缺芯片描述的 `demo_a / demo_b`
  归入「未归属芯片」，不硬猜厂商。
- 项目按 target 芯片分到对应型号下；同一产品多 target 时各芯片分支只显示本芯片
  target，产品行仍携带原驾驶舱入口。
- 每颗芯片按内核显示工具链（ARM / Xtensa / RISC-V，ESP 用 openocd-esp32）和
  推断 HAL（ESP `hal_espressif`；ST `hal_stm32 + cmsis_6`；nRF `hal_nordic + cmsis_6`）。
- 修正「未拉取」误报：`hal_xtensa` 与旧 `cmsis` 不再列为芯片必需依赖；ESP32
  Xtensa 由树内支持 + `hal_espressif` 覆盖，Zephyr 4.5 走 `cmsis_6`。共享工作区
  保留 `30 / 71 已拉取`，未拉取的是未使用芯片/可选组件，不等于项目依赖缺失。
- 修正 Xtensa/RISC-V SDK 二进制路径下划线，修复 `version` 空输出重试与空 target
  产品丢失「进入」的问题；前端新增 vendor/family/part/env/toolchain/projects
  节点类型、字母徽标与配色，根统计改为厂商/型号/芯片/项目/依赖/工具。
- 驾驶舱左侧工程轨同步改为厂商切换：按 `chip_info.part` 前缀分 Espressif / ST /
  Nordic，顶部厂商 Tab 一次只显示当前厂商的芯片组与工程，选中工程不因切 Tab 改变；
  跨厂商选中时给出提示，芯片组标题不再被板级路径压扁。
- 截图归档：`docs/验收/assets/2026-12-06-workspace-tree-vendor-hierarchy/`；
  验收文档同步更新第 7 节，并新增第 8 节记录工程轨厂商切换。

### 2026-12-05 · IDE 打磨与 MCP 接入

- 收掉 D1–D3：4 个 `VERSION` 去 UTF-8 BOM；ESP32-S31 改为 RISC-V 调试链
  （`gdb_zephyr_riscv` / `addr2line_zephyr_riscv`，OpenOCD 仍走 `openocd-esp32`）；
  新增 Blackpill F411CE 的 CMSIS-DAP `support/openocd.cfg`。
- 收掉 D11：新增 `nucleo_g431rb`（CMSIS-DAP + OpenOCD）与 `promicro_nrf52840`
  （UF2）两个 board-as-chip 描述，并登记 `f411_rtt`、`ct117e_board_test`、
  `ct117e_can_node`、`kharon_probe`、`sysmon_bridge`；工程数 15 → 20，target 17 → 22。
- 修 `kharon list` 对 `cpu/fpu=None` 的格式化崩溃；`doctor` 全局按 target 展开并跳过
  `fixtures/`；`build --all` 自动展开多 target、坏工程跳过汇总；`adapt` 不再生成
  `${ELAB_ROOT}/C:/...`；`--clean` 的预览/实跑统一走全量 configure。
- GUI 可用性改为“文件存在 + ELF + 串口唯一解析 + VERSION BOM”判定，修 F411/S3/S31
  的假阳性；新建工程多 target 默认值按“当前芯片 + 板级”交集选择；窄屏顶栏补工程
  管理入口。
- `run --dry-run` 新增 `executable` / `blockers`，`--strict` 下有阻断返回 2；
  `monitor --caps` 不再强制 `-p`；`build --json --dry-run` 返回每一步 plan。
- 新增 stdio MCP 薄适配层：`kharon mcp` / `kharon-mcp.cmd`，6 个意图级工具
  `kharon_status/projects/plan/run/run_status/cancel`，默认复用/拉起 8334 cockpit，
  不复制执行链；文档见 `docs/agent/MCP.md`。
- 更新 `zephyr/framework` 的已安装哈希记录：S31 芯片 YAML 改为 RISC-V 后内容哈希变化，
  `kharon pkg verify zephyr/framework --json` 重新返回 `ok=true`、exit 0。
- `provider list` 增加 `[installed]` / `[source]` 说明，消除与 `setup` 的 installed 术语歧义。

### 2026-12-05 · chip ensure（board 事实 → 芯片/环境一条命令）

- 新增 `services/elab/platform/ensure.py`：从 `board.yml` / `<board>.yaml` /
  `board.cmake` 读取 target、SoC、arch、runner，生成 overlay 芯片描述、OpenOCD
  cfg 与产品 yaml；`plan` 只读，`apply` 才写。
- 新增 `kharon chip ensure <board> [--app ...] [--apply] [--install-tools]` 与
  `kharon chip scan`；`--all-boards` 分「已有描述 / 可自动生成 / 需人工」三类，
  批量写盘必须再加 `--force`。
- 自动生成的芯片落在 `packs/installed/zephyr/local`（manifest `overlay: true`）；
  `Config.chips` 始终叠加 overlay 包，不污染 `zephyr/framework` 内容哈希，也
  不改变 `active.json` 的一次只启用一套语义。
- `--install-tools` 只对 board 真正需要的模块执行 `west update <module>`，并可
  执行 `west sdk install -t <toolchain>`；缺 OpenOCD / west 仍按事实报 blocker。
- MCP 新增 `kharon_ensure`（第 7 个工具），走 `POST /api/chip/ensure`，与 CLI
  共用同一内核；新增 6 个 ensure 单元测试 + 2 个 MCP 契约测试。
- `board.yml` 读取增加容错：Zephyr 中 `socs:` 下两空格列表的写法不再被静默跳过，
  `chip scan` 的 board 级口径从 557 修正为 1078。
- 修 `kharon adapt --board/--chip`：`kharon_probe` 相对路径按 Zephyr 工作区解析，
  产品包名从芯片 `_pack` 派生，不再硬编码 `zephyr/framework`。
- 实测：`nucleo_f411re` 自动生成 chip + OpenOCD cfg + 产品；`kharon build
  -p nucleo_f411re --dry-run --json` 返回 `executable=true`，`doctor` 全绿。
  `chip scan` 当前为已有 6 / 可生成 700 / 需人工 372 / 合计 1078。

### 2026-12-05 · 引导与文档校准

- `_yaml.load` 容忍 UTF-8 BOM：修复 `west.yml` 带 BOM 时 `kharon bootstrap --check`
  把首行注释当正文、直接报“解析提前结束”的问题。
- `bootstrap --pinned` 的模块数口径改为“当前工作区 7 个（含 `hal_nordic`）；
  仓内 `manifests/zephyr.west.yml` 仍是 2026-11-19 的 6 模块快照”，避免把快照当现行清单。
- 重写仓库 README：增加驾驶舱截图、能力地图、10 分钟跑通、CLI 速查与四层事实源；
  教程 12 标注当前 `t2` 拓扑与 `30 / 71` 模块的复核结果。

### 2026-11-19 · 产品线拆分（kharon-ide）

- 从 `dsh-elab-flow` 拆出 Zephyr 专属仓：移除 DSH 插件、`elab.cmd`、classic 芯片包、
  `examples/`、站点与宣传素材；旧仓冻结，已有 tag/release 不动。
- 应用公共层迁入 `zephyr_modules/elab-app-common`（`breath_sync` / `ota_engine` / `store`），
  5 个应用 CMake 去掉 `../../common` 相对引用。
- `projects/kharon` 补齐 6 个工程登记，共 15 个；`kharon ws` 可识别仓库应用与 west 树内样例。
- `kharon bootstrap` 成为正式子命令；`--write-local` 改写入 `host.local.yaml` 的 `kharon:` 分节；
  全新 clone 时自动安装随仓的 `zephyr/framework` 适配包。
- `kharon bootstrap` 新增双通道：全新 clone 默认 `learning`（跟随上游 + 全量 `west update`，
  对齐 Zephyr 教程）；`--pinned` 按 manifest 钉 commit、只拉 `zephyr.pinned_modules`
  的 6 个模块。通道状态写入 `.kharon/bootstrap.json`（gitignored）；`west` 是 junction
  时拒绝联网更新，避免误改旧仓工作区。
- `hal_espressif` revision 从 `pull/657/head` 钉到不可变 commit。
- 教程 00 重写为 Kharon 快速开始；新增迁移说明与文档索引。
- 删除 `contracts/tools.schema.json` 与生成物里的 `TOOL_NAMES` / `TOOL_ACTIONS`：本仓不再有
  `elab_*` agent 工具面，只保留 events/SSE 契约。
- 新增 `PROVENANCE.md`、`.github/workflows/kharon-ci.yml`、`requirements-dev.txt`；
  `.gitignore` 去掉 DSH/站点/`examples` 规则。
- CLI 用户可见品牌统一为 `kharon`（`usage: kharon` / `[kharon]` 日志前缀），内部包名
  `services/elab` 与 `ELAB_*` 环境变量保持不变。
- `kharon bootstrap` 的 module 检查识别 `optional: true`（上游 `testing` 组不参与必需判定）。
- 教程 10 改为“Kharon 单链”口径，架构 SVG 重画；学习线命令根路径同步到 `kharon-ide`。
- 全量 `pytest tests -q`：809 passed / 3 skipped；契约漂移检查通过。

借鉴 [XRDAP-Host](https://github.com/Jiu-xiao/XRDAP-Host)（Apache-2.0）的调研结论落地。
调研与验收过程见旧仓 `dsh-elab-flow` 的 `docs/archive/reports/调研_XRDAP-Host可借鉴点_2026-11-16.md`、
`docs/archive/reports/验收_XRDAP借鉴优化_2026-11-16.md`（本仓不随附历史归档）。

### 新增

- **采样健康度归因**（`serialmon.frame_stats().verdict`）：按 `link_error → consumer_slow →
  link_saturated → ok/idle` 给结论与处方，只用**窗口内**量（累计值会被早期故障永久污染）。
  独立驾驶舱在健康度条下显示诊断行；插件端环形缓冲告警补「消费端不是链路错」的归因。
- **像素桶 min/max 抽稀**（`cockpit-ui-core/src/wave.ts` 的 `decimateIndices`）：每桶保 `lo`/`hi`/
  首个无效值，尖峰不被平均掉；两套 UI 的绘制循环都改为按桶取点（只作用于显示层）。
- **Δ 频率换算**（`fmtRate`）：`12.50ms（80.0 Hz）`。
- **周期写法**（`parse_interval_ms`）：`1000`/`250ms`/`1s`/`1.5s`/`500us`；**纯数字仍是毫秒**。
- **按变量名写**（`debugsession.write_var` + `POST /api/debug/write` 的 `target=var`）：
  走 gdb `-data-evaluate-expression "(name=value)"`，返回 `before/after/type`，与内存/寄存器写
  共用同一道 `require_write` + 审计闸门。
- **globals / statics 浏览**（`variables(scope=globals|statics)`）：`-symbol-info-variables` +
  递归继承父层 `filename`；`statics` 只留当前源文件。两套 UI 的变量页签加了作用域切换。
- **一次性表达式求值**：两套调试面板在「监视」页签加了求值入口（回车即算，**不写入监视列表**，
  不落盘、不占每次暂停刷新）。
- **`assign_phases` + `repeat.phase_ms`**：首拍延后 phase，用来对齐外部设备的周期；
  相位落在 `[0, interval)`。
- **假 gdb 测试替身**（`tests/fake_gdb.py`）：MI 协议级替身 + `fail()/heal()` 故障注入，
  补出 12 条会话级用例（含「gdb 连不上」「断点失败降级 reset」「`-symbol-info-variables` 不支持」）。

### 修复

- **`frame_stats()` 在无会话时返回残缺骨架**（缺 `verdict` 等键）：前端 `r.error_rate ?? 0`
  会把缺字段读成 0，于是「根本没在监视」显示成「错 0.0%」的假健康。现在两种状态键集一致，
  前端按 `active` 显示「无服务端视角」。
- **`statics` 恒为空**：gdb 的 `-symbol-info-variables` 把文件名放在**父层 `filename`**，
  旧实现只读符号自身的 `file` → 全为空串 → 按当前文件过滤把整表滤空。假 gdb 的 fixture
  也一并改成真形状（否则这个 bug 会继续藏）。
- **`write_var` / `evaluate` 的 `type` 恒为空串**：`-data-evaluate-expression` 不返回类型，
  改用 `-var-create` + `-var-delete` 单独问（不用 `whatis` 的文本解析，版本无关）。
- **`_sleep_step` 减片计时会累积超出**：改为按截止时刻重算剩余量（低精度定时器环境下
  每片超出量原本会被累加），暂停改为顺延截止时刻；新增假时钟单测钉住「不累积」。

### Zephyr 工作区「三形态 + 双拓扑」适配（2026-11-18）

**不绑死一种布局，而是"发现 + 解释 + 按形态出命令"**——执行计划 P0–P4 / P6 当日落地（P5 分发重建未开工）。

- **新发现层 `services/elab/wszephyr.py`**：`WorkspaceFacts` + `discover()`，纯文件系统探测
  （`.west/config` / `board.yml` / 工程根），零 west 调用——"什么都不装"也能回答布局。
  输出拓扑（t1 清单在内核仓 / t2 独立清单仓 / t3）+ 应用形态（repo / workspace / standalone）。
- **argv 三形态归一**：provider.yaml 的 build 改 `${ws:app_arg}`（一条模板覆盖三形态，无厂商分支）；
  `run._tool_subs` 增 `ws:*` 冒号命名空间五项。
- **降级链**：`when_no_workspace: native-cmake`——无 west 工作区但有 ZEPHYR_BASE 时自动改走
  cmake 直编（`StepDecl.post_cmd` 承载第二条 `cmake --build`，配置失败不构建）；
  `requires.host` 支持 `any_of` 组（工作区 ∨ 内核二选一，不再提前判死独立应用）。
- **新 CLI/端点/工具**：`elab ws [-p 工程] [--json]`；`GET /api/workspace`；
  agent 工具 `elab_ws`（意图树新增 workspace 组）；west 面板头部加拓扑/形态 chip。
- **板子 module 化（P6 提前）**：`boards/` → `zephyr_modules/elab-boards/`（标准 Zephyr module +
  `EXTRA_ZEPHYR_MODULES`），`west boards` 含全部自研板且 `west update` 冲不掉；
  **全清重编 f411_breath 通过**（FLASH 25,640 B）。`kharon deps` 改为只读校验（不再复制覆盖树）。
- **模块缺口解释**：`elab doctor --workspace` 按 SoC family 给"缺哪个模块 + `west update` 命令"；
  family 判定修自研板三段名（板名段 ≠ vendor），加 `SOC_ALIASES`（esp32→espressif 等）。
- **顺带修**：`_host_value` 数字标量 fail-fast（`jobs: 8` 之前必须写 "8"）；
  `_cmake_fallback` 静默吞 `plan_for` 异常的场景补了文档（降级也需要 host 声明 ninja）。
- 教程新增 [12 · 三种 Zephyr 应用形态怎么接]；技术方案 §2.4 补板子 module 化落地记录。
- 回归：`pytest` **754 passed / 3 skipped**（+17）；DSH 插件 171 全过；站点 13 篇。

### 驾驶舱：classic ⇄ Zephyr 一键切换（2026-11-18）

两个产品入口从"启动时选一次"变成"随时可切"，而且**不重启、不换进程**。

- **`POST /api/mode {mode}`**（`cockpit/server.py: switch_mode`）：一份
  `cockpit/profiles/*.yaml` 就是一个模式，切它同时改两处进程级事实 ——
  `ELAB_HOST`（工具链 / 探针 / Zephyr 工作区 / 串口默认）与 `ELAB_PROFILE`（左栏可见范围 +
  右列工作区顺序）。两者都走环境变量，所以 `elab run` / openocd / gdb / west 这些**派生进程
  天然继承**，不必给每条链路各传一遍。
- **`capabilities.meta.profile.modes[]`**：模式表由内核扫目录得出（`id` / `label` / `desc` /
  `order` / `host` / `archetype`），前端只渲染，**代码里不认厂商名**；加第三个产品 = 加一份 yaml。
- **顶栏开关**：品牌名右侧 `classic | zephyr` 两格，只有一份清单时不渲染。切换期间锁点击，
  切完重拉 `capabilities` + `projects`（工程集合 19 ⇄ 8 会整个换）。
- **三条把关**（都是 400 指名道姓）：闭环在跑 / 调试会话开着 / 串口监视开着时拒绝切换；
  host 文件缺失时**回滚环境**（不许出现"host 换了、profile 没换"的半切状态）；
  运行期切换**不持久化** —— 重启后仍由 `host: profile` 决定，免得 `cockpit.cmd` 与
  `kharon.cmd` 的默认被上一次点击改掉。
- **修 `_active_profile_name` 的来源合并**：原先把 `ELAB_PROFILE` 与 `host: profile`
  合成一个 `wanted` 再校验，导致"ELAB_PROFILE 指向已删除的清单"会直接跳到 `web`，
  把 host 里的显式声明白扔掉。改成逐个来源试（`tests/test_cockpit_mode.py` 覆盖）。
- **`layoutStore` 持久化白名单补全**：`dash / matrix / west / modbus` 之前不在白名单里，
  停在「矩阵」刷新就被弹回「构建」；越界兜底改到 App 里按 profile + archetype 算。
- **顺带修**：`/api/pkg/*` 与 `/api/adapt` 重载 Config 时漏了 `dbg.cfg`
  （面板用新 host、调试会话用旧 host），现与 `/api/mode` 统一为"三份引用一起换"。
- 文档：ICD 新增 §3.8；教程 10 新增 §1.3（含两张实机截图：切换前后左栏 19 ⇄ 8 工程）。

### Kharon（Zephyr 模式）· 例程与教程替代 批次 A/B（2026-11-18）

路线图见 `docs/design/例程与教程_Zephyr替代路线_2026-11-18.md`（6 个 classic 例程 × 9 篇教程的逐条映射、
批次顺序、blocked 项）。本轮完成 A、B 两批。

- **教程 `10-Zephyr模式上手.md`**：以 f411_breath 实机为样本，讲「一份内核两个入口」的架构、
  六步各自的产物、构建面板（旭日图 / Kconfig / 设备树 / 调试器）、`CONFIG_DEBUG` 假崩坑。
  配 4 张实机截图 + 3 张手写 SVG（`docs/tutorials/assets/kharon/`）。
- **教程 `11-Zephyr_Modbus从站.md`**：同一块板、同一条串口、**同一个面板**，只换从站固件。
  讲 dts 挂 `modbus0`、`CONFIG_LOG=n` 的必要性、19 点寄存器对照表、三条因果链验收
  （读身份 / FC16 写读回 / 写 LED 后 `di_led` 由 1 变 0）、异常码 01 与 02 的分界。
- **新例程 `apps/stm32f4/f411_modbus`**：用 `subsys/modbus` 实现 RTU 从站，协议代码 0 行
  （classic 是 `modbus_slave.c` 514 行 + `uart_dma.c` 380 行）。`projects/kharon/f411_modbus.yaml`
  + 同目录点表 `f411_modbus.modbus.json`（19 点 / 4 组）。
- **启动静默期**（1.4 s，分三段打印）：单口方案下，烧录结束到串口可用要 0.6–1.2 s，
  四行横幅一次打完会让 `monitor` 永远 inconclusive。摊开后 monitor 从「15.19 s 无字节」
  变成「2.28 s 命中」。
- **Kharon 驾驶舱加 `modbus` 工作区**：Modbus 是**协议面板**（主站侧全在内核），不是厂商能力；
  Zephyr 从站复用同一面板与同一份点表格式。
- **`f103_breath` / `f411_hwpwm` 补 `monitor.close_on`**：没有判据就没有结论，面板会把 `monitor`
  标成不可用；补上后三个 STM32 工程的可用性从「部分红」变全绿。
- **classic 教程加对应指引**：`01` 顶部指向 `10`，`09` 顶部指向 `11`（只加一行，旧内容一字未删）。
- 站点清单 `site/tutorials.json` 登记两篇新教程（名称 + 一句话描述）。

### Kharon（Zephyr 模式）· M4 实机收口（2026-11-18）

F411 插在 COM10，六步全链路实测通过：`doctor → build → report → flash → debug_verify → monitor`
（flash 2.4s / 断到 `main` 3.1s / 串口心跳 4.2s）。方案见
`docs/design/技术方案_Kharon融合实施与UI改造_2026-11-18.md` §9.6。

- **调试第三分支（Zephyr）**：`plan.debug_profile()` 支持 `debug.gdb_key` /
  `addr2line_key` / `openocd_key` / `openocd_config` 四个**键名**（路径归 host，
  `Host.tool(key)` 取），并保留 `runners.yaml` 作为兜底事实源与 `source` 溯源字段。
- **整份 openocd cfg**：`flash._openocd_argv` 遇到 `debug.openocd_config` 时用
  `-f <整份>` 取代 interface+target 两段（两份都下发会 "target already exists"）；
  `plan.resolve_openocd_config()` 统一按 仓库根 → 工程根 → 构建目录 解析。
- **非 openocd runner → `west flash`**：`flash._flash_west`（esp / dfu-util / jlink），
  擦除时序与下载粒度归 runner，内核只收证据。runner 名来自芯片包 `flash.runner`。
- **provider 的 `native: true`**：显式把 `flash` / `debug_verify` 交回内核
  （**不是**缺步骤静默回退，缺步骤仍 unavailable 报错）。
- **`kharon` 产品入口**：`kharon.cmd` / `kharon`（bash）+ `services/kharon`；
  子命令 `deps`（归档板 → west 树幂等还原）、`where`、`cockpit`，其余转发 `elab`。
- **驾驶舱 profile 决定工程可见范围**：`cockpit/profiles/kharon.yaml`
  的 `projects.archetype: [zephyr]` → Kharon 左栏只列 Zephyr 工程（4 芯片 / 7 工程）；
  `web.yaml` 不写该节，classic 逐字不变。
- **`kharon.host.yaml` 补 `probes:`**：没有它，所有 Zephyr 工程的
  flash/debug 都被面板判成「未声明可用探针」（CLI 却能跑）—— 声明与执行必须同源。

### 修复（Kharon 轮）

- **中文 Windows 下 openocd 输出 GBK 字节打死读者线程**：`DebugSession._start_openocd`
  的 `spawn` 补 `encoding="utf-8", errors="replace"`。原症状是"20s 内没监听端口"的假故障
  （读者线程死在 `0xb3`，`_port_ready` 永不置位）。
- **`doctor_deep` 对有 provider 的工程恒不可用**：它是内核保留步骤（provider 不允许提供），
  却被判成 "provider 未提供"。`provider.resolve` 现在让 `CORE_ONLY_STEPS` 永远走原生。
- **`logdecode` 未展开 `${ELAB_ROOT}`**：Zephyr 三套 addr2line 若写成 `${ELAB_ROOT}/…`，
  会把字面量当命令。现按需 `cfg.resolve`（绝对路径恒等）。

### ESP32 系接入 Kharon + OTA 教程（2026-11-18）

- **芯片/框架自动探测打通 Zephyr**（`adapt.py` + zephyr 包 `pack.yaml`）：`kind: zephyr`
  指纹（`find_package(Zephyr`）进 `_detect_vendor`；`boards/<board>_<soc>[_<core>].overlay`
  文件名反解芯片 target（`/`→`_` 全等 + 前两段回退），工程 yaml 一个都不改，掉进
  `chips/` 就能被认出。实机 probe：s3_wifi_portal → T1 / zephyr / esp32s3_devkitc /
  sysbuild / stdout 五条事实，置信度 high。
- **sysbuild 事实驱动**（`run.py` + provider.yaml）：工程根有 `sysbuild.conf` →
  `${ws:sysbuild_flag}` = `--sysbuild`（MCUboot 双镜像），无 → 空串且**裸模板元素整体
  丢弃**。不用 `west config build.sysbuild`：那是工作区全局，会把普通工程一起劫持。
- **烧录口参数归芯片包**（`flash.py` + esp 芯片 yaml）：`flash.extra_args` 支持
  `${serial_port}` 替换（esp32 runner 的 `--esp-device`）；`_zephyr_env` PATH 补
  venv Scripts（esptool 所在，缺了报 WinError 2）。
- **驾驶舱探针闸门按 flash.runner 裁定**（`cockpit/server.py`）：esp/dfu/jlink 等
  非 openocd runner 的 flash 不再因"没插 DAP"置灰；debug_verify 仍如实要求探针。
- **doctor 对 provider 工程不再假 FAIL**：范围内全部委托 provider 时跳过 ARM 交叉
  工具链检查；board-as-chip（有 `target` 键）走 zephyr 口径（west -b 板名 OK，
  core.cpu 缺失降为 info，esp 系 openocd cfg 不适用）。
- **驾驶舱可见 esp32 Zephyr 工程**：`projects/kharon/s3_wifi_portal.yaml`（产物指向
  sysbuild 的 app 域 `<work>/<app>/zephyr/`，close_on 命中 `portal booting / ready`）。
- **真机闭环（ESP32-S3 DevKitC，COM11）**：sysbuild 构建（mcuboot+app 双域）、
  `west flash --runner esp32`（28s，900 kbit/s）、OTA 局域网推送 v149（脚本 HMAC，
  20.3s @42KB/s，SHA-256 MATCH）与 v151（网页 X-Key + CDP 截图）、60s 自证转正
  （slot0=1.151.0 / slot1=1.150.0 回滚保险）、旧版本重推被门禁当场掐断。
- **OTA 教程**：`docs/tutorials/13-Zephyr_OTA局域网升级.md`（S0–S6 分层表、双槽/时序
  两张 SVG、实机串口日志与截图、三条因果链验收清单）；`site/tutorials.json` 登记。



### 文档

- `docs/design/设计约束.md` 新增 **C37 探针所有权与调试会话独占**（C37a–C37e）。
- 调研报告修正四处误判（A3 游标已有、C2 撞拍前提不成立、C3 对位应为假 gdb、
  变量表达式其实已支持）。

---

## [V4.0.0] — 2026-11-06（Modbus RTU 主站 · Provider 工具链 · 帧协议补强 · Agent 自学习协议 · 工具门面化 · 流程清单归位）

主仓大版本：内核 `COCKPIT_VERSION` 与 `services.elab.__version__` 升到 `4.0.0`，
插件默认下载内核版本同步为 `v4.0.0`；插件同步发 **1.0.0**（见下一条）。

本条目合并了 2026-11-04 ~ 11-06 的全部未发布批次（Provider 工具链架构、帧协议 P0/P1、
串口存量优化与 Agent 自学习协议、收尾健壮性批次、仓库清理与文档）。

### 许可证：MIT → Apache-2.0

- 自 **v4.0.0** 起，本仓（内核、随仓插件 `dsh-elab-cockpit`、官方适配包 `packs/official/**`）
  改用 **Apache License 2.0**；此前 v1.0.0 – v3.1.0 为 MIT。
- **已发布版本不受影响**：MIT 授权永久有效，v1.0.0 – v3.1.0 继续以 MIT 授权，
  本次变更只对 v4.0.0 及以后生效。
- 理由：与移植来源 [Lissio](https://codeberg.org/Horldsence/Lissio)（Apache-2.0）对齐，
  减少一次跨协议再分发；同时取得 Apache-2.0 附带的**明确专利授权**与变更声明要求。
- 仓库根**新增 `LICENSE`**（此前只有 `package.json#license` 声明、缺少授权正文），
  `NOTICE` 追加协议沿革；`README.md` 加 license 徽章与「许可证」小节；
  `packages/dsh-elab-cockpit/package.json#license`、`market/index.json`、
  `packs/official/st/stm32/pack.yaml` 同步为 `Apache-2.0`。
- **二次分发请一并携带 `LICENSE` 与 `NOTICE`**（Apache-2.0 §4(d)）。
- 外置社区芯片包（`artery/at32`、`espressif/esp32`）的协议由各自仓库声明，仍为 MIT。

### 内核：流程清单归位（`services/elab/flow.py`）


- `STEP_META` / `KERNEL_PLANS` 从 `cockpit/server.py` 挪到 **`services/elab/flow.py`**
  （流程清单 = 芯片无关的步骤词汇与三档定义，唯一事实源）；驾驶舱只引用不复制。
  新增 `step_label` / `step_channel` / `plan_steps` / `plan_requires_hardware` helper
  与回归测试 `tests/test_flow_manifest.py`（展示侧清单与 `run.ALL_STEPS` 双向一致）。
  `AGENTS.md` 的层归属表与规则 1 同步改。

### 文档：Agent 自学按钮实机教程

- **教程 07 新增 §5.7.9「按钮实操：不写一行命令，从陌生字节到直播解码」**：
  STM32F103C8T6 实机（COM10），纯面板按钮走完 learn 闭环——发 `LEARN`（须带 CRLF）
  → 粘样本 HEX → 点「学习」（置信度 99% / 回放 100% / 43/46 等长证据链）→
  人复核字段名 → 保存（同名覆盖确认）→ 解码器下拉选 profile → 直播解码
  （396 帧 · 9 通道 · 2 种消息）。4 张实拍截图入 `assets/serial-learn/`，
  附按钮 ↔ API 对照表。与 §5.7.8（API/Agent 视角）互补。
- `docs/README.md` 教程 07 条目同步登记。

### 仓库清理：死代码与过期产物清扫

收尾前的仓库整理，全部为删除性清理（git 历史可恢复），零功能变更。

#### 删除


- **一次性截图生成工具**（`docs/tutorials/assets/cli-terminal/`）：
  3 个 `.mjs` 截图脚本 + 7 个 mock `.html` 终端页面（含 82 KB 的 `build.html`）。
  教程 06 只引用 7 张成品 PNG（保留）；生成工具无任何文档引用，git 历史可找回。
- **前端死代码**：`workspaces.ts` 的 `workspaceById`、`layoutStore.ts` 的 `resetLayout`、
  `icons.tsx` 6 个未使用图标（IconRun/Folder/Wrench/Check/ChevronDown/Search）；
  插件侧 `pendingAdaptations`、`kernelMeta`、`kernelPlanSteps`、`ALL_CHANNELS`。
  （`unadaptedCandidates`/`isKernelOld`/`registeredRoutes` 虽无 src 引用但被测试/设计文档
  消费，保留。）
- **Python 未使用 import ×8**：`builder.py`（sys/ElabError）、`doctor.py`（shlex）、
  `monitor.py`（ElabError）、`plan.py`（Path）、`__main__.py`（to_fwd）、
  `cockpit/server.py`（shutil）、`tests/test_setup.py`（shutil）。
- **本地缓存**：`.pytest_cache/`、`__pycache__/`、空 `.screenshots/`（均已在 gitignore）。

#### 整理


- `docs/README.md` 补登记 `健壮性盘点_2026-11-05`（此前是唯一未入索引的文档）。

#### 扫描结论（无问题项，记录避免重复劳动）

- 177 个 docs 文件、全部教程 PNG 均被引用（交叉核对 0 孤儿）；
- `services/elab` / `cockpit` 全部 Python 模块均被引用（0 死模块）；
- `TODO` 标记仅 4 处，全部是 `adapt.py` 生成模板的占位文案（有意保留）；
- 协议计划（Modbus / CAN / 蓝牙）为**待实施**的未来计划，非过期文档；当前已按价值拆分为 Modbus 与拓展协议两份（2026-11-06）。

#### 门禁


Python 628 passed / 3 skipped；插件 143 pass + build 契约 PASS；
WebUI tsc + vite build（332.44 kB，与清理前一致）；14 个改动文件行尾 0 翻转。

### 收尾健壮性批次：轮询 / 超时 / SSE / --root

盘点报告：`docs/archive/reports/健壮性盘点_2026-11-05.md`（11 条已**全部处置**：
8 条修复 + 3 条以更轻手段收敛，见各条说明）。

#### 内核


- **`list_runs` 只读首尾行**（P0）：`run/start` 恒为第一行、`run/end`/`run/cancel` 恒为
  最后一行，元数据不再 `replay` 整个文件；新增 `run_meta`（一次 open 读首行+尾窗，
  按 `mtime_ns+size` 缓存，追加自动失效）；目录枚举从 `glob`+逐个 `stat()` 换成
  `os.scandir`（Windows 上 DirEntry 自带 stat，免 syscall）。实测 800 条历史：
  轮询路径不再扫盘（新端点，见下），`/api/runs` 二次调用 2086 ms → **31 ms**。
- **新端点 `GET /api/runs/active`**：只读进程内活动登记簿（不扫历史目录），
  给 2 s 轮询用；开销与历史条数**解耦**。插件代理白名单已同步（`routes.ts` GET_ALLOW）。
- **SSE 上限 8 → 16**：3 标签页（run 流 + 串口 + 调试壳层/pane）即可撞满 8，
  而 503 对 EventSource 是"直接关闭、不自动重连"——满员的代价是静默停更。
- **run 清理入口**（P3 #11）：`events.prune_runs(keep, days, dry_run)` 双闸清理
  （mtime 倒序第 N 条之后 + N 天前；**running 的 run 永不删**，孤儿 proc / 无关文件
  不碰）。三处入口同一份规则：CLI `elab runs prune [--keep 50] [--days 30]
  [--dry-run]`、`POST /api/runs/prune`（面板后续可接）。
- **串口四路合并轮询**（P2 #4）：`GET /api/serial/monitor/poll?line&byte&issue&dec`
  一次带回行 tail + 字节批次 + 结构化 issue + 共享解码帧（后两路按 profile/decoder
  开关决定是否在响应里，与旧前端"开着才拉"同规则）。轮询连接占用 4 → 1，
  且四路是同一时刻的快照。

#### WebUI


- **全部 fetch 加超时**（P1）：`client.ts` 的 `req()` 统一 `AbortSignal.timeout`，
  默认 15 s，长任务（debug open 20 s / learn / 串口手写读窗口 / prune）60 s；
  超时抛 `ApiError("client-timeout")`，文案带 hint。内核挂住时不再永远"加载中"、
  不再占死浏览器 6 连接池。老浏览器无 `AbortSignal.timeout` 时退回
  `AbortController+setTimeout`。
- **跟随轮询改轻量端点 + 防重入**（P0）：App.tsx 的 2 s 轮询从 `/api/runs` 改打
  `/api/runs/active`，并加 `followBusyRef`（与串口轮询的 `busyRef` 对齐）——
  上一拍没回就跳过，不再堆请求。
- **串口轮询切到合并端点**（#4）：`useSerialStream` 每拍 1 个请求带回四路增量；
  解码器切换时丢弃当拍 `decoded`（按旧游标拉的新协议帧），下一拍从 0 正常追。
- **SSE 断流可感知**（P1）：`sse.ts` 区分 `CONNECTING`（浏览器自动重连）与
  `CLOSED`（浏览器已放弃，典型是 503 满员）——后者自建重连（3 s × 5 次，
  `from=` 用**已收到的最大 seq** 而非初始值，避免整段重放），重试耗尽上报
  `dead` 状态，头部 Pill 显示"事件流已断开"。
- **调试壳层 SSE 按需建**（P2）：无会话不再白占 1 个 SSE 名额（每标签页 1 条 ×
  多标签页会加速撞上限）；pane 流 503 关闭时在输出区明说原因。
- **LogRing.push 改逐个 push**（P3 #10）：消除 `push(...lines)` 在超大批次下
  触发 V8 参数上限的理论爆栈点。

#### CLI


- **`--root` 提到全局**（P2）：`elab --root X list` 不再报误导性的
  `invalid choice: 'X'`；子命令级参数保留（SUPPRESS 默认，显式给时优先），
  两种位置都合法。
- **兜底异常**（P3 #8）：`main()` 补 `except Exception` —— 漏网的
  KeyError/OSError 不再吐整屏 traceback，改成人话 + `ELAB_TRACE=1` 看栈；
  Ctrl-C 干净退出（130）。

#### 可维护性


- **topic 镜像一致性守卫**（P3 #9）：新增 `packages/dsh-elab-cockpit/test/
  icd-topics.test.mjs` 三例——① 前端 KNOWN_TOPICS ⊇ 内核 KNOWN_TOPICS ∪
  服务端合成帧（`proc/stdout-batch`/`stream/closed`）；② 插件自包含镜像
  `domain/icd.ts` 与共享层逐项一致；③ topic 命名空间白名单（新前缀 = 契约级
  变更，测试会拦）。新增 topic 不再可能静默丢事件。

#### 明确不做 / 收敛方式


- **#7 长请求无取消**：完整取消需把 debug open / learn 改成作业化轮询，
  收尾阶段改动风险大于收益。以 ② 的超时（15/60 s 可预期失败）+ 错误 hint
  （"确认内核仍在运行；若刚强杀过它…"）+ 空态 RECOVERY 表收敛；
  真要中断用 Ctrl-C 内核后界面会按 `client-timeout` 明确报错，不再挂死。

#### 门禁


Python 628 passed / 3 skipped；插件 143 pass（新增 topic 守卫 3 例）+ build 契约
PASS；WebUI `tsc --noEmit` + vite build（332.44 kB）；本轮改动文件行尾与 HEAD
比对 0 翻转。端到端：临时内核验证 `/api/serial/monitor/poll`（四路形状 + 参数
校验人话报错）、`POST /api/runs/prune`（dry_run）、`elab runs prune --dry-run`。

### 新增：Modbus RTU 主站 + F411 教学从站 + 教程 09

执行计划：`docs/archive/design/执行计划_Modbus学习计划_RTU主站_F103从站_实机教程.md`（实机改为 **STM32F411CEU6**；
接收侧由硬件双缓冲改为**循环 DMA + HT/TC**，理由见教程 §7.2）。

#### 内核：`services/elab/modbus.py` + `modbusmaster.py`

- **编解码**：`build` / `parse` / `response_size` / `crc16_modbus`（CRC16/MODBUS，低字节在前）、
  8 个功能码、3 个异常码、广播（unit 0 只执行不应答）、7 类错误分类
  （`timeout / crc / exception / malformed / port / …`）。
- **事务引擎**：单飞队列 + `MIN_INTERVAL_MS=50` 总线间隔 + 指数退避；`Response` 长度由**请求**
  推出（协议没有长度字段）。
- **轮询**：`_plan_group` 按 `(fc, address)` 排序后贪心合并（同 fc、间隙 ≤ `MERGE_GAP=4`、
  跨度 ≤ 125）—— 31 个点合成每轮 8 条事务；组间隔 500/1000/2000ms。
- **点表**：`projects/<name>.modbus.json`（31 点 / 5 组，`writes` 组默认关闭），`rev` 乐观锁。
- **HTTP**：`/api/modbus/{meta,state,open,close,start,stop,read,write,map,transactions}`，
  open 复用已开的串口会话（不新开口、不复制读线程）并顺手探测一次。

#### 内核：串口读线程去掉 200ms 罚时（`serialport.py` / `serialmon.py`）

- 新增 `SerialIO.in_waiting`（pyserial 走 `in_waiting`，ctypes 走 `ClearCommError` +
  `COMSTAT.cbInQue`）；读循环改为"先问到货量，再按量读，没有就 `read(1)` 阻塞"。
- `read(4096)` 的语义是"凑够 4096 或超时"，一问一答的 Modbus 每条事务为此白等一个读超时：
  **298ms/条 → 40ms/条**。这条对任何请求-应答式串口协议都成立。

#### 插件：DSH 窄栏 Modbus 面板（本次新增）

之前 modbus 在 DSH 侧**只有工具、没有界面**（`grep -r modbus src/adapters/dsh-web` 零命中）。
本次补齐三层：

- `kernel-http/icd-client.ts`：`modbusState / modbusOpen / modbusClose / modbusStart / modbusStop /
  modbusRead / modbusWrite`（走 `/elab/api/modbus/*`；`routes.ts` 白名单此前已放行）。
- `app/ports.ts`：新增 `ModbusPort`（只声明面板用到的 7 个方法，与 `SerialPort` 同纪律）。
- `dsh-web/ModbusPane.tsx`：连接条（状态点 + 端口/从站/轮询组）、从站/超时/重试、成功/超时/CRC/
  异常/重试统计、点表（名称/地址/值/年龄/W 标记）、单次读、单次写（含 FC15/16 值列表 + `confirm`）、
  结果条、`0x0100` 段自动聚成「DMA 诊断」卡、事务流水（倒序 + hex 悬停）。
- `dsh-web/EvidenceTail.tsx`：新增 `workTab` / `workTabActive` / `onWorkTab` —— 额外**工作区页签**
  （不进 `LOG_CHANNELS`：Modbus 没有日志行，混进去会让 `channelOfEvent` 出现永不命中的分支），
  激活时整块让位，点任一日志通道自动退出。
- `dsh-web/CockpitPane.tsx`：日志尾页签行变为 `构建 | 烧录 | 调试 | 串口 | Modbus`。
- **修掉一个只能靠实拍发现的问题**：`open` 失败的错误被下一轮 400ms 轮询里的 `setErr('')` 冲掉，
  表现为"点了打开主站，界面什么都不说"。拆成 `err`（轮询态）与 `actErr`（用户动作态）后错误常驻。
- 验收（F411 + DAPLink CDC）：`COM10@115200 · 从站 1 · 轮询中（fast/diag/slow/bits）`，
  成功 21 / 超时 0 / CRC 0 / 异常 0；诊断 `rx_ht=30 / rx_tc=30 / tx_pingpong=32 / overrun=0`。

#### 插件：`elab_modbus` 工具

- `packages/dsh-elab-cockpit/src/adapters/dsh-tools/modbus-ops.ts`：10 个 action
  （meta/status/open/close/read/write/start/stop/transactions/map）。
- 写操作双重闸门：`confirm: true` + 宿主 `allowAgentWrite()`，各返回
  `confirm-required` / `agent-write-disabled`，不静默失败也不假装成功。
- `routes.ts` 放行 4 个 GET + 7 个 POST，写/开关类注入 actor；`domain/tools.ts` 增
  `MODBUS_TOOL` 契约与 `modbus` 意图组；工具总数 14 → **15**。

#### WebUI：Modbus 工作区

- `cockpit/web/src/modbus/ModbusWorkspace.tsx`（+ `types.ts`、`module.css`）：连接条（从站/超时/重试）、
  七个统计 chip、点表（实时值 + 时间戳）、单次读/写（写前 `window.confirm`）、事务流水
  （TX/RX hex + 耗时）、结果条（分开显示"上次读/上次写/打开时探测"）、诊断卡
  （FC03 @0x0100 段自动翻译成 DMA 仪表盘）。
- **批量写补口**：写功能码选 `15/16` 时表单出现「值列表」（逗号分隔 → `values[]`），
  不再出现"下拉里有 FC16、后端却报批量写需要 values 数组"的死角；FC15 只认 0/1 在本地先拦。
  实测 FC16 写 `1,2,3,4` 到 0x0110 后读回逐字一致，FC15 写线圈同样对账通过。
- **地址提示按点表反查**：写面板不再写死"0x10 = LED"，改为按当前地址查点表拿名称与备注，
  换从站不用改代码；`formRow` 允许换行（窄轨下多一个控件不再溢出卡片）。
- **视图类型上移到共享层** `@elab/cockpit-ui-core`（`ModbusPointDef/Live/Stats/Engine/Txn/Map/State/RunResult`），
  `cockpit/web/src/modbus/types.ts` 只做转发 —— 与 DSH 窄栏共用同一份形状。
- `workspaces.ts` 注册 `modbus` 工作区，`profiles/web.yaml` 排在 `serial` 之后；
  `serial` 不可用时自动置灰。

#### 示例：`examples/STM32F411_modbus`

- **接收**：`uint8_t rx_buf[256]` 循环 DMA + HT/TC 中断，`pos = NDTR` 反推写头、`rx_tail` 追尾，
  跨环拆两段搬；**不用硬件 DBM**（固定 NDTR + 整块才切，与不定长帧冲突）。
  帧级双缓冲 `frm_mem[2]`（ISR 写一块、主循环取另一块）。
  `.ioc` / `usart.c` 的 RX DMA 同步为 `DMA_CIRCULAR`（**TX 保持 `DMA_NORMAL`** —— 发送是一次性的，
  Circular 会把同一块缓冲反复重发），`ud_init()` 再强制一次作为兜底。
- **修掉一个重入竞态**：`rx_drain()` 有 3 个调用者（主循环 / DMA ISR / IDLE ISR），
  主循环被 HT/TC 打断时同一段字节会被重复 push → 帧长虚增（`overrun` 缓慢上涨到 8）
  + 偶发 CRC 错被从站静默丢弃，表现为"几百次里偶发丢一帧"。改为整体临界区
  （存/恢复 PRIMASK）。修复前后对照见教程 §11 事故 G。
- **定界**：IDLE 只当"线路静过一下"的提示（清 IDLE 前先关 `CR3.DMAR`，把 RXNE 残字节自己收下），
  真正切帧按 `UD_FRAME_GAP_MS=20` 静默判定 —— 实测 CDC 拆包间隙 **8ms**（诊断寄存器 0x010A）。
- **发送**：`tx_mem[2]` 软件乒乓 + TC 回调链式启动；`ud_tx_room()` 让"等空位"不算"丢帧"
  （曾把 `tx_drop` 刷成 1056 的假报警）。
- **从站**：8 功能码 + 写白名单 + 广播不应答 + 诊断寄存器 0x0100–0x010A；心跳走 USART2（与总线物理隔离）。

#### 文档与实拍

- 新增教程 **`docs/tutorials/09-协议上手_Modbus.md`**：帧解剖与 CRC、功能码/异常码、寄存器表、
  点表与合并规则、写操作闸门、CIRC+HT/TC 原理与四张实机截图、20ms 定界的由来、TX 乒乓与连发夹具、
  面板全流程、排错手册、延迟账本、验收数据表、迁移到 9600/真 USB-TTL。
- 实拍截图 **10 张**：`docs/tutorials/assets/protocol/modbus/`
  `01-panel` `02-points` `03-diag` `04-read-and-txns` `05-serial-hex`（独立 WebUI）+
  `06-batch-write` `07-batch-readback`（FC16 批量写与读回）+ `dsh-05/dsh-06/dsh-07`（DSH 窄栏实拍）。
- README 同步：根 `README.md` 新增 §⑪「Modbus RTU 主站」与工具表行（14 → **15** 个工具、
  6 → **7** 个门面）；插件 `README.md` 新增「2026-11-06 新增：Modbus RTU 主站」小节（两张 DSH 实拍）、
  `elab_*` 数量表述与「一句话使唤它」表同步。

#### 实机验收（F411 + DAPLink CDC@115200）

- 100 次 FC03：**ok=100 fail=0**，RTT p50 90.8ms / p95 92.4ms / max 93.4ms。
- 稳定性：100 次 ×4 轮 + 300 次连读 = **700 次事务 0 失败**；`overrun` / `drop` / `tx_drop` 全程 0
  （修复 `rx_drain` 重入竞态前，100 次里会出现 1 次失败且 `overrun` 涨到 8）。
- 连发 8 帧全部到达；`tx_pingpong` 每轮 +8（4 轮后 32）、`tx_drop=0`（第二块发送缓冲确实被用上）。
- 诊断：`rx_ht=22 / rx_tc=22 / rx_bytes=5682`（= 22×256+50，与 HT/TC 严格对得上）、
  `last_len=8 / max_gap=8`。
- 延迟分解（实测）：引擎内 p50 22ms → HTTP 连打 92ms（+50ms 总线间隔）→ 间隔 60ms 时 32ms。

### 串口存量优化：帧协议补强 / 帧级观测 / Agent 自学习协议

执行计划：`docs/archive/design/执行计划_串口存量优化_帧协议补强与Agent能力.md`（P2.2 + P3 + P4，全实机验收）。

#### 内核：帧协议补强 P2.2


- **校验声明化**：`CRC_PRESETS`（crc8 / crc8_maxim / crc8_j1850 / ccitt_false / xmodem /
  x25 / modbus / ibm / crc32）+ 参数化引擎（Rocksoft 模型），标准检查值 `123456789` 全部对上；
  `checksum.cover` 支持 `frame / after_head / before_checksum / before_tail / payload` 锚点，
  `at` 支持 head/tail。老写法 `{"kind":"crc16modbus"}` 行为与输出不变。
- **转义**：`escape`（`escape_byte` / `xor` / `targets` / `applies`）。**先切帧再反转义**、
  校验在转义前算；与 `frame.length` / `length_field` 互斥（保存时直接拒绝）。
- **多帧头**：`frame.heads`（最长匹配优先）；**空闲分包**：`frame.idle_gap_ms`
  （会话侧按到达间隔切段，静默即一帧结束）。
- **字段模型**：`array{count,stride}`（展开 `name[i]` 通道）、`str` + `encoding`
  （utf-8/gbk/ascii/latin-1）、`f16`、`bits{bit:label}`（保留原值 + `flags` 人话列表）、
  `allow_overlap`；重叠校验改按**位区间**判（同字节内不同位是合法的）。
- **错误分类**：解码结果新增 `reasons`（`no_head / bad_length / short / tail_mismatch /
  checksum / unknown_id / bad_id / field`），`skipped` 为其和。

#### 内核：观测 P3


- `serialmon.frame_stats(window_s)` + `GET /api/serial/monitor/stats`：帧率、到达间隔
  mean/p95/max/min、每 variant 计数、错误分类累计、`error_rate`、`pending_bytes`、`rate_bps`；
  `window_s=0` 表示"最短窗口"（下限 1 s），不是"没给"。
- **触发式录制**：`capture start` 支持 `trigger`（`pattern` 原始字节 / `field` 解码字段比较 /
  `frame_index` 第 N 帧）与 `pre_bytes` 预录环形缓冲；命中连"命中之前"一起落盘并写标记行，
  命中后继续录；`stop` 回报 `armed / triggered / triggered_by / note`。
  按字段/帧序号触发**至少保留命中前的一批字节**（否则命中的现场会被自己丢掉）。
- 面板波形页新增一行健康度（fps / Δ均值·p95 / 错误占比 / 消息种类 / 半帧字节），
  读数来自会话共享解码，离线波形不轮询。

#### 内核：Agent 生产力 P4（★ 自学习）


- 新增 `services/elab/framelearn.py`：
  - `learn`：抓包 → 草稿 profile（帧头/帧长/长度字段/校验/帧尾/id/字段），
    返回 `draft + confidence + evidence + warnings + decode_rate + preview`，**不写任何文件**；
  - `verify`：解 → 用无损副本重编 → 与线上字节逐字节比对；
  - `auto`：在一组 profile 里按字节覆盖率打分挑选，`AUTO_MIN_SCORE=0.55`、
    `AUTO_MARGIN=1.15`，不达标或前两名接近直接拒绝（不硬猜）；
  - `codegen`：profile → C 头文件（偏移宏 + 打包结构体 + 小端/大端读函数）。
- 真实抓包逼出的两个修正：帧头候选**按长度分组**取（否则 ASCII 日志的 4 字节片段挤掉
  2 字节真帧头）、定长判定允许**多数派等长**（≥80%，日志行穿插不再把定长帧误判成变长）。

#### HTTP / 插件 / 前端


- `cockpit/server.py`：新增 `GET /api/serial/monitor/stats`、
  `POST /api/serial/frames/{learn,verify,auto,codegen}`；`capture start` 支持 `trigger`/`pre_bytes`；
  `SERIAL_META.frames` 补 `crc_presets / cover_anchors / encodings / escape_applies /
  max_array / endpoints / learn`，schema 补 `escape / heads / idle_gap_ms / bits / array`，
  `features` 增 14 项。`capture` 参数可传 JSONL 文本或录制**路径**（限本工程 `.work/.cockpit/*.jsonl`）。
- `packages/dsh-elab-cockpit`：`elab_frame_profile` 扩展 `learn / verify / auto / codegen`，
  新增 `elab_serial_stats`，`elab_serial_capture` 支持 `trigger / pre_bytes`；
  HTTP 白名单同步 5 个端点。
- WebUI：帧抽屉预览行加「学习」按钮；解码摘要把 `reasons` 翻成人话；波形健康度条。


#### 修复：调试面板把内核错误"吞成 HTTP 503"

实机踩到：探针被别的会话占着时点「开始调试」，内核回 503 `debug-gdb-missing`，
界面上看不到任何原因，用户只会觉得"点了没反应"。

- **根因在 HTTP 客户端的错误解析**（`kernel-http/icd-client.ts`、`cockpit/web/src/api/client.ts`）：
  内核把 `code` / `hint` 放在 body **顶层**、`error` 是**字符串**
  （`{"error":"…","code":"debug-gdb-missing","message":"…","hint":"CMSIS-DAP command mismatch…"}`），
  旧代码按 `body.error.code` 取，两种形状都取不到 → `code` 退化成 `http-503`、
  `message` 退化成 `HTTP 503`、`hint` 永久丢失。现改为同时认
  「`error` 为字符串」和「`error` 为对象」两种形状，`ElabApiError` /
  `ApiError` 新增 `hint` 与 `status`。
- 面板（`DebugView.tsx`）不再把内核 `code` 覆盖成 `debug-xxx-failed`；
  统一走 `toPanelError()`，保留 `code` + `message` + `hint`。
- **空态不再吞错**：无会话时错误直接渲染在正文（红色块：`打不开调试会话 · <code>` +
  hint + 针对 `debug-gdb-missing / debug-openocd-dead / debug-target-busy /
  debug-port-hijacked / debug-elf-missing` 的「怎么办」指引），有会话时仍是顶部细条并带 × 收起。
- WebUI `DebugWorkspace` 的错误文案追加 `（hint）`。
- 测试：新增 `test/api-error.test.mjs` 5 例（真内核 409 `debug-elf-missing` /
  hint `先跑 build` 端到端验证过）。

#### 修复：强杀内核后会留下孤儿 openocd（作业对象兜底）


- **现象**：调试探针被占着时点「开始调试」，内核回 `debug-gdb-missing`
  （`CMSIS-DAP command mismatch`）；清场时强杀内核会留下**父进程已消失**的
  `openocd.exe` 继续握着 DAP，下次 open 还是同样的错，只能手动 `taskkill`。
- **根因**：这是**没法用 finally 收**的泄漏——`TerminateProcess` / 关掉驾驶舱窗口时
  用户态收尾代码一行都不执行，`atexit` 也不跑。
- **修法**：`services/elab/_winproc.py` 新增 Windows 作业对象能力——内核启动时建
  `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` 作业，子进程派生后立刻
  `AssignProcessToJobObject`。句柄只由内核持有，内核**无论怎么死**，系统关闭句柄
  → 作业内所有进程（含子孙）被终止。这条链路由内核对象引用计数驱动，不依赖用户态代码。
- **接入点**（会占硬件资源的那几个）：`debugsession` 的 openocd、`gdbmi` 的 gdb、
  `flash` 的一过性 gdb server、驾驶舱「运行」的 `elab` 进程树（固件程序会占串口）。
- **降级**：非 Windows / 作业建不出来 / 受限环境 assign 失败，一律返回 False 走原行为，
  **绝不因为兜底能力让调试打不开**。从 Popen 返回到 assign 之间有微秒级窗口（如实说明）。
- **边界**：本方案只管「以后不再产生孤儿」；升级前**已经跑着**的孤儿仍需手动清一次。
- 实测：`POST /api/debug/session` 起会话（openocd + gdb 在跑）→ `taskkill /F` 打内核
  → 2.5 s 后两者都不在进程表里；对照组（裸 `Popen`）子进程存活。正常 `DELETE` 关闭
  会话的收尾路径不受影响（关闭后进程消失，可立刻重新 open）。

#### 健壮性复查：串口学习的规模闸门与"静默失效"


读源码复查时发现并修掉的几处（都有实测/单测支撑）：

- **`learn` 没有规模上限（性能/内存）**：`find_heads` 的 n-gram 扫描 + 校验探测
  是「预设数 × 帧数」的乘法 —— 实测 58 KB / 6.5k 帧要 **30 s**，1 MB 量级的录制
  按线性外推是分钟级（内核线程被占住，前端与 agent 都会超时）。现在三道上限：
  `MAX_ANALYZE_BYTES`（128 KB，超出只分析前段并如实告警）、`MAX_DETECT_FRAMES`
  （探测取样 400 帧）、`MAX_LEARN_FRAMES`（显式帧列表 4000 帧）。另给校验探测加了
  **12 帧小样本预筛**：先在小子集上筛掉明显不对的预设，疑似命中的才在完整样本上复核。
  实测 **58 KB 30 s → 1.0 s**，176 KB（HTTP 全链路）**1.9 s**，1 MB 从"分钟级"→ **1.8 s**，
  且识别结论不变（真机抓包仍是 `5AA5` / 定长 10 / `crc8_maxim` / 回放 169/169）。
- **录制文件与请求体没有大小闸**：`capture` 路径读入上限 16 MB（学习只用开头几万字节）；
  请求体上限 8 MB。拒收大 body 时**先把 body 读掉再回错**（否则客户端还在上传就被 RST，
  收到的是 `ConnectionAbortedError` 而不是"请求体太大"），实测 20 MB → HTTP 400 耗时 0.47 s。
- **触发录制参数静默失效**：`pattern` 拼错、`op` 写错、`frame_index=0`、字段名不存在 ——
  以前一律在匹配阶段静默 `return`，录制永远不命中，用户只会以为"问题没复现"。现在
  布防时就校验并报错；字段名不在当前解码器里则回 `warnings`（不拦，因为解码器可能后设）。
- **`codegen` 生成非法 C**：`guard` 原样拼进 `#ifndef`（换行可注入任意行）；
  字段名允许中文/连字符（schema 只要求非空不重复）→ `char 温度[]` 编不过。
  现在 `guard` 非合法标识符就退回默认名并告警；字段名统一净化为 C 标识符（含重名去重）。
- **保存同名 profile 会静默覆盖**：`learn` 默认 id 就是 `learned`，连学两次再保存会把
  前一个冲掉。内核响应新增 `overwritten`，面板保存前弹出确认。
- **学习按钮没有忙碌态**：慢的时候可以连点，叠出多个并发学习请求。现在按钮禁用并
  显示已跑秒数。
- 清理 `learn()` 里 `if not fixed or True:` 的死条件。

#### 实机（STM32F103C8T6 / COM10）


- 固件新增 `LEARN` 命令：发 200 帧 / 20 Hz 私有协议（`5A A5 | id | v1 | v2 | seq | flags |
  crc8_maxim`，10 字节）供 Agent 自学，期间三帧演示暂停。
- 端到端结果：`learn` 置信度 0.99 / 回放 168/168、`verify` 177/177、`auto` 命中
  `profile:f103-private`(0.709)、`codegen` 头文件 `-Wall -Werror` 编译通过、
  直播解码 59 帧 / 6 通道（ENV temp·hum / VSYS mV·mA + 位标志）。
- 新增 `projects/STM32F103C8T6.frames.json` 的 `f103-private`；教程新增 5.7 节与附录 D。

#### 测试


- 新增 `tests/test_framelearn.py`（22 例：learn / verify / auto / codegen / 真机噪声回归）；
  `tests/test_serialframes.py` 追加 6 组（`Compat` / `ChecksumDecl` / `Escape` / `MultiHead` /
  `FieldModel` / `ErrorReasons` / `IdleGap`）；`tests/test_serialmon.py` 追加
  `FrameStats` / `CaptureTrigger` / `IdleGapSession`（帧级统计、三种触发、预录、空闲分包）；
  新增 `tests/test_winproc.py`（10 例：作业关句柄杀成员且不误伤、`spawn` 语义、
  `adopt` 各种降级不抛、以及「`taskkill /F` 父进程 → 子进程被带走」的端到端）

### 帧协议 P0/P1：位域 / 变长 / 多 ID / 组帧

#### 内核：帧协议 P0（位域 / 变长 / 多 ID）


- `services/elab/serialframes.py`：字段支持 `bit_offset` / `bit_length` / `bit_order`
  （`lsb0` 默认、`msb0` 线性大端位流），有符号位域做符号扩展；位域只允许整型。
- 新增 `frame.length_field`（`type: u8|u16`、`offset/endian/mul/add`），
  `total = raw*mul + add`；与 `frame.length` 互斥，非法长度进 `skipped` 并重新同步。
- 新增 `frame.id_field` + `variants`：按 id 分发字段，变体 id 唯一；未命中且有顶层字段则兜底，
  否则 `unknown_id++` 并跳过。
- `services/elab/serialcodec.py`：解码支持位域 / 变长 / variant 分发；通道取 variant 字段并集，
  缺失值输出 `null`；返回新增 `unknown_id`。

#### 内核：帧协议 P1（模板 / 组帧）


- 新增 `serialcodec.encode`：字段值 → 字节（枚举 label、逆 `scale/bias`、位写入、
  固定长/变长反算、head/tail/id/length/checksum 自动写）。
- 新增只读模板库 `templates/frames/*.json`：`telemetry_u16`、`mavlink_v1`、
  `modbus_rtu`、`dlt645_read`；`serialframes.list_templates/get_template/import_template`。
- `cockpit/server.py`：`SERIAL_META.frames` 扩充 `schema` / `templates` / `features`；
  新增 `GET /api/serial/frames/templates`、`POST /api/serial/frames/templates/import`、
  `POST /api/serial/frames/encode`；preview 与 `/api/serial/decode` 支持未保存 `profile` 草稿；
  保存/删除 profile 后活动 `profile:<id>` 会话热更新。
- 旧 profile 输出形状不变：未启用新特性时不出现 `length_field` / `id_field` / `variants` 键。
- `tests/test_serialframes.py` 新增 `ValidateEnhanced` / `DecodeEnhanced` / `Encode` / `Templates`。

#### 驾驶舱前端


- 帧协议抽屉：模板下拉 + `导入`、草稿预览（无需先保存）、组帧（字段值 → HEX 并填入发送框）、
  预览记录表新增 `ID` 列。
- 波形通道名只取 `plot` 字段，修复「枚举字段错位标到曲线」；`frames` / `values` 容忍 `null`。

#### DSH 插件


- 新增 `elab_frame_profile`（list/get/preview/save/delete/encode/templates/import）；
  Agent 只写声明式 JSON；写操作受 `allowAgentWrite` + `rev` 乐观锁。
- `elab_serial_decode` 支持 `project` + `profile` 草稿（草稿 apply 需先落盘）；
  `elab_serial_monitor` 描述补充 `profile:<id>`。
- HTTP 白名单新增 `serial/frames/templates`、`serial/frames/encode`、`serial/frames/templates/import`；
  `elab_guide` 索引补充三个工具。

#### 实机（STM32F103C8T6 / COM10）


- `examples/STM32F103C8T6/Core/Src/main.c` 每 100ms 发三类帧：位域遥测、
  变长 MAVLink、多 ID 分发；心跳/LED 仍为 1Hz。
- 新增 `projects/STM32F103C8T6.frames.json` 三份实机 profile；串口教程新增 5.6 节与附录 C。

### 内核：工具链 provider（数据与执行分离）

- 新增 `services/elab/provider.py`：manifest 校验（未知键/semver/`kernel_api`/超时）、
  版本约束、注册表、`ResolvedToolchain` 解析、安装/卸载与内容哈希复核。
- `services/elab/run.py` 改为统一执行器：`StepDecl` 的 `native` / `external` /
  `unavailable` 三分支；`--dry-run` 与实跑共享同一个 toolchain，外部 build 成功按
  `artifacts.map` 回填 RAM/FLASH。
- 解析优先级：项目 `steps.<step>: tool:<name>` → provider `steps` → 无 provider 时的原生链；
  `monitor` / `doctor_deep` 内核保留，provider 缺步骤直接报错不回退。
- 新增 `elab provider list|search|install|remove`、`elab.lock.yaml` 与
  `elab doctor --strict-lock`；`market/index.json` 新增 `providers` 数组。
- `elab.adapt` 命中 `provider_hint` 时生成 provider 绑定；`--no-provider` 保留内联兜底。
- 驾驶舱 `/api/projects` 卡片新增 `provider` / `steps`（kind+source）/ `delegated` /
  `debug_backend` / `debug_features`。
- ESP32-S31-Korvo 工程迁移为 `provider: espressif/idf@>=1 <2`；ESP-IDF v6.1 实机跑通
  编译 → 烧录 → 烧录校验 → 串口心跳闭环。
- 新增 `tests/test_provider.py`（manifest、优先级、等价 argv、安装哈希、卡片投影等 32 项）。

#### 仓库整理（Provider 批次）

- 删除误生成的根 `package.json`、遗留 `projects/idf_adapt_probe.yaml.bak` 与未被引用的截图。
- README、架构文档、ESP32 方案文档同步到 Provider 架构（内联 `tools:` 仅作兜底）。

---

## [DSH 插件 1.0.0] — 2026-11-06（Agent 工具门面化 27→15 · 契约归位 · 兼容层 · Modbus 面板）

`packages/dsh-elab-cockpit` 的大版本（npm 包版本，与内核版本独立）。
默认下载内核版本同步为 `v4.0.0`。

**破坏性变更**：工具面从 27 个平铺工具收敛为 **15 个混合入口**（7 门面 + 8 细粒度）。
旧名（`elab_triple` / `elab_frame_profile` / `elab_debug_open` …）默认不再注册；
需要过渡期时把插件配置 `toolMode: both` 打开，17 个旧名会作为带废弃提示的别名一并注册。

### Agent 工具：27 → 15（混合门面）


- **注册面重构**：原来是 27 个 `elab_*` 工具一次性全注册，且**两头失衡**——
  过度平铺（`serial_read`/`serial_decoded`/`serial_decode`/`serial_wait` 语义重叠，
  agent 得自己猜该调哪个）与过度聚合（`elab_frame_profile` 一个工具背 12 个动作）。
  现在按**意图**分门面：**7 门面 + 8 细粒度 = 15 个注册工具**
  - 门面：`elab_run`（build/triple/loop/step/preview/cancel）· `elab_serial`
    （monitor/write/decode/decoded/stats/read/wait）· `elab_debug`
    （open/control/inspect/breakpoint/wait/close）· `elab_frame`
    （list/get/preview/save/delete/encode/templates/import）· `elab_frame_learn`
    （learn/verify/auto/codegen）· `elab_pkg`（status…verify/**adapt**）· `elab_modbus`
    （meta/status/open/close/read/write/start/stop/transactions/map）；
  - 细粒度高频入口：`elab_status` · `elab_guide` · `elab_log` · `elab_serial_read` ·
    `elab_serial_wait` · `elab_serial_capture` · `elab_serial_widget` · `elab_debug_inspect`。
- **意图树**：`elab_guide` 正文从扁平清单升级为**两层树**（group → action），
  每个入口带**同义词**（"烧进去"→ flash）、**前置条件**（写门控 / 串口互斥 / 调试能力探测）
  与**调用示例**；支持 `topic=overview|run|serial|debug|frame|pkg` 只取一组。
  常驻系统提示段同步加 5 行分组路由表（仍保持 < 1200 字）。
- **契约归位 domain**：工具的 name/description/parameters 移到
  `packages/dsh-elab-cockpit/src/domain/tools.ts`（Tool 概念属 domain，实现属 adapters），
  `boundary.test.mjs` 新增守卫（适配器不得内联 `name: 'elab_…'`）。
- **兼容层**：旧名（`elab_triple`/`elab_frame_profile`/`elab_debug_open` …）收进对应门面，
  迁移表进 `elab_guide`；需要过渡期时把插件配置 `toolMode: both` 打开，
  17 个旧名会作为带废弃提示的别名一并注册（默认 `facade` 不注册，上下文最省）。
  旧 `elab_serial(project, data)` 直写形态由新门面的参数推断兼容（action 可省）。
- **兼容红线不变**：旧 profile 解码结果与保存形状逐字不变；不引第三方依赖；
  写操作仍受 `allowAgentWrite` + `rev` 乐观锁约束。

### 其它插件侧增量（11-04 ~ 11-06 各批次）

- **帧协议 P0/P1**：新增 `elab_frame_profile`（list/get/preview/save/delete/encode/templates/import）
  —— 本版已收进 `elab_frame` 门面 + `elab_frame_learn` 门面；`elab_serial_decode` 支持
  `project` + `profile` 草稿（草稿 apply 需先落盘）；HTTP 白名单新增 `serial/frames/templates`、
  `serial/frames/encode`、`serial/frames/templates/import`。
- **串口存量优化**：`elab_frame_profile` 扩展 `learn / verify / auto / codegen`，
  新增 `elab_serial_stats`，`elab_serial_capture` 支持 `trigger / pre_bytes`；HTTP 白名单同步 5 个端点。
- **健壮性批次**：新增 `icd-topics.test.mjs` 三例守卫（前端 KNOWN_TOPICS ⊇ 内核集合、
  插件自包含镜像 `domain/icd.ts` 与共享层逐项一致、topic 命名空间白名单）。
- **调试错误不再被吞**：HTTP 客户端同时认「`error` 为字符串」与「`error` 为对象」两种形状，
  `ElabApiError` / `ApiError` 新增 `hint` 与 `status`；面板统一走 `toPanelError()` 保留 `code`+`message`+`hint`。
- **死代码清扫**：移除 `pendingAdaptations` / `kernelMeta` / `kernelPlanSteps` / `ALL_CHANNELS` 等未引用导出。
- **市场展示面更新**：卡片图从 2 张 v3.0.0 时期的旧 UI 换成 5 张 v4.0.0 真机窄栏图
  （闭环三连 / 串口监视 / 源码级调试 / 波形解码 / **Modbus 主站轮询**），`screenshots.json` 同步；
  市场条目中英简介按新能力面重写（多芯、源码级调试、帧协议、自学习、Modbus RTU）。
  图经 LANCZOS 缩放 + P256 量化（244 KB → 83 KB），npm 包体积反而从 612.1 kB 降到 562.8 kB。
- **市场封面**：新增 `assets/dsh-full-window.png`（DSH 全窗口：宿主导航 + 对话区 +
  右侧 ELAB 面板整栏）并置 `screenshots.json` 首位 —— 访客先看到插件在宿主里的
  完整形态，再看窄栏细节。压缩宽度用 1200（信息密度高于窄栏特写），77 KB。
- **插件头像换成驾驶舱图标**：`packages/dsh-elab-cockpit/icon.svg` 原本是自绘的
  「蓝色浏览器窗口」造型，与驾驶舱桌面图标（仓库根 `cockpit.ico`，暗底绿脉搏）
  毫无关系。现在按 `cockpit.ico` 的 48px 帧**逐像素拟合**重建为矢量：
  暗底圆角方块 `#17202e` + 绿色脉搏线 `#34d399`（圆角半径 12 / 线宽 5.5）。
  与原 ico 光栅化对比平均每通道误差 1.88/255，16/32/128px 下均清晰可辨。
  矢量重绘是为了任意尺寸不失真（ico 只有 16/32/48 三帧）。
  注：**四个「图标」位彼此独立，别混** —— 插件头像（`package.json#icon` → `icon.svg`，
  作用于 npm registry 与 DSH 宿主插件列表）、市场卡图标（条目 yml 的 `icon:` →
  `assets/market-icon.png`，作用于 **DSH 内置市场**卡片头像位）、入口卡图标
  （`build-client.mjs` 的 `guide.icon`）、卡片图/封面（`screenshots.json` → `assets/*.png`）。
  awesome-dsh-plugin **站点**的卡片不渲染头像（纯文字 + 统计），但 DSH 内置市场
  （`dsh-market`）**有**头像位，未声明 `icon:` 时回退成仓库 owner 的 GitHub 头像。
- **新增市场卡图标** `assets/market-icon.png`（192×192）：按 `icon.svg` 的 path 与 stroke
  参数用 Pillow 8× 超采样绘制后 LANCZOS 缩放入库。原因：市场条目的 `icon:` 只收
  GitHub 托管的**位图**（png/jpg/jpeg/webp），SVG 会被 `scripts/lib/entries.mjs` 的
  `iconProblem()` 直接拒绝，第三方图床也拒绝 —— `icon.svg` 不能用于该字段。

---

## [DSH 插件 0.5.1] — 2026-11-04（agent 上下文跨工程生效 · 面板放大/跟随）

### DSH 插件：agent 侧上下文跨工程生效

- 插件挂载时向宿主 `dsh-system-prompt` 注册常驻段 `plugin:elab-cockpit`：
  工具有哪些、推荐顺序（status → triple/loop → log）、单飞 / 串口互斥 / `allowAgentWrite` 门控 / 判活纪律。
  新建工程不再需要手工放 `AGENTS.md` 或 `.agents/skills`。
- 新增只读工具 `elab_guide`：返回完整工具清单、规则与面板说明；常驻提示只留短段，细节按需取。
- 宿主未挂 `dsh-system-prompt` 时静默跳过提示段，工具与 `elab_guide` 照常可用。
- 文档分两种调用场景：插件 README 补「DSH 界面：agent 调用教程」（开面板四步 · 话术表 · 硬纪律）；
  根 README 补「独立 WebUI：通用 agent 怎么调用」（三步接入、CLI vs HTTP ICD、给通用 agent 的启动提示词）；
  工具数 24 → 25。

### DSH 插件：面板操作

- 右栏面板标题栏新增「放大 / 恢复」按钮：复用宿主 `sidebarRight` 整窗全屏（可选注入，宿主缺服务时按钮不出现）。
- 证据区把「导出 / 跟随」收进同一工具组，并新增全屏按钮，窄栏下不再挤压标题。

---

## [V3.1.0] — 2026-11-03（调试工作区 P0–P3 · 探针切换 · 闭环三态 · README 重写）

内核 `COCKPIT_VERSION` 与 `services.elab.__version__` 升到 `3.1.0`，
插件默认下载内核版本同步为 `v3.1.0`。

### 调试工作区（P0–P3）

- **会话式调试器**：开始 / 继续 / 暂停 / 单步 / 步入 / 步出 / 复位 / 关闭；
  调用栈、变量、寄存器、断点、监视、内存、反汇编、外设、RTOS 栈、审计、输出十一个页签；
  独立 WebUI 与 DSH 面板共用同一份内核会话（`services/elab/debugsession.py` / `gdbmi.py`）。
- **P1 持久化**：断点与监视落盘 `projects/<name>.debug.json`（`rev` 乐观锁），
  暂停态求值，写操作进审计；关闭固定 `monitor reset run`，不把板子留在 halt。
- **P2 外设**：CMSIS-SVD 三级懒加载、寄存器读值与字段枚举解码（`svd.py`）。
- **P3 RTOS**：ELF 里有 `pxCurrentTCB` 时枚举任务、扫描 FreeRTOS `0xA5` 栈填充，
  给出栈高水位（`rtos.py`）。
- **Agent**：新增 `elab_debug_open / control / inspect / breakpoint / wait / close`
  六个工具，与面板同源；调试 / 烧录 / 闭环 / 串口监视继续双向 409 互斥。
- **能力自描述**：`capabilities.meta.debug.features`（`watch / svd / rtos`），
  面板按它显示页签，内核过旧时自动降级。

### 探针切换

- 内核新增 `project_admin.set_probe`：只改 `debug.probe` 行、保留注释与其它字段；
  探针必须在 `elab.host.yaml` 的 `probes.list` 声明且接口文件存在。
- `capabilities.meta.probes` 下发可选探针；独立 WebUI 与 DSH 面板工程行增加探针胶囊，
  可原地切换（`POST /api/project set_probe`）。
- `atlink` 与 `dap` 同为 CMSIS-DAP，只是接口配置不同；面板「可上板」仅表示
  interface cfg 存在，不代表探针已插。

### 闭环三态

- `run/end` 新增 `verdict`：`ok / failed / inconclusive`。串口「能开但没收到约定关键字」
  记 `inconclusive`（琥珀「未验证」）；选不到口 / 打不开 / 后端不可用记 `failed`。
- CLI 退出码固定为 `0 / 1 / 2`；`elab loop` 无结论时不再打印「闭环完成」。
- 修复「没接串口却显示闭环通过」：判据缺失与环境缺失不再冒充成功。

### 文档与仓库整理

- README 重写为「定位 → 是什么 → 功能 → 怎么用」，每个功能保留 1–2 张实机截图。
- 新增教程 04（调试面板）与 05（DSH 插件）；CLI / 波形 / 压测报告重编号为 06 / 07 / 08。
- 删除未引用截图 `assets/cockpit-main.png`、`assets/cockpit-serial.png`。

## [DSH 插件 0.5.0] — 2026-11-03（调试工作区 · 探针胶囊 · 三态徽标）

`packages/dsh-elab-cockpit` 的次版本（npm 包版本，与内核版本独立）。

- **调试页签**：`▶|` 进入调试工作区，调用栈 / 变量 / 寄存器 / 断点 / 监视 / 内存 /
  外设 / RTOS 栈 / 审计 / 输出，按 `capabilities.meta.debug.features` 显示。
- **探针胶囊**：工程行可直接切换 atlink / dap / stlink / jlink，
  走 `POST /api/project set_probe`。
- **三态徽标**：「通过 / 失败 / 未验证」与独立 WebUI、CLI 同源。
- **版本**：默认下载内核 `3.0.0` → `3.1.0`。

## [V3.0.0] — 2026-11-02（串口自定义发送组件 · 窄栏一致性收尾 · 仓库整理）

主仓大版本：内核 `COCKPIT_VERSION` 与 `services.elab.__version__` 升到 `3.0.0`，
插件默认下载内核版本同步为 `v3.0.0`。

### 串口自定义发送组件（M1–M3）

- **内核**：新增 `services/elab/serialwidgets.py` —— 加载 / 校验 / 渲染
  `projects/<name>.widgets.json`，支持参数模板、`send` / `delay` / `wait` 步骤、
  `repeat` 固定节拍与 `rev` 乐观锁；`cockpit/server.py` 增加 5 个组件端点
  （清单 / 预览 / 执行 / 任务状态 / 停止），与串口监视共用同一条发送路径。
- **工具层**：DSH 窄栏与独立 WebUI 右侧栏使用同一组组件 —— chip 行 → 参数 →
  服务端预览 → `▶ 发送` / `↻ 周期` / `❚❚ 暂停任务` / `▶ 继续任务` / `■ 停止任务`；
  全部走 loopback ICD，工具层不 import 内核源码。
- **实机**（STM32F411CEU6 / COM10）：周期任务实测 `运行中 · 第 35 轮 · 280 B`，
  板子回 `PONG:7`；暂停 / 停止即时生效，人点停止即 `cancelled`。
- **测试**：`tests/test_serialwidgets.py` 覆盖加载、校验、渲染、预览、单条执行与任务状态。

### 面板修复

- **「行」视图跟随**：跟随 effect 依赖改为数组引用 + 跟随开关，移除 `onScroll` 反推；
  行缓冲封顶 2000 行后仍持续贴最新行，暂停 / 恢复即时生效。
- **波形视图**：不再参与文本跟随，避免窄栏内容溢出时把「全部 / ＋新建面板 / 通道绑定」
  整行滚出可视区。
- **选中态白块**：页签、通道芯片与组件 chip 改用 `--elab-btn-primary-bg` + 场内文字色
  + accent 描边 + 加粗，任意主题下都分得出选中项。
- **紧凑布局**：移除「发现未接入工程 / 一键适配」横幅与空态说明，重点回到档位与通道。

### 仓库整理

- 删除临时产物、Python 缓存与未引用截图；文档按四类归档，插件 README 用真实 DSH
  宿主截图重写（行 / 波形 / 参数预览 / 运行 / 暂停 / 停止）。
- **退役插件镜像仓分发链路**：删除 `.github/workflows/publish-plugin.yml` 与
  `scripts/mirror-plugin.ps1`；插件市场与 npm 直接取本仓 `packages/dsh-elab-cockpit`
  子目录，`plugin-v*` tag 仅记录版本、不再触发任何分发工作流。相关文档与发版 skill
  同步改写，历史设计文档标注「已退役」。
- **维护链路简化（单仓单标签）**：确认没有用户/渠道依赖「仓库根即插件」后，标签
  只保留内核 `vX.Y.Z`（插件自动下载内核归档依赖它），停用 `plugin-v*`；插件版本
  以 `package.json` / npm / `CHANGELOG.md` 为准，插件单独发版不再打 tag。
  架构文档不再固定插件版本号，减少逐版同步。

## [DSH 插件 0.4.0] — 2026-11-02（串口发送组件 · 波形与跟随修复 · README 重写）

`packages/dsh-elab-cockpit` 的次版本（npm 包版本，与内核版本独立）。

- **组件行**：工程 `projects/<name>.widgets.json` 的 chip、参数表单、服务端预览、
  单条发送与周期任务（暂停 / 继续 / 停止）进入窄栏，与独立 WebUI 同源同语义。
- **修复**：行视图跟随（封顶后仍贴底）、波形视图贴底滚动遮挡通道绑定、页签 / CH
  芯片白块。
- **README**：6 张真实 DSH 宿主截图；`screenshots.json` 同步；安装、自动准备、
  组件协议、实机数据与排障全部重写。
- **版本**：默认下载内核 `2.1.0` → `3.0.0`；`package.json` 补 `repository`。

## [DSH 插件 0.3.1] — 2026-11-01（上架插件市场 · 实机波形教程 · 面板两处修复）

`packages/dsh-elab-cockpit` 的补丁版本（npm 包版本，与内核版本独立）。

- **实机波形教程**：插件 README 新增「上手流程：从芯片的正弦波看到波形可视化」——
  编译 / 烧录 / 调试校验 / 串口行视图 / FireWater 波形五步，每步一张同一次真机运行的
  原始截图；截图统一入库到 `packages/dsh-elab-cockpit/assets/`（README 与市场展示同源）。
- **示例固件** `examples/STM32F411CEU6`：`StartTask02` 新增 100 Hz 采样、0.5 Hz 正弦
  输出（FireWater 协议 `0.707\r\n`）。不用 `printf`：myUSART 任务栈只有 512 B，100 Hz
  输出实测数秒后 HardFault；改用 16 B 缓冲 + `fputc` 逐字节发（自带互斥），且
  newlib-nano 未开 `-u _printf_float`，小数按毫值拼装。
- **面板修复**：`run/start` / `run/step-enter` 时进度条归零 —— 上一轮编译的
  「53/53 Linking C executable」不再残留在本轮调试/串口通道；`run/end` 主动断流后同样
  复位 `busy`，「跑完一次按钮永久变灰」彻底修掉（`cockpit-service.test.mjs` 已加密断言）。
- **市场展示**：新增 `screenshots.json` + `assets/`（5 张真机截图），`files` 清单补
  `README.md` / `screenshots.json` / `assets`，补 `keywords` 与 `icon`；
  上架投稿文件备份在 `packages/dsh-elab-cockpit/docs/dsh-market-submission/`。

## [V2.1.0] — 2026-11-01（DSH 窄栏驾驶舱 · 串口工作区 · 芯片插件市场）

V2.1.0 把 V2.0 的闭环能力**装进 DSH 右栏**，并把串口从"看输出"升级为
"人机同源的可视化工作区"。同一个 elab 内核，三种入口（CLI `elab` / 独立驾驶舱
`:8333` / DSH 面板）共用同一套 ICD 与事件流，工具层与内核之间只有 loopback HTTP。

### DSH 插件（`packages/dsh-elab-cockpit`）

- **窄栏驾驶舱**：`main / domain / app / adapters` 分层迁移（批 1–3），只注册
  `sidebar.right.pane.tab` 一个槽位；按容器宽窄/中/宽三档自适应，可见性驱动
  SSE 断开/续传，失败即中断（不自动重试）；`boundary.test.mjs` +
  `verify-client-contract.mjs` 守分层与槽位契约。
- **内核自描述消费**：`capabilities.meta` 缺失即提示内核过旧；步骤标签、三档
  计划、串口 views/formats/eols/decoders 全部由内核下发，插件内置默认只是兜底。
- **17 个 `elab_*` agent 工具**：看（status/log/cancel）、闭环（build/triple/loop/
  step/preview）、工程与包（adapt/pkg）、串口（起停/读写/等待/解码/录制）。
- **适配状态机 + skill 桥**：unbound/discovered/adapting/bound 的 banner；
  一键适配只生成 `projects/<name>.yaml`，业务工程零改动。
- **设置视图（整幅覆盖）**：芯片插件市场 + 芯片包管理（搜索/安装/启用/卸载），
  刻意不做成新槽位（槽位契约不变）。
- **双入口单实例**：面板可同时出现在原生右栏与底部工作台 —— 事件端口按
  `(run, sessionId)` 复用同一条 `/elab/events`（引用计数 + 可见性取并集），
  关一个入口不断另一个，不再各占一条上游 SSE 槽位。

### 串口工作区（P1–P3.5）

- **常驻监视会话**（`serialmon`）：进程内单例 + 按钮显式关闭 + 读线程自愈
  （异常即收摊，绝不带着死口挂着）；agent 租约 `lease_s` 到期自行释放，
  "agent 忘关"不会把串口占死（N5）。
- **字节为真值**：RX/TX 同构入字节环（`epoch` 连接纪元、`gap` 覆盖计数、`paused`
  暂停入环仍继续读口）；行文本只是字节流的投影。行 / 字节 / 终端 / 波形四视图，
  字节页可切 HEX / ASCII / UTF-8 / GBK。
- **显式录制（K5）**：**有界** 5 MiB，到顶停录并标 `truncated`，落 `.jsonl`。
- **会话级共享解码（P3.5）**：`decoder` 是**会话属性**，RX 入环时增量解码——
  帧环 1024 帧、`dec_seq` 单调、半帧 `dec_pending` 续解（超 64 KiB 丢弃并计
  `skipped`）；agent 的 `elab_serial_decoded` 与面板波形**同源同图**，TX 不解码，
  `gap` 只报告不抹平。
- **偏好与记忆**：端口/波特率落 `localStorage`；decoder 跨会话记忆（`open`
  透传 decoder，打开后第一批 RX 即解码）。
- **可关闭共享解码**：波形下拉新增「本地解码（关闭共享）」，人可一键回退到
  本地兜底路径（agent 侧仍可用 `decoder=''` 关闭）。

### 芯片插件市场（一切皆插件）

- **分层**：芯片知识（芯片 YAML / 厂商指纹 / 平台坑位）只住 `packs/**`；内核只认
  `pack.yaml` 协议（`elab.pkg`），不 import 包内文件、不为某厂商开分支。
- **内置 vs 外置**：`st/stm32` 为内置包（`elab pkg bootstrap` 安装）；`artery/at32`
  为外置示例仓库，只经市场索引登记。包与包相互独立，一次仅启用一套适配包，
  本地可存放多套按需切换。
- **零服务器市场**：`market/index.json` 只记 name/version/source/sha256/requires/
  license；`elab pkg` 全命令集（search / install / bootstrap / list / activate /
  remove / update / verify / index），`pkg index --check` 在 CI 拦索引漂移。

### P1 收口（回放 / 数据面 / 装配 / 漂移复探测）

- **波形回放器**：录制 JSONL 可在面板中纯前端回放（按 `seq/t_us` 重建时间轴、
  可拖动进度与倍速），只读且**不走 sessionId**，回放与实时互不干扰。
- **RawData 数据面补齐**：字节页 TAB 行尾、发送历史（`localStorage`
  `elab.serial.send.history` ≤50 条）、文件发送（上限 2000 行）、HEX 逐字节
  着色（`ctl/del/print/high/pad` 分类，全部用主题令牌）。
- **DSH 面板日志导出**：`EvidenceTail` 一键导出当前日志尾为纯文本（与独立
  驾驶舱同一导出语义）。
- **`cockpit/profiles/*.yaml` 槽位装配**：内核 `_profile_summary()` 解析后经
  `capabilities.meta.profile` 下发，前端 `workspaces.ts` 据此重排/裁剪右列
  Tab 与项目工具启停 —— 换一套装配 = 加/改一份 yaml，业务代码零改动。
- **`elab skill --adapt`**：生成适配 skill（`skills/elab-adapt/SKILL.md` 并镜像到
  DSH 发现路径 `.agents/skills/elab-adapt/SKILL.md`），E1–E6 证据分级与
  status 语义随包内真相一起下发。
- **适配 drift 复探测**：`POST /elab/api/adapt` 新增只读 `action=check`，
  面板适配 banner 显示「配置一致 / 工程已漂移 / 配置缺失」徽标与「复探测」按钮。
- **`tests/test_adapt.py`**：10 例覆盖探测（A/B 两类工程合同）、T3 拒写、
  written→identical→check、hand-edited 人工接管保护（`--force` 留 `.bak`）、
  未匹配芯片拒写、atwp 波特率漂移 → `drift`。

### 文档

- README 重写**项目定位（一个内核三种入口）/ 使用流程 / DSH 面板五步 / 17 工具总表 /
  共享解码**，并更新已知限制与限制边界。
- 新增 [docs/requirements/需求对照与改进.md](docs/requirements/需求对照与改进.md)：逐项对照驾驶舱 R1–R10、
  插件目标与非目标、串口 P1–P3.5、市场 R1–R4，并给出 P0/P1/P2 backlog
  （P0/P1 已全部收口，P1 证据见 §5）。

### 质量门

- 插件门禁 **99 用例全绿**（含 `boundary.test.mjs` 分层守卫、主题硬规则、
  双入口 SSE 复用、客户端契约）；内核 `unittest` 全绿（`tests/test_serialmon.py`
  **44 例**、`tests/test_adapt.py` **10 例**）。

## [V2.0.0] — 2026-10-08（OTA 平台化 · 双槽 A/B Bank · 组合工程）

V1.0.0 交付的是"闭环工作链"（build / flash / debug / monitor / CI / 事件流 / 驾驶舱）；
**V2.0.0 在其上把 OTA 从"单点能力"升级为"平台能力"**，并以 STM32F411CEU6 完成
全链路实板验收：

- **OTA 组件化**（`components/ota`）：`core/` 场景层芯片无关、`port/<platform>/`
  平台层（flash HAL / Jump / 按键 / 复位）—— boot 侧 `OtaBootFlow`、APP 侧
  `OtaAppHook`（串口扫 `!` 复位进 boot）。参考实现 `examples/STM32F411CEU6`（APP）
  与 `examples/F411CEU6_BOOT`（boot），含上位机 CLI 与驾驶舱工具页可视化。
- **双槽 A/B Bank + 坏固件自动回滚**：bank 记录 append-only（20B/条 + CRC32，
  存状态扇区上半段）；升级完成后 trial 试运行（**先减并落盘再跳**，3 次上电耗尽
  → `=== ROLLBACK ===` 回老槽）；APP 心跳第 3 次 `OTA_Confirm()` 晋级（幂等）；
  metadata `0x02` 防回滚（设备版本 ≥ 固件版本拒收）；`0x17/0x25` 版本查询
  （自迭代判据）。**实弹四件套真机全绿**：正常升级 / 坏固件回滚（CRC 合法但
  Reset 向量劫持 → 3 周期挂死 → 自动回滚 → 老固件心跳恢复）/ 版本决策同版 skip /
  槽位交替（openocd 直读 bank 记录：active 0→1→0）。实弹还抓出并修复
  **EraseRange 双语义潜伏 bug**（向上对齐误用于整片擦除 → S4 含 Reset 向量永不擦
  → 0xFFFFFFFF 劫持=按位与空操作 → 坏固件"复活"；新增 `EraseRangeFull` 向下对齐）。
- **组合工程（约束 C35）**：chips yaml 一字段 `ota_layout.boot_project` ——
  `elab build -p f411` 自动**级联构建** boot（C1）；boot 烧录走 **md5 指纹台账**
  （`--reflash-boot` 强制），日常 app 迭代 boot **字节级零触碰**（C2/C3 冻结策略）；
  驾驶舱工程轨把 boot 子工程**嵌在宿主卡正下方**（缩进 + 连接线 + 可收起披露组）
  并显示 OTA 双槽与冻结状态（C4）。
- **分区表单一事实源**：`chips/*.yaml` 的 `ota_layout:` 节 → 构建期生成
  `ota_layout_gen.h` 经 `-include` 强制注入（M1/方案 A）→ `doctor --deep` 三方
  对账（yaml 分区 ↔ 烧录地址 ↔ ld ORIGIN）；`ELAB_MFPU` 下传 `-mfpu`
  （Cortex-M4F 硬浮点，f411 实测）。
- **skill 平台化**：per-chip SKILL.md **淘汰**，改为平台聚合
  （`skills/st/stm32`、`skills/artery/at32`），具体型号作为平台条目——
  新增同族芯片不再新写 skill。
- **驾驶舱 UI 重构**：工作区注册表 `workspaces.ts` 成为右列**单一事实源**
  （加 Tab/加工具零散改动归零）；工具页**可换行启动按钮行**；默认端口
  3333→**8333**（C34，避开 openocd gdb server 3333）。
- 质量门：单测 151→**209**（+boot 组合 16 例、ota_layout、flash.images 20 例），
  集成 37/37；五工程（AT32×2 / STM32F103 / F411 app+boot）全绿，
  **STM32 上板烧录/调试/OTA 全链路实板验证**（V1.0 已知限制清零）。

### OTA 双镜像烧录（约束 C33）

- **`projects/*.yaml` 新增 `flash.images` 节**：声明 `{path, format: elf|bin,
  address?, ld?}` 烧录序列 —— 一次 openocd 会话按序 program 全部镜像，末尾
  `reset run` 收尾。bin 项**强制**显式地址（M2 教训：`program app.elf` 从擦除
  粒度边界向下对齐起擦，会覆盖 Bootloader 尾部）。首个落地工程：
  `at32f421g8u7_workbench`（SguanESC 电调台架，Boot 18K + APP 44K）。
- **`build.link_channel`**（`exe_flags` 默认 / `c_flags`）：B 类 OTA 工程必须走
  `c_flags` —— inject 盖章进 `CMAKE_C_LINK_FLAGS` 并清空 EXE 通道，让业务
  bootloader 的 `string(REPLACE ...)` 防身在 elab 接管下继续生效（M1 双 -T 根除，
  零改动业务工程）。实测：boot `.isr_vector`@0x08000000、APP@0x08004800，链接行
  单份 specs。
- **doctor 镜像级内存对账**：声明 `flash.images` 的项目改按「region ⊆ 芯片物理
  范围 + flash 分区互斥 + bin address == ld FLASH 起点」校验（单镜像工程维持
  逐字节相等口径不变）。
- **debug 镜像模式跳过 gdb `load`**（同样的向下擦除风险；闭环顺序 flash 在前，
  固件已在位）。
- **builder 校验声明镜像存在性**（缺席即 WARN，build 阶段暴露而非烧录时）。

### 修复

- **`elab adapt` 输出能力探测漏报**：只认 `__io_putchar` 与 `{` 同行的定义，
  WorkBench 生成代码的 Allman 风格（`{` 换行）被误判为"无输出能力"→ 错误放弃
  生成 monitor 判据（实测 `at32f421_int.c:279`）。现两种 C 风格均识别。
- **debug 步骤的误导性失败（约束 C34）**：驾驶舱旧默认端口 3333 与 openocd gdb
  server 冲突——端口被占时 openocd 静默退出，`_wait_port` 只测 TCP 可连导致 gdb
  连到 HTTP 服务上满屏 packet error。修复：① 驾驶舱默认端口改 **8333**；
  ② `flash.py` 检查 openocd 进程存活，占用时明确报错并给出排查命令。

### 变更

- **兼容性专项工程移出仓库**：`at32f421g8u7_workbench`（外部 BLDC 电调 OTA
  双镜像工程，用户另有备份）完成 C33 全链路验证后按用户要求移出——删除
  `examples/AT32F421G8U7_WorkBench/` 与接入 yaml，CI matrix 恢复三工程。
  C33 框架能力（flash.images / link_channel / 镜像级对账 / debug 跳 load）全部
  保留并由 20 例单测守卫。验证实录：boot `.isr_vector`@0x08000000 /
  APP@0x08004800、芯片 Flash 与 bin 逐字节一致、guard 592 文件零改动。

### 测试

- 新增 `tests/test_flash_images.py` 20 例（plan 校验 / 双镜像命令构造 / 镜像级
  对账 / putchar 探测）；新增 `tests/test_boot_combo.py` 16 例（boot 组合工程
  resolve / 冻结决策 / 台账与 _samefile）与 `tests/test_ota_layout.py`（分区表
  下传与对账）；全量回归 **209 单测 + 37 集成** 全绿。

---

## [V1.0.0] — 2026-10-05（首个正式发布）

**一套工具链 + 一套流程，驱动不同芯片的编译 / 烧录 / 调试 / 串口闭环 —— 业务工程源码零改动。**

V1.0.0 是 elab-Flow 的第一个正式版本：八层架构（L0 芯片卡 → L3 CLI → L5 CI →
L6 事件流 → L7 驾驶舱）全部贯通，三个真实工程（AT32 两个 + STM32 一个）接入并
完成上板验收。零第三方依赖 —— Python 侧仅标准库，前端产物已入仓（运行时不需要
Node）。

### ✨ 功能总览

**接入与构建（L0–L2）**

- **YAML 驱动接入**：一个 `projects/<name>.yaml` 接入一个工程；芯片参数
  （`chips/*.yaml`）声明一次全局复用。
- **两类图形配置器工程的原样接入**（约束 C1/C2 的技术支点）：
  - A 类（STM32CubeMX）：`-DCMAKE_TOOLCHAIN_FILE` 接管工具链 + inject 在
    `project()` 之后"**补回来**"（`-lm`、`.elf` 后缀等）；
  - B 类（AT32 WorkBench）：工具链行内 `include()` → inject "**抢回来**"
    （重置 `CMAKE_C_FLAGS`、清链接旗标）。
- **确定性适配器（`elab adapt`）**：扫描图形配置器导出的工程 → 生成接入 YAML
  （probe / write / check / verify 四段式）；人工接管的文件**绝不覆盖**（A7 保护）；
  **UI 一键适配**（probe 只读在前 → write 落盘 → 卡片自动出现，写入后服务端
  热重载 Config，约束 C29）。

**闭环与 CLI（L3）**

- **五步闭环**（`elab loop -p <name>`）：`doctor → build → flash → debug --verify
  → monitor`，三个工程实测全绿（含上板烧录 `** Verified OK **`、断点自检、
  串口闭环命中）。
- **串口闭环判据引擎**（`elab monitor`）：`close_on` / `fail_on` / 静默超时 →
  `ok / failed / inconclusive` 三态；`failed` 必须有正面失败证据；`fail_on`
  对整缓冲区绝对优先（防"报活即崩"被掩盖）；`judge()` 为纯函数、38 例离线单测。
- **串口手写通道**（`elab serial`，M3-b）：无状态往返（open→write→read→close），
  与闭环天然串行；CLI 与驾驶舱共用同一份实现。
- **只读命令预览**（`elab run/loop --dry-run`、`GET /api/plan`）：`--clean` 的
  删目录副作用显式标出（约束 C26：预览与实跑只有一份命令构造）。

**CI（L5）**

- **本地与云端同源**（K9）：本地 `elab ci` 与 GitHub Actions 共用同一份
  `ci/matrix.yaml`。三个 job：`host-gate`（三工程编译，云端已验证全绿）、
  `onhw-gate`（上板步骤，self-hosted 门控）、`web-dist-guard`（前端产物一致性）。
- 产物路径由 `elab ci --json` 的 build 步骤**自报**（约束 C22）—— 接入新工程
  **无需改 workflow**；门禁绿却零产物 → `exit 1`（C23）。

**事件流（L6）**

- `elab run --emit-events` 把每步写成**只追加的 JSONL 事件流**（每 run 一个
  文件、`seq` 全局单调、**单写者** C17）；`serial/*` 域事件链
  （open → line → close → closed-loop）把"串口到底说了什么"落档。
- SSE 推送：`proc/*` 100ms 合并、背压丢弃**留痕**（`stream/overrun`，C25）、
  控制帧绝不丢（C26）、SSE 合并判据只用 `is_batched`（C24 —— 实测事故的反向修复）。

**驾驶舱（L7）**

- 三列布局：工程轨（YAML 卡片 + 芯片卡 + 一键适配面板）→ 阶段轨（流水线状态带、
  内存占位取自 `.map`、产物、零改动守卫、阶段账本）→ 证据轨（构建/烧录/串口
  三合一实时日志，环形缓冲 + 命令式 DOM 追加，上万行不卡）。
- **单步执行 = 独立按钮**（C30）：阶段轨一排六颗；证据轨各 Tab 内对应按钮；
  可用性与置灰理由同源 `card.steps[id].ok`。**「跑全闭环」显式传步序**，
  空闲骨架与按钮同源。
- **串口 Tab 常驻监视**（C31，serialmon）：「打开监视 / 关闭监视」—— 读线程
  异常自愈、单例一键关闭、写通道路由进会话；输出只活服务端环形缓冲
  （`seq` 增量 + `gap` 丢行报告）+ 前端 600ms 轮询，**不进事件流也不落留档**。
  监视与闭环双向 409 互斥、指名道姓。
- **TX/RX 独立留档**（C28）：`serial-console.jsonl`（有上限、会滚动、原子替换），
  界面进工程/起闭环时按工程回填最近 60 条。
- **桌面一键启动**：仓库根 `cockpit.cmd` + 桌面快捷方式（图标 `cockpit.ico`）。
  幂等（已在跑只开 UI）；UI 走 **Edge `--app` 独立窗口**（无地址栏、任务栏独立
  图标，观感即原生应用且零依赖），Edge 缺失回落默认浏览器；裸 TCP 探测不受
  系统代理/TUN 影响；**stdio UTF-8 守卫**（C32 —— 修复"双击起服务后 UI 不弹"）。
- 真浏览器验收：日志实时滚动、页面与控制台零报错、契约版本先校验再渲染。

### 📜 设计约束（本仓库的"为什么"）

[docs/design/设计约束.md](docs/design/设计约束.md) 收录 **C1–C32** 共 32 条硬约束，每条都附"为什么"与（多数情况下）
一次真实事故。精选：

| # | 一句话 |
|---|---|
| C17 | 事件流**单写者**：只有 `elab run --emit-events` 写，其余一律不碰 |
| C22/C23 | CI 不写死产物路径；门禁绿却零产物 → 红 |
| C24–C26 | SSE 合并只认进程输出；背压丢弃留痕；控制帧绝不丢 |
| C28/C31 | 手写留档、常驻监视输出都**不进事件流**（两条道互不污染） |
| C29/C30 | 适配写入后热重载 Config；「跑全闭环」必须显式传步序 |
| C32 | stdout 被重定向 + GBK 区域编码会崩 CLI/服务 —— 包入口统一守卫 |

### ✅ 验收证据（仓库内可复核）

- 单元测试 **151/151**：`python -m unittest discover -s tests -p "test_*.py"`（约 35s）
- 后端集成 **37/37**（真起服务、真编译）：`python -m unittest tests.it_cockpit_server`（约 1min）
- 上板验收：`at32f421g8u7` 五步全绿（烧录 Verified OK / 断到 `main.c:103` /
  串口 2.6s 命中 `[alive]`，**无需 `--reset-port`**）
- GitHub Actions：`host-gate` 在 `ubuntu-latest` 全绿（§8.1）
- 前端产物一致性：重建后 `git diff --exit-code cockpit/web/dist/` 零差异

### ⚠️ 已知限制（诚实清单）

- STM32 上板烧录/调试**未验证**（本机只有 AT32 板；命令已生成、只差 target cfg）
- `onhw-gate` 需要 self-hosted 探针（云端编译门禁不受影响）
- SVD 在 IDE 中实际加载未实测
- 驾驶舱 `profiles/*.yaml` 插件化装配（M4）、`elab skill --adapt`（M5.5）未实现
- 常驻监视的实时流只活服务端环形缓冲 + 浏览器本地缓冲（重启即失 —— 它是
  "看"，不是"证据"；要证据走闭环 monitor 步骤）

### 📦 从源码运行

```bash
git clone git@github.com:xkk6663/elab-flow.git
cd elab-flow
python -m cockpit.server        # → http://127.0.0.1:3333/（Windows 亦可双击 cockpit.cmd）
elab doctor_deep --all          # 或 ./elab …（MSYS）/ elab.cmd …（cmd）
```

要求：Python ≥ 3.10（仅标准库；3.12 / 3.13 实测）；可选：CMake + Ninja + ARM GCC 工具链 +
openocd（上板闭环用）。前端运行时不需要 Node（`dist/` 已入仓）。

---

## [0.x] — 2025-09 ~ 2026-10（开发期）

M0–M5.6 里程碑的演进史见 `docs/design/技术方案_闭环驾驶舱.md`（§20 实现记录，含每轮
真实事故与修复）与 [docs/design/设计约束.md](docs/design/设计约束.md) 约束表 —— 本仓库把"踩过的坑"当作一等公民文档化。
