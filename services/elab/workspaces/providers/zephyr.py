"""zephyr workspace provider —— 把 Zephyr 的"当期格式"翻译成统一模型。

本文件是**唯一**允许在核心侧出现 Zephyr 词汇的地方（ACL 边界）。
它只做三件事：

1. **认领**：一个目录是不是 Zephyr 工作区（判据全部来自 ``platform.wszephyr``，
   不在本文件里重新发明"看有没有 zephyr/ 目录"这类猜测）；
2. **翻译**：``WorkspaceFacts`` + 工程登记 → :class:`Workspace` / :class:`Target`；
3. **视图**：声明并读取 Kconfig / 设备树 / 用量报告 / 烧录目标这四类面板。

构建/烧录/校验命令**不在这里** —— 那是 ``providers/official/zephyr/**/provider.yaml``
的命令契约（``elab.platform.provider`` 解析）。本文件与那份数据包的分工是
"发现与事实" vs "命令与执行"。

Step 1 形态：进程内直连 ``wszephyr``；Step 3 换成 RPC 时，只需把本文件的
方法体改成"发请求 + 校验返回体"，Protocol 与核心侧一行不改。
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from elab.contracts.workspace import (
    CAP_BUILD, CAP_DEBUG, CAP_FLASH, CAP_TARGETS, CAP_VIEWS,
    HEALTH_DEGRADED, HEALTH_OK, ProviderInfo, Target, ViewDecl, Workspace,
    WorkspaceError, contained,
)
from elab.core.config import Config, ElabError, to_fwd

PROVIDER_ID = "zephyr"
PROVIDER_VERSION = "0.1.0"
PROVIDER_API = 1

#: 视图声明 —— 核心只转发，不认识内容。新增一个面板 = 这里加一行 + 一个读函数。
VIEWS: tuple[ViewDecl, ...] = (
    # 依赖清单是工作区级（不依赖某个 target）：HTTP 层据此决定要不要 target。
    ViewDecl(id="deps", label="工作区依赖", scope="workspace"),
    ViewDecl(id="runners", label="烧录与调试目标"),
    ViewDecl(id="kconfig", label="Kconfig"),
    ViewDecl(id="devicetree", label="设备树"),
    ViewDecl(id="footprint", label="用量报告"),
)

#: ``meta`` 动作能投影的构建元数据类型（与 :data:`VIEWS` 里的四类同源）。
_META_KINDS: tuple[str, ...] = ("runners", "kconfig", "devicetree", "footprint")
#: **会改工作区文件**的动作：必须两道闸（``allow_agent_write`` + ``confirm``）。
_WRITE_ACTIONS: frozenset[str] = frozenset({"update", "init"})
#: 动作全集（未知动作的报错文案要与它一致，避免"文档说支持、实现却说没有"）。
_ACTIONS: tuple[str, ...] = ("status", "list", "boards", "meta", "update", "init")

_CAPS_PRESENT: frozenset[str] = frozenset(
    {CAP_TARGETS, CAP_BUILD, CAP_FLASH, CAP_DEBUG, CAP_VIEWS})
#: 没有工作区但有内核：只能直编，没有工程清单、也没有构建产物视图。
_CAPS_BASE_ONLY: frozenset[str] = frozenset({CAP_BUILD})


def _int(value, default: int) -> int:
    """宽松取整：选项来自 HTTP query/body，坏值退默认值而不是 500。"""
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _depth(value) -> int:
    """用量报告的渲染深度：缺省 3，夹到 1–6（与旧 HTTP 口径逐字一致）。"""
    return max(1, min(6, _int(value, 3)))


def _proj_work_dir(proj: dict) -> str:
    """工程 → 构建目录。

    ``work_dir`` 住在 ``build:`` 节里，展开后的值由 ``project_ctx`` 放进
    ``_ctx``；工程**顶层没有** ``work_dir`` 这个键（P1 的 ``proj.get("work_dir")``
    因此恒为空 —— 视图一旦真要取产物就会失败，这里按事实源取）。
    """
    ctx = proj.get("_ctx") or {}
    if isinstance(ctx, dict) and ctx.get("work_dir"):
        return to_fwd(ctx["work_dir"])
    build = proj.get("build") or {}
    return to_fwd((build or {}).get("work_dir") or "")


def _ws_id(root: str) -> str:
    """稳定 id：``<末段目录名>#<root 的 8 位摘要>``。

    为什么不直接用路径当 id：id 会进 URL、进 UI 的 key，路径里的盘符/反斜杠
    既不好看也不稳定；摘要保证同一个根永远得到同一个 id。
    """
    basis = to_fwd(root) or "none"
    digest = hashlib.sha1(basis.encode("utf-8")).hexdigest()[:8]
    name = Path(basis).name or "workspace"
    return f"{PROVIDER_ID}:{name}#{digest}"


class ZephyrWorkspaces:
    """Zephyr 工作区 provider（Step 1：进程内实现）。"""

    info = ProviderInfo(
        id=PROVIDER_ID, version=PROVIDER_VERSION, api=PROVIDER_API,
        capabilities=_CAPS_PRESENT, transport="builtin",
    )

    def __init__(self, cfg: Config):
        self.cfg = cfg

    # ── Q1：认领 ────────────────────────────────────────────────
    def discover(self, start: str = "") -> Workspace | None:
        from elab.platform import wszephyr

        facts = wszephyr.discover(self.cfg, str(start or ""))
        return self._to_workspace(facts)

    def list_workspaces(self) -> list[Workspace]:
        ws = self.discover("")
        return [ws] if ws is not None else []

    def _to_workspace(self, facts) -> Workspace | None:
        """``WorkspaceFacts`` → :class:`Workspace`；认领不了返回 None。"""
        if facts.present and facts.topdir:
            root = to_fwd(facts.topdir)
            health = HEALTH_OK if facts.zephyr_base else HEALTH_DEGRADED
            caps = _CAPS_PRESENT
            hint = ("" if facts.zephyr_base
                    else "工作区在，但没找到内核根；构建会解析失败")
        elif facts.cmake_usable and facts.app_dir:
            # 独立工程 + 只有内核根：能直编，但没有工作区语义。
            root = to_fwd(facts.app_dir)
            health = HEALTH_DEGRADED
            caps = _CAPS_BASE_ONLY
            hint = "只有内核根、没有工作区；构建走直编降级（kharon bootstrap 可建工作区）"
        else:
            return None
        return Workspace(
            id=_ws_id(root), root=root, provider=PROVIDER_ID,
            label=Path(root).name or root, capabilities=caps,
            health=health, hint=hint,
        )

    # ── Q2：目标 ────────────────────────────────────────────────
    def targets(self, workspace: Workspace, *, refresh: bool = False) -> list[Target]:
        if not workspace.supports(CAP_TARGETS):
            return []
        try:
            projects = self.cfg.projects
        except ElabError:
            return []
        out: list[Target] = []
        for name, raw in sorted(projects.items()):
            try:
                entries = self.cfg.targets_of(raw) or [None]
            except ElabError:
                continue
            for entry in entries:
                tid = str((entry or {}).get("id") or "")
                try:
                    proj = self.cfg.resolved_project(name, tid or None)
                    chip = self.cfg.chip_of(proj)
                except ElabError:
                    continue
                root = to_fwd(proj.get("root") or "")
                if not contained(workspace.root, root):
                    continue        # 不属于这个工作区的工程，不外溢
                chip_target = str(chip.get("target") or chip.get("id") or "")
                out.append(Target(
                    id=name if not tid else f"{name}#{tid}",
                    label=name if not tid else f"{name} · {tid}",
                    board=chip_target.split("/")[0] if chip_target else "",
                    root=root,
                    build_dir=to_fwd(proj.get("work_dir") or ""),
                    artifacts={},
                ))
        return out

    # ── Q4：视图 ────────────────────────────────────────────────
    def views(self, workspace: Workspace) -> list[ViewDecl]:
        return list(VIEWS) if workspace.supports(CAP_VIEWS) else []

    def view(self, workspace: Workspace, view_id: str, target: str = "",
             depth: int | None = None) -> dict:
        if not workspace.supports(CAP_VIEWS):
            raise WorkspaceError(f"工作区 {workspace.id} 不提供视图（无构建产物）")
        known = {v.id for v in VIEWS}
        if view_id not in known:
            raise WorkspaceError(
                f"未知视图 {view_id!r}（可选：{', '.join(sorted(known))}）")
        if view_id == "deps":
            # 依赖清单是**工作区级**视图（不依赖某个 target）：模块树、revision
            # 由 provider 自己去问 `west list`，核心只拿到一份 {modules: [...]}。
            from elab.platform import westws

            return {"modules": westws._modules(self.cfg, workspace=workspace.root)}
        work_dir = self._work_dir(workspace, target)
        from elab.platform import zephyr_meta as meta

        if view_id == "footprint":
            return meta.footprint(work_dir, depth=_depth(depth))
        return getattr(meta, view_id)(work_dir)

    # ── 动作：让工作区做一件事（写动作双闸在这里）────────────────
    def action(self, workspace: Workspace, action: str, **options) -> dict:
        """执行一条工作区动作；``options`` 就是 HTTP body 的其余字段。

        为什么动作也住在这里：动作名（``update`` / ``init``）与 ``meta`` 的
        ``kind`` 都是生态词汇。路由层只做 ``/actions/{action}`` 的转发，
        不认识任何一条动作 —— 否则"新增一个动作"又要改核心与 HTTP ICD 两处。

        ★ 写动作的两道闸（``allow_agent_write`` + ``confirm``）由 provider 守：
          provider 才是"哪些动作会改盘"的知情者，放在路由层就得在核心复制一份
          动作清单（D3 明确不留两套 ICD）。
        """
        from elab.platform import westexec as west

        if action == "status":
            return west.status(self.cfg, app_dir=str(options.get("app") or ""))

        if action in ("list", "boards"):
            return west.read_snapshot(
                self.cfg, action,
                q=str(options.get("q") or ""),
                refresh=options.get("refresh") is True,
                limit=_int(options.get("limit"), 200),
            )

        if action == "meta":
            return self._meta(options)

        if action in _WRITE_ACTIONS:
            if options.get("allow_agent_write") is not True:
                raise WorkspaceError(
                    f"{action} 是写动作，需要 allow_agent_write=true（用户须显式开启）")
            if options.get("confirm") is not True:
                raise WorkspaceError(f"{action} 会改工作区文件，必须 confirm=true")
            timeout_s = _int(options.get("timeout_s"), 0)
            if action == "update":
                return west.update(self.cfg, modules=options.get("modules"),
                                   timeout_s=timeout_s)
            return west.init(
                self.cfg,
                directory=str(options.get("dir") or ""),
                manifest=str(options.get("manifest") or "zephyr"),
                timeout_s=timeout_s,
            )

        raise WorkspaceError(
            f"未知动作 {action!r}（可选：{', '.join(_ACTIONS)}）")

    def _meta(self, options: dict) -> dict:
        """``meta`` 动作：构建元数据的按类型投影（与视图同一批读函数）。"""
        kind = str(options.get("kind") or "").strip()
        if kind not in _META_KINDS:
            raise WorkspaceError(
                f"meta 的 kind 必须是 {'/'.join(_META_KINDS)}，收到 {kind!r}")
        project = str(options.get("project") or "").strip()
        work_dir = self._project_work_dir(project)
        if not work_dir:
            raise WorkspaceError(f"没有这个工程，或它未声明构建目录：{project!r}")
        from elab.platform import zephyr_meta as meta

        if kind == "footprint":
            return meta.footprint(work_dir, depth=_depth(options.get("depth")))
        return getattr(meta, kind)(work_dir)

    def _project_work_dir(self, project: str) -> str:
        """工程名 → 展开后的构建目录（解析不到返回空串）。

        与 :meth:`_work_dir` 的区别：这条按**工程名**取（``meta`` 动作的历史
        口径），不经 target 选择，因此不需要工作区围栏 —— 它只被已认领的
        工作区的动作调用。
        """
        raw = self.cfg.projects.get(project) if project else None
        if not raw:
            return ""
        try:
            return to_fwd(self.cfg.project_ctx(raw).get("work_dir") or "")
        except (KeyError, ElabError):
            return ""

    def _work_dir(self, workspace: Workspace, target: str) -> str:
        if not target:
            raise WorkspaceError(f"视图需要 target（工作区 {workspace.id}）")
        try:
            proj = self.cfg.resolved_project(target.split("#")[0])
        except ElabError as exc:
            raise WorkspaceError(f"没有这个 target：{target}") from exc
        root = to_fwd(proj.get("root") or "")
        if not contained(workspace.root, root):
            raise WorkspaceError(f"target {target} 不属于工作区 {workspace.id}")
        wd = _proj_work_dir(proj)
        if not wd:
            raise WorkspaceError(f"target {target} 未声明构建目录")
        return wd


__all__ = ["PROVIDER_API", "PROVIDER_ID", "PROVIDER_VERSION", "VIEWS",
           "ZephyrWorkspaces"]