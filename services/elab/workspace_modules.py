"""按模块拉取 west 依赖（驾驶舱工作区树的手动下载入口）。

与 ``westws`` 的分工：
- ``westws`` 只读，负责 ``west list`` 和「本地存不存在」；
- 本模块只做写动作：``west update <name>``，并把 stdout/stderr 原样带回前端。

安全边界：
- 模块名必须先在 ``west list`` 里出现，不能由前端拼任意参数；
- 工作区是 junction / symlink 时拒绝联网更新，避免改到目标仓库；
- 同一进程内串行拉取，避免多个 ``west update`` 同时改同一工作区。
"""

from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from pathlib import Path

from elab.core.config import Config, ElabError, to_fwd
from elab.platform import westws
from elab.platform._winproc import proc_kwargs

_PULL_LOCK = threading.Lock()
_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_TIMEOUT_S = 540
_MAX_OUTPUT = 6000


def _tail(text: str, limit: int = _MAX_OUTPUT) -> str:
    text = (text or "").strip()
    return text[-limit:] if len(text) > limit else text


def _last_line(text: str) -> str:
    for line in reversed((text or "").splitlines()):
        line = line.strip()
        if line:
            return line
    return ""


def _workspace(cfg: Config) -> Path:
    ws = Path(cfg.workspace_root)
    if not (ws / ".west").is_dir():
        raise ElabError(f"不是 west 工作区（缺 .west/config）：{ws}")
    try:
        if ws.is_symlink() or (hasattr(ws, "is_junction") and ws.is_junction()):
            raise ElabError(
                f"工作区是 junction / symlink，联网更新会改到目标仓库；已拒绝：{ws}")
    except OSError:
        pass
    return ws


def _module(cfg: Config, ws: Path, name: str) -> dict:
    mods = westws._modules(cfg, workspace=str(ws))
    rec = next((m for m in mods if str(m.get("name") or "") == name), None)
    if not rec:
        raise ElabError(f"模块不在当前 west 清单里：{name}")
    return rec


def _env(cfg: Config, ws: Path) -> dict:
    env = dict(os.environ)
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    base = ws / "zephyr"
    if (base / "CMakeLists.txt").is_file():
        env["ZEPHYR_BASE"] = str(base)
    sdk = str((cfg.host.get("tools") or {}).get("zephyr", {}).get("sdk") or "")
    if sdk:
        env["ZEPHYR_SDK_INSTALL_DIR"] = sdk
    return env


def pull_module(cfg: Config, name: str) -> dict:
    """执行 ``west update <name>``；无论成功失败都返回结构化结果。"""
    name = str(name or "").strip()
    if not name or not _NAME_RE.match(name):
        raise ElabError("模块名不合法")
    ws = _workspace(cfg)
    rec = _module(cfg, ws, name)
    if rec.get("present"):
        return {
            "ok": True, "already": True, "name": name, "rc": 0,
            "present": True, "path": to_fwd(ws / str(rec.get("path") or "")),
            "output": "", "error": "", "duration_s": 0.0,
        }

    py = westws.west_python(cfg)
    if not py:
        raise ElabError("找不到能运行 west 的 Python（检查 host / .deps/venv）")

    cmd = [py, "-m", "west", "update", name]
    started = time.time()
    with _PULL_LOCK:
        # 等锁期间别的请求可能已经把它拉下来，重新看一眼。
        rec = _module(cfg, ws, name)
        if rec.get("present"):
            return {
                "ok": True, "already": True, "name": name, "rc": 0,
                "present": True, "path": to_fwd(ws / str(rec.get("path") or "")),
                "output": "", "error": "", "duration_s": 0.0,
            }
        try:
            proc = subprocess.run(
                cmd, cwd=str(ws), env=_env(cfg, ws),
                capture_output=True, text=True, encoding="utf-8", errors="replace",
                timeout=_TIMEOUT_S, **proc_kwargs(),
            )
            rc = int(proc.returncode)
            output = _tail((proc.stdout or "") + (proc.stderr or ""))
            err = ""
        except subprocess.TimeoutExpired as exc:
            rc = -1
            raw = ""
            if isinstance(exc.stdout, bytes):
                raw = exc.stdout.decode("utf-8", "replace")
            elif isinstance(exc.stdout, str):
                raw = exc.stdout
            output = _tail(raw)
            err = f"拉取超时（>{_TIMEOUT_S}s）"
        except OSError as exc:
            rc = -1
            output = ""
            err = f"无法启动 west：{exc}"

    present = (ws / str(rec.get("path") or "")).exists()
    if present:
        westws.invalidate(str(ws))
        try:
            from elab.workspace_tree import invalidate as invalidate_tree
            invalidate_tree()
        except Exception:  # noqa: BLE001 - 缓存清不掉不影响拉取结果
            pass
    if rc != 0 and not err:
        err = f"拉取失败（rc={rc}）：{_last_line(output) or 'west update 无输出'}"
    elif rc == 0 and not present:
        err = "west update 返回 0，但模块目录仍不存在"
    return {
        "ok": rc == 0 and present,
        "already": False,
        "name": name,
        "rc": rc,
        "present": bool(present),
        "path": to_fwd(ws / str(rec.get("path") or "")),
        "output": output,
        "error": err,
        "duration_s": round(time.time() - started, 2),
    }
