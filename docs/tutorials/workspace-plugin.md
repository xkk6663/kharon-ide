# 工作区皆插件 · 让 IDE 认识你自己的 Zephyr 工作区

> 一句话：**IDE 仓里没有你的应用，也不需要有。** 你的 Zephyr 工作区是一个"插件"——只要有 Zephyr 的指纹，
> IDE 就能发现它、编它、烧它、给它判闭环；换一块板、换一个仓、换一台机器，都不用改 IDE 的代码。
>
> 读完你能：① 说清 IDE、工作区、平台三者的边界；② 把 IDE 指到任意一个 Zephyr 工作区并验证它被认到；
> ③ 知道"发现"靠的是哪三条判据，而不是扫盘。

---

## 1. 为什么是"插件"，不是"仓库里放应用"

| 归属 | 住哪 | 谁写 | 谁读 |
|---|---|---|---|
| IDE / 内核 / 芯片包 / 工具链 provider | `kharon-ide/`（发布仓） | 维护者 | 所有人 |
| **你的应用与板级** | `zephyr-workspace/`（**不入库**） | 你 | IDE 递归发现 |
| Zephyr 树 / 模块 | 工作区里 `zephyr/` `modules/`（`west update` 生成） | 上游 | 编译器 |

推论（也是三条硬边界）：

1. **IDE 不认识具体芯片**：芯片差异是包，工具链差异是 provider。
2. **IDE 不写你的工作区**：唯一会写的两条命令是 `examples --init` 与 `chip onboard`，判据都是"目标文件已存在就跳过"。
3. **换工作区 = 换一根指针对**，不是改代码、不是 `git submodule`、不是把别人的工程塞进仓里。

---

## 2. "发现"靠三条判据，不靠扫盘

### 判据一：工作区根从哪来（高 → 低）

| 优先级 | 来源 | 写法 |
|---|---|---|
| 1 | host profile 的 `tools.zephyr.workspace` | 显式绝对路径时它就是事实；写 `${ZEPHYR_ROOT}` 时随下面几条走 |
| 2 | 环境变量 `WORKSPACE_ROOTS` | `os.pathsep` 分隔多根，第一个是默认根 |
| 3 | 环境变量 `WORKSPACE_ROOT` | 单根 |
| 4 | 历史变量 `ZEPHYR_ROOT` / `ELAB_ZEPHYR_ROOT` | **只读兼容**，老脚本不用改 |
| 5 | 登记簿指针 `.kharon/active-workspace` | `kharon workspace use <名字>` 写的「这台机器的默认工作区」 |
| 6 | 回落 | `IDE_ROOT/../zephyr-workspace`（有 `.west/config` 才算），否则 `IDE_ROOT/west` |

> 注意 `kharon ... --root` 覆盖的是 **IDE 根**（`ELAB_ROOT`），不是工作区根。指着工作区的是上面这张表。
> 环境变量是"本次覆盖"，指针是"默认"：临时切用变量，长期切用 `kharon workspace use`。

### 判据二：工程怎么被认出来

```
<工作区>/
├── applications/**            ← 有 CMakeLists.txt + prj.conf (+ app.yaml) 就是工程
└── kharon-manifest/products/**/*.yaml   ← 产品登记：命令、判据、产物路径
```

三种形态都能进，判据不同：

| 形态 | 判据 | 命令事实来自 |
|---|---|---|
| 工作区应用 | `applications/**` + `app.yaml` | `products/<ns>/<name>.yaml` |
| west 树内样例 | `zephyr/samples/**` | 现场推导，不写产品 yaml |
| 外来工程 | `find_package(Zephyr)` 或 `prj.conf` + overlay | `kharon adapt <dir>` 生成产品 yaml |

### 判据三：闭环判据在产品 yaml 里，不在文档里

`chip` / `build` / `flash` / `serial` / `monitor.close_on` 是唯一事实源。
**没有 `close_on` 的工程，`monitor` 就没有结论**（只会落 `inconclusive`，不计通过）。

---

## 3. 接一个工作区：三条路，都验证过

### A. 全新机器：用官方骨架当"示例插件"

```powershell
.\kharon.cmd examples --check            # 只读：会往工作区写哪些文件
.\kharon.cmd examples --init             # 落盘 166 个文件、6 颗芯片各一个最小工程
.\kharon.cmd examples --init --root D:\my-ws   # 指定落点（不写默认的 ../zephyr-workspace）
```

骨架里就带 **6 个可直接跑的示例产品**：`hello_f103 / hello_f411 / hello_g431 / hello_nrf52840 / hello_s3 / hello_s31`。
落完 `kharon list` 立刻能看到它们——这就是"工作区是插件"最直白的证据：IDE 一行没改。

### B. 自己的 west 工作区：把指针挪过去

```powershell
# 1) 本机路径：config/host.local.yaml（gitignored，优先级最高）
#    tools.zephyr.workspace: D:/my-ws
#    tools.zephyr.base:      D:/my-ws/zephyr

# 2) 或者不改文件，用环境变量（插件 / CI / 多工作区）
$env:WORKSPACE_ROOTS = "D:\my-ws;C:\另一个工作区"     # 第一个是默认根
$env:WORKSPACE_ROOT  = "D:\my-ws"

# 3) 判据
kharon.cmd ws -p <工程名>                 # 工作区 / 内核 / 工程 / 应用形态 / 构建 cwd
kharon.cmd list                           # 产品清单（相当于"IDE 里能看到哪些工程"）
kharon.cmd run -p <工程名> --steps doctor,build --dry-run   # 零副作用看命令
```

`ws` 的输出就是"IDE 眼里的世界"，第一次接工作区时逐行读一遍最省时间：

```
  工作区      C:/.../zephyr-workspace          来源=kharon.host.yaml
  内核        C:/.../zephyr-workspace/zephyr   4.5.99
  工程        C:/.../applications/stm32f4/hello_f411
  应用形态    standalone —— 独立应用
  可用链      west build（三形态任一）
```

### C. 外来工程：让它变成"有判据的插件"

```powershell
kharon.cmd adapt D:\vendor\demo_board      # 识别 find_package(Zephyr)/prj.conf/overlay → 生成产品 yaml
kharon.cmd run -p demo_board --steps doctor,build
```

`adapt` 会在源码里找 `__io_putchar` 一类的输出实现，找到才生成 `close_on`；找不到就写一段注释说明"没判据"，
不猜、不硬凑——**宁可 `inconclusive`，也不给假 `ok`**。

---

### D. 一台机器管多个工作区：登记一次，一条命令切换

```powershell
.\kharon.cmd workspace add D:\my-ws --name my-ws     # 登记（不动当前）
.\kharon.cmd workspace add ..\zephyr-workspace --name default
.\kharon.cmd workspace list                          # * 标出当前工作区
.\kharon.cmd workspace use default                   # 切回默认骨架
.\kharon.cmd workspace current                       # 根 + 来源（env / 指针 / 回落）
.\kharon.cmd workspace remove my-ws                  # 摘掉登记（当前的话指针一并清空）
```

- 登记簿 `<IDE_ROOT>/.kharon/workspaces.json`、指针 `.kharon/active-workspace`，都是机器状态（不入库）。
- **生效范围**：CLI / 脚本下一条命令就换；驾驶舱与 DSH 的根在进程启动时固化 → 换实例或重启。
- `use` 一个没登记过的路径会顺手登记；工作区自述写在 `kharon-manifest/workspace.yaml`
  （`name` / `description`），`add` 不带 `--name` 时就用它。

**分发与拉取**（把整个工作区推给别人，或从别人那里拉一份）：

```powershell
.\kharon.cmd workspace pack --out my-ws.zip      # 只收 src/清单，产物与本机配置一律不进包
.\kharon.cmd workspace pull my-ws.zip --use      # 只写不存在的文件；版本不一致只告警
.\kharon.cmd workspace init D:\new-ws --use      # 从零开始：落官方骨架（6 个示例）
```

- 包里的 `kharon-manifest/workspace.yaml` 是**工作区自述**：`name` / `description` /
  `entry.product`（拉下来第一条命令跑哪个）/ `requires.west_revision`（平台版本）。
  源里没有就只往包里生成一份，**不回写**你的工作区。
- 拉完 `pull` 会自动登记；平台版本不一致时提示 `bootstrap --pinned` 对齐，不静默升级。
- 也可以直接 `git clone` 别人的工作区仓，再 `kharon workspace add <目录>` ——
  「工作区不入库」指的是**发布仓**不收用户工程，不限制用户自己给工作区建仓。

**面板入口**（同一条登记簿，不用记命令）：

- Web 驾驶舱：顶栏 **工作区**（首屏工作区树用右下角悬浮的 **工作区** 按钮）→ 选路径（浏览…弹出系统目录选择框）/ 登记并切换 / 导入示例到这里 / **扫描附近工作区** / 拉入 zip；
- DSH 面板：设置 → Kharon 开发环境 → **工作区** 卡，操作同上。
- 想让新工作区**马上能用**：点 **在新端口打开**。它会给这个工作区起一台独立驾驶舱
  （自动挑 8340–8399 空闲端口，同一工作区复用已有实例），返回的 URL 直接打开即可；
  这比"重启当前实例"干净，也不会让 run 登记簿处于半新半旧的状态。
- 界面同样会明确提示：切换只改本机指针，**正在运行的驾驶舱/DSH 要重启内核才换根**
  （或者用上面的"新端口打开"）。
- 「扫描附近工作区」默认扫 IDE 根父目录与 `~/kharon-workspaces`；要固定自己的搜索范围，
  设 `WORKSPACE_SEARCH_ROOTS`（pathsep 分隔），面板与 MCP `discover` 都认它。
- 登记簿默认写 `<IDE_ROOT>/.kharon/`；如果 IDE 装在只读位置（受管安装 / 插件目录），
  会整体回落到 `KHARON_STATE_DIR` 或 `%LOCALAPPDATA%/kharon`，读写不混用。
- 「检查一下这个路径」= `kharon workspace add` 前的体检：面板列表显示 apps/products，
  MCP `workspace(action=inspect)` 还会带上 `workspace.yaml` 的入口工程与版本钉。

**给 agent 的入口**（MCP，与上面同一条登记簿）：

```text
kharon_workspace(action=discover, roots=["D:/work", "~/kharon-workspaces"], depth=3)  # 只读扫描 .west/config
kharon_workspace(action=inspect, path="D:/work/my-ws")
kharon_workspace(action=register, path="D:/work/my-ws", use=true)                    # 登记 + 切换指针
kharon_workspace(action=import, path="D:/new-ws")                                    # 落示例骨架（L3，写盘）
```

返回里的 `restartRequired` / `hint` 就是"切换不等于当前 daemon 换根"的提示；
agent 拿到 `entry` 后继续 `kharon_projects` → `kharon_plan` → `kharon_run` 即可。

## 4. 接一颗新芯片：一句话，落的是同一套格式

```powershell
kharon.cmd chip onboard STM32F401RET6        # 料号 → 候选板 → 最小工程 + 产品登记
kharon.cmd chip onboard STM32F401RET6 --no-build --no-install-tools   # 只登记不编译（离线可重复执行）
```

实测（本仓 2026-12-15）：

| 型号 | 解析 | 结果 |
|---|---|---|
| `STM32F401RET6` | `stm32f401xe` → `nucleo_f401re`（score 1416，命中"kharon 已适配该板"） | 生成 `applications/user/<名字>` + 产品 yaml；`doctor,build` 通过：**FLASH 17,328 B / 512 KB（3.31%）、RAM 5,504 B / 96 KB（5.60%）** |
| `ESP32-S3` | `esp32s3_devkitc` | 型号解析正确，但**环境门禁拦住**：工作区缺 west 模块（`west_update` 待办）→ 拒绝继续，而不是静默编一个错的 |

生成物固定四件套 + 一份登记，格式与骨架示例**完全同构**：

```
applications/user/<name>/
├── CMakeLists.txt     # find_package(Zephyr) + target_sources
├── prj.conf           # 只开 console/serial/uart_console + 栈大小
├── app.yaml           # name / kind / board_scope
└── src/main.c         # 启动横幅 + 每秒 `[tick] uptime=N ms` 心跳
kharon-manifest/products/user/<name>.yaml   # chip / build / artifacts / serial / monitor.close_on
```

> 那行心跳就是 `monitor.close_on` 的判据：`{ kind: regex, pattern: "uptime=[0-9]+ ms" }`。
> 闭环结论只认它——**"看到 Booting"不算通过**。

---

## 5. 边界：什么情况 IDE 会拒绝，而不是硬来

| 现象 | 含义 | 怎么办 |
|---|---|---|
| `工作区（无 west 工作区） 来源=无`，可用链降级成 `cmake 直编` | 目标目录没有 `.west/config`，但有 `ZEPHYR_BASE` | 能编，但没有 west 语义（模块闭包、`west flash`）；跑一次 `kharon bootstrap` |
| `未安装 provider：zephyr/west` | 新工作区还没装 provider | `kharon bootstrap --check` 看缺什么，再 `bootstrap` |
| `环境未就绪，无法继续构建：（待处理：west_update）` | 芯片要用工作区还没拉的模块（如 `hal_espressif`） | `bootstrap` / `west update`，或 `--no-install-tools` 只登记 |
| `monitor` 落 `inconclusive` | 产品 yaml 没有能命中的 `close_on` | 补判据（认心跳行），不要放宽成"看到任意输出就算过" |

---

## 6. 一句话收口

> **工作区是你的，IDE 是只读的发现者。** 你把它放到哪、叫什么、里面住哪颗芯片，IDE 靠"根 + `applications/**` + 产品 yaml"三件事认出来；
> 认出来之后，编译/烧录/串口/调试/判闭环走的是同一条链，agent 与你看到的是同一份 run。
