"""Kharon MCP —— 面向 agent 的 13 个意图级工具（stdio）。

设计约束（与 `docs/IDE功能核查` 的结论一致）：
  * **不重写执行逻辑**：所有动作都走已存在的 cockpit HTTP API；
  * **不复制 daemon**：MCP 进程只是客户端，默认复用/拉起 8334 的 cockpit；
  * **不做 29 个叶子命令的 1:1 映射**：只暴露 13 个意图
    （status/projects/plan/run/run_status/cancel/ensure + log/serial/debug/matrix/board/workspace）；
  * **错误统一成 envelope**：agent 不需要解析 CLI 的纯文本 stderr；
  * **写级单一事实源**：每个描述结尾带 `【只读】/【写 L1】/【写 L2】/【写 L3】` 标记。
    标记同时对模型可见；DSH 插件按同一套标记解析（它拿不到 MCP annotations）。
    另可用 `KHARON_MCP_REQUIRE_CONFIRM=1` 让 L2/L3 必须带 `confirm=true`（无 UI 部署用）。

启动：
    kharon mcp
    python -m kharon_mcp.server --url http://127.0.0.1:8334

MCP 传输：stdio，一行一个 JSON-RPC 2.0 消息（MCP 标准）。
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

SERVER_NAME = "kharon"
SERVER_VERSION = "0.2.0"
DEFAULT_URL = "http://127.0.0.1:8334"
PROTOCOL_VERSION = "2025-06-18"


class CockpitError(RuntimeError):
    def __init__(self, message: str, status: int = 0, body: Any = None):
        super().__init__(message)
        self.status = status
        self.body = body


class CockpitClient:
    """cockpit HTTP API 的最小客户端（stdlib，无第三方依赖）。"""

    def __init__(self, url: str = DEFAULT_URL, *, autostart: bool = True,
                 root: str | None = None):
        self.url = url.rstrip("/")
        self.autostart = autostart
        self.root = Path(root).resolve() if root else _ide_root()
        self._started = False

    # ── HTTP ──────────────────────────────────────────────────────
    def _request(self, method: str, path: str, body: dict | None = None,
                 *, timeout: float = 30.0) -> Any:
        data = None
        headers = {"Accept": "application/json"}
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(self.url + path, data=data,
                                     headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                if not raw:
                    return {}
                try:
                    return json.loads(raw.decode("utf-8"))
                except json.JSONDecodeError:
                    return {"text": raw.decode("utf-8", "replace")}
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", "replace")
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                payload = {"error": raw}
            msg = payload.get("error") or payload.get("message") or raw
            raise CockpitError(str(msg), exc.code, payload) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise CockpitError(f"cockpit 不可达：{self.url}（{exc}）") from exc

    def get(self, path: str, **kwargs) -> Any:
        self.ensure()
        return self._request("GET", path, **kwargs)

    def post(self, path: str, body: dict, **kwargs) -> Any:
        self.ensure()
        return self._request("POST", path, body, **kwargs)

    def delete(self, path: str, body: dict, **kwargs) -> Any:
        self.ensure()
        return self._request("DELETE", path, body, **kwargs)

    # ── 生命周期 ──────────────────────────────────────────────────
    def ensure(self) -> None:
        try:
            self._request("GET", "/api/capabilities", timeout=1.5)
            return
        except CockpitError:
            if not self.autostart:
                raise
        self._spawn()
        deadline = time.monotonic() + 20
        last: Exception | None = None
        while time.monotonic() < deadline:
            try:
                self._request("GET", "/api/capabilities", timeout=1.5)
                return
            except CockpitError as exc:
                last = exc
                time.sleep(0.4)
        raise CockpitError(
            f"cockpit 自动拉起失败（{self.root}）：{last}；"
            "请先手动运行 `kharon cockpit --port 8334`")

    def _spawn(self) -> None:
        if self._started:
            return
        self._started = True
        port = urllib.parse.urlparse(self.url).port or 8334
        env = dict(os.environ)
        pypath = [str(self.root / "services"), str(self.root)]
        if env.get("PYTHONPATH"):
            pypath.append(env["PYTHONPATH"])
        env["PYTHONPATH"] = os.pathsep.join(pypath)
        env.setdefault("ELAB_HOST", "kharon")
        env["ELAB_ROOT"] = str(self.root)
        env["IDE_ROOT"] = str(self.root)
        env.setdefault("ZEPHYR_ROOT", str(self.root.parent / "zephyr-workspace"))
        log_path = self.root / ".work" / "mcp-cockpit.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log = log_path.open("a", encoding="utf-8")
        kwargs: dict[str, Any] = {}
        if os.name == "nt":
            kwargs["creationflags"] = (
                subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS)
        # 用 `python -m kharon cockpit` 而不是直接 cockpit.server：
        # 前者负责双根/环境变量/端口解析，和用户手动启动走同一条路。
        subprocess.Popen(
            [sys.executable, "-m", "kharon", "cockpit", "--port", str(port)],
            cwd=str(self.root), env=env, stdout=log, stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL, close_fds=True, **kwargs)


def _ide_root() -> Path:
    env = os.environ.get("IDE_ROOT") or os.environ.get("ELAB_ROOT")
    if env:
        return Path(env).resolve()
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "kharon.cmd").is_file() and (parent / "services" / "elab").is_dir():
            return parent
    return Path.cwd().resolve()


# ── 工具实现 ──────────────────────────────────────────────────────
def _project_brief(p: dict) -> dict:
    steps = p.get("steps") or {}
    ready = [k for k, v in steps.items() if isinstance(v, dict) and v.get("ok")]
    blocked = {k: str((v or {}).get("reason") or "")
               for k, v in steps.items()
               if isinstance(v, dict) and not v.get("ok")}
    return {
        "name": p.get("name"),
        "chip": p.get("chip"),
        "root": p.get("root"),
        "archetype": p.get("archetype"),
        "target": p.get("target"),
        "targets": p.get("targets") or [],
        "ready_steps": ready,
        "blocked_steps": blocked,
        "probe": p.get("probe"),
    }


def tool_status(client: CockpitClient) -> dict:
    caps = client.get("/api/capabilities")
    projects = client.get("/api/projects")
    items = projects.get("projects") or []
    return {
        "cockpit": {
            "url": client.url,
            "version": (caps.get("cockpit") or {}).get("version"),
            "dist_ready": (caps.get("cockpit") or {}).get("dist_ready"),
            "root": caps.get("root"),
        },
        "python": caps.get("python"),
        "projects": len(items),
        "active_runs": caps.get("active_runs") or [],
        "serial": {
            "available": bool((caps.get("serial") or {}).get("available")),
            "backend": (caps.get("serial") or {}).get("backend"),
            "ports": len((caps.get("serial") or {}).get("ports") or []),
        },
        "packs": {
            "active": (caps.get("packs") or {}).get("active"),
            "installed": [p.get("name") for p in
                          ((caps.get("packs") or {}).get("installed") or [])],
        },
        "steps": caps.get("steps"),
    }


def tool_projects(client: CockpitClient, args: dict) -> dict:
    data = client.get("/api/projects")
    query = str(args.get("query") or "").strip().lower()
    archetype = str(args.get("archetype") or "").strip()
    out = []
    for p in data.get("projects") or []:
        if archetype and str(p.get("archetype") or "") != archetype:
            continue
        if query and query not in " ".join(str(p.get(k) or "") for k in
                                           ("name", "chip", "root", "archetype")).lower():
            continue
        out.append(_project_brief(p) if not args.get("detail") else p)
    return {"count": len(out), "projects": out}


def tool_plan(client: CockpitClient, args: dict) -> dict:
    project = _need(args, "project")
    q = {
        "project": project,
        "steps": _steps_arg(args.get("steps")),
        "clean": "1" if args.get("clean") else "0",
        "jobs": args.get("jobs"),
        "target": args.get("target"),
    }
    query = {k: v for k, v in q.items() if v not in (None, "")}
    pv = client.get("/api/plan?" + urllib.parse.urlencode(query))
    blockers = pv.get("blockers")
    if blockers is None:
        # 兼容旧 cockpit：从 plan[].blocked 派生，避免把“有阻断”误报成可执行。
        blockers = [{"step": e.get("step"), "note": e.get("note") or ""}
                    for e in (pv.get("plan") or []) if e.get("blocked")]
    # 只回 agent 真正需要的字段；完整 plan 保留 commands/effects。
    return {
        "project": pv.get("project"),
        "target": pv.get("target"),
        "steps": pv.get("steps"),
        "executable": pv.get("executable", not bool(blockers)),
        "blockers": blockers,
        "warnings": pv.get("warnings") or [],
        "provider": pv.get("provider"),
        "plan": pv.get("plan") or [],
    }


def tool_run(client: CockpitClient, args: dict) -> dict:
    project = _need(args, "project")
    # ★ cockpit 的 spawn 不校验项目是否存在（会先返回 202，再在子进程里失败）；
    #   agent 工具必须在 202 之前把“项目名打错”变成明确错误。
    known = [p.get("name") for p in (client.get("/api/projects") or {}).get("projects") or []]
    if project not in known:
        raise CockpitError(
            f"项目不存在：{project}；可用项目：{', '.join(str(x) for x in known)}", 404)
    body = {
        "project": project,
        "target": args.get("target"),
        "steps": _steps_list(args.get("steps")) or None,
        "clean": bool(args.get("clean")),
        "jobs": args.get("jobs"),
        "actor": args.get("actor") or "agent",
        "verbose": bool(args.get("verbose")),
    }
    body = {k: v for k, v in body.items() if v is not None}
    return client.post("/api/run", body, timeout=45)


def tool_run_status(client: CockpitClient, args: dict) -> dict:
    run_id = str(args.get("run") or "").strip()
    after = int(args.get("after") or 0)
    limit = min(max(int(args.get("limit") or 200), 1), 1000)
    active = (client.get("/api/runs/active") or {}).get("active") or []
    if run_id:
        ev = client.get("/api/run-events?" + urllib.parse.urlencode(
            {"run": run_id, "from": after}))
        events = ev.get("events") or []
        return {
            "run": run_id,
            "active": next((a for a in active if a.get("run") == run_id), None),
            "event_count": len(events),
            "last_seq": (events[-1].get("seq") if events else after),
            "events": events[-limit:],
            "truncated": len(events) > limit,
        }
    runs = (client.get("/api/runs") or {}).get("runs") or []
    return {"active": active, "runs": runs[:10], "run_count": len(runs)}


def tool_cancel(client: CockpitClient, args: dict) -> dict:
    return client.post("/api/cancel", {
        "run": _need(args, "run"),
        "reason": args.get("reason") or "agent 取消",
    })


def tool_ensure(client: CockpitClient, args: dict) -> dict:
    board = str(args.get("board") or "").strip()
    all_boards = args.get("all_boards") is True
    do_apply = args.get("apply") is True
    install_tools = args.get("install_tools") is True
    if not board and not all_boards:
        raise CockpitError("缺少 board；或用 all_boards=true 扫描全部 board")
    if install_tools and not do_apply:
        raise CockpitError("install_tools 必须与 apply=true 一起使用")
    body = {
        "board": board,
        "app": args.get("app") or "",
        "product": args.get("product") or "",
        "probe": args.get("probe") or "",
        "all_boards": all_boards,
        "apply": do_apply,
        "install_tools": install_tools,
        "force": args.get("force") is True,
    }
    # 只读预览给 120s（首次枚举 board 需要跑 west list）；写盘/装工具更长。
    timeout = 7200 if install_tools else (600 if do_apply else 120)
    return client.post("/api/chip/ensure", body, timeout=timeout)


def _need(args: dict, key: str) -> str:
    value = str(args.get(key) or "").strip()
    if not value:
        raise CockpitError(f"缺少参数 {key}")
    return value


def _steps_arg(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return ",".join(str(x) for x in value)
    return str(value)


def _steps_list(value) -> list[str]:
    """cockpit `/api/run` 的 steps 必须是数组；别把 "doctor" 当字符集。"""
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        return [str(x).strip() for x in value if str(x).strip()]
    text = str(value).strip()
    if not text:
        return []
    return [x.strip() for x in text.split(",") if x.strip()]



# ── 写级（单一事实源：描述结尾的标记） ─────────────────────────────
# 标记同时对模型可见 —— 等于把「这步会真烧板」写进提示。
# 细化规则（按 args）与 DSH 插件侧逐条一致，见 docs §3.2.3。
LEVEL_MARK = {
    "L0": "【只读】",
    "L1": "【写 L1】",
    "L2": "【写 L2】",
    "L3": "【写 L3】",
}

BASE_LEVEL = {
    "kharon_status": "L0",
    "kharon_projects": "L0",
    "kharon_plan": "L0",
    "kharon_run": "L1",
    "kharon_run_status": "L0",
    "kharon_cancel": "L1",
    "kharon_ensure": "L3",
    "kharon_log": "L0",
    "kharon_serial": "L2",
    "kharon_debug": "L2",
    "kharon_matrix": "L0",
    "kharon_board": "L0",
    "kharon_workspace": "L2",
}

SERIAL_READ: dict[str, tuple[str, tuple[str, ...]]] = {
    "console": ("/api/serial/console", ("limit",)),
    "bytes": ("/api/serial/monitor/bytes", ("after", "dir", "limit")),
    "decoded": ("/api/serial/monitor/decoded", ("after",)),
    "frames": ("/api/serial/frames", ("project",)),
    "stats": ("/api/serial/monitor/stats", ()),
    "issues": ("/api/serial/monitor/issues", ()),
    "control": ("/api/serial/control", ("project",)),
    "profiles": ("/api/serial/log-profiles", ("project",)),
    "widgets": ("/api/serial/widgets", ("project",)),
    "job": ("/api/serial/widget/job", ("id",)),
}

SERIAL_WRITE: dict[str, str] = {
    "write": "/api/serial",
    "monitor": "/api/serial/monitor",
    "capture": "/api/serial/capture",
    "loop": "/api/serial/loop",
    "widget_run": "/api/serial/widget/run",
    "widget_cancel": "/api/serial/widget/cancel",
    "widget_pause": "/api/serial/widget/pause",
}

SERIAL_REQUIRED: dict[str, tuple[str, ...]] = {
    "write": ("data",),
    "loop": ("data",),
    "monitor": ("action",),
    "widget_run": ("project", "id"),
    "widget_cancel": ("id",),
    "widget_pause": ("id",),
}

DEBUG_READ: dict[str, tuple[str, tuple[str, ...]]] = {
    "session": ("/api/debug/session", ("debug_session",)),
    "stack": ("/api/debug/stack", ("debug_session", "thread")),
    "variables": ("/api/debug/variables", ("debug_session", "frame", "scope", "var")),
    "registers": ("/api/debug/registers", ("debug_session", "group", "format")),
    "breakpoints": ("/api/debug/breakpoints", ("debug_session",)),
    "memory": ("/api/debug/memory", ("debug_session", "addr", "count")),
    "source": ("/api/debug/source", ("debug_session", "file", "start", "count")),
    "disasm": ("/api/debug/disasm", ("debug_session", "addr", "count", "mode")),
    "watch": ("/api/debug/watch", ("debug_session",)),
    "peripherals": ("/api/debug/peripherals", ("debug_session", "path", "read")),
    "rtos": ("/api/debug/rtos", ("debug_session",)),
    "zephyr": ("/api/debug/zephyr", ("debug_session",)),
    "audit": ("/api/debug/audit", ("limit",)),
}

DEBUG_WRITE: dict[str, tuple[str, tuple[str, ...]]] = {
    "open": ("/api/debug/session", ("project",)),
    "control": ("/api/debug/control", ("debug_session", "action")),
    "write_registers": ("/api/debug/registers", ("debug_session", "items")),
    "breakpoint": ("/api/debug/breakpoints", ("debug_session", "op")),
    "watch_op": ("/api/debug/watch", ("debug_session", "op")),
    "evaluate": ("/api/debug/evaluate", ("debug_session", "expr")),
    "write": ("/api/debug/write", ("debug_session", "target")),
}

DEBUG_DELETE: dict[str, tuple[str, tuple[str, ...]]] = {
    "close": ("/api/debug/session", ("debug_session",)),
}


def _onhw_steps(client: CockpitClient) -> set[str]:
    try:
        caps = client.get("/api/capabilities")
    except CockpitError:
        return set()
    return set(((caps.get("steps") or {}).get("onhw")) or [])


def effective_level(name: str, args: dict,
                    client: CockpitClient | None = None) -> str:
    """静态写级 + 按 args 细化。未知工具保守当 L2。"""
    if name == "kharon_run":
        steps = set(_steps_list(args.get("steps")))
        if steps and client is not None and steps & _onhw_steps(client):
            return "L2"
        return "L1"
    if name == "kharon_ensure":
        write = args.get("apply") is True or args.get("install_tools") is True
        return "L3" if write else "L0"
    if name == "kharon_serial":
        action = str(args.get("action") or "").strip().lower()
        return "L0" if action in SERIAL_READ else "L2"
    if name == "kharon_debug":
        action = str(args.get("action") or "").strip().lower()
        return "L0" if action in DEBUG_READ else "L2"
    if name == "kharon_workspace":
        action = str(args.get("action") or "").strip().lower()
        if action in ("discover", "list", "inspect"):
            return "L0"
        return "L3" if action == "import" else "L2"
    return BASE_LEVEL.get(name, "L2")


def _confirm_required() -> bool:
    raw = str(os.environ.get("KHARON_MCP_REQUIRE_CONFIRM", "")).strip().lower()
    return raw in ("1", "true", "yes", "on")


def _confirm_ok(args: dict) -> bool:
    if args.get("confirm") is True:
        return True
    params = args.get("params")
    return isinstance(params, dict) and params.get("confirm") is True


# ── 事件 → 日志通道（镜像 cockpit-ui-core/channels.ts，debug 独立成通道） ──
LOG_CHANNELS = ("build", "flash", "debug", "serial", "tools")

_LOGISH_TOPICS = frozenset({
    "proc/stdout", "proc/stderr", "proc/stdout-batch",
    "run/step-enter", "run/step-exit",
})

_EVENT_KEEP = (
    "seq", "ts", "topic", "step", "line", "ok", "detail",
    "index", "total", "steps", "steps_ok", "steps_failed",
)


def channel_of_step(step: str) -> str:
    if step.startswith("tool:"):
        return "tools"
    if step == "flash":
        return "flash"
    if step == "debug_verify":
        return "debug"
    if step == "monitor":
        return "serial"
    return "build"


def channel_of_event(ev: dict) -> str | None:
    """None = 不属于任何日志通道（run/start、心跳等）。"""
    topic = str(ev.get("topic") or "")
    step = str(ev.get("step") or "")
    if topic.startswith("serial/"):
        return "serial"
    if topic not in _LOGISH_TOPICS or step == "":
        return None
    return channel_of_step(step)


def tool_log(client: CockpitClient, args: dict) -> dict:
    run_id = _need(args, "run")
    channel = str(args.get("channel") or "all").strip().lower()
    if channel != "all" and channel not in LOG_CHANNELS:
        raise CockpitError(
            f"channel 必须是 all 或 {'/'.join(LOG_CHANNELS)}：{channel!r}")
    after = int(args.get("after") or 0)
    limit = min(max(int(args.get("limit") or 200), 1), 1000)
    ev = client.get("/api/run-events?" + urllib.parse.urlencode(
        {"run": run_id, "from": after}))
    fetched = ev.get("events") or []
    # last_seq 取**未过滤**流的尾：agent 下次拿它当 after 才不会漏事件。
    last_seq = fetched[-1].get("seq") if fetched else after
    matched = [e for e in fetched
               if channel == "all" or channel_of_event(e) == channel]
    trimmed = [{k: e[k] for k in _EVENT_KEEP if k in e}
               for e in matched[-limit:]]
    return {
        "run": run_id,
        "channel": channel,
        "fetched": len(fetched),
        "matched": len(matched),
        "event_count": len(trimmed),
        "last_seq": last_seq,
        "events": trimmed,
        "truncated": len(matched) > limit,
    }


def tool_matrix(client: CockpitClient, args: dict) -> dict:
    group = str(args.get("group") or "").strip()
    path = "/api/matrix"
    if group:
        path += "?" + urllib.parse.urlencode({"group": group})
    return client.get(path)


_BOARD_MAX_NODES = 300
_BOARD_REFRESH_MIN_S = 300.0
_board_last_refresh = 0.0


def _prune(node: dict, depth: int, budget: list[int]) -> dict:
    out = {k: v for k, v in node.items() if k != "children"}
    kids = node.get("children") or []
    budget[0] -= 1
    if depth <= 0 or not kids:
        if kids:
            out["children_omitted"] = len(kids)
        out["children"] = []
        return out
    kept: list[dict] = []
    for kid in kids:
        if budget[0] <= 0:
            out["children_omitted"] = len(kids) - len(kept)
            break
        kept.append(_prune(kid, depth - 1, budget))
    out["children"] = kept
    return out


def _find_node(nodes: list, node_id: str) -> dict | None:
    for node in nodes:
        if node.get("id") == node_id:
            return node
        found = _find_node(node.get("children") or [], node_id)
        if found is not None:
            return found
    return None


def tool_board(client: CockpitClient, args: dict) -> dict:
    global _board_last_refresh
    action = str(args.get("action") or "tree").strip().lower()
    if action not in ("tree", "modules", "arch"):
        raise CockpitError(f"action 必须是 tree/modules/arch：{action!r}")
    if action == "arch":
        return client.get("/api/architecture")

    refresh = args.get("refresh") is True
    refresh_applied = False
    if refresh:
        now = time.monotonic()
        if now - _board_last_refresh >= _BOARD_REFRESH_MIN_S:
            _board_last_refresh = now
            refresh_applied = True
    path = "/api/workspace/tree" + ("?refresh=1" if refresh_applied else "")
    # 树是全套端点里最贵的一个（4 路并发，首屏 5–9 s），给足超时。
    data = client.get(path, timeout=90)

    nodes = data.get("tree") or []
    node_id = str(args.get("node") or "").strip()
    if action == "modules":
        node_id = node_id or "shared:modules"
    if node_id:
        target = _find_node(nodes, node_id)
        if target is None:
            raise CockpitError(f"树里没有节点：{node_id}", 404)
        nodes = [target]

    depth = min(max(int(args.get("depth") or 2), 1), 3)
    budget = [_BOARD_MAX_NODES]
    pruned = [_prune(n, depth, budget) for n in nodes]
    out = {
        "action": action,
        "node": node_id or None,
        "depth": depth,
        "refresh_applied": refresh_applied,
        "root": data.get("root"),
        "stats": data.get("stats"),
        "tree": pruned,
        "node_budget_left": budget[0],
        "truncated": budget[0] <= 0,
    }
    if action == "tree" and not node_id:
        out["environment"] = data.get("environment")
    return out


def tool_workspace(client: CockpitClient, args: dict, action: str) -> dict:
    """工作区登记簿的统一门面：发现 / 登记 / 切换 / 导入。

    读动作零副作用；写动作落 ``.kharon/``（登记簿 + 指针）。
    ★ 切换只改指针：**正在运行的 daemon 根不变**，返回里的 ``restartRequired``
      与 ``hint`` 就是这件事，别把"切换成功"当成"这台实例已经在用新根"。
    """
    if action == "discover":
        roots = args.get("roots")
        if isinstance(roots, list):
            roots = os.pathsep.join(str(x) for x in roots if str(x).strip())
        params = {"roots": roots or "", "depth": args.get("depth", 3)}
        return client.get(_query("/api/workspaces/discover", params, ("roots", "depth")))
    if action == "list":
        return client.get("/api/workspaces")
    if action == "inspect":
        params = {"path": _need(args, "path")}
        return client.get(_query("/api/workspaces/check", params, ("path",)))
    if action == "register":
        return client.post("/api/workspaces", {
            "path": _need(args, "path"),
            "name": str(args.get("name") or ""),
            "use": args.get("use") is True,
        })
    if action == "switch":
        return client.post("/api/workspaces/active", {"target": _need(args, "target")})
    if action == "launch":
        # 起一台独立实例（新端口）——"切换"从"重启后生效"变成"马上能用"。
        return client.post("/api/workspaces/launch", {
            "target": _need(args, "target"),
            "port": int(args.get("port") or 0),
        })
    if action == "import":
        src = str(args.get("src") or "").strip()
        if src:
            return client.post("/api/workspaces/pull", {
                "src": src,
                "to": str(args.get("to") or ""),
                "name": str(args.get("name") or ""),
                "use": args.get("use") is True,
            })
        return client.post("/api/workspaces/init", {
            "path": _need(args, "path"),
            "name": str(args.get("name") or ""),
            "use": args.get("use", True) is not False,
        })
    raise KeyError(action)


def _params_of(args: dict) -> dict:
    params = args.get("params")
    if params is None:
        return {}
    if not isinstance(params, dict):
        raise CockpitError("params 必须是对象")
    return params


def _query(path: str, params: dict, keys: tuple[str, ...]) -> str:
    q = {k: params[k] for k in keys
         if k in params and params[k] is not None and params[k] != ""}
    return path + ("?" + urllib.parse.urlencode(q) if q else "")


def _require_params(action: str, params: dict, keys: tuple[str, ...]) -> None:
    for key in keys:
        value = params.get(key)
        if value is None or (isinstance(value, str) and not value.strip()):
            raise CockpitError(f"{action} 需要 params.{key}")


def tool_serial(client: CockpitClient, args: dict) -> dict:
    action = str(args.get("action") or "").strip().lower()
    params = _params_of(args)
    if action in SERIAL_READ:
        path, keys = SERIAL_READ[action]
        return client.get(_query(path, params, keys))
    if action in SERIAL_WRITE:
        _require_params(action, params, SERIAL_REQUIRED.get(action, ()))
        body = dict(params)
        body.setdefault("actor", str(args.get("actor") or "agent"))
        return client.post(SERIAL_WRITE[action], body, timeout=120)
    known = sorted(set(SERIAL_READ) | set(SERIAL_WRITE))
    raise CockpitError(f"未知 action：{action!r}；可用：{'/'.join(known)}")


def tool_debug(client: CockpitClient, args: dict) -> dict:
    action = str(args.get("action") or "").strip().lower()
    params = _params_of(args)
    if action in DEBUG_READ:
        path, keys = DEBUG_READ[action]
        return client.get(_query(path, params, keys))
    if action in DEBUG_WRITE:
        path, keys = DEBUG_WRITE[action]
        _require_params(action, params, keys)
        body = dict(params)
        body.setdefault("actor", str(args.get("actor") or "agent"))
        return client.post(path, body, timeout=120)
    if action in DEBUG_DELETE:
        path, keys = DEBUG_DELETE[action]
        _require_params(action, params, keys)
        body = dict(params)
        body.setdefault("actor", str(args.get("actor") or "agent"))
        return client.delete(path, body, timeout=120)
    known = sorted(set(DEBUG_READ) | set(DEBUG_WRITE) | set(DEBUG_DELETE))
    raise CockpitError(f"未知 action：{action!r}；可用：{'/'.join(known)}")


TOOLS: list[dict] = [
    {
        "name": "kharon_status",
        "description": "Kharon 是否在线、工作区/串口/活跃 run 的概览。【只读】",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_projects",
        "description": "列出/搜索 Kharon 工程，返回芯片、target、当前可执行/被阻断的步骤。【只读】",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "按名称/芯片/路径过滤"},
                "archetype": {"type": "string", "description": "如 zephyr"},
                "detail": {"type": "boolean", "description": "返回完整卡片"},
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_plan",
        "description": "只读预览：不执行任何东西，返回每步命令、effects、blockers 与 executable。先 plan 再 run。【只读】",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project": {"type": "string"},
                "target": {"type": "string"},
                "steps": {"description": "逗号分隔字符串或数组；缺省为 core 默认步骤",
                          "anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
                "clean": {"type": "boolean"},
                "jobs": {"type": "integer", "minimum": 1, "maximum": 128},
            },
            "required": ["project"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_run",
        "description": ("起一次 Kharon 闭环（build/flash/debug/monitor）。会真实执行命令；先 kharon_plan 确认。"
                       "steps 含 flash/debug_verify/monitor 时会动硬件（按 L2 对待）。【写 L1】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "project": {"type": "string"},
                "target": {"type": "string"},
                "steps": {"description": "逗号分隔字符串或数组",
                          "anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
                "clean": {"type": "boolean"},
                "jobs": {"type": "integer", "minimum": 1, "maximum": 128},
                "actor": {"type": "string", "enum": ["agent", "human"], "default": "agent"},
                "verbose": {"type": "boolean"},
            },
            "required": ["project"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True,
                        "idempotentHint": False, "openWorldHint": False},
    },
    {
        "name": "kharon_run_status",
        "description": "查活跃 run；给 run 时返回事件流快照（可按 after seq 增量读）。【只读】",
        "inputSchema": {
            "type": "object",
            "properties": {
                "run": {"type": "string"},
                "after": {"type": "integer", "minimum": 0, "default": 0},
                "limit": {"type": "integer", "minimum": 1, "maximum": 1000, "default": 200},
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_cancel",
        "description": "取消一个正在跑的 run（kill 进程树并落事件）。【写 L1】",
        "inputSchema": {
            "type": "object",
            "properties": {
                "run": {"type": "string"},
                "reason": {"type": "string"},
            },
            "required": ["run"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True,
                        "idempotentHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_ensure",
        "description": (
            "从 Zephyr board 事实自动配齐芯片：查询 board、生成 chip 描述、"
            "登记产品、预检 west/SDK/OpenOCD/模块。默认只读；apply=true 才写盘；"
            "install_tools=true 才执行 west update / sdk install。"
            "all_boards=true 可扫描全部 board 的三分类。"
            "apply=false 时是只读预览；apply/install_tools=true 才写盘或装工具（【写 L3】）。"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "board": {"type": "string",
                          "description": "board 名或完整 target，如 nucleo_g431rb"},
                "app": {"type": "string", "description": "Zephyr 应用目录（登记产品用）"},
                "product": {"type": "string", "description": "产品名（默认 board 名）"},
                "probe": {"type": "string", "description": "debug.probe（默认 dap）"},
                "all_boards": {"type": "boolean",
                               "description": "扫描全部 board；apply 时可批量生成"},
                "apply": {"type": "boolean", "description": "写盘（默认 false 只读）"},
                "install_tools": {"type": "boolean",
                                  "description": "配合 apply，执行 west update / sdk install"},
                "force": {"type": "boolean", "description": "覆盖无生成标记的人工文件"},
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True,
                        "idempotentHint": True, "openWorldHint": True},
    },
    {
        "name": "kharon_log",
        "description": (
            "按通道取某个 run 的日志尾：channel=all/build/flash/debug/serial/tools。"
            "after=seq 增量读，返回的 last_seq 是下一次该用的 after（按未过滤流算）。【只读】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "run": {"type": "string", "description": "run id"},
                "channel": {"type": "string",
                            "enum": ["all", "build", "flash", "debug", "serial", "tools"],
                            "default": "all"},
                "after": {"type": "integer", "minimum": 0, "default": 0},
                "limit": {"type": "integer", "minimum": 1, "maximum": 1000, "default": 200},
            },
            "required": ["run"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_serial",
        "description": (
            "串口门面：action 选动作，params 按端点要求原样透传。"
            "读动作（console/bytes/decoded/frames/stats/issues/control/profiles/widgets/job）只读；"
            "写动作（write/monitor/capture/loop/widget_run/widget_cancel/widget_pause）"
            "会真写串口或改监视状态，按 L2 对待。【写 L2】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["console", "bytes", "decoded", "frames", "stats", "issues",
                             "control", "profiles", "widgets", "job",
                             "write", "monitor", "capture", "loop",
                             "widget_run", "widget_cancel", "widget_pause"],
                    "description": "读动作只读；写动作按 L2 对待",
                },
                "params": {"type": "object", "additionalProperties": True,
                           "description": "动作参数，键名与 cockpit API 一致"},
                "actor": {"type": "string", "enum": ["agent", "human"], "default": "agent"},
            },
            "required": ["action"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True,
                        "idempotentHint": False, "openWorldHint": True},
    },
    {
        "name": "kharon_debug",
        "description": (
            "调试门面：action 选动作，params 按端点要求原样透传（会话 id 键名 debug_session）。"
            "读动作（session/stack/variables/registers/breakpoints/memory/source/disasm/watch/"
            "peripherals/rtos/zephyr/audit）只读；写动作（open/close/control/write_registers/"
            "breakpoint/watch_op/evaluate/write）动硬件或改会话，按 L2 对待。【写 L2】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["session", "stack", "variables", "registers", "breakpoints",
                             "memory", "source", "disasm", "watch", "peripherals", "rtos",
                             "zephyr", "audit",
                             "open", "close", "control", "write_registers", "breakpoint",
                             "watch_op", "evaluate", "write"],
                    "description": "读动作只读；写动作按 L2 对待",
                },
                "params": {"type": "object", "additionalProperties": True,
                           "description": "动作参数，键名与 cockpit API 一致"},
                "actor": {"type": "string", "enum": ["agent", "human"], "default": "agent"},
            },
            "required": ["action"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True,
                        "idempotentHint": False, "openWorldHint": True},
    },
    {
        "name": "kharon_matrix",
        "description": "多板对照矩阵：按 projects yaml 的 matrix: 分组聚合（只读留档 + 构建产物）。【只读】",
        "inputSchema": {
            "type": "object",
            "properties": {"group": {"type": "string", "description": "只取某个分组"}},
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_board",
        "description": (
            "板级/工作区事实源门面：action=tree 取工作区树（裁到 depth，节点上限 300）、"
            "modules 取 shared:modules 子树、arch 取架构拓扑；node 指定树节点 id 时只回该子树。"
            "refresh=true 绕过 5 分钟缓存，但服务端限频（300 s 一次，未生效会回 refresh_applied=false）。"
            "【只读】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["tree", "modules", "arch"], "default": "tree"},
                "node": {"type": "string", "description": "树节点 id，如 shared:modules"},
                "depth": {"type": "integer", "minimum": 1, "maximum": 3, "default": 2},
                "refresh": {"type": "boolean", "default": False},
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "kharon_workspace",
        "description": (
            "整个工作区（Zephyr workspace）的发现与切换："
            "action=discover 在给定根下找 .west/config（有界、只读，返回 apps/products/平台版本是否对齐）；"
            "list 看登记簿与当前根及来源；inspect 体检一个路径；"
            "register 登记；switch 切当前指针；launch 给该工作区起一台独立实例（新端口，返回 url）；"
            "import 落官方示例骨架（path）或拉别人的工作区包（src）。"
            "切换只改本机指针：CLI 下一条命令生效，运行中的 cockpit/daemon 需换实例或重启"
            "（返回值带 restartRequired）。discover/list/inspect 零副作用；"
            "register/switch 只写登记簿与指针；import 会落盘。【写 L2】"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["discover", "list", "inspect", "register", "switch", "launch", "import"],
                    "default": "list",
                },
                "path": {"type": "string", "description": "工作区目录（inspect/register/import）"},
                "roots": {"description": "discover 的起始根：数组或 pathsep 分隔字符串；缺省读 WORKSPACE_SEARCH_ROOTS，再缺省为 IDE 根父目录 + ~/kharon-workspaces",
                          "anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
                "depth": {"type": "integer", "minimum": 1, "maximum": 6, "default": 3},
                "target": {"type": "string", "description": "switch / launch 用：登记名或绝对路径"},
                "port": {"type": "integer", "minimum": 0, "maximum": 65535,
                         "description": "launch 用：指定端口（0 = 自动挑 8340–8399 空闲端口）"},
                "name": {"type": "string", "description": "登记名（缺省取 workspace.yaml 的 name / 目录名）"},
                "use": {"type": "boolean", "description": "register/import 时同时切换（默认 import 切换、register 不切）"},
                "src": {"type": "string", "description": "import 用：zip 或已解压目录（给了 src 就走 pull）"},
                "to": {"type": "string", "description": "pull 的落点目录（缺省 IDE 根兄弟目录/<名字>）"},
            },
            "required": ["action"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": False,
                        "idempotentHint": False, "openWorldHint": False},
    },
]


def dispatch(client: CockpitClient, name: str, args: dict) -> dict:
    if name == "kharon_status":
        return tool_status(client)
    if name == "kharon_projects":
        return tool_projects(client, args)
    if name == "kharon_plan":
        return tool_plan(client, args)
    if name == "kharon_run":
        return tool_run(client, args)
    if name == "kharon_run_status":
        return tool_run_status(client, args)
    if name == "kharon_cancel":
        return tool_cancel(client, args)
    if name == "kharon_ensure":
        return tool_ensure(client, args)
    if name == "kharon_log":
        return tool_log(client, args)
    if name == "kharon_serial":
        return tool_serial(client, args)
    if name == "kharon_debug":
        return tool_debug(client, args)
    if name == "kharon_matrix":
        return tool_matrix(client, args)
    if name == "kharon_board":
        return tool_board(client, args)
    if name == "kharon_workspace":
        return tool_workspace(client, args, str(args.get("action") or "list").strip().lower())
    raise KeyError(name)


# ── JSON-RPC / MCP ────────────────────────────────────────────────
def _response(rid, result=None, error=None) -> dict:
    out = {"jsonrpc": "2.0", "id": rid}
    if error is not None:
        out["error"] = error
    else:
        out["result"] = result
    return out


def handle(client: CockpitClient, msg: dict) -> dict | None:
    method = str(msg.get("method") or "")
    rid = msg.get("id")
    params = msg.get("params") or {}
    if rid is None:
        return None                      # notification：不需要响应
    try:
        if method == "initialize":
            return _response(rid, {
                "protocolVersion": params.get("protocolVersion") or PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                "instructions": ("先 kharon_plan 看 blockers/commands，再 kharon_run；"
                                 "所有执行都走同一个 cockpit daemon。"),
            })
        if method == "ping":
            return _response(rid, {})
        if method == "tools/list":
            return _response(rid, {"tools": TOOLS})
        if method == "tools/call":
            name = str(params.get("name") or "")
            args = params.get("arguments") or {}
            if not isinstance(args, dict):
                return _response(rid, error={"code": -32602, "message": "arguments 必须是对象"})
            if _confirm_required():
                level = effective_level(name, args, client)
                if level in ("L2", "L3") and not _confirm_ok(args):
                    return _response(rid, {
                        "content": [{"type": "text", "text": json.dumps({
                            "error": {
                                "message": (f"{name} 是 {level} 写操作，"
                                            "需要 confirm=true 才执行"
                                            "（KHARON_MCP_REQUIRE_CONFIRM 已开启）"),
                                "level": level,
                            },
                        }, ensure_ascii=False, indent=2)}],
                        "isError": True,
                    })
            try:
                data = dispatch(client, name, args)
            except KeyError:
                return _response(rid, error={"code": -32602,
                                             "message": f"未知工具：{name}"})
            except CockpitError as exc:
                return _response(rid, {
                    "content": [{"type": "text", "text": json.dumps({
                        "error": {"message": str(exc), "status": exc.status,
                                  "body": exc.body},
                    }, ensure_ascii=False, indent=2)}],
                    "isError": True,
                })
            except Exception as exc:                     # noqa: BLE001
                return _response(rid, {
                    "content": [{"type": "text", "text": json.dumps({
                        "error": {"message": f"{type(exc).__name__}: {exc}"},
                    }, ensure_ascii=False, indent=2)}],
                    "isError": True,
                })
            return _response(rid, {
                "content": [{"type": "text",
                             "text": json.dumps(data, ensure_ascii=False, indent=2)}],
                "structuredContent": data,
                "isError": False,
            })
        return _response(rid, error={"code": -32601, "message": f"未知方法：{method}"})
    except Exception as exc:                             # noqa: BLE001
        return _response(rid, error={"code": -32603,
                                     "message": f"{type(exc).__name__}: {exc}"})


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Kharon MCP server（stdio）")
    ap.add_argument("--url", default=os.environ.get("KHARON_COCKPIT_URL", DEFAULT_URL))
    ap.add_argument("--root", default=os.environ.get("IDE_ROOT") or os.environ.get("ELAB_ROOT"))
    ap.add_argument("--no-autostart", action="store_true",
                    help="cockpit 未启动时不自动拉起，直接返回错误")
    ns = ap.parse_args(argv)
    client = CockpitClient(ns.url, autostart=not ns.no_autostart, root=ns.root)

    # stdout 只允许 JSON-RPC；任何诊断都写 stderr。
    for line in sys.stdin.buffer:
        if not line.strip():
            continue
        try:
            msg = json.loads(line.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            print(f"[kharon-mcp] 非法 JSON：{exc}", file=sys.stderr)
            continue
        if not isinstance(msg, dict):
            continue
        reply = handle(client, msg)
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":                               # pragma: no cover
    raise SystemExit(main())
