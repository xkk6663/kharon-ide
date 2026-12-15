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

1. **骨架只带源文件**：能在另一台机器上 `git clone` + 一条命令重建出来的，就不入库。所以骨架里没有 Zephyr 源码（1.1 G）与 SDK（1.4 G）。
2. **骨架落盘永不覆盖**：`kharon examples --init` 的判据只有一条——目标文件已存在就跳过。不删、不改、不合并。工作区一旦是用户的，内核就不再有写它的权力，只有"补缺"。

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

## 7. 一句话总结

> **发布仓只有 `kharon-ide`（内核 + 插件 + 骨架），芯片差异在包里、工具链在 provider 里、命令是唯一能力面；
> 你的工作区由骨架复制而来，永不入库；平台版本只钉在 `west.yml` 一处。**
