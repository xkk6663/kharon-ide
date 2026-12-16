# Kharon 官网接手文档

> 记录时间：2026-12-16  
> 适用范围：`kharon-ide/website/` 静态官网，含第二轮「实时 3D 粒子背景 + 玻璃质感」升级。  
> 本文按接手人视角写：先讲现状，再讲怎么跑、怎么验、怎么发，最后列出坑和待办。

---

## 1. 一句话现状

官网主体已经发布上线，仓库右侧官网链接已生效；但**第二轮 3D 粒子背景升级仍在工作区**：`app.js`、`index.html`、`styles.css` 已修改，新增 `particles.js`，**尚未提交、尚未推送、线上仍是第一版（无粒子）**。

| 项 | 当前值 |
|---|---|
| 线上官网 | https://xkk6663.github.io/kharon-ide/ |
| 源码仓库 | https://github.com/xkk6663/kharon-ide |
| 已发布 main commit | `f3e1895`（第一版静态官网，仅 `website/` 16 个文件） |
| 已发布 gh-pages commit | `bcf21b3`（以 `website/` 为根目录） |
| 本地工作区状态 | `M website/app.js`、`M website/index.html`、`M website/styles.css`、`?? website/particles.js` |
| 本地预览服务 | 曾运行在 `http://127.0.0.1:8765/`，接手时先探测，不通就重启 |

---

## 2. 目录与文件职责

```
kharon-ide/website/
├── index.html          # 单页结构，855 行；含内联主题脚本、SVG sprite、全部区块
├── styles.css          # 全部样式，4872 行；末段 4127 行起为第二轮氛围层
├── app.js              # 交互层，761 行；主题、轮播、FAQ、复制、订阅等
├── particles.js        # 新增：手写 WebGL 1.0 实时 3D 粒子引擎，996 行
├── HANDOVER.md         # 本文
└── assets/
    ├── favicon.svg
    ├── fonts/          # Inter / JetBrains Mono variable woff2 + OFL 许可证
    └── shots/
        ├── web/        # 4 张 Web 驾驶舱实机截图
        └── plugin/     # 4 张 DSH 插件实机截图
```

页面区块顺序：Hero、统计条、Web 驾驶舱 3×3 特性网格、实机截图、DSH 插件面板、教程双路线、Zephyr 专区、评价轮播、FAQ、下载 CTA、Footer 订阅。

---

## 3. 第二轮升级做了什么

### 3.1 背景：从 CSS 光晕升级为实时 3D 粒子场

`index.html:89-90` 在 `.cosmos` 里加入 `<canvas id="cosmosCanvas">` 和 `.cosmos-veil`。`particles.js` 是一个**无依赖的手写 WebGL 1.0 引擎**，不是库，也没有纹理和外链资源。

场景分四层：

| 层 | 说明 | 数量（桌面 / 触屏或窄屏） |
|---|---|---|
| far dust | 远景微粒 | 210 / 100 |
| spiral dust | 双螺旋臂 + 星系盘，带邻近连线 | 940 / 430 |
| bokeh | 近景柔和光斑 | 118 / 50 |
| flare | 跟随指针的高光点 | 1 |

关键实现位置：

| 能力 | 代码位置 |
|---|---|
| 场景预算、确定性随机种子 `20261216` | `particles.js:35-60` |
| 亮暗双色板与主题切换（含混合模式切换） | `particles.js:68-90`、`405-425` |
| 相机：时间自转 + 滚动推进 + 指针偏转，透视投影 | `particles.js:537-570` |
| 粒子回弹、噪声漂移、指针 3D 排斥与涡旋 | `particles.js:640-670` |
| 点击冲击波，最多 3 个并发，避开按钮和链接 | `particles.js:672-690`、`897-922` |
| 渲染循环、可见性暂停、WebGL context lost | `particles.js:819-880`、`927-960` |
| 无 WebGL / 减少动态效果降级 | `particles.js:18-31`、`styles.css:4200-4202` |

交互约定：

- 鼠标移动：相机轻微偏转，粒子被推开并产生旋转扰动，指针停下 2.6 秒后扰动淡出。
- 点击空白处：以指针位置为中心释放球形冲击波；点击 `a`、`button`、`input`、tabs、轮播等控件时不触发冲击波，只增强 flare，避免干扰操作。
- 滚动：相机沿 Z 轴推进并改变俯仰，粒子场随页面深度变化。
- `prefers-reduced-motion: reduce`：停止 rAF，清除脉冲与指针高光，直接渲染一帧静态场。
- 不支持 WebGL：加 `no-webgl` class，canvas 隐藏，保留原有 CSS 星云与光晕背景；Hero 里的提示文案也会隐藏（`styles.css:4502`）。

### 3.2 UI 质感打磨

`styles.css` 末尾新增约 675 行氛围层（`/* Atmosphere: live 3D cosmos, glass depth and pointer light */` 起）：

- 背景径向渐变重新分层，亮暗两套独立配色。
- `.cosmos-canvas` 淡入 1.4 秒，`.cosmos-veil` 做顶部和底部的暗角过渡，避免粒子压住正文。
- 卡片新增指针跟随玻璃高光：`app.js:720-760` 通过 `--mx` / `--my` 传入位置，覆盖 feature、track、eco、more、download、shot、dsh、cta、voice、faq 等卡片。
- `index.html:180-183` Hero 增加一行小提示：实时 3D 粒子场，移动指针扰动，点击释放冲击波。

`app.js` 的玻璃高光只在 `(hover: hover) and (pointer: fine)` 下绑定，触屏设备不注册监听。

---

## 4. 怎么在本地跑

```bash
cd /c/Users/xiao1/Desktop/ELAB/kharon/kharon-ide/website
python -m http.server 8765 --bind 127.0.0.1
```

然后打开 `http://127.0.0.1:8765/`。不要用 `file://` 直接打开，字体的 `preload` 和部分浏览器策略会出问题。

探测服务是否还在：

```bash
curl -s -o /dev/null -w "%{http_code}\n" --max-time 5 http://127.0.0.1:8765/
```

---

## 5. 怎么验证

验证脚本都放在仓库外的 `.work/pw/`，**不在 git 里**。交接时如果要完整复用，请把 `.work/pw/` 一起带走。环境依赖：

- Node.js + `playwright-core@1.66.0`（已装在 `.work/pw/node_modules`）
- 本机 Chromium：`$LOCALAPPDATA/ms-playwright/chromium-1254/chrome-win64/chrome.exe`
- 本地静态服务：8765 端口

```bash
cd /c/Users/xiao1/Desktop/ELAB/kharon/.work/pw

node interact_check.js     # 端到端交互回归
node bg_check.js           # 粒子背景渲染、指针、主题、截图
node perf_probe.js         # 有 / 无粒子背景的帧间隔对比
node viewport_shots.js     # 桌面与移动逐区段截图
node live_check.js         # 经代理访问线上 Pages，检查图片、字体、报错
```

静态检查：

```bash
cd /c/Users/xiao1/Desktop/ELAB/kharon
python .work/check_site.py kharon-ide/website
node --check kharon-ide/website/particles.js
node --check kharon-ide/website/app.js
```

### 已知验证结果

| 检查项 | 结果 |
|---|---|
| 第一版官网交互回归 | 34/34 PASS，零 console 错误，桌面与移动无横向溢出 |
| 粒子开发中检查 | 画布确实绘制、指针与点击有效、亮暗主题切换正常、无 WebGL 降级生效 |
| 静态检查 | HTML 配对、ID 唯一、本地引用完整、无 em dash / emoji、transition 仅 opacity 与 transform |
| **最后一轮参数微调后** | **尚未重跑完整验证**，见第 8 节 |

> 静态检查脚本对 `var(--d, 0ms)` 这类写法会误报一次「非 transform/opacity transition」，属于粗解析误判，不是真实问题。

---

## 6. 怎么发布

### 6.1 先提交 main 源码

当前用户全局偏好是**没有明确指令不要自动 commit**。发布前先确认用户同意提交。

```bash
cd /c/Users/xiao1/Desktop/ELAB/kharon/kharon-ide
git status --short
git add website/index.html website/styles.css website/app.js website/particles.js website/HANDOVER.md
git commit -m "feat(website): add interactive 3D particle field and glass refinements"
```

### 6.2 探测代理端口

本机代理端口经常变化，先探测再推。`7890` 在 2026-12-16 可用，`7891` 曾可用但会失效，不要写死。

```bash
for p in 7890 7891 7897; do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 8 -x http://127.0.0.1:$p https://api.github.com/rate_limit)
  echo "$p -> $code"
done
```

### 6.3 推送 main

```bash
cd /c/Users/xiao1/Desktop/ELAB/kharon/kharon-ide
GIT_TERMINAL_PROMPT=0 git -c http.proxy=http://127.0.0.1:7890 \
  -c https.proxy=http://127.0.0.1:7890 \
  -c credential.helper=manager-core push origin main
```

### 6.4 更新 gh-pages

远端 `gh-pages` 已有 `bcf21b3`，不要直接用全新的 `git init` 分支推，会非快进。推荐用 worktree 更新：

```bash
BASE=/c/Users/xiao1/Desktop/ELAB/kharon
GH=$BASE/.work/gh-pages-worktree

cd $BASE/kharon-ide
git fetch origin gh-pages
git worktree add "$GH" origin/gh-pages

cp -f website/index.html website/styles.css website/app.js website/particles.js "$GH/"
cp -f website/HANDOVER.md "$GH/"
cp -R website/assets/. "$GH/assets/"
touch "$GH/.nojekyll"

cd "$GH"
git add -A
git commit -m "Publish Kharon product site with live particle field"
GIT_TERMINAL_PROMPT=0 git -c http.proxy=http://127.0.0.1:7890 \
  -c https.proxy=http://127.0.0.1:7890 \
  -c credential.helper=manager-core push origin gh-pages
```

如果改用「临时目录 + `git init` + force push」，必须确认覆盖的是本项目的 gh-pages，且只在用户明确授权后操作。

### 6.5 确认 Pages 与 homepage

Pages 源已设为 `gh-pages /`，仓库 homepage 已设为 `https://xkk6663.github.io/kharon-ide/`。这两项通常不用再改，更新 gh-pages 后轮询构建状态即可：

```bash
PAT=$(printf "protocol=https\nhost=github.com\n" | GIT_TERMINAL_PROMPT=0 \
  git -c credential.helper=manager-core credential fill 2>/dev/null | sed -n 's/^password=//p')

curl -s --max-time 20 -x http://127.0.0.1:7890 \
  -H "Authorization: Bearer $PAT" \
  https://api.github.com/repos/xkk6663/kharon-ide/pages | grep '"status"'
```

状态变成 `built` 后再跑 `node live_check.js` 验证线上页面。

---

## 7. 内容来源与硬约束

### 内容来源

- Web 驾驶舱能力：`README.md`、`ARCHITECTURE.md`、`AGENTS.md`、`cockpit/`
- DSH 插件：13 个 MCP 工具、六页面板、L0-L3 写级、v1.2.0，来自 `packages/dsh-kharon-cockpit/README.md`
- 教程：`docs/tutorials/ide-101.md`、`zephyr-101.md`、`workspace-plugin.md`，共 119 篇教程笔记
- Zephyr 生态：默认骨架 5 颗芯片，`packs/official/zephyr/framework/chips/*.yaml`
- 截图全部来自项目内真实实机图，不是生成图或占位图

### 必须保留的约束

- 原生 HTML/CSS/JS，**无框架、无 CDN、无外部脚本或字体请求**
- 图标是 `index.html` 内硬编码的 Lucide 风格 SVG sprite，不用 emoji
- 动画只动 `opacity` 和 `transform`；入场用 `IntersectionObserver`
- 暗色默认，亮色 opt-in，`localStorage` key 为 `kharon-theme`
- `prefers-reduced-motion: reduce` 下所有动效静态塌缩
- 页面文案零 em dash
- 颜色、圆角使用 CSS 变量统一，不临时散写

---

## 8. 待办与风险

按优先级：

1. **最后一轮粒子参数微调没有验证**。最后几次编辑调高了粒子数量、亮度、连线透明度、相机旋转速度和指针推力，随后会话因额度中断。接手第一件事是重跑 `bg_check.js`、`perf_probe.js`、`interact_check.js`，并肉眼检查 `bg-hero.png`、`bg-hero-light.png`、`bg-pointer.png`、`bg-dsh.png`。
2. **粒子升级未提交、未上线**。当前线上是第一版官网，没有粒子背景。完成验证后再按第 6 节发布。
3. **性能需要在低端设备确认**。桌面预算 210 + 940 + 118 粒子、最多 860 条连线，触屏或窄屏已降档并限制 DPR 到 1.4。若掉帧优先调 `FAR`、`DUST`、`LINK_MAX`、`DPR_CAP`。
4. **玻璃高光的命中范围**。目前通过 `.closest(selector)` 命中卡片，如果新增区块需要高光，把类名加进 `app.js:721` 的 `spotSelector`。
5. **订阅表单没有后端**。只写入 `localStorage` 的 `kharon-subscribe`，页面提示已如实说明。要收真实邮箱需另接服务。
6. **仓库门禁脚本误报**。本地 `scripts/constraints_check.py` 因缺 PyYAML 报 7 条既有 yaml 解析失败，与 website 无关。
7. **代理端口会变**。推送前必须现场探测，不要沿用记忆里的固定端口。

---

## 9. 接手后最短路径

```bash
# 1. 起服务
cd /c/Users/xiao1/Desktop/ELAB/kharon/kharon-ide/website
python -m http.server 8765 --bind 127.0.0.1

# 2. 跑验证
cd /c/Users/xiao1/Desktop/ELAB/kharon/.work/pw
node interact_check.js && node bg_check.js && node perf_probe.js

# 3. 看截图
# shots/bg-hero.png、bg-hero-light.png、bg-pointer.png、bg-dsh.png

# 4. 确认无误后，按第 6 节提交 main、更新 gh-pages、验证线上

# 5. 回到仓库根目录确认状态干净
cd /c/Users/xiao1/Desktop/ELAB/kharon/kharon-ide
git status --short
```

文档结束。
