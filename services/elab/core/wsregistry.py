"""工作区登记簿与「当前工作区」指针（切换整个工作区的最小事实）。

三件事，别的一律不做：

1. **登记**：``<IDE_ROOT>/.kharon/workspaces.json`` —— 名字 → 路径 + 时间戳；
2. **指针**：``<IDE_ROOT>/.kharon/active-workspace`` —— 一行绝对路径，**不带换行**；
3. **解析**：按名字或路径找一条登记，并给出工作区自述（``kharon-manifest/workspace.yaml``）。

为什么是文件而不是环境变量
--------------------------
CLI 每条命令重新读 → 切工作区不用重启 shell；``kharon.cmd`` 与驾驶舱在启动时读一次，
与 ``WORKSPACE_ROOTS`` 同源。``.kharon/`` 本来就是机器状态目录（已在 ``.gitignore``），
所以登记簿与指针都不入库。

与 ``workspace_provider.yaml`` 的区别
------------------------------------
那份清单回答「工作区**怎么被服务**」（stdio 插件）；本模块只回答
「这台机器上有哪些工作区、现在用哪个」。两者都由 ``WorkspaceRegistry`` 之外的人读，
不要互相代替。
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

REGISTRY_NAME = "workspaces.json"
POINTER_NAME = "active-workspace"
STATE_DIR = ".kharon"
WORKSPACE_MANIFEST = Path("kharon-manifest") / "workspace.yaml"
VERSION = 1


def _probe_writable(directory: Path) -> bool:
    try:
        directory.mkdir(parents=True, exist_ok=True)
        probe = directory / ".write-probe"
        probe.write_text("", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def fallback_state_dir() -> Path:
    """IDE 根只读时的状态目录（插件装在只读位置 / 受管安装）。

    ``KHARON_STATE_DIR`` > ``%LOCALAPPDATA%/kharon`` > ``~/.kharon``。
    """
    override = (os.environ.get("KHARON_STATE_DIR") or "").strip()
    if override:
        return Path(override).expanduser()
    local = (os.environ.get("LOCALAPPDATA") or "").strip()
    if local:
        return Path(local) / "kharon"
    return Path.home() / ".kharon"


def state_dir(ide_root) -> Path:
    """状态目录：优先 ``<IDE_ROOT>/.kharon``；不可写时整体落到 fallback。

    ★ 一旦某一侧已有状态文件，就**只读那一侧**并保持写在那儿（不搬家、不合并），
      否则"读 A 写 B"会让切换看起来时灵时不灵。
    """
    primary = Path(ide_root) / STATE_DIR
    fallback = fallback_state_dir()
    has_primary = (primary / REGISTRY_NAME).exists() or (primary / POINTER_NAME).exists()
    has_fallback = (fallback / REGISTRY_NAME).exists() or (fallback / POINTER_NAME).exists()
    if has_primary and _probe_writable(primary):
        return primary
    if has_fallback and _probe_writable(fallback):
        return fallback
    return primary if _probe_writable(primary) else fallback


def registry_path(ide_root) -> Path:
    return state_dir(ide_root) / REGISTRY_NAME


def pointer_path(ide_root) -> Path:
    return state_dir(ide_root) / POINTER_NAME


def _fwd(p) -> str:
    """统一正斜杠（与 elab.to_fwd 同口径；这里不 import config，避免循环依赖）。"""
    return str(p).replace("\\", "/")


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


# ── 读写 ────────────────────────────────────────────────────────
def load(ide_root) -> dict:
    """读登记簿；不存在 / 损坏都返回空表（不抛，门禁之外的第一屏要能打开）。"""
    path = registry_path(ide_root)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"version": VERSION, "active": "", "workspaces": []}
    if not isinstance(data, dict):
        return {"version": VERSION, "active": "", "workspaces": []}
    data.setdefault("version", VERSION)
    data.setdefault("active", "")
    if not isinstance(data.get("workspaces"), list):
        data["workspaces"] = []
    return data


def save(ide_root, data: dict) -> Path:
    path = registry_path(ide_root)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": VERSION,
        "active": str(data.get("active") or ""),
        "workspaces": list(data.get("workspaces") or []),
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def entries(ide_root) -> list[dict]:
    return [e for e in load(ide_root)["workspaces"] if isinstance(e, dict)]


# ── 指针 ────────────────────────────────────────────────────────
def active(ide_root) -> Path | None:
    """当前工作区根；指针不存在返回 ``None``。

    ★ 只认**存在的目录**：删掉的目录等于没有指针，否则每次命令都要在
      下游报一次"路径不存在"，把真正的错误盖掉。
    """
    try:
        raw = pointer_path(ide_root).read_text(encoding="utf-8").strip()
    except OSError:
        raw = ""
    if not raw:
        raw = str(load(ide_root).get("active") or "").strip()
    if not raw:
        return None
    path = Path(raw)
    return path.resolve() if path.is_dir() else None


def set_active(ide_root, path) -> Path:
    """写指针（同时回填登记簿的 ``active``，便于人直接看 json）。不带换行。"""
    target = Path(path).resolve()
    if not target.is_dir():
        raise FileNotFoundError(f"工作区目录不存在：{target}")
    pointer = pointer_path(ide_root)
    pointer.parent.mkdir(parents=True, exist_ok=True)
    pointer.write_text(_fwd(target), encoding="utf-8")
    data = load(ide_root)
    data["active"] = _fwd(target)
    for entry in data["workspaces"]:
        if isinstance(entry, dict) and _same(entry.get("path"), target):
            entry["last_used"] = _now()
    save(ide_root, data)
    return pointer


def clear_active(ide_root) -> None:
    for path in (pointer_path(ide_root),):
        try:
            path.unlink()
        except OSError:
            pass
    data = load(ide_root)
    data["active"] = ""
    save(ide_root, data)


# ── 登记 ────────────────────────────────────────────────────────
def _same(a, b) -> bool:
    try:
        return Path(str(a)).resolve() == Path(str(b)).resolve()
    except (OSError, ValueError):
        return False


def find(ide_root, name_or_path: str) -> dict | None:
    """按登记名或路径找一条；路径优先（同名不同路径时人的意图更明确）。"""
    raw = str(name_or_path or "").strip()
    if not raw:
        return None
    if Path(raw).expanduser().is_dir():
        target = Path(raw).expanduser().resolve()
        for entry in entries(ide_root):
            if _same(entry.get("path"), target):
                return entry
        return {"name": target.name, "path": _fwd(target), "unregistered": True}
    for entry in entries(ide_root):
        if str(entry.get("name") or "") == raw:
            return entry
    return None


def add(ide_root, path, name: str = "") -> dict:
    """登记一个工作区；同名不同路径视为错误（名字是切换时的输入，不能二义）。"""
    target = Path(str(path)).expanduser().resolve()
    if not target.is_dir():
        raise FileNotFoundError(f"目录不存在：{target}")
    shown = _fwd(target)
    data = load(ide_root)
    for entry in data["workspaces"]:
        if not isinstance(entry, dict):
            continue
        if _same(entry.get("path"), target):
            if name and entry.get("name") != name:
                raise ValueError(f"同一路径已登记为 {entry.get('name')!r}，改名请先 remove")
            entry.setdefault("added_at", _now())
            save(ide_root, data)
            return entry
        if name and entry.get("name") == name:
            raise ValueError(f"名字 {name!r} 已被 {entry.get('path')} 占用，换一个 --name")
    entry = {
        "name": name or describe(target)["name"] or target.name,
        "path": shown,
        "added_at": _now(),
        "last_used": "",
    }
    for existing in data["workspaces"]:
        if isinstance(existing, dict) and existing.get("name") == entry["name"]:
            raise ValueError(f"名字 {entry['name']!r} 已存在，换一个 --name")
    data["workspaces"].append(entry)
    save(ide_root, data)
    return entry


def remove(ide_root, name_or_path: str) -> dict | None:
    """删一条登记；如果删的正是当前工作区，指针一并作废。"""
    entry = find(ide_root, name_or_path)
    if entry is None:
        return None
    data = load(ide_root)
    data["workspaces"] = [
        e for e in data["workspaces"]
        if not (isinstance(e, dict) and _same(e.get("path"), entry.get("path")))
    ]
    if _same(data.get("active"), entry.get("path")):
        data["active"] = ""
        try:
            pointer_path(ide_root).unlink()
        except OSError:
            pass
    save(ide_root, data)
    return entry


# ── 描述（给人看的事实，不执行任何东西）────────────────────────
def describe(path) -> dict:
    root = Path(str(path))
    manifest = root / WORKSPACE_MANIFEST
    name = desc = ""
    schema_version = None
    entry: dict = {}
    requires: dict = {}
    if manifest.is_file():
        try:
            from elab.core import _yaml

            data = _yaml.load_file(manifest) or {}
            name = str(data.get("name") or "").strip()
            desc = str(data.get("description") or "").strip()
            schema_version = data.get("schema_version")
            entry = data.get("entry") if isinstance(data.get("entry"), dict) else {}
            requires = data.get("requires") if isinstance(data.get("requires"), dict) else {}
        except Exception:                             # noqa: BLE001 - 自述坏了不影响切换
            pass
    apps = products = 0
    app_root = root / "applications"
    if app_root.is_dir():
        apps = sum(1 for fam in app_root.iterdir() if fam.is_dir()
                   for app in fam.iterdir() if app.is_dir() and (app / "CMakeLists.txt").is_file())
    prod_root = root / "kharon-manifest" / "products"
    if prod_root.is_dir():
        products = sum(1 for _ in prod_root.rglob("*.yaml"))
    return {
        "name": name,
        "description": desc,
        "path": _fwd(root.resolve()) if root.exists() else _fwd(root),
        "exists": root.is_dir(),
        "west": (root / ".west" / "config").is_file() if root.is_dir() else False,
        "apps": apps,
        "products": products,
        # 自述里"入口跑什么、平台钉在哪"——inspect / 面板 / agent 都靠它指路
        "manifest": manifest.is_file(),
        "schemaVersion": schema_version,
        "entry": {"product": str(entry.get("product") or ""),
                  "steps": str(entry.get("steps") or "")},
        "requires": {"westRevision": str(requires.get("west_revision") or "")},
    }


def resolution(ide_root) -> dict:
    """当前工作区根**及来源**（``current`` 命令与排障用）。

    与 ``elab.core.config.Config.workspace_roots`` 的优先级保持同一口径：
    环境变量是"本次覆盖"，登记簿指针是"这台机器的默认"。
    """
    from kharon import roots as kharon_roots

    env_roots = (os.environ.get("WORKSPACE_ROOTS") or "").strip()
    if env_roots:
        first = next((x for x in env_roots.split(os.pathsep) if x.strip()), "")
        return {"source": "env:WORKSPACE_ROOTS", "root": Path(first).expanduser().resolve()}
    env_root = (os.environ.get("WORKSPACE_ROOT") or "").strip()
    if env_root:
        return {"source": "env:WORKSPACE_ROOT", "root": Path(env_root).expanduser().resolve()}
    legacy = (os.environ.get("ZEPHYR_ROOT") or os.environ.get("ELAB_ZEPHYR_ROOT") or "").strip()
    if legacy:
        return {"source": "env:ZEPHYR_ROOT", "root": Path(legacy).expanduser().resolve()}
    ptr = active(ide_root)
    if ptr is not None:
        return {"source": "registry:active-workspace", "root": ptr}
    return {"source": "fallback", "root": kharon_roots.zephyr_root()}


__all__ = [
    "POINTER_NAME", "REGISTRY_NAME", "STATE_DIR", "VERSION",
    "active", "add", "clear_active", "describe", "entries", "fallback_state_dir",
    "find", "load", "pointer_path", "registry_path", "remove", "resolution", "save",
    "set_active", "state_dir",
]
