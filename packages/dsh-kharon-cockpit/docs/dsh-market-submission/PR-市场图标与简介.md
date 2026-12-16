# PR 草稿：市场条目 —— 新增市场卡图标 + 新增中英简介

**目标仓库**：`awesome-dsh-plugin/awesome-dsh-plugin`
**改动文件**：`data/plugins/xkk6663__kharon-ide--packages-dsh-kharon-cockpit.yml`（新建）
**来源备份**：本仓 `packages/dsh-kharon-cockpit/docs/dsh-market-submission/xkk6663__kharon-ide--packages-dsh-kharon-cockpit.yml`

> **状态（2026-12-16 复核）**：[awesome-dsh-plugin#23405](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23405)
> **已由维护者合并**（merge commit `bc0df21`，merged_at 2026-12-15 19:46:39），条目进入市场目录。
> 维护者合并时给 `description` 追加了一句披露：路由声明 `auth: required`，但 `engines.dsh` 允许
> 0.2.x（0.2.0–0.2.2 会忽略 `WebRoute.auth`），且 handler 未调用 `connection.requestRejection` / `admit`；
> 并提示「收紧 engines.dsh 至 >=0.2.3 或接入宿主准入后发新版，欢迎提 PR 移除该披露句」。
>
> **已按第一条建议修复**：`engines.dsh` 收紧为 `>=0.2.3`，`dsh-kharon-cockpit@1.1.3` 已发布 npm
> （源码提交 `0434203`，含回归用例），并已提 [#23585](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23585)
> 删除该披露句，同时把简介改写成「agent 接管任意芯片 / Zephyr 新形态 / 开发闭环」（见第 3 节）。
>
> **市场可见性（2026-12-16 实测）**：官方目录 `https://awesome-dsh-plugin.com/plugins.json`
> （`updated=2026-12-15`，15841 条）中已含本插件，`name=kharon-ide#dsh-kharon-cockpit`、
> `category=dev`、`added=2026-12-15`、`install=dsh plugin --profile web add github:xkk6663/kharon-ide#path:/packages/dsh-kharon-cockpit`；
> 详情页 `/p/xkk6663/kharon-ide--packages-dsh-kharon-cockpit/` 返回 200。
> 本机 `~/.dsh/dsh-market/catalog-served/v1/` 缓存仍停在 `data.updated=2026-12-14`（15714 条，无本插件），
> 属客户端缓存滞后，在市场里刷新一次即可看到。
>
> **隔离验收（DSH 0.3.0-rc.2 headless，独立 profile `kharonmarket`，npm `1.1.3` 实装）**：
> MCP 桥挂上 13 个工具、`fallback=0`、`mcpManager` 状态 `connected/13`、`approval` 在场；
> 写级解析 `status/projects/plan/run_status/log/matrix/board=L0`、`run/cancel=L1`、
> `serial/debug/workspace=L2`、`ensure(apply)=L3`、`run(steps=flash)=L2`，抹掉描述标记后判定不变。
> headless 无 `webServer` 服务，前缀路由不注册（符合预期）。
> **本目录里的 yml 与 PR #23585 分支一致**（不含披露句，简介为改版后文案）。

## 改了什么

### 1. 新增条目本身（此前没有市场条目）

```yaml
url: https://github.com/xkk6663/kharon-ide/tree/main/packages/dsh-kharon-cockpit
name: xkk6663/kharon-ide#dsh-kharon-cockpit
category: dev
```

插件包本体在 IDE 仓 `xkk6663/kharon-ide` 的 `packages/dsh-kharon-cockpit/` 子目录里（插件与 IDE 内核同仓，
市场安装不会去初始化 submodule），所以 `url` 指向子目录，
`name` 用 `owner/repo#子目录` 的形式（与 `xkk6663/elab-flow#dsh-elab-cockpit` 同款）。

### 2. 新增 `icon:` 字段（市场卡头像）

```yaml
icon: https://raw.githubusercontent.com/xkk6663/kharon-ide/main/packages/dsh-kharon-cockpit/assets/market-icon.png
```

- 源图在本仓 `packages/dsh-kharon-cockpit/assets/market-icon.png`（**192×192 PNG**，圆角外透明）。
- 造型与插件 `icon.svg` **同源**：暗底圆角方块 `#17202e`（与 `dsh-elab-cockpit` 同一家族底色）
  + 三层层条 `#185fa5` + 上升箭头 `#7fb4e8`。两个颜色都取自插件的真实主题令牌
  （`src/client/theme.ts` 的 `--kharon-accent` 兜底值、暗色 ANSI blue）。
- 192×192 位图是用本机 Edge 无头渲染同一份 SVG 后截图得到的（`--window-size=192,192`、
  透明背景），并核对过尺寸与像素分布（层条/箭头两种颜色都真实存在，不是空白图）。
- 格式符合市场约束（`scripts/lib/entries.mjs` 的 `iconProblem()`）：https + GitHub 托管 + 位图。
  **SVG 会被直接拒绝**，所以必须另出一张 PNG。

### 3. 新增 `description.en` / `description.zh`

**市场卡文案（2026-12-16 改版：突出「agent 接管任意芯片」「Zephyr 新形态」「闭环体验」）**，随 PR #23585 一起提交：

```yaml
description:
  en: 'Let the agent take over embedded development on any chip: a new shape of Zephyr in the DSH sidebar — toolchain setup, build, flash, serial and debug in one closed loop, with every run and its evidence handed to the agent.'
  zh: '让 agent 接管任意芯片的嵌入式开发：Zephyr 的新形态——工具链配置、编译、烧录、串口、调试在 DSH 右栏一站闭环，每轮结果与证据都交给 agent。'
```

改版前（首次收录版）是「右栏驾驶舱：编译、烧录、串口监视、断点调试」，只描述**面板功能**，
看不出「agent 能接管」「任意芯片」「闭环」这三个差异点，所以重写成一句结论 + 一条能力链：

- **agent 接管任意芯片**：主语是 agent，不是面板；芯片差异由数据包承载（6 颗芯片示例随包发布）。
- **Zephyr 的新形态**：明确这是 DSH 里的 Zephyr 开发形态，而不是又一个串口工具。
- **闭环体验**：工具链配置 → 编译 → 烧录 → 串口 → 调试在同一处闭环，每轮结果与证据回给 agent。

**没有写进去的**：任何版本号、性能数字、评测口径之外的承诺（PR 描述里只写"已发布到 npm 的版本号"这一事实，随发版更新）。

## 前置条件（合并顺序，别搞反）

`icon:` 指向 **main 分支**的 raw URL。**必须先把图推到 `xkk6663/kharon-ide` 的 main**，
否则本 PR 合并后头像 404，会静默回退成作者 GitHub 头像（`OwnerAvatar` 的 `onError` 分支）。

1. 先：`xkk6663/kharon-ide` 推 main（含 `packages/dsh-kharon-cockpit/assets/market-icon.png`）
2. 后：合本 PR

## 自检清单

- [x] `icon` 以 `https:` 开头
- [x] `icon` 托管在 `raw.githubusercontent.com`（GitHub 域名白名单内）
- [x] `icon` 指向位图 `.png`（非 SVG）
- [x] `description.en` / `description.zh` 都在
- [x] 未引入白名单外的键（`ENTRY_KEYS` = url / name / category / description / icon / tarball / file）
- [x] `category: dev`

## 备注

- 图标展示与市场站（awesome-dsh-plugin.com）无关 —— 该站模板不渲染头像；
  本 PR 影响的是 **DSH 宿主内的插件市场（dsh-market）** 卡片。
- npm 包页与 DSH 宿主「已安装插件」用的仍是 `package.json#icon` → `icon.svg`，无需本 PR。
- 市场截图清单在 `packages/dsh-kharon-cockpit/screenshots.json`（相对包根的 `docs/assets/*.png`），
  与 README 顶部「面板长什么样」一节同源。
- **截图上限（2026-12-16 实查）**：宿主市场前端 `dshmarket/client/client.js` 里是 `MAX_SCREENSHOTS = 6`，
  上游采集脚本 `scripts/probe-screenshots.mjs` 的上限是 8。也就是说**超出前 6 张不会显示**，
  所以清单按「前 6 张覆盖功能面、后 2 张补充」排序：
  运行闭环 → 工程发现 → 芯片接入 → 串口 → 工作区树 → 内存（前 6 张实际展示）→ Kconfig → Modbus（站点补全）。
  调试与设备树让位给工作区树与内存/Kconfig（2026-12-16 定稿），需要时再换回。
- 截图走作者仓库的 `screenshots.json` 约定：上游每次构建直接从本仓 HEAD 读，**不用改他们的条目文件**，
  推上来后下一次目录构建自动生效。
