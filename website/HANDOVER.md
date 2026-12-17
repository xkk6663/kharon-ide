# Kharon 官网接手文档

> 记录时间：2026-12-16  
> 适用范围：`kharon-ide/website/` 静态官网，含第三轮「hash 路由多页面 + 站内教程阅读器 + 增强 3D 粒子交互」升级。  
> 本文按接手人视角写：先讲现状，再讲怎么跑、怎么验、怎么发，最后列出坑和待办。

---

## 1. 一句话现状

官网已发布上线：首页、DSH 插件、教程文档、Zephyr 专区四个视图通过 hash 路由切换；119 篇教程整理为 10 个分区，支持分区入口卡片、`#/section/<id>` 分区页、左栏手风琴折叠与整栏收起、左右栏拖拽调宽、搜索、按需加载阅读与滚动高亮目录；背景粒子引擎为「黑洞 + 高密度五臂螺旋涡旋」：保留事件视界黑盘、三层光子环与引力透镜弧，同时 4900 颗近景粒子 + 650 远景星 + 260 光斑 + 28 条彗星流线全部同向差速绕心盘旋，配合 26 条旋臂流线、指针引力涡旋与点击螺旋冲击波，与 ELAB-Flow 的信号探针明确区分；教程阅读视图关闭粒子背景并改用不透明底色。

| 项 | 当前值 |
|---|---|
| 线上官网 | https://xkk6663.github.io/kharon-ide/ |
| 源码仓库 | https://github.com/xkk6663/kharon-ide |
| 版本发布包 | https://github.com/xkk6663/kharon-ide/releases/tag/v1.2.0 |
| gh-pages | 以 `website/` 为根目录，额外包含构建产物 `data/`、`tut-assets/` |
| 本地预览服务 | `http://127.0.0.1:8765/`，接手先探测，不通就重启 |

---

## 2. 目录与文件职责

```
kharon-ide/website/
├── index.html          # 入口页：内联主题脚本、SVG sprite、四个路由视图（home / dsh / docs / zephyr）
├── styles.css          # 全部样式，含视图切换与文档阅读器样式
├── app.js              # 交互层：主题、轮播、FAQ、复制、hash 路由、Markdown 渲染与文档阅读器
├── particles.js        # 手写 WebGL 1.0 实时 3D 粒子引擎
├── build_docs.py       # 把 docs/tutorials 构建为 data/docs-index.json、data/docs/*.json 与 tut-assets/
├── HANDOVER.md         # 本文
├── data/               # 构建产物：docs-index.json + docs/<id>.json（gitignore，发布时随 gh-pages 提交）
├── tut-assets/         # 教程图片快照（gitignore，发布时随 gh-pages 提交）
└── assets/
    ├── favicon.svg
    ├── fonts/          # Inter / JetBrains Mono variable woff2 + OFL 许可证
    └── shots/          # Web 驾驶舱与 DSH 插件实机截图
```

### 路由表

| hash | 视图 | 说明 |
|---|---|---|
| `#/` | `#view-home` | 首页：Hero、六步闭环与 verdict、Web 驾驶舱 12 项功能、三种入口与 CLI 命令、教程双路线、FAQ、下载（原评价轮播已移除） |
| `#/dsh` | `#view-dsh` | DSH 插件：右栏驾驶舱、四组实机 tabs、六页签能力、六张实机图、13 个 MCP 工具表、agent 场景、安装与首启、审计与验收数据 |
| `#/docs` | `#view-docs` 总览态 | 教程文档总览：10 个分区入口卡片（独立按钮文案/图标/配色）+ 左栏手风琴目录 + 搜索 |
| `#/section/<id>` | `#view-docs` 分区态 | 分区视图：横幅、分区切换胶囊、按 parts 分组的文档卡片 |
| `#/docs/<id>` | `#view-docs` 阅读态 | 单篇教程：Markdown 正文 + 右栏本篇目录（滚动高亮）+ 分区内上一篇/下一篇 |
| `#/zephyr` | `#view-zephyr` | Zephyr 专区：生态架构、芯片适配卡、工作区三形态、默认全量工作树（真实目录/模块分类/体量分布/依赖管理） |

切换逻辑在 `app.js` 末尾「Tutorial docs reader and hash routing」段：`parseRoute()` 解析 hash，`handleRoute()` 显示对应 `.view`、同步导航高亮、关闭移动目录、按需回顶；视图切换时触发 `kharon:viewchange` 事件供粒子层重新测量。

---

## 3. 第三轮升级做了什么

### 3.1 多页面与教程阅读器

- 首页之外原来滚动锚点式的 DSH、Zephyr、教程区块拆成独立视图，导航改为 `#/`、`#/dsh`、`#/docs`、`#/zephyr` 四个路由；旧的区块内锚点（如 `#dsh`）仍兼容，会回到首页并滚到对应区块。
- 第五轮内容扩展：
  - 首页移除「他们这样用 Kharon」评价轮播（相关 JS 已删除）；新增六步闭环与三种 verdict 条、功能网格扩到 12 项、三种入口卡与常用 CLI 命令终端。
  - DSH 页新增六页签能力卡、六张实机截图（`assets/shots/plugin/{serial,debug,modbus,memory,devicetree,kconfig}.png`，来自插件 README 文档资产）、13 个 MCP 工具表与写级徽章、6 个 agent 对话场景、三种安装方式、首启两步、按需托管与边界说明、2026-12-15 验收数据条。
  - Zephyr 页新增 `#workspace-tree` 默认全量工作树：真实统计（71 个 west 项目、65 个外挂模块、20 个一级目录、约 7 万文件、41,520 个 modules 文件），可展开目录树（含 7 类模块名列表）、体量分布条形图、4 步依赖管理流程、全量与按需两种拉取通道。数据快照取自参考工作区 `zephyr-workspace/`（Zephyr 4.5.99 基线 `25851fa`），后续工作区大改后可同步更新文案。
- 站内教程阅读器借鉴 `dsh-elab-flow` 的结构，第四轮整理为分区制：
  - 10 个分区（入门与总览 / Zephyr 基础与环境 / Zephyr 实机实战 / 驱动开发 / 应用与外设进阶 / 无线与蓝牙 USB / OTA 与固件升级 / 系统与跨芯片 / CAN 实战专题 / 参考与归档），分区配置集中在 `build_docs.py` 的 `SECTIONS`，前端由 `docs-index.json` 的 `sections` 元数据驱动。
  - 左栏：分区手风琴（每组可折叠，组头含分区跳转；展开后按 parts 列出文档）、关键词搜索、当前分区/当前篇高亮；整栏可收起为左侧边缘按钮；支持拖拽调宽、双击复位、键盘步进，宽度与折叠状态写入 localStorage。
  - 中间：总览态为 10 张分区入口卡片（不同文案/图标/色调的进入按钮）与搜索结果卡片；分区态为横幅 + 切换胶囊 + 分组文档卡片；阅读态渲染 Markdown（标题、表格、引用、代码块、图片、任务列表、`<details>`、跨文档 `.md` 链接改写为站内路由、原始 HTML 白名单标签与 `<https://>` 自动链接、`align="center"` 居中块）。
  - 右栏：本篇目录（h2/h3 自动生成，滚动 spy 高亮），可收起为右侧边缘按钮，支持拖拽调宽；非阅读态隐藏。
  - 底部：分区内上一篇 / 下一篇；工具栏分区胶囊回分区、「全部教程」回总览、「原文」跳 GitHub。
  - 窄屏（≤960px）左栏变为抽屉，左下角浮动「目录」按钮打开；≤1180px 自动隐藏右栏。
- Markdown 渲染器是 `app.js` 里的手写轻量实现（`renderMarkdown`），无第三方库；支持把仓库内相对图片路径改写到 `tut-assets/`。

### 3.2 教程构建脚本 `build_docs.py`

```bash
cd kharon-ide
python website/build_docs.py
```

- 递归扫描 `docs/tutorials/**/*.md`，按 `SECTIONS` 配置与 `classify()` 规则归入 10 个分区、自动分区内序号与 parts 分组，提取标题/摘要/阅读时长。
- 把引用到的本地图片（含 `assets/`、`zephyr/...`、`packages/...` 等相对路径，以及原始 `<img src="...">`）复制到 `website/tut-assets/`，并把图片路径改写为站内相对路径。
- 生成 `website/data/docs-index.json`（约 63 KB，含 `sections` 分区元数据与 119 篇文档元数据）与 `website/data/docs/<id>.json`（单篇 Markdown 正文）；阅读器按需拉取单篇正文。
- 教程有新增或修改时，**发布前必须重跑此脚本**。
- `website/data/` 与 `website/tut-assets/` 已加入 `.gitignore`，不进 main；gh-pages 发布时需要一并复制（见第 6 节）。

### 3.3 粒子背景增强（`particles.js`）

| 层 | 说明 | 数量（桌面 / 触屏或窄屏） |
|---|---|---|
| far dust | 远景球壳星场，缓慢绕心旋转 | 650 / 240 |
| vortex dust | 高密度螺旋涡旋：明亮核心 + 内圈三臂 + 主盘五条螺旋臂 + 外盘与抬升晕尘，全部同向差速绕心盘旋 | 4900 / 1900 |
| bokeh | 近景柔和光斑 | 260 / 110 |
| flare | 跟随指针的引力高光核（紫白、脉冲呼吸） | 1 |
| comets | 绕涡旋中心盘旋的亮色流线，带拖尾 | 28 / 12 |
| FX lines | 26 条螺旋流线、三层镜头光子环（多普勒亮侧）、上下引力透镜弧、指针三臂涡旋、点击螺旋冲击臂 | 动态生成，上限 3000 顶点 |
| bh-shadow | 事件视界 CSS 黑盘（`#bhShadow`），JS 按相机投影把半径写入 `--bh-r`，位于 canvas 之上、veil 之下 | 1 |

交互（密集粒子涡旋主题）：

- 移动指针：相机偏转；指针 8.6 单位内形成引力井，粒子被拉向光标并逆时针绕行形成吸积涡旋（不再向外推开，也没有星座连线）；三条青/粉/紫渐变曲面旋臂随指针旋转，高光核同步亮起，指针停下 3.2 秒后淡出。
- 点击空白处：以指针位置为中心释放三臂螺旋冲击波（最多 4 个并发，奇偶次正反向旋转），波前同时给粒子径向推力与切向自旋；点击 `a`、`button`、`input` 等控件不触发。
- 彗星拖尾、吸积旋臂、螺旋冲击都由 `fxProg` 动态线段程序绘制，在暗色主题下使用加性混合；亮色主题切回普通混合。
- 与 ELAB-Flow 的区分：ELAB-Flow 指针是「信号探针」（旋转六边形 + 六顶点节点 + 内部反向三角，粒子沿流线绕行加速，点击为双层六边形脉冲波）；本站在形态、颜色与受力方向上都不相同。
- 黑洞 + 密集涡旋背景：事件视界黑盘叠在 canvas 之上遮住中心，光子环与透镜弧环绕；外侧吸积粒子内层角速度大于外层（`orbit = 0.05 + 0.46 / (0.42 + r * 0.29)`），五条螺旋臂与 26 条动态流线形成持续盘旋；相机缓慢环绕制造立体漩涡感。ELAB-Flow 同步加密到 3600 近景粒子 + 640 远景星 + 250 光斑 + 28 数据包。
- 教程视图隔离：`showView()` 写入 `body.dataset.view`；`body[data-view="/docs"] .cosmos { display: none }` 并暂停 rAF，三栏、卡片、工具栏、正文与分区横幅全部改成 `--docs-solid` 不透明底色、关闭 backdrop blur；亮色主题对应浅色实底。
- 滚动：相机沿 Z 轴推进并改变俯仰。
- `prefers-reduced-motion: reduce`：停止 rAF，直接渲染一帧静态场。
- 无 WebGL：加 `no-webgl` class，canvas 隐藏，保留 CSS 星云背景。

---

## 4. 怎么在本地跑

```bash
cd kharon-ide/website
python -m http.server 8765 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8765/`。不要用 `file://` 直接打开，`fetch('data/docs-index.json')` 在 `file://` 下会被浏览器拦截，字体的 `preload` 也会出问题。

修改教程后记得先构建：

```bash
cd kharon-ide
python website/build_docs.py
```

探测服务是否还在：

```bash
curl -s -o /dev/null -w "%{http_code}\n" --max-time 5 http://127.0.0.1:8765/
```

---

## 5. 怎么验证

验证脚本放在仓库外的 `.work/pw/`，依赖 Node.js + `playwright-core@1.66.0`、本机 Chromium（`$LOCALAPPDATA/ms-playwright/chromium-1254/chrome-win64/chrome.exe`）和 8765 静态服务。

```bash
cd .work/pw

node interact_check.js     # 端到端交互回归（主题、复制、插件 tabs、轮播、FAQ、路由、移动菜单、降级）
node docs_probe.js         # 路由切换 + 教程总览/搜索/阅读器/目录/移动抽屉
node docs_assets_check.js  # Markdown 渲染、文档图片加载、指针粒子截图
node particles_probe.js    # 粒子指针/点击冲击波截图
node bg_check.js           # 粒子背景渲染、指针、主题、帧间隔打印
node live_check.js         # 经代理访问线上 Pages，验证路由与文档阅读
```

静态检查：

```bash
cd ..                      # .work 目录
python check_site.py kharon-ide/website
node --check kharon-ide/website/particles.js
node --check kharon-ide/website/app.js
```

### 已知验证结果

| 检查项 | 结果 |
|---|---|
| `interact_check.js` | 全 PASS，零 console 错误，桌面与移动无横向溢出 |
| `docs_probe.js` | 54 项 PASS，10 分区入口/折叠/切换/搜索/收起/拖拽/深链/移动抽屉全覆盖 |
| `docs_assets_check.js` | Markdown 结构、52 篇含图文档图片全部加载，无 4xx/5xx |
| 静态检查 | HTML 配对、ID 唯一、本地引用完整、无 em dash / emoji |

> 静态检查脚本对 `var(--d, 0ms)` 这类写法会误报一次「非 transform/opacity transition」，属于粗解析误判，不是真实问题。

---

## 6. 怎么发布

### 6.1 构建教程数据（教程有改动时）

```bash
cd kharon-ide
python website/build_docs.py
```

### 6.2 提交 main 源码

```bash
cd kharon-ide
git status --short
git add website/index.html website/styles.css website/app.js website/particles.js website/build_docs.py website/HANDOVER.md .gitignore
git commit -m "feat(website): hash-routed views, in-site tutorial reader and enhanced particles"
```

### 6.3 探测代理端口

本机代理端口经常变化，先探测再推。`7890` 在 2026-12-16 可用，`7891` 曾可用但会失效，不要写死。

```bash
for p in 7890 7891 7897; do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 8 -x http://127.0.0.1:$p https://api.github.com/rate_limit)
  echo "$p -> $code"
done
```

### 6.4 推送 main

```bash
cd kharon-ide
GIT_TERMINAL_PROMPT=0 git -c http.proxy=http://127.0.0.1:7890 \
  -c https.proxy=http://127.0.0.1:7890 \
  -c credential.helper=manager-core push origin main
```

### 6.5 更新 gh-pages

远端 `gh-pages` 已有历史，不要用全新的 `git init` 分支强推。用 worktree 更新：

```bash
BASE=/c/Users/xiao1/Desktop/ELAB/kharon
GH=$BASE/.work/gh-pages-worktree

cd $BASE/kharon-ide
git fetch origin gh-pages
git worktree add "$GH" origin/gh-pages

cp -f website/index.html website/styles.css website/app.js website/particles.js website/HANDOVER.md "$GH/"
cp -R website/assets/. "$GH/assets/"
rm -rf "$GH/data" "$GH/tut-assets"
cp -R website/data "$GH/data"
cp -R website/tut-assets "$GH/tut-assets"
touch "$GH/.nojekyll"

cd "$GH"
git add -A
git commit -m "Publish Kharon site: routed views, tutorial reader and enhanced field"
GIT_TERMINAL_PROMPT=0 git -c http.proxy=http://127.0.0.1:7890 \
  -c https.proxy=http://127.0.0.1:7890 \
  -c credential.helper=manager-core push origin gh-pages
```

### 6.6 确认 Pages 构建完成

```bash
PAT=$(printf "protocol=https\nhost=github.com\n" | GIT_TERMINAL_PROMPT=0 \
  git -c credential.helper=manager-core credential fill 2>/dev/null | sed -n 's/^password=//p')

curl -s --max-time 20 -x http://127.0.0.1:7890 \
  -H "Authorization: Bearer $PAT" \
  https://api.github.com/repos/xkk6663/kharon-ide/pages | grep '"status"'
```

状态变成 `built` 后跑 `node live_check.js` 验证线上页面。

---

## 7. 内容来源与硬约束

### 内容来源

- Web 驾驶舱能力：`README.md`、`ARCHITECTURE.md`、`AGENTS.md`、`cockpit/`
- DSH 插件：13 个 MCP 工具、六页面板、L0-L3 写级、v1.2.0，来自 `packages/dsh-kharon-cockpit/README.md`
- 教程：`docs/tutorials/` 全量 Markdown，共 119 篇
- Zephyr 生态：支持 Zephyr 全生态全部芯片，已适配芯片直接接入，其他芯片走接入页解析适配
- 截图全部来自项目内真实实机图，不是生成图或占位图

### 必须保留的约束

- 原生 HTML/CSS/JS，**无框架、无 CDN、无外部脚本或字体请求**
- 图标是 `index.html` 内硬编码的 Lucide 风格 SVG sprite，不用 emoji
- 动画只动 `opacity` 和 `transform`；入场用 `IntersectionObserver`
- 暗色默认，亮色 opt-in，`localStorage` key 为 `kharon-theme`
- `prefers-reduced-motion: reduce` 下所有动效静态塌缩
- 页面文案零 em dash
- 颜色、圆角使用 CSS 变量统一，不临时散写
- 教程内容唯一来源是 `docs/tutorials/`，不要直接手改 `website/data/docs-index.json`

---

## 8. 待办与风险

1. **教程数据需要随教程同步重建**。`docs/tutorials/` 改动后线上不会自动更新，发布前手动跑 `python website/build_docs.py` 并重新部署 gh-pages。
2. **粒子性能需在低端设备确认**。桌面预算 400 + 1850 + 190 粒子、1900 条连线和动态 FX 线段；若掉帧优先调 `FAR`、`DUST`、`LINK_MAX`、`DPR_CAP`。
3. **无后端搜索**。搜索只匹配 55 KB 索引里的标题、摘要与分组，不搜正文；若需要全文检索，再在构建阶段生成搜索清单。
4. **玻璃高光的命中范围**。目前通过 `.closest(selector)` 命中卡片，如果新增区块需要高光，把类名加进 `app.js` 的 `spotSelector`。
5. **仓库门禁脚本误报**。本地 `scripts/constraints_check.py` 因缺 PyYAML 报既有 yaml 解析失败，与 website 无关。
6. **代理端口会变**。推送前必须现场探测，不要沿用记忆里的固定端口。

---

## 9. 接手后最短路径

```bash
# 1. 起服务
cd kharon-ide/website
python -m http.server 8765 --bind 127.0.0.1

# 2. 若教程有更新，先重建数据
cd .. && python website/build_docs.py

# 3. 跑验证
cd ../.work/pw
node interact_check.js && node docs_probe.js && node docs_assets_check.js

# 4. 看截图
# shots/docs-overview.png、docs-reader.png、docs-mobile-rail.png、particles-pointer.png、particles-shock.png

# 5. 确认无误后，按第 6 节提交 main、更新 gh-pages、验证线上

# 6. 回到仓库根目录确认状态干净
cd ../kharon-ide
git status --short
```

文档结束。

