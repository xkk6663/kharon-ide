"""cockpit.api.routes.zephyr_platform —— Zephyr 版本与拉取模式（Web 端「环境准备」）。

与 DSH 插件的 `/kharon/api/platform` 同源：两边都只调 `kharon platform` CLI，
不复制业务逻辑。差异只在"根从哪来"——Web 端按**当前活动工作区**起子进程：

    IDE_ROOT      = cfg.root
    ZEPHYR_ROOT   = cfg.workspace_root

这样切换工作区后（重启驾驶舱）读到的是那台工作区自己的 `kharon-manifest/`。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET  | `/api/platform/versions?refresh=1` | 版本列表 + 芯片候选项 + 当前 lock |
| GET  | `/api/platform/preview?ref=&mode=&chip=` | 影响预览（`use --dry-run`，零写盘） |
| POST | `/api/platform/use` | 切版（必须 `{confirm:true}`；同步，前端 10 分钟超时） |
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime
from pathlib import Path

#: `kharon platform` 子进程的兜底超时（秒）
VERSIONS_TIMEOUT = 120
PREVIEW_TIMEOUT = 60
USE_TIMEOUT = 900


def _env(cfg) -> dict:
    env = os.environ.copy()
    env["IDE_ROOT"] = str(cfg.root)
    env["ELAB_ROOT"] = str(cfg.root)
    env["ZEPHYR_ROOT"] = str(cfg.workspace_root)
    services = str(Path(cfg.root) / "services")
    parts = [p for p in (env.get("PYTHONPATH") or "").split(os.pathsep) if p]
    if services not in parts:
        parts.insert(0, services)
    env["PYTHONPATH"] = os.pathsep.join(parts)
    return env


def _run(cfg, args: list[str], timeout: int) -> dict:
    try:
        from elab import _winproc

        extra = _winproc.proc_kwargs()
    except Exception:                                  # noqa: BLE001 - 非 Windows 无额外参数
        extra = {}
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "kharon", "platform", *args],
            cwd=str(cfg.root), env=_env(cfg),
            capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout, **extra)
    except subprocess.TimeoutExpired:
        return {"code": -1, "stdout": "", "stderr": f"超时（{timeout}s）",
                "lines": [f"超时（{timeout}s）"]}
    except OSError as exc:
        return {"code": -1, "stdout": "", "stderr": str(exc), "lines": [str(exc)]}
    lines = [ln for ln in ((proc.stdout or "") + (proc.stderr or "")).splitlines() if ln.strip()]
    return {"code": proc.returncode, "stdout": proc.stdout or "",
            "stderr": proc.stderr or "", "lines": lines}


def _last_json(text: str) -> dict:
    text = (text or "").strip()
    if not text:
        return {}
    try:
        data = json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return {}
        try:
            data = json.loads(text[start:end + 1])
        except ValueError:
            return {}
    return data if isinstance(data, dict) else {}


def _failure(run: dict, code: str) -> dict:
    return {
        "ok": False,
        "code": code,
        "message": run["stderr"].strip().splitlines()[-1] if run["stderr"].strip() else "命令失败",
        "hint": "手工等价命令：kharon platform use <tag>",
        "lines": run["lines"][-40:],
    }


def _scope_args(mode: str, chip: str) -> list[str]:
    if mode == "full":
        return ["--full"]
    name = (chip or "").strip()
    return ["--chip", name] if name else []


def _chips(cfg) -> list[dict]:
    """可选的芯片（带板级 target），供按需模式下拉；没有就空列表。"""
    try:
        from elab.topology import topology

        data = topology(cfg) or {}
    except Exception:                                  # noqa: BLE001 - 没装芯片包时不算错
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for chip in data.get("chips") or []:
        target = str(chip.get("target") or "")
        if target == "" or target in seen:
            continue
        seen.add(target)
        out.append({
            "id": str(chip.get("id") or ""),
            "label": str(chip.get("part") or chip.get("id") or target),
            "target": target,
            "core": str(chip.get("core") or ""),
        })
    return sorted(out, key=lambda item: item["target"])


def _active(cfg) -> dict:
    path = Path(cfg.workspace_root) / "kharon-manifest" / "platform.lock.json"
    try:
        lock = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(lock, dict):
        return {}
    zephyr = lock.get("zephyr") if isinstance(lock.get("zephyr"), dict) else {}
    return {
        "channel": str(lock.get("channel") or ""),
        "scope": str(lock.get("scope") or ""),
        "chips": lock.get("chips") if isinstance(lock.get("chips"), list) else [],
        "zephyr": {"commit": str(zephyr.get("commit") or ""),
                   "tag": str(zephyr.get("tag") or "")},
        "verified": bool(lock.get("verified")),
        "sdk": lock.get("sdk") if isinstance(lock.get("sdk"), dict) else {},
    }


def handle_get(h, path, qs):
    if path == "/api/platform/versions":
        refresh = (qs.get("refresh") or [""])[0] in ("1", "true", "yes")
        args = ["versions", "--json"] + (["--refresh"] if refresh else ["--offline"])
        run = _run(h.cfg, args, VERSIONS_TIMEOUT)
        data = _last_json(run["stdout"])
        if not isinstance(data.get("tags"), list):
            payload = _failure(run, "versions-failed")
            payload.update({"at": datetime.now().isoformat(timespec="seconds"),
                            "chips": _chips(h.cfg), "active": _active(h.cfg)})
            return h._json(payload)
        data.update({"ok": True,
                     "at": datetime.now().isoformat(timespec="seconds"),
                     "chips": _chips(h.cfg), "active": _active(h.cfg)})
        return h._json(data)

    if path == "/api/platform/preview":
        ref = (qs.get("ref") or [""])[0].strip()
        if ref == "":
            return h._err(400, "缺 ref：要预览哪个 tag / commit")
        mode = (qs.get("mode") or ["full"])[0]
        chip = (qs.get("chip") or [""])[0]
        args = ["use", ref, "--dry-run", "--json", *_scope_args(mode, chip)]
        run = _run(h.cfg, args, PREVIEW_TIMEOUT)
        plan = _last_json(run["stdout"])
        if not plan:
            return h._json(_failure(run, "preview-failed"))
        return h._json({
            "ok": plan.get("ok") is not False and bool(plan.get("sha")),
            "at": datetime.now().isoformat(timespec="seconds"),
            "plan": plan,
            "lines": run["lines"][-40:],
        })
    return False


def handle_post(h, u, qs):
    if getattr(u, "path", u) != "/api/platform/use":
        return False
    body = h._body()
    if not isinstance(body, dict) or body.get("confirm") is not True:
        return h._err(400, "切版会改清单 / lock / workspace.yaml 并 git checkout："
                           "请求体需要 {confirm: true}")
    ref = str(body.get("ref") or "").strip()
    if ref == "":
        return h._err(400, "缺 ref：要切到哪个 tag / commit")
    mode = str(body.get("mode") or "full")
    chip = str(body.get("chip") or "")
    args = ["use", ref, "--json", *_scope_args(mode, chip)]
    if body.get("acceptUnverified") is True:
        args.append("--accept-unverified")
    run = _run(h.cfg, args, USE_TIMEOUT)
    result = _last_json(run["stdout"])
    if not result:
        return h._json(_failure(run, "platform-failed"))
    result.update({"at": datetime.now().isoformat(timespec="seconds"),
                   "lines": run["lines"][-40:],
                   "active": _active(h.cfg)})
    return h._json(result)
