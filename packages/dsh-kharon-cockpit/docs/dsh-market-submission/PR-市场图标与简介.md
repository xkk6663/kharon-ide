# PR 草稿：市场条目 —— 新增市场卡图标 + 新增中英简介

**目标仓库**：`awesome-dsh-plugin/awesome-dsh-plugin`
**改动文件**：`data/plugins/xkk6663__kharon-ide--packages-dsh-kharon-cockpit.yml`（新建）
**来源备份**：本仓 `packages/dsh-kharon-cockpit/docs/dsh-market-submission/xkk6663__kharon-ide--packages-dsh-kharon-cockpit.yml`

> **状态（2026-12-16 复核）**：[awesome-dsh-plugin#23405](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23405)
> 仍 open，1 个文件 +7 行，门禁 `gate` **success**，`mergeable_state=clean`，无 reviewer 意见。
> PR 描述已更新到 `1.1.2` / 13 个 MCP 工具（含 `kharon_workspace` 与工作区切换/新端口实例）。
> 合并需要该仓写权限（本机令牌身份 `xkk6663`，对上游只有读权限，merge API 返回 404），
> 按规则不催、不动分支，等维护者处理。
> **本目录里的 yml 就是实际提交的那份**（短描述）；下面第 3 节曾写过一版更长的描述，已按提交版收敛。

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

实际提交的两行（`en` 里带 `: `，按市场规则用单引号包住）：

```yaml
description:
  en: 'Sidebar cockpit for local Zephyr firmware projects: build, flash, serial monitor and debug steps, with every run and its evidence exposed to the agent over MCP.'
  zh: '本地 Zephyr 固件工程的右栏驾驶舱：编译、烧录、串口监视、断点调试，每轮 run 与它的证据都通过 MCP 交给 agent。'
```

它覆盖这一版**实际具备**的能力面：

- 工作区里工程的**自动发现**（芯片 / 架构 / 构建状态 / 每步可用性与原因）
- **编译 / 烧录 / 调试 / 串口**在同一个 run 里闭环，agent 与人在同一面板
- **设备树 / Kconfig / RAM-FLASH 用量**、只读工作区树，数据来自真实构建产物
- 写级调用走宿主审批闸（L2/L3 弹卡、L0 只读直通），证据轨留痕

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
