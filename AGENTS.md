# AGENTS.md — kharon-ide

本仓是 **Kharon / Zephyr 专属 IDE** 产品线：内核在 `services/elab/**`，standalone cockpit 在
`cockpit/server.py`，Zephyr 工具链事实在 `providers/official/zephyr/**`，板级与框架事实在
`packs/official/zephyr/**`。**不含 DSH 宿主**（唯一例外：`packages/dsh-kharon-cockpit` —— 它是内核的消费者，
只做宿主适配与 UI，不允许把业务逻辑搬进来）、classic 多芯片入口、芯片插件市场。

## 硬边界

1. **业务代码只写业务层**：闭环 / 构建 / 烧录 / 串口 / 调试 → `services/elab/**`。
2. **流程清单唯一事实源**：`services/elab/flow.py` 的 `STEP_META` / `KERNEL_PLANS`；驾驶舱只引用不复制。
3. **不改 DSH**：本仓没有 `packages/dsh-elab-cockpit`，也不要重新引入；
   `packages/dsh-kharon-cockpit` 是唯一例外（宿主适配 + UI），它对外只走
   loopback HTTP ICD，不直接 import 内核内部模块。
4. **芯片/框架知识只写数据包**：`packs/official/zephyr/**`；内核不 import 包内文件、不为某厂商开分支。
5. **工具链命令只写 provider**：`providers/official/zephyr/**`；provider 是数据，执行器只接受解析后的结果。
6. **应用公共层只进 module**：`zephyr_modules/elab-app-common/**`；应用不得再用 `../../common` 引 C 源。
7. **应用可独立**：`applications/**` 每个目录 = 一个 freestanding app；目录名与 `projects/kharon/*.yaml`
   的 `name:` 保持一致。新增应用必须同时登记工程（`kharon adapt --write` 或手写 YAML）。
8. **本机路径只进 `host.local.yaml`**（gitignored）；profile 只写仓库相对路径 `${ELAB_ROOT}/...`。
9. **没有明确命令不 git commit**；改动留在工作区。
10. **bootstrap 双通道**：全新 clone 默认 `learning`（跟随上游 + 全量），`--pinned` 才用
    manifest 钉 commit + `pinned_modules` 闭包（当前工作区 7 个；旧快照 6 个）；
    CI / 回归必须显式 `--pinned`，不要依赖本机推断。
    `west` 是 junction 时不得跑联网更新（会改到目标仓）。

## 验证

```powershell
.\kharon.cmd bootstrap --check
.\kharon.cmd deps --check
.\kharon.cmd env --check
.\kharon.cmd ws --app applications\stm32f4\f411_breath
.\kharon.cmd run -p f411_breath --steps doctor,build
pytest tests -q
```

- 改了 app CMake / module：至少跑一个 f411 工程与一个 S3 工程。
- 改了 `manifests/zephyr.west.yml`：跑 `kharon bootstrap --check`，确认 revision 不漂移。
- 改了 `cockpit/server.py`：跑 cockpit 冒烟（`kharon cockpit`）并检查 HTTP ICD。
