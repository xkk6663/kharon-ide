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

import os
import socket
import subprocess
import sys
import time
import urllib.request
from collections import deque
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
    if path == "/api/workspaces":
        return _list_workspaces(h)
    if path == "/api/workspaces/discover":
        return _discover_workspaces(h, qs)
    if path == "/api/workspaces/check":
        return _check_workspace(h, _first(qs, "path"))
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
    if u.path == "/api/workspaces":
        return _add_workspace(h)
    if u.path == "/api/workspaces/active":
        return _use_workspace(h)
    if u.path == "/api/workspaces/remove":
        return _remove_workspace(h)
    if u.path == "/api/workspaces/init":
        return _init_workspace(h)
    if u.path == "/api/workspaces/launch":
        return _launch_workspace(h)
    if u.path == "/api/workspaces/pull":
        return _pull_workspace(h)
    if u.path.startswith(_WORKSPACES):
        return _post_action(h, u.path, qs)
    return False


def handle_delete(h, u, qs):
    if u.path == "/api/workspaces/remove":
        return _remove_workspace(h)
    return False


# ── 工作区登记簿（切换整个工作区） ──────────────────────────────
# 与 `/api/workspace`（当前工作区事实）分工不同：这里管"这台机器上有哪些、
# 现在用哪个"。判据全部落在 `.kharon/`（wsregistry），不复制一份到内存。
def _registry_mod():
    from elab.core import wsregistry

    return wsregistry


def _restart_hint() -> str:
    return ("已在运行的驾驶舱/DSH 实例根在启动时固化：换实例或重启后生效")


def _list_workspaces(h):
    reg = _registry_mod()
    resolved = reg.resolution(h.cfg.root)
    active = reg.active(h.cfg.root)
    rows = []
    for entry in reg.entries(h.cfg.root):
        info = reg.describe(entry.get("path") or "")
        rows.append({
            **info,
            # 登记名优先：describe() 的 name 来自 workspace.yaml（可能为空）
            "name": entry.get("name") or info["name"],
            "path": entry.get("path"),
            "active": bool(active) and info["path"].lower() == str(active).replace("\\", "/").lower(),
        })
    return h._json({
        "ok": True,
        "registry": str(reg.registry_path(h.cfg.root)),
        "active": str(active) if active else "",
        "source": resolved["source"],
        "root": str(resolved["root"]),
        "workspaces": rows,
    })


def _check_workspace(h, path: str):
    reg = _registry_mod()
    raw = str(path or "").strip()
    if not raw:
        return h._err(400, "缺 ?path=<工作区目录>")
    target = Path(raw).expanduser()
    return h._json({"ok": True, **reg.describe(target)})


# 发现时不下钻的目录：上游树 / 产物 / 依赖（进去只会拖慢，不可能再套一个工作区）
DISCOVER_SKIP = {
    ".git", ".west", ".kharon", ".work", ".deps", ".pytest_cache", "__pycache__",
    "build", "node_modules", "zephyr", "modules", "bootloader", "tools",
    "packs", "providers", "venv", ".venv", "AppData", "Windows", "Program Files",
}


def _split_roots(raw: str) -> list[Path]:
    text = str(raw or "").strip()
    if not text:
        return []
    parts: list[str] = []
    for chunk in text.replace(";", os.pathsep).split(os.pathsep):
        parts.extend(x for x in chunk.split(",") if x.strip())
    return [Path(x.strip()).expanduser() for x in parts if x.strip()]


def _discover_workspaces(h, qs):
    """在给定根下找 Zephyr 工作区（``.west/config`` 是唯一判据）。

    只读、有界（深度 ≤ 6 / 访问 ≤ 20000 目录 / 结果 ≤ 50），不跟随符号链接，
    不进上游树与产物目录。给 agent 的「自动发现」用：先发现，再 inspect，再决定登记谁。
    """
    try:
        depth = int((_first(qs, "depth") or "3") or 3)
    except ValueError:
        return h._err(400, "depth 必须是整数")
    depth = max(1, min(6, depth))

    roots = _split_roots(_first(qs, "roots"))
    roots_source = "request"
    if not roots:
        env_roots = (os.environ.get("WORKSPACE_SEARCH_ROOTS") or "").strip()
        roots = _split_roots(env_roots)
        roots_source = "env:WORKSPACE_SEARCH_ROOTS" if roots else "default"
    if not roots:
        roots = [Path(h.cfg.root).parent, Path.home() / "kharon-workspaces"]

    reg = _registry_mod()
    registered = {str(e.get("path") or "").replace("\\", "/").lower(): str(e.get("name") or "")
                  for e in reg.entries(h.cfg.root)}
    active = reg.active(h.cfg.root)
    active_key = str(active).replace("\\", "/").lower() if active else ""

    from kharon import wspack

    want = wspack.platform_revision(h.cfg.root)
    found: list[dict] = []
    visited = 0
    scanned_roots: list[str] = []
    max_nodes, limit = 20000, 50

    for root in roots:
        if not root.is_dir():
            continue
        scanned_roots.append(str(root))
        queue: deque[tuple[Path, int]] = deque([(root, 0)])
        seen: set[str] = set()
        while queue and visited < max_nodes and len(found) < limit:
            current, level = queue.popleft()
            key = str(current).lower()
            if key in seen:
                continue
            seen.add(key)
            visited += 1
            if (current / ".west" / "config").is_file():
                info = reg.describe(current)
                have = wspack.west_revision(current)
                found.append({
                    **info,
                    "registered": info["path"].lower() in registered,
                    "registeredName": registered.get(info["path"].lower(), ""),
                    "active": info["path"].lower() == active_key,
                    "platform": {"want": want, "have": have,
                                 "match": bool(want and have and want == have)},
                })
                continue                     # 工作区根不再下钻：里面没有第二个工作区
            if level >= depth:
                continue
            try:
                children = sorted((p for p in current.iterdir() if p.is_dir()),
                                  key=lambda p: p.name.lower())
            except OSError:
                continue
            for child in children:
                if child.name in DISCOVER_SKIP or child.name.startswith("."):
                    continue
                if child.is_symlink():
                    continue
                queue.append((child, level + 1))

    return h._json({
        "ok": True,
        "roots": scanned_roots,
        "rootsSource": roots_source,
        "depth": depth,
        "scanned": visited,
        "candidates": found,
        "platform": want,
        "hint": ("" if found else "这些根下没发现 .west/config：确认路径，或先用 workspace init 落一份示例工作区"),
    })


def _path_arg(body: dict) -> str:
    return str(body.get("path") or "").strip()


def _add_workspace(h):
    reg = _registry_mod()
    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    raw = _path_arg(body)
    target = Path(raw).expanduser()
    if not raw or not target.is_absolute():
        return h._err(400, "path 必须是绝对路径（浏览器拿不到就调 POST /api/pick-folder）")
    try:
        entry = reg.add(h.cfg.root, target, name=str(body.get("name") or ""))
        if body.get("use"):
            reg.set_active(h.cfg.root, entry["path"])
    except (FileNotFoundError, ValueError) as exc:
        return h._err(400, str(exc))
    except OSError as exc:
        return h._err(500, f"写登记簿失败（{h.cfg.root}）：{exc}")
    return h._json({"ok": True, "entry": entry, "restartRequired": True,
                    "hint": _restart_hint()})


def _use_workspace(h):
    reg = _registry_mod()
    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    target = str(body.get("target") or body.get("name") or "").strip()
    if not target:
        return h._err(400, "缺 target（登记名或工作区绝对路径）")
    entry = reg.find(h.cfg.root, target)
    if entry is None:
        return h._err(404, f"没有找到工作区 {target!r}：先 POST /api/workspaces 登记")
    try:
        reg.set_active(h.cfg.root, entry["path"])
    except (FileNotFoundError, ValueError) as exc:
        return h._err(400, str(exc))
    except OSError as exc:
        return h._err(500, f"写指针失败：{exc}")
    return h._json({"ok": True, "active": entry["path"], "entry": entry,
                    "restartRequired": True, "hint": _restart_hint()})


def _remove_workspace(h):
    reg = _registry_mod()
    body = h._body()
    target = ""
    if isinstance(body, dict):
        target = str(body.get("target") or body.get("name") or "").strip()
    if not target:
        return h._err(400, "缺 target（登记名或工作区绝对路径）")
    entry = reg.remove(h.cfg.root, target)
    if entry is None:
        return h._err(404, f"没有找到工作区 {target!r}")
    return h._json({"ok": True, "removed": entry,
                    "active": str(reg.active(h.cfg.root) or ""),
                    "restartRequired": True, "hint": _restart_hint()})


def _init_workspace(h):
    """把官方骨架写到指定目录（导入示例工作区），只补缺、不覆盖。"""
    reg = _registry_mod()
    from kharon import examples

    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    raw = _path_arg(body)
    target = Path(raw).expanduser()
    if not raw or not target.is_absolute():
        return h._err(400, "path 必须是绝对路径")
    result = examples.apply(target)
    if not result.get("ok"):
        return h._err(500, result.get("message") or "骨架不可用")
    try:
        # 与 CLI 同口径：新目录默认用目录名登记（骨架自述的 name 是模板名）
        entry = reg.add(h.cfg.root, target, name=str(body.get("name") or target.name))
        if body.get("use", True):
            reg.set_active(h.cfg.root, entry["path"])
    except (FileNotFoundError, ValueError) as exc:
        return h._err(400, str(exc))
    except OSError as exc:
        return h._err(500, f"写登记簿失败：{exc}")
    return h._json({
        "ok": True,
        "target": result["target"],
        "created": result["created"],
        "skipped": result["skipped"],
        "examples": [e["product"] for e in result["examples"]],
        "entry": entry,
        "restartRequired": True,
        "hint": _restart_hint(),
    })


def _pull_workspace(h):
    """拉 zip / 目录到指定落点（只写不存在的文件），并登记。"""
    reg = _registry_mod()
    from kharon import wspack

    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    src = str(body.get("src") or "").strip()
    if not src or not Path(src).expanduser().is_absolute():
        return h._err(400, "src 必须是绝对路径（zip 或已解压目录）")
    name = str(body.get("name") or "").strip()
    dest_raw = str(body.get("to") or "").strip()
    dest = (Path(dest_raw).expanduser() if dest_raw
            else (Path(h.cfg.root).parent / (name or Path(src).stem)))
    try:
        info = wspack.pull(src, dest, overwrite=bool(body.get("overwrite")))
        entry = reg.add(h.cfg.root, dest, name=name or info.get("name") or "")
        if body.get("use"):
            reg.set_active(h.cfg.root, entry["path"])
    except (FileNotFoundError, ValueError) as exc:
        return h._err(400, str(exc))
    except OSError as exc:
        return h._err(500, f"拉取失败：{exc}")
    return h._json({"ok": True, **info, "entry": entry,
                    "restartRequired": True, "hint": _restart_hint()})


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


# ── 起一台新实例：让「切换」从"重启后生效"变成"马上能用" ──────────────
_LANCHED: dict[str, dict] = {}
_PORT_FIRST, _PORT_LAST = 8340, 8399


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def _pick_port() -> int:
    for port in range(_PORT_FIRST, _PORT_LAST + 1):
        if _port_free(port):
            return port
    raise OSError(f"{_PORT_FIRST}-{_PORT_LAST} 没有空闲端口")


def _ready(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/capabilities", timeout=1) as res:
            return 200 <= res.status < 300
    except Exception:                                  # noqa: BLE001 - 就绪探测只看通不通
        return False


def _launch_workspace(h):
    """给某个工作区起一台独立驾驶舱（新端口），返回可直接打开的 URL。

    ★ 为什么不在本进程换根：``Config`` 在启动时固化根，硬换会让 workspace_tree /
      provider 注册 / run 登记簿处在半新半旧的状态。起新进程 = 干净的新实例。
    """
    reg = _registry_mod()
    body = h._body()
    if not isinstance(body, dict):
        return h._err(400, "请求体必须是 JSON 对象")
    target = str(body.get("target") or body.get("path") or "").strip()
    if not target:
        return h._err(400, "缺 target（登记名或工作区绝对路径）")
    entry = reg.find(h.cfg.root, target)
    if entry is None:
        return h._err(404, f"没有找到工作区 {target!r}：先登记")
    root = Path(entry["path"]).resolve()
    if not root.is_dir():
        return h._err(400, f"工作区目录不存在：{root}")

    key = str(root).lower()
    cached = _LANCHED.get(key)
    if cached and _ready(cached["port"]):
        return h._json({"ok": True, "url": cached["url"], "port": cached["port"],
                        "target": str(root), "pid": cached["pid"], "reused": True})

    try:
        port = int(body.get("port") or 0) or _pick_port()
    except (OSError, ValueError) as exc:
        return h._err(500, str(exc))
    if not _port_free(port):
        return h._err(409, f"端口 {port} 已被占用：换一个 port，或先关掉占用它的进程")

    ide_root = Path(h.cfg.root)
    env = os.environ.copy()
    # 本进程的根是旧工作区：必须剥掉这些变量，否则子进程仍按旧值解析。
    for name in ("ZEPHYR_ROOT", "ELAB_ZEPHYR_ROOT", "WORKSPACE_ROOT"):
        env.pop(name, None)
    env["WORKSPACE_ROOTS"] = str(root)
    env["PYTHONPATH"] = os.pathsep.join(
        [str(ide_root / "services")]
        + ([env["PYTHONPATH"]] if env.get("PYTHONPATH") else []))
    cmd = [sys.executable, "-m", "kharon", "cockpit", "--port", str(port)]
    flags = 0
    if os.name == "nt":
        flags = 0x00000008 | 0x00000200                 # DETACHED_PROCESS | NEW_PROCESS_GROUP
    try:
        proc = subprocess.Popen(                        # noqa: S603 - argv 固定，只有整数端口
            cmd, cwd=str(ide_root), env=env,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=flags, close_fds=True)
    except OSError as exc:
        return h._err(500, f"起实例失败：{exc}")

    deadline = time.time() + 20
    while time.time() < deadline:
        if _ready(port):
            url = f"http://127.0.0.1:{port}/"
            _LANCHED[key] = {"port": port, "pid": proc.pid, "url": url}
            return h._json({"ok": True, "url": url, "port": port,
                            "target": str(root), "pid": proc.pid, "reused": False})
        if proc.poll() is not None:
            break
        time.sleep(0.25)

    try:
        proc.terminate()
    except OSError:
        pass
    return h._err(500, (
        f"实例没在 20s 内就绪（端口 {port}）：手工跑 kharon cockpit --port {port} 看输出；"
        "常见原因是该工作区还没 bootstrap（缺 zephyr/）"))
