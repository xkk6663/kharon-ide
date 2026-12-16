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
| POST | `/api/platform/prepare` | 一键拉取 Zephyr 模块（job；`bootstrap` 默认通道，不含 SDK） |
| GET  | `/api/platform/prepare?job=<id>` | 拉取进度尾 |
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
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
    # 子进程 stdout 是管道：不关缓冲的话，拉取日志要等进程结束才一次性出现
    env["PYTHONUNBUFFERED"] = "1"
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


# ── 一键拉取（bootstrap 默认通道：只拉 Zephyr 模块，不含 SDK/工具链）──────
# 为什么 job 化：全量通道会拉几十个模块，HTTP 同步等几分钟不可接受；
# 前端轮询尾部输出，与 DSH 插件的切版 job 同一套交互。

_JOBS: dict[str, dict] = {}
_JOBS_LOCK = threading.Lock()
_CURRENT = {"id": ""}
_SEQ = {"n": 0}
TAIL_LINES = 400


def _job_snapshot(job: dict) -> dict:
    return {
        "id": job["id"],
        "status": job["status"],
        "code": job["code"],
        "startedAt": job["startedAt"],
        "endedAt": job["endedAt"],
        "lineCount": job["lineCount"],
        "lines": job["lines"][-TAIL_LINES:],
    }


def _start_prepare(cfg) -> dict:
    with _JOBS_LOCK:
        current = _JOBS.get(_CURRENT["id"])
        if current and current["status"] == "running":
            return {"ok": False, "code": "busy",
                    "message": f"已有一轮拉取在跑（job {current['id']}）",
                    "job": _job_snapshot(current)}
        _SEQ["n"] += 1
        job = {
            "id": f"pf-{int(datetime.now().timestamp())}-{_SEQ['n']}",
            "status": "running",
            "code": None,
            "startedAt": datetime.now().isoformat(timespec="seconds"),
            "endedAt": "",
            "lines": [],
            "lineCount": 0,
            "proc": None,
        }
        _JOBS[job["id"]] = job
        _CURRENT["id"] = job["id"]
        for key in [k for k, v in _JOBS.items()
                    if v["status"] != "running"][:-6]:
            _JOBS.pop(key, None)

    try:
        from elab import _winproc

        extra = _winproc.proc_kwargs()
    except Exception:                                  # noqa: BLE001
        extra = {}
    try:
        proc = subprocess.Popen(
            [sys.executable, "-m", "kharon", "bootstrap"],
            cwd=str(cfg.root), env=_env(cfg),
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace",
            bufsize=1, **extra)
    except OSError as exc:
        job["status"] = "failed"
        job["code"] = -1
        job["endedAt"] = datetime.now().isoformat(timespec="seconds")
        job["lines"] = [f"启动 kharon bootstrap 失败：{exc}"]
        job["lineCount"] = 1
        return {"ok": False, "code": "spawn-failed",
                "message": f"启动 kharon bootstrap 失败：{exc}", "job": _job_snapshot(job)}

    job["proc"] = proc

    def pump() -> None:
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                text = line.rstrip()
                if text:
                    job["lines"].append(text)
                    job["lineCount"] += 1
                    if len(job["lines"]) > TAIL_LINES:
                        job["lines"] = job["lines"][-TAIL_LINES:]
        finally:
            rc = proc.wait()
            job["code"] = rc
            job["status"] = "ok" if rc == 0 else "failed"
            job["endedAt"] = datetime.now().isoformat(timespec="seconds")

    threading.Thread(target=pump, daemon=True).start()
    return {"ok": True, "job": _job_snapshot(job)}


def handle_get(h, path, qs):
    if path == "/api/platform/prepare":
        job_id = (qs.get("job") or [""])[0].strip()
        if job_id == "":
            return h._err(400, "缺 job：先用 POST /api/platform/prepare 启动")
        job = _JOBS.get(job_id)
        if not job:
            return h._err(404, f"没有这个 job：{job_id}")
        return h._json({"ok": True, "job": _job_snapshot(job)})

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
    path = getattr(u, "path", u)
    if path == "/api/platform/prepare":
        body = h._body()
        if not isinstance(body, dict) or body.get("confirm") is not True:
            return h._err(400, "一键拉取会写工作区并拉模块：请求体需要 {confirm: true}")
        return h._json(_start_prepare(h.cfg))
    if path != "/api/platform/use":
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
