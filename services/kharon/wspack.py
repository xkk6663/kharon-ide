"""工作区打包 / 拉取（B 片）：让别人拉下来就能接着编。

白名单与 ``kharon examples`` 同源 —— 只收**源文件与清单**：

* 目录：``applications/ kharon-boards/ elab-app-common/ kharon-manifest/``；
* 文件：``README.md`` ``.gitignore`` ``LICENSE``；
* 排除：``build/ .west/ .kharon/ .work/ .deps/ node_modules/ __pycache__/ .git/``，
  上游树（``zephyr/ modules/ bootloader/ tools/``），以及
  ``*.elf/*.bin/*.hex/*.map/*.log`` 与本机配置（``kharon.local.yaml`` / ``host.local.yaml``）。

判据只有一条（ARCHITECTURE §2）：**能在另一台机器上一条命令重建出来的，就不进包。**

包里一定带一份 ``kharon-manifest/workspace.yaml``：工作区自述 + 入口产品 +
平台版本（``requires.west_revision``）。源里没有就**只往包里**生成一份，绝不回写用户工作区。
"""
from __future__ import annotations

import shutil
import zipfile
from pathlib import Path

from elab.core import wsregistry

WHITELIST_DIRS = ("applications", "kharon-boards", "elab-app-common", "kharon-manifest")
WHITELIST_FILES = ("README.md", ".gitignore", "LICENSE")
EXCLUDE_DIRS = {
    "build", ".west", ".kharon", ".work", ".deps", "node_modules", "__pycache__", ".git",
    "zephyr", "modules", "bootloader", "tools", "packs", "providers", ".pytest_cache",
}
EXCLUDE_SUFFIX = {
    ".elf", ".bin", ".hex", ".uf2", ".o", ".obj", ".a", ".lib", ".so", ".dll", ".exe",
    ".zip", ".7z", ".tar", ".gz", ".img", ".log", ".map", ".pyc", ".bak", ".swp",
}
EXCLUDE_FILES = {"kharon.local.yaml", "host.local.yaml", "elab.host.yaml", "kharon.host.yaml"}
MANIFEST_REL = "kharon-manifest/workspace.yaml"
WEST_REL = "kharon-manifest/west.yml"


def _fwd(p) -> str:
    return str(p).replace("\\", "/")


def _skip(rel: Path) -> bool:
    if any(part in EXCLUDE_DIRS for part in rel.parts):
        return True
    if rel.name in EXCLUDE_FILES:
        return True
    return rel.suffix.lower() in EXCLUDE_SUFFIX


def collect(root) -> list[tuple[Path, str]]:
    """返回 ``[(绝对路径, 包内相对路径)]``，按相对路径排序（打包确定性）。"""
    base = Path(root)
    out: list[tuple[Path, str]] = []
    for name in WHITELIST_FILES:
        path = base / name
        if path.is_file():
            out.append((path, name))
    for name in WHITELIST_DIRS:
        top = base / name
        if not top.is_dir():
            continue
        for path in sorted(top.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(base)
            if _skip(rel):
                continue
            out.append((path, rel.as_posix()))
    return sorted(out, key=lambda item: item[1])


def read_manifest(root) -> dict:
    path = Path(root) / MANIFEST_REL
    if not path.is_file():
        return {}
    try:
        from elab.core import _yaml

        data = _yaml.load_file(path) or {}
    except Exception:                                  # noqa: BLE001 - 自述坏了按缺省处理
        return {}
    return data if isinstance(data, dict) else {}


def _first_product(root) -> str:
    prod = Path(root) / "kharon-manifest" / "products"
    if not prod.is_dir():
        return ""
    for path in sorted(prod.rglob("*.yaml")):
        return path.stem
    return ""


def west_revision(root) -> str:
    """平台版本（``kharon-manifest/west.yml`` 的 ``zephyr.commit``）。"""
    path = Path(root) / WEST_REL
    if not path.is_file():
        return ""
    try:
        from elab.core import _yaml

        data = _yaml.load_file(path) or {}
    except Exception:                                  # noqa: BLE001
        return ""
    zephyr = data.get("zephyr") if isinstance(data, dict) else None
    if isinstance(zephyr, dict) and zephyr.get("commit"):
        return str(zephyr["commit"]).strip()
    manifest = data.get("manifest") if isinstance(data, dict) else None
    for item in (manifest or {}).get("projects") or []:
        if isinstance(item, dict) and item.get("name") == "zephyr":
            return str(item.get("revision") or "").strip()
    return ""


def manifest_text(root, name: str = "") -> tuple[str, bool]:
    """包内 ``workspace.yaml`` 的文本；第二个返回值 = 是否为新生成（源里没有）。"""
    path = Path(root) / MANIFEST_REL
    if path.is_file():
        return path.read_text(encoding="utf-8", errors="replace"), False
    root = Path(root)
    entry = _first_product(root)
    lines = [
        "# 由 kharon workspace pack 生成：拉包的人先读这里",
        "schema_version: 1",
        f"name: {name or root.name}",
        "description: ''",
        "entry:",
        f"  product: {entry}",
        "  steps: doctor,build",
        "requires:",
        f"  west_revision: {west_revision(root)}",
        "",
    ]
    return "\n".join(lines), True


def pack(root, out=None) -> dict:
    """打一个 zip；返回 ``{ok, zip, files, bytes, generated_manifest}``。"""
    base = Path(root).resolve()
    if not base.is_dir():
        raise FileNotFoundError(f"工作区目录不存在：{base}")
    files = collect(base)
    if not files:
        raise ValueError(f"{base} 里没有可打包的源文件（applications/ kharon-manifest/ …）")
    manifest, generated = manifest_text(base, name=wsregistry.describe(base)["name"])
    target = Path(out).expanduser().resolve() if out else (Path.cwd() / f"{base.name}.zip")
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, rel in files:
            if rel == MANIFEST_REL:
                continue
            zf.write(path, rel)
        zf.writestr(MANIFEST_REL, manifest)
    return {
        "ok": True,
        "zip": _fwd(target),
        "files": len(files),
        "bytes": target.stat().st_size,
        "generatedManifest": generated,
        "westRevision": west_revision(base),
    }


def _safe_rel(name: str) -> str | None:
    """zip 条目 → 安全的相对路径；绝对路径 / 上跳 / 目录一律拒绝（zip slip）。"""
    rel = name.replace("\\", "/").lstrip("/")
    if not rel or rel.endswith("/"):
        return None
    parts = [p for p in rel.split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        return None
    return "/".join(parts)


def pull(src, dest, *, overwrite: bool = False) -> dict:
    """把 zip / 目录里的工作区文件落到 ``dest``：**默认只写不存在的文件**。"""
    source = Path(src).expanduser().resolve()
    target = Path(dest).expanduser().resolve()
    if not source.exists():
        raise FileNotFoundError(f"源不存在：{source}")
    target.mkdir(parents=True, exist_ok=True)

    created: list[str] = []
    skipped: list[str] = []
    manifest_text_value = None

    def write_one(rel: str, data: bytes) -> None:
        nonlocal manifest_text_value
        parts = Path(rel)
        if _skip(parts):
            return
        out = target / rel
        if out.exists() and not overwrite:
            skipped.append(rel)
            return
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
        created.append(rel)
        if rel == MANIFEST_REL:
            manifest_text_value = data.decode("utf-8", "replace")

    if source.is_file() and source.suffix.lower() == ".zip":
        with zipfile.ZipFile(source) as zf:
            for name in zf.namelist():
                rel = _safe_rel(name)
                if rel is None:
                    continue
                write_one(rel, zf.read(name))
    elif source.is_dir():
        for path, rel in collect(source):
            write_one(rel, path.read_bytes())
    else:
        raise ValueError(f"只接受 .zip 或目录：{source}")

    manifest = read_manifest(target)
    return {
        "ok": True,
        "target": _fwd(target),
        "created": len(created),
        "skipped": len(skipped),
        "createdFiles": created,
        "name": str(manifest.get("name") or target.name),
        "westRevision": ((manifest.get("requires") or {}).get("west_revision")
                         if isinstance(manifest.get("requires"), dict) else "") or "",
        "entry": ((manifest.get("entry") or {}).get("product")
                  if isinstance(manifest.get("entry"), dict) else "") or "",
    }


def platform_revision(ide_root) -> str:
    """本机 IDE 的平台版本（骨架 west.yml 的 ``zephyr.commit``）。"""
    tpl = Path(ide_root) / "packages" / "dsh-kharon-cockpit" / "zephyr-workspace-exp"
    return west_revision(tpl) if tpl.is_dir() else ""


__all__ = [
    "MANIFEST_REL", "collect", "manifest_text", "pack", "platform_revision", "pull",
    "read_manifest", "west_revision",
]
