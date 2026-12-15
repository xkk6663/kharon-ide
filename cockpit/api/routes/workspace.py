"""cockpit.api.routes.workspace —— 工作区 / 视图 / 动作 / 包（通用 ICD）。

**对外契约只有工作区语义**（分层解耦 P4 / D3）：

* ``GET  /api/workspaces/{id}/views/{view}``   —— 读 provider 声明的一条视图；
* ``POST /api/workspaces/{id}/actions/{action}`` —— 让工作区做一件事。

``{id}`` 可以是 ``/api/workspace`` 返回的 ``workspace.id``，也可以是字面量
``current``（由 ``?project=`` 决定是哪个工作区）。动作名、视图名、视图参数
全部由 provider 定义，**本文件不认识任何一条** —— 这是"加一个生态不用改
HTTP ICD"的唯一保证（生态私有的读口与写口已在 P4 删除，不留别名，见
``docs/design/技术方案_工作区分层解耦.md`` §5-P4）。
"""

from __future__ import annotations

import sys
from pathlib import Path
from urllib.parse import unquote

_ROOT = Path(__file__).resolve()
for _anc in _ROOT.parents:
    if (_anc / "services" / "elab").is_dir():
        _ROOT = _anc
        break
_HERE = _ROOT / "cockpit"
for _p in (str(_ROOT), str(_ROOT / "services")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from cockpit.core import *  # noqa: F401,F403
from cockpit.run.manager import *  # noqa: F401,F403
from cockpit.platform.summary import *  # noqa: F401,F403
from cockpit.platform.modes import *  # noqa: F401,F403
from cockpit.platform.state import *  # noqa: F401,F403
from cockpit.platform.jobs import *  # noqa: F401,F403
from cockpit.debug.helpers import *  # noqa: F401,F403
from cockpit.debug.manager import *  # noqa: F401,F403

from elab.contracts.workspace import WorkspaceError  # noqa: E402

#: 通用工作区前缀。``views`` / ``actions`` 都在它下面，所以一条前缀就够。
_WORKSPACES = "/api/workspaces/"
#: 字面量 ``current``：由查询参数 ``?project=`` 解析成具体工作区。
_CURRENT = "current"


def handle_get(h, path, qs):
    if path == "/api/workspace":
        # 工作区事实（「三形态 + 双拓扑」的读口，2026-11-18）：
        # ★ 默认**只读文件系统**（不跑 west）—— L1「看懂」必须零依赖；
        #   要模块/板子清单时加 `?modules=1`（那时才跑 west list / boards）。
        # 这是"哪个工作区"的总入口：它的 `workspace.id` 就是下面 `{id}` 的取值。
        return h._json(_workspace_view(
            h.cfg,
            app=(qs.get("app") or qs.get("project") or [""])[0],
            with_modules=(qs.get("modules") or ["0"])[0].lower()
                         in ("1", "true", "yes"),
            refresh=(qs.get("refresh") or ["0"])[0].lower() in ("1", "true", "yes"),
        ))
    if path.startswith(_WORKSPACES):
        return _get_view(h, path, qs)
    if path == "/api/packs":
        # 适配包 / 社区市场投影（内核事实源；工具层只渲染）。
        # ?market=0 可跳过市场索引读取（离线/慢网络）；?q= 只返回命中的市场条目。
        with_market = (qs.get("market") or ["1"])[0].lower() not in ("0", "false", "no")
        q = (qs.get("q") or [""])[0]
        return h._json(pkg_mod.status(h.cfg, include_market=with_market,
                                         query=q))
    if path == "/api/pkg/job":
        # 包操作任务快照（202 后前端 500ms 轮询这里）。
        job_id = (qs.get("job") or [""])[0]
        snap = h.pkg_jobs.snapshot(job_id)
        if snap is None:
            return h._err(404, "没有这个包操作任务（或已结束很久）")
        return h._json(snap)
    return False


def handle_post(h, u, qs):
    if u.path.startswith(_WORKSPACES):
        return _post_action(h, u.path, qs)
    return False


# ── GET /api/workspaces/{id}/views/{view} ───────────────────────
def _get_view(h, path, qs):
    parsed = _split(path, "views")
    if parsed is None:
        return False
    workspace_id, view_id = parsed
    reg = _registry(h)
    ws, hint = _resolve(h, reg, workspace_id, project=_first(qs, "project"))
    if ws is None:
        return h._err(404, hint)

    declared = {v.id: v for v in reg.views(ws.id)}
    decl = declared.get(view_id)
    if decl is None:
        options = f"（可选：{', '.join(sorted(declared))}）" if declared else \
            "（该工作区不提供视图：没有构建产物）"
        return h._err(404, f"工作区 {ws.id} 没有视图 {view_id!r}{options}")

    # 目标：`?target=` 优先，`?project=` 是同一件事的常用写法。
    target = _first(qs, "target") or _first(qs, "project")
    if not target and decl.scope != "workspace":
        return h._err(404, (
            f"视图 {view_id!r} 按目标取数：补 ?project=<工程名> 或 ?target=<目标 id>"
            f"（工程清单见 GET /api/projects）"))

    # 视图自己的参数原样透传（例如用量报告的 depth）：核心只搬值，不解释。
    options: dict = {}
    depth = _first(qs, "depth")
    if depth:
        options["depth"] = depth
    try:
        return h._json(reg.view(ws.id, view_id, target, **options))
    except WorkspaceError as exc:
        # 视图读不出来 = 这份资源不存在（产物没生成 / 目标不在工作区）。
        # 「未构建」不在这里：那时 provider 返回 200 + ok:false，界面才好说缺什么。
        return h._err(404, str(exc))


# ── POST /api/workspaces/{id}/actions/{action} ──────────────────
def _post_action(h, path, qs):
    parsed = _split(path, "actions")
    if parsed is None:
        return False
    workspace_id, action = parsed
    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    # 动作已在路径上：body 里若还带 `action`，它不该有第二个真相，丢弃。
    options = {str(k): v for k, v in body.items() if k != "action"}
    # 工作区解析与动作参数同源：`?project=` 优先，其次 body 的 project/app。
    project = (_first(qs, "project") or str(options.get("project") or "")
               or str(options.get("app") or ""))
    reg = _registry(h)
    ws, hint = _resolve(h, reg, workspace_id, project=project)
    if ws is None:
        return h._err(404, hint)
    # 写动作的两道闸在 provider 里（它才是"哪些动作会改盘"的知情者）。
    return h._json(reg.action(ws.id, action, **options))


# ── 公共小工具 ──────────────────────────────────────────────────
def _registry(h):
    """一次请求一个注册表：缓存与 provider 失败记录都按请求隔离。"""
    from elab.workspaces.registry import WorkspaceRegistry

    return WorkspaceRegistry(h.cfg)


def _split(path: str, kind: str) -> tuple[str, str] | None:
    """``/api/workspaces/<id>/<kind>/<name>`` → ``(id, name)``。

    ``id`` 要 ``unquote``：provider 生成的 id 可能含 ``:`` / ``#``（例如
    ``<provider>:<目录名>#<摘要>``），客户端不转义时 ``#`` 会被当成 URL 片段。
    """
    rest = path[len(_WORKSPACES):]
    parts = [unquote(p) for p in rest.split("/")]
    if len(parts) != 3 or parts[1] != kind or not parts[0] or not parts[2]:
        return None
    return parts[0], parts[2]


def _first(qs: dict, key: str) -> str:
    return (qs.get(key) or [""])[0]


def _resolve(h, reg, workspace_id: str, *, project: str = ""):
    """``{id}`` → ``(Workspace, "")``；解析不到返回 ``(None, 一句修复提示)``。

    修复提示必须"可执行"：告诉用户去哪个端点看 id、或补哪个查询参数。
    只说"没找到"等于把问题原样丢回去。
    """
    if workspace_id != _CURRENT:
        ws = reg.get(workspace_id)
        if ws is None:
            return None, (
                f"未发现工作区 {workspace_id!r}：GET /api/workspace 的 workspace.id "
                f"是可用 id；也可以传 {_CURRENT!r} 并用 ?project=<工程名> 指定")
        return ws, ""

    start = ""
    if project:
        start = _project_root(h.cfg, project)
        if not start:
            return None, (
                f"没有这个工程（或它未声明 root）：{project!r}；"
                f"工程名见 GET /api/projects，新工程先 kharon adapt 登记")
    ws = reg.discover(start)
    if ws is None:
        return None, (
            "当前目录不是任何 provider 认领的工作区：用 ?project=<工程名> 指定，"
            "或先 kharon bootstrap 建工作区")
    return ws, ""


def _project_root(cfg, name: str) -> str:
    """工程名 → 展开后的工程根（解析不到返回空串，交给调用方回 404）。"""
    try:
        proj = cfg.resolved_project(name)
    except ElabError:
        return ""
    return to_fwd(proj.get("root") or "")
