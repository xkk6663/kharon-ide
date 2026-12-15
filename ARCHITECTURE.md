# Kharon 边界与约束

> 这份文档回答一个问题：**再加第 2 颗、第 20 颗芯片时，代码该长在哪、归谁管、什么绝不入库。**
> 结论先写：**只有一个仓（`kharon-ide`）**，它装内核 + 插件 + 默认工作区骨架；
> **你的工作区不入库**，由骨架复制而来。

---

## 1. 三块东西，三条边界

```text
kharon-ide/                          ← 唯一的仓：产品 + 发布
├── services/elab, services/kharon   ← 内核：编排、判据、provider、bootstrap、examples
├── cockpit/                         ← Web 驾驶舱（HTTP ICD + SSE）
├── packages/dsh-kharon-cockpit/     ← DSH 插件：右栏面板 + MCP 桥 + 本地点端
│   └── zephyr-workspace-exp/        ← 默认工作区骨架（随包发布）
├── packs/official/zephyr/           ← 芯片适配包（board target / 烧录 / 串口 / 判据）
├── providers/official/              ← 工具链 provider（SDK / gcc / cmake / ninja / openocd）
├── assets/shots/                    ← README 用的实机截图
└── kharon.cmd                       ← CLI 入口
              │  `kharon examples --init`（只写不存在的文件）
              ▼
../zephyr-workspace/                 ← 你的工作区：不入库，不进任何仓
    ├── applications/  kharon-boards/  elab-app-common/  kharon-manifest/
    └── zephyr/ modules/ bootloader/ build/ .west/ .kharon/   ← 全部由工具生成
```

| 边界 | 谁写 | 谁读 |
|---|---|---|
| 内核 / 插件 / 包 / 骨架 | 维护者（发布仓） | 用户、agent |
| 工作区里的工程与板级 | **用户** | 内核（递归发现 `applications/**` 与 `kharon-manifest/products/**`） |
| `zephyr/` `modules/` `build/` `.west/` | `west update` / `bootstrap` / 编译器 | 内核 |

---

## 2. 五条不变量（破了会怎样）

| # | 不变量 | 破了会怎样 |
|---|---|---|
| I1 | **内核不认识具体芯片**：芯片差异只在 `packs/**`，工具链差异只在 `providers/**` | 接一颗新芯片要改内核源码，从此不可能"一句话配置" |
| I2 | **依赖单向**：应用 → 公共层 → 板级 → 平台；工具只作为使用方，绝不反向依赖应用 | 出现环，任何一处改动都要全仓联编 |
| I3 | **命令是能力，界面是视图**：面板每个按钮背后必须有一条 CLI / MCP 等价物 | agent 与脚本被挡在门外，只剩"人肉点" |
| I4 | **平台只钉一份**：Zephyr 的版本事实只有 `kharon-manifest/west.yml`（`revision` 与 `zephyr.commit` 两处同值） | 各工程各写一份版本，半年后互相编不过 |
| I5 | **产物与机器状态不入库**：`zephyr/` `modules/` `build/` `.west/` `.kharon/` `kharon.local.yaml` | 仓库从"源码"退化成"网盘" |

由此推出的两条操作规则：

1. **骨架只带源文件**：能在另一台机器上 `git clone` + 一条命令重建出来的，就不入库。所以骨架里没有 Zephyr 源码（1.1 G）与 SDK（1.4 G）。门禁：`repo.large_file`。
2. **骨架落盘永不覆盖**：`kharon examples --init` 的判据只有一条——目标文件已存在就跳过。不删、不改、不合并。工作区一旦是用户的，内核就不再有写它的权力，只有"补缺"。

> I1 / I4 / I5 已落成**门禁**（`python scripts/constraints_check.py`，CI 必跑），
> 不必靠评审记忆去守。规则名与文字的对应关系见 [§7 门禁](#7-门禁哪些约束已经不用嘴说)。

---

## 3. 分层与归属

| 层 | 放什么 | 绝不放什么 | 仓 |
|---|---|---|---|
| 入口 / 清单 | `kharon-manifest/west.yml`（钉 commit + 模块闭包） | 任何源码、任何二进制 | 骨架 |
| 平台 | 上游 Zephyr + 模块闭包 | 业务代码、板级 overlay、产品配置 | 工作区（`west update`） |
| 板级 | 自研板的 `board.yml` / DTS / pinctrl / defconfig | 应用逻辑、产品 `prj.conf` | 骨架 → 工作区 |
| 公共层 | 跨工程复用的**能力**（`store` / `ota_engine` / `breath_sync`） | 只有一个用户的东西 | 骨架 → 工作区 |
| 应用 | 一个工程一个目录：`CMakeLists.txt` / `prj.conf` / `app.yaml` / `src/` | 复制来的板级、复制来的公共层、别人的工程 | 工作区（不入库） |
| 芯片包 / provider | board target、烧录方式、串口、闭环判据；工具链声明 | 产品源码 | 发布仓 |
| 文档 | 教程、约束、判据、实测证据 | 可执行源码 | 发布仓 + 骨架 |

应用目录的写法与"什么时候才允许上提到公共层"，见
[`packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md`](packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md) 的**架构约束 C1–C8 与开发规范**（那份文件是工作区里的第一读者视角，这里只讲仓边界，不重复）。

---

## 4. 一个工程的生命周期

```text
骨架 applications/_template
   │ 复制
   ▼
applications/<family>/<app>/ + products/kharon/<product>.yaml
   │ kharon run -p <product> --dry-run   ← 零副作用看命令
   │ kharon run  -p <product> --steps doctor,build,report
   │ kharon run  -p <product> --steps flash,debug_verify,monitor
   ▼
证据（verdict + 日志行）──► 面板与 agent 看同一份
```

三条硬要求：

1. **命令不进文档，进产品 yaml**：`chip` / `build` / `flash` / `serial` / `monitor.close_on` 是唯一事实源，文档只解释它。
2. **闭环判据必须证明"主循环还活着"**：`close_on` 认心跳行（`t=N s ...`），不认启动横幅。
3. **判读以 `verdict` 为准**：`monitor` 没命中会落 `inconclusive`，不计通过；`ok` 布尔值不是结论。

---

## 5. 什么不进 git

门禁：`repo.tracked_artifact`（按 git 索引判定，不看工作区里有没有被忽略的文件）、
`repo.large_file`（>1 MiB 的非文档资产）。

| 类别 | 位置 | 归宿 |
|---|---|---|
| `zephyr/` `modules/` `bootloader/` | 工作区 | `west update` 重建（~1.1 G） |
| `build/`、`*.elf` `*.hex` `*.bin` `*.uf2` `*.log` | 工作区 | 每次编译重生成 |
| `.west/` `.kharon/` | 工作区 | `west init` / `bootstrap` 生成 |
| `kharon.local.yaml` `host.local.yaml` | 工作区 / 发布仓根 | 本机绝对路径，模板入库 |
| 用户自己的 `applications/**` | 工作区 | **不入库**：那是用户的工程，不是产品 |
| 截图 / 抓包 / APK / 中间脚本 | — | 需要的进 Release 附件或文档，不进源码仓 |

仓库根只保留：`README.md`、`ARCHITECTURE.md`、`.gitignore`、`assets/shots/`（README 截图）与各代码目录。

---

## 6. 反模式（见到就拒绝）

1. **为每个应用建仓**：多一套 CI、多一个 tag、多一个门面，收益为零（2026-12-03 试过 8 个，当天回滚）。
2. **把芯片差异写进内核**：`if chip == "esp32s3"` 出现在 `services/` 里，就说明该下沉到 `packs/`。
3. **面板私有能力**：只在 UI 里能做的事，等于 agent 与 CI 都做不到。
4. **应用引用应用**：要用的能力要么上提到公共层，要么承认它是私有代码并各维护一份。
5. **骨架里塞二进制**：SDK / 固件 / 抓包一进骨架，"换台机器只花一次下载"就破产。
6. **`revision: main` 当交付基线**：文档里的数字第二天就不成立。

---

## 7. 门禁：哪些约束已经不用嘴说

一条约束只要**能被机器判定**，就不该再靠人记、靠评审喊。下表是现行门禁，
全部由 `python scripts/constraints_check.py` 一次跑完（CI 的 `Constraints guard` 步骤），
失败时脚本直接打印「规则名 + 文件:行 + 修复方向」。

| 规则 | 判据 | 对应文字 |
|---|---|---|
| `repo.tracked_artifact` | git 索引里没有 `build/` `.west/` `.kharon/` `.work/` `node_modules/` `packs/installed/`、`*.elf/*.bin/*.hex/*.log/*.map`、`kharon.local.yaml` `host.local.yaml` | I5、§5 |
| `repo.large_file` | 入库文件 ≤ 1 MiB（`docs/` `assets/` 的截图除外） | §6.5 |
| `skeleton.layout` | 骨架含 README / west 清单 / `_template` 四件套 / 两个 module.yml | I5 推论 |
| `west.single_platform` | `manifest.projects[zephyr].revision` 与 `zephyr.commit` 同值且是 40 位 commit | I4、§6.6 |
| `west.pinned_module` | `pinned_modules` 每项在顶层 `projects` 里都有钉定 revision | I4 |
| `app.four_files` | 每个工程 = `CMakeLists.txt` + `prj.conf` + `app.yaml` + `src/main.c` | 骨架 C1 |
| `app.no_board_truth` | 工程里没有 `CMakePresets.json` / `boards/<板>/board.yml` / `common/` | 骨架 C1/C3、§6.4 |
| `app.portable_source` | 示例源码不出现 `DT_NODELABEL` 等板级宏与 `CONFIG_SOC_*` 分支 | 骨架 C3/C7 |
| `product.required_field` | 产品 yaml 的 `name/root/chip/build/artifacts/serial/monitor` 齐全 | 骨架 C2 |
| `product.serial_baud` | `serial.baud == 115200` | 骨架 §4 |
| `product.close_on` | `close_on` 非空、kind 合法，且不是启动横幅 | 骨架 C8、§4 |
| `app.product_pairing` | 工程目录与产品 yaml 一对一，名字与 `root` 对齐 | 骨架 C5 |
| `workspace.manifest` | 工作区自述齐全：`name`、`entry.product` 指向真实产品、`requires.west_revision` 与 `west.yml` 同值 | 工作区可分发、§2 |
| `kernel.device_literal` | `services/**` 里不对具体板名 / 芯片包名开分支（AST 比较表达式级别） | I1、§6.2 |
| `docs.relative_link` | 现行文档（索引 / 教程 / 约束 / 验收 / agent）的相对链接能解析 | 文档可导航 |

不在门禁里的，是**运行时行为**（C17–C37：事件单写者、SSE topic、探针所有权等）——
那些由 `tests/` 里的 pytest 覆盖；门禁表不重复它们。历史方案文档与 `CHANGELOG.md`
的历史条目不做链接检查：它们按当时的路径记录。

## 8. 一句话总结

> **发布仓只有 `kharon-ide`（内核 + 插件 + 骨架），芯片差异在包里、工具链在 provider 里、命令是唯一能力面；
> 你的工作区由骨架复制而来，永不入库；平台版本只钉在 `west.yml` 一处。**
