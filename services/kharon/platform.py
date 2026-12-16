"""kharon.platform —— Zephyr 官方版本索引与工作区切版。

    kharon platform versions                # 列版本：作者实测基线 + 官方 tag（RC 折叠）
    kharon platform versions --rc --refresh # 展开 RC，强制刷新缓存
    kharon platform versions --json         # 机读（面板用）
    kharon platform use v4.5.0              # 切到官方 tag（未实测版本要 --accept-unverified）
    kharon platform use <sha> --dry-run     # 只打印计划：不写盘、不联网、不 checkout
    kharon platform use <tag> --prune       # 切完顺手清掉不在新闭包里的旧模块目录

为什么要有这一层
----------------
版本原先锁在 4 个地方（``manifest.projects[zephyr].revision`` / ``zephyr.commit`` /
``requires.west_revision`` / 顶层 ``projects[].revision``）。手改必然漂移，于是这里
把「选一个版本」收敛成一次写盘 + 一次 checkout：

1. ``manifest.projects[zephyr].revision`` 写目标 sha；
2. 删掉 ``zephyr.commit``（改为从 revision 派生，见 ``bootstrap._zephyr_commit``）；
3. 顶层 ``projects`` 里 pinned 模块的 revision 按目标版本的 zephyr ``west.yml`` 刷新；
4. 写 ``kharon-manifest/platform.lock.json``（工作区的一部分，随 pack/pull 走）；
5. 写 ``workspace.yaml#requires.west_revision``（**建议值**，不再被门禁强制同值）；
6. ``git -C zephyr fetch --tags`` + ``checkout <sha>``。

写入顺序固定，三份文件先落 ``.bak``；任何一步失败按 ``.bak`` 回滚，checkout 失败
再退回原 sha。``--dry-run`` 只解析与打印，零写盘、零网络。

版本索引
--------
数据源 ``git ls-remote --tags https://github.com/zephyrproject-rtos/zephyr``，
annotated tag 取 ``^{}`` 解引用；只保留 ``vX.Y.Z[-rcN]``；LTS 用静态名单
（``platform-tags.json``，按官方发布公告更新），不在代码里猜。
缓存 ``%LOCALAPPDATA%/kharon/platform-tags.json``，TTL 24h；离线时读缓存并标 ``stale``。

未实测版本
----------
「实测」只认作者基线（manifest 当前 revision）。其它 commit 允许安装，但 CLI 必须
``--accept-unverified``，lock 与 doctor 都记 ``verified=false``；不假装已支持。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:                                                    # 内核统一走 elab 的极小 YAML
    from elab.core import _yaml
except ImportError:                                     # pragma: no cover - 脱离仓库单跑
    _yaml = None                                       # type: ignore[assignment]

from kharon import bootstrap

ZEPHYR_URL = "https://github.com/zephyrproject-rtos/zephyr"
RAW_URL = "https://raw.githubusercontent.com/zephyrproject-rtos/zephyr/{sha}/west.yml"
TAG_RE = re.compile(r"^v?\d+\.\d+\.\d+(?:-rc\d+)?$")
HEX40 = re.compile(r"^[0-9a-f]{40}$")
CACHE_TTL = timedelta(hours=24)
#: 静态 LTS 名单（与缓存同一目录之外，随插件/IDE 仓发布）
TAGS_FILE = Path(__file__).with_name("platform-tags.json")
#: 闭包少于这个数就当作解析失败（防止把 68 条误读成 0 条后删模块）
MIN_CLOSURE = 5
#: 按需模式的公共最小集：与具体芯片无关、但构建/链接总会用到的模块。
#: 其它（mbedtls / tf-psa-crypto / mcuboot）只在真的用到 TLS / 引导时才加。
BASE_MODULES = ("cmsis_6",)


# ── 路径 / 读取 ────────────────────────────────────────────────────
def manifest_path() -> Path:
    """当前工作区清单（与 bootstrap 同源；旧布局回落到 IDE manifests 快照）。"""
    return Path(bootstrap.MANIFEST)


def lock_path() -> Path:
    return manifest_path().parent / "platform.lock.json"


def workspace_yaml_path() -> Path:
    return manifest_path().parent / "workspace.yaml"


def load_manifest() -> dict:
    path = manifest_path()
    if not path.is_file():
        return {}
    try:
        data = _yaml.load_file(path) if _yaml is not None else {}
    except Exception:                                  # noqa: BLE001 - 坏清单由门禁报
        return {}
    return data if isinstance(data, dict) else {}


def load_lock() -> dict:
    try:
        data = json.loads(lock_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def derived_commit(manifest: dict | None = None) -> str:
    """zephyr 版本：``manifest.projects[zephyr].revision`` > ``zephyr.commit``。"""
    data = load_manifest() if manifest is None else manifest
    snapshot = data.get("zephyr") if isinstance(data.get("zephyr"), dict) else {}
    projects = ((data.get("manifest") or {}).get("projects")
                if isinstance(data.get("manifest"), dict) else []) or []
    for item in projects:
        if isinstance(item, dict) and item.get("name") == "zephyr":
            rev = str(item.get("revision") or "").strip()
            if rev:
                return rev
    return str(snapshot.get("commit") or "").strip()


def _zephyr_dir() -> Path:
    snapshot = load_manifest().get("zephyr") or {}
    return Path(bootstrap.WEST) / str(snapshot.get("path") or "zephyr")


def zephyr_version() -> str:
    """本地 zephyr 树的 ``VERSION``（``VERSION_MAJOR = 4`` 这一族）。"""
    path = _zephyr_dir() / "VERSION"
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    fields: dict[str, str] = {}
    for line in text.splitlines():
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        fields[key.strip()] = value.strip()
    major = fields.get("VERSION_MAJOR", "")
    minor = fields.get("VERSION_MINOR", "")
    patch = fields.get("PATCHLEVEL", "")
    if major and minor and patch:
        return f"{major}.{minor}.{patch}"
    return ""


def baseline(manifest: dict | None = None) -> dict:
    """作者实测基线。

    优先读 ``platform-tags.json`` 的 ``verified`` 静态条目：那是**跑过验证矩阵**的
    固定事实，不随用户工作区的 revision 漂移（否则切到 v4.4 后"基线"会变成 v4.4，
    ``verified`` 就永远为真）。没有静态条目时才回落到 manifest 的当前 revision。
    """
    for entry in static_tags().get("verified") or []:
        if not isinstance(entry, dict):
            continue
        commit = str(entry.get("commit") or "").strip()
        if not HEX40.match(commit):
            continue
        version = str(entry.get("version") or "").strip()
        label = str(entry.get("label") or "").strip() or "作者实测基线"
        if version:
            label = f"{label} {version}"
        return {"label": label, "commit": commit, "verified": True,
                "version": version, "note": str(entry.get("note") or "")}

    commit = derived_commit(manifest)
    version = zephyr_version() if commit else ""
    label = f"作者实测基线 {version}" if version else (
        f"作者实测基线 {commit[:12]}" if commit else "作者实测基线（未配置）")
    return {"label": label, "commit": commit, "verified": bool(commit),
            "version": version, "note": ""}


# ── 静态名单 / SDK 兼容范围 ─────────────────────────────────────────
def static_tags() -> dict:
    try:
        data = json.loads(TAGS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"lts": []}
    return data if isinstance(data, dict) else {"lts": []}


def is_lts(tag: str) -> bool:
    for prefix in static_tags().get("lts") or []:
        prefix = str(prefix)
        if tag == prefix or tag.startswith(prefix + "."):
            return True
    return False


def _ver_tuple(text: str) -> tuple[int, ...] | None:
    m = re.match(r"^v?(\d+)\.(\d+)(?:\.(\d+))?", str(text))
    if not m:
        return None
    return tuple(int(g or 0) for g in m.groups())


def range_ok(version: str, expr: str) -> bool:
    """极简范围判定：空格分隔的 ``>=4.4`` / ``<4.6``；空表达式视为兼容。"""
    have = _ver_tuple(version)
    if not expr.strip():
        return True
    if have is None:
        return False
    for token in expr.split():
        m = re.match(r"^(>=|<=|>|<|==|=|!=)?\s*(.+)$", token)
        if not m:
            return False
        op, want_s = m.group(1) or "==", m.group(2)
        want = _ver_tuple(want_s)
        if want is None:
            return False
        # 4.5.0 与 4.5 比较时补零，避免 "4.5.99 < 4.6" 之类被误判
        width = max(len(have), len(want))
        a = have + (0,) * (width - len(have))
        b = want + (0,) * (width - len(want))
        ok = {">=": a >= b, "<=": a <= b, ">": a > b, "<": a < b,
              "==": a == b, "=": a == b, "!=": a != b}[op]
        if not ok:
            return False
    return True


def sdk_for(version: str) -> dict:
    """按 ``envpacks.json`` 的 ``zephyr`` 兼容范围找 SDK；查不到就给空版本。"""
    path = Path(__file__).with_name("envpacks.json")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"packId": "", "sdkVersion": ""}
    for pack in data.get("packs") or []:
        if not isinstance(pack, dict):
            continue
        expr = str(pack.get("zephyr") or "")
        if version and expr and not range_ok(version, expr):
            continue
        sdk = next((t for t in pack.get("tools") or []
                    if isinstance(t, dict) and t.get("kind") == "sdk"), None)
        if sdk:
            return {"packId": str(pack.get("id") or ""),
                    "sdkVersion": str(sdk.get("version") or "")}
    return {"packId": "", "sdkVersion": ""}


# ── 芯片 → 模块（按需模式）────────────────────────────────────────
def chip_modules(chips) -> tuple[list[str], str, str]:
    """芯片 / 板 target → ``(模块名有序列表, family, 错误)``。

    复用内核 ``wszephyr.SOC_MODULES`` 的确定性映射（不猜）：family 认不出来就报错，
    让用户去看板级 target，而不是悄悄拉一个 1.1G 的全量。
    """
    names = [str(c).strip() for c in (chips or []) if str(c).strip()]
    if not names:
        return [], "", "缺少芯片：--chip <vendor/board[/core]>"
    try:
        from elab.platform import wszephyr
    except Exception as exc:                           # noqa: BLE001 - 内核缺失时给可读提示
        return [], "", f"读不到内核的芯片映射（{exc}）"

    zb = _zephyr_dir()
    needed: list[str] = list(BASE_MODULES)
    families: list[str] = []
    for chip in names:
        info = wszephyr.modules_for(
            chip, zephyr_base=str(zb) if zb.is_dir() else "")
        family = str(info.get("family") or "")
        if not family:
            return [], "", (f"无法从 {chip!r} 判断 SoC family（不猜）；"
                            "先用 `kharon chip list` 看板级 target，或换全量模式")
        families.append(family)
        for name in info.get("needed") or []:
            if name not in needed:
                needed.append(name)
    return needed, ",".join(dict.fromkeys(families)), ""


# ── 版本索引 ───────────────────────────────────────────────────────
def cache_path() -> Path:
    explicit = (os.environ.get("KHARON_PLATFORM_CACHE") or "").strip()
    if explicit:
        return Path(explicit).expanduser()
    base = (os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_CACHE_HOME")
            or str(Path.home() / ".cache"))
    return Path(base) / "kharon" / "platform-tags.json"


def parse_tags(text: str) -> list[dict]:
    """``git ls-remote --tags`` 输出 → ``[{tag, sha, rc, lts}]``（annotated 取 ``^{}``）。"""
    refs: dict[str, str] = {}
    peeled: set[str] = set()
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or "\t" not in line:
            continue
        sha, ref = line.split("\t", 1)
        ref = ref.strip()
        if not ref.startswith("refs/tags/"):
            continue
        tag = ref[len("refs/tags/"):]
        is_peeled = tag.endswith("^{}")
        if is_peeled:
            tag = tag[:-3]
        if not TAG_RE.match(tag):
            continue
        sha = sha.strip().lower()
        if is_peeled:
            refs[tag] = sha
            peeled.add(tag)
        elif tag not in peeled and tag not in refs:
            refs[tag] = sha
    return [_entry(tag, sha) for tag, sha in sorted(refs.items())]


def _entry(tag: str, sha: str) -> dict:
    return {"tag": tag, "sha": sha, "rc": "-rc" in tag, "lts": is_lts(tag)}


def _sort_key(entry: dict) -> tuple:
    m = re.match(r"^v?(\d+)\.(\d+)\.(\d+)(?:-rc(\d+))?", entry["tag"])
    if not m:
        return (0, 0, 0, 0, 0)
    major, minor, patch = (int(m.group(i)) for i in (1, 2, 3))
    rc = int(m.group(4) or 0)
    return (major, minor, patch, 0 if not entry["rc"] else -1, rc)


def _run_ls_remote(url: str = ZEPHYR_URL) -> tuple[int, str]:
    try:
        proc = subprocess.run(["git", "ls-remote", "--tags", url],
                              capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=60,
                              **_bootstrap_kwargs())
    except (OSError, subprocess.TimeoutExpired) as exc:
        return 1, str(exc)
    return proc.returncode, (proc.stdout or "") + (proc.stderr or "")


def _bootstrap_kwargs() -> dict:
    try:
        return bootstrap._winproc_kwargs()
    except Exception:                                  # noqa: BLE001
        return {}


def _read_cache() -> dict:
    try:
        data = json.loads(cache_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_cache(tags: list[dict]) -> None:
    path = cache_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({
            "schema": 1,
            "source": ZEPHYR_URL,
            "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "tags": tags,
        }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError:
        pass


def _cache_stale(cache: dict) -> bool:
    stamp = str(cache.get("fetched_at") or "")
    try:
        when = datetime.fromisoformat(stamp)
    except ValueError:
        return True
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - when > CACHE_TTL


def list_tags(refresh: bool = False, runner=None,
              offline: bool = False) -> tuple[list[dict], bool]:
    """返回 ``(tags, stale)``。

    ``offline`` 只读缓存（面板打开时用：不让设置页为了列表卡 60s 等 ls-remote）。
    """
    cache = _read_cache()
    cached = [t for t in cache.get("tags") or [] if isinstance(t, dict) and t.get("tag")]
    if cached and not refresh and not _cache_stale(cache):
        return cached, False
    if offline:
        return (cached, True) if cached else ([], True)

    rc, out = (runner or _run_ls_remote)(ZEPHYR_URL)
    fresh = parse_tags(out) if rc == 0 else []
    if fresh:
        _write_cache(fresh)
        return fresh, False
    if cached:
        return cached, True
    return [], True


def versions(refresh: bool = False, runner=None, offline: bool = False) -> dict:
    base = baseline()
    tags, stale = list_tags(refresh=refresh, runner=runner, offline=offline)
    entries = [{**t, "verified": bool(base["commit"]) and t.get("sha") == base["commit"]}
               for t in tags]
    entries.sort(key=_sort_key, reverse=True)
    info = {"verified": base, "tags": entries, "stale": stale,
            "cache": str(cache_path())}
    if stale:
        # 过期 = 没缓存 / 缓存超 24h / ls-remote 失败；三种都值得给一句网络排查
        info["hint"] = bootstrap.proxy_hint()
    return info


def render_versions(info: dict, show_rc: bool = False) -> None:
    base = info["verified"]
    commit = str(base.get("commit") or "")
    print(f"[kharon] {base.get('label')} · {commit[:12] or '(未配置)'}（默认选中）")
    shown = [t for t in info["tags"] if show_rc or not t["rc"]]
    folding = "RC 已展开" if show_rc else "RC 已折叠；--rc 展开"
    print(f"[kharon] 官方 tag：{len(shown)} 个（{folding}）"
          + ("；缓存过期（stale，联网后 --refresh）" if info.get("stale") else ""))
    for entry in shown:
        flags = []
        if entry.get("lts"):
            flags.append("LTS")
        if entry.get("verified"):
            flags.append("作者实测")
        tail = f"  {' '.join(flags)}" if flags else ""
        print(f"  {entry['tag']:<12} {str(entry['sha'])[:12]}{tail}")
    if info.get("stale") and not shown:
        print("[kharon] ! 拿不到官方 tag（离线且无缓存）："
              "先联网跑一次 `kharon platform versions --refresh`")


# ── 解析目标版本 ───────────────────────────────────────────────────
def _local_tag_sha(tag: str) -> str:
    zb = _zephyr_dir()
    if not (zb / ".git").exists():
        return ""
    rc, out = bootstrap._git(zb, "rev-parse", "--verify", f"refs/tags/{tag}^{{commit}}")
    if rc != 0:
        rc, out = bootstrap._git(zb, "rev-parse", "--verify", f"refs/tags/{tag}")
    return out.strip() if rc == 0 and HEX40.match(out.strip()) else ""


def _cache_tag_sha(tag: str) -> str:
    for entry in _read_cache().get("tags") or []:
        if isinstance(entry, dict) and entry.get("tag") == tag:
            return str(entry.get("sha") or "")
    return ""


def resolve(ref: str, *, refresh: bool = False, runner=None,
            allow_network: bool = True) -> dict:
    """``baseline`` / tag / sha → ``{sha, tag}``；离线解析不到时 ``sha`` 为空。"""
    raw = str(ref or "").strip()
    base = baseline()
    if not raw or raw.lower() in ("baseline", "verified", "pinned", "作者实测基线"):
        return {"sha": base["commit"], "tag": ""}
    if HEX40.match(raw):
        return {"sha": raw, "tag": ""}
    tag = raw if raw.startswith("v") else f"v{raw}"
    sha = _local_tag_sha(tag) or _cache_tag_sha(tag)
    if not sha and allow_network:
        tags, _stale = list_tags(refresh=refresh, runner=runner)
        sha = next((t["sha"] for t in tags if t["tag"] == tag), "")
    return {"sha": sha, "tag": tag}


# ── zephyr west.yml：闭包 ───────────────────────────────────────────
def _fetch_raw(sha: str) -> str:
    url = RAW_URL.format(sha=sha)
    try:
        with urllib.request.urlopen(url, timeout=20) as resp:   # noqa: S310 - 固定域名
            return resp.read().decode("utf-8", "replace")
    except Exception:                                  # noqa: BLE001 - 网络不可用即回落
        return ""


def parse_closure(text: str) -> dict:
    data = _yaml.load(text) if _yaml is not None else {}
    data = data if isinstance(data, dict) else {}
    projects = ((data.get("manifest") or {}).get("projects")
                if isinstance(data.get("manifest"), dict) else []) or []
    out: dict[str, dict] = {}
    for item in projects:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        revision = str(item.get("revision") or "").strip().lower()
        if name and HEX40.match(revision):
            out[name] = {"path": str(item.get("path") or ""), "revision": revision}
    return out


def read_closure(sha: str, *, allow_network: bool = True,
                 raw_reader=None) -> tuple[dict | None, str]:
    """目标 commit 的模块闭包；返回 ``(closure, source)``。

    来源优先级：本地树（HEAD 等于目标 sha）→ raw.githubusercontent → 不可用。
    ``source`` 为 ``local`` / ``raw`` / ``fallback``。
    """
    zb = _zephyr_dir()
    local = zb / "west.yml"
    if local.is_file():
        head = bootstrap._git_head(zb) if (zb / ".git").exists() else ""
        if not head or head == sha:
            closure = parse_closure(local.read_text(encoding="utf-8", errors="replace"))
            if len(closure) >= MIN_CLOSURE:
                return closure, "local"
    if allow_network:
        reader = raw_reader or _fetch_raw
        try:
            text = reader(sha) or ""
        except Exception:                              # noqa: BLE001
            text = ""
        closure = parse_closure(text) if text else {}
        if len(closure) >= MIN_CLOSURE:
            return closure, "raw"
    return None, "fallback"


# ── west.yml / workspace.yaml 文本编辑 ──────────────────────────────
def _with_newline(text: str) -> str:
    return text if text.endswith("\n") else text + "\n"


def set_manifest_revision(text: str, sha: str) -> str:
    """替换 ``manifest.projects`` 里 ``name: zephyr`` 条目的 revision。"""
    lines = text.splitlines()
    start = None
    item_indent = 0
    for i, line in enumerate(lines):
        if re.match(r"^\s*-\s*name:\s*zephyr\s*$", line):
            start = i
            item_indent = len(line) - len(line.lstrip())
            break
    if start is None:
        raise ValueError("west.yml 里找不到 manifest.projects 的 `- name: zephyr` 条目")
    for j in range(start + 1, len(lines)):
        line = lines[j]
        stripped = line.strip()
        indent = len(line) - len(line.lstrip())
        if stripped and indent <= item_indent and stripped.startswith("-"):
            break
        m = re.match(r"^(\s+)revision:\s*(\S+)\s*$", line)
        if m:
            lines[j] = f"{m.group(1)}revision: {sha}"
            return _with_newline("\n".join(lines))
    raise ValueError("`- name: zephyr` 条目里没有 revision:")


def drop_snapshot_commit(text: str) -> tuple[str, bool]:
    """删掉顶层 ``zephyr.commit``（改为从 revision 派生），留一行说明。"""
    lines = text.splitlines()
    out: list[str] = []
    in_zephyr = False
    dropped = False
    for line in lines:
        if re.match(r"^zephyr:\s*$", line):
            in_zephyr = True
            out.append(line)
            continue
        if in_zephyr and line and not line[0].isspace() and not line.startswith("#"):
            in_zephyr = False
        if in_zephyr and re.match(r"^\s+commit:\s*\S+", line):
            if not dropped:
                indent = re.match(r"^(\s+)", line).group(1)
                out.append(f"{indent}# commit 由 manifest.projects[zephyr].revision 派生"
                           "（2026-12-16 起不再手写）")
                dropped = True
            continue
        out.append(line)
    return _with_newline("\n".join(out)), dropped


def update_snapshot_projects(text: str, revisions: dict[str, str]) -> tuple[str, list[str]]:
    """按名字刷新顶层 ``projects:``（flow 映射）里的 revision。"""
    changed: list[str] = []
    lines = []
    for line in text.splitlines():
        m = re.match(r"^(\s*-\s*\{)(.*)(\}\s*)$", line)
        if m and revisions:
            body = m.group(2)
            name_m = re.search(r"name:\s*([^,}]+)", body)
            name = name_m.group(1).strip() if name_m else ""
            if name in revisions:
                want = revisions[name]
                rev_m = re.search(r"revision:\s*([^,}]+)", body)
                if rev_m and rev_m.group(1).strip() != want:
                    body = body[:rev_m.start(1)] + want + body[rev_m.end(1):]
                    line = m.group(1) + body + m.group(3)
                    changed.append(name)
        lines.append(line)
    return _with_newline("\n".join(lines)), changed


def remove_pinned_module(text: str, name: str) -> tuple[str, bool]:
    """删掉 ``pinned_modules`` 里的某一项（只匹配列表行，不碰 flow 映射）。"""
    lines = []
    removed = False
    for line in text.splitlines():
        if re.match(rf"^\s*-\s*{re.escape(name)}\s*(#.*)?$", line):
            removed = True
            continue
        lines.append(line)
    return _with_newline("\n".join(lines)), removed


def remove_snapshot_project(text: str, name: str) -> tuple[str, bool]:
    """删掉顶层 ``projects:`` 里某项的 flow 行。"""
    lines = []
    removed = False
    for line in text.splitlines():
        m = re.match(r"^\s*-\s*\{(.*)\}\s*$", line)
        if m and re.search(rf"name:\s*{re.escape(name)}\s*[,}}]", m.group(1)):
            removed = True
            continue
        lines.append(line)
    return _with_newline("\n".join(lines)), removed


def set_pinned_modules(text: str, names: list[str]) -> str:
    """重写 ``zephyr.pinned_modules`` 列表（按需模式 = 该芯片的更新范围）。"""
    lines = text.splitlines()
    start = None
    indent = ""
    for i, line in enumerate(lines):
        m = re.match(r"^(\s+)pinned_modules:\s*(#.*)?$", line)
        if m:
            start, indent = i, m.group(1)
            break
    if start is None:
        raise ValueError("west.yml 里没有 zephyr.pinned_modules")
    item_indent = indent + "  "                       # 列表项比键再进一级
    first = re.match(r"^(\s+)-\s+\S+", lines[start + 1]) if start + 1 < len(lines) else None
    if first:
        item_indent = first.group(1)
    end = start + 1
    while end < len(lines) and re.match(rf"^{re.escape(item_indent)}-\s+\S+", lines[end]):
        end += 1
    lines[start + 1:end] = [f"{item_indent}- {name}" for name in names]
    return _with_newline("\n".join(lines))


def upsert_snapshot_project(text: str, name: str, path: str, revision: str) -> str:
    """确保顶层 ``projects:`` 里有 ``name`` 这一条（有则改 path/revision，无则追加）。

    ``bootstrap._pin_modules`` 读的是这一段，所以按需模式新增的模块必须同时补进来。
    """
    lines = text.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"^(\s*-\s*\{)(.*)(\}\s*)$", line)
        if not m:
            continue
        body = m.group(2)
        name_m = re.search(r"name:\s*([^,}]+)", body)
        if not name_m or name_m.group(1).strip() != name:
            continue
        for key, value in (("path", path), ("revision", revision)):
            field = re.search(rf"{key}:\s*([^,}}]+)", body)
            if field:
                body = body[:field.start(1)] + value + body[field.end(1):]
            else:
                body = body.rstrip() + f", {key}: {value}"
        lines[i] = m.group(1) + body + m.group(3)
        return _with_newline("\n".join(lines))

    start = None
    for i, line in enumerate(lines):
        if re.match(r"^projects:\s*$", line):
            start = i
            break
    if start is None:
        raise ValueError("west.yml 里没有顶层 projects:")
    last = None
    for i in range(start + 1, len(lines)):
        line = lines[i]
        if re.match(r"^\s*-\s*\{", line):
            last = i
            continue
        if line and not line[0].isspace() and not line.startswith("#"):
            break
    indent = "  "
    if last is not None:
        indent = re.match(r"^(\s*)", lines[last]).group(1) or "  "
        at = last + 1
    else:
        at = start + 1
    lines.insert(at, f"{indent}- {{name: {name}, path: {path}, revision: {revision}}}")
    return _with_newline("\n".join(lines))


def set_west_revision(text: str, sha: str) -> str:
    """替换 ``workspace.yaml#requires.west_revision``（建议值）。"""
    pattern = re.compile(r"^(\s*west_revision:\s*)(\S+)\s*$", re.M)

    def repl(match: re.Match) -> str:
        return f"{match.group(1)}{sha}"

    if not pattern.search(text):
        raise ValueError("workspace.yaml 里没有 requires.west_revision")
    return pattern.sub(repl, text, count=1)


# ── 原子写 + 回滚 ──────────────────────────────────────────────────
@contextmanager
def _atomic(path: Path):
    """写临时文件再 ``os.replace``；``.bak`` 由外层统一管。"""
    tmp = path.with_name(f"{path.name}.tmp-{os.getpid()}")
    try:
        yield tmp
        os.replace(tmp, path)
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass


def _write_all(files: list[tuple[Path, str]]) -> None:
    """全部先落 ``.bak``，再逐个原子替换；任何异常按 ``.bak`` 恢复。"""
    backups: dict[Path, Path | None] = {}
    try:
        for path, _text in files:
            if path.is_file():
                bak = path.with_name(path.name + ".bak")
                shutil.copy2(path, bak)
                backups[path] = bak
            else:
                backups[path] = None
        for path, text in files:
            path.parent.mkdir(parents=True, exist_ok=True)
            with _atomic(path) as tmp:
                tmp.write_text(text, encoding="utf-8")
    except Exception:
        for path, bak in backups.items():
            try:
                if bak is None:
                    path.unlink(missing_ok=True)
                elif bak.is_file():
                    os.replace(bak, path)
            except OSError:
                pass
        raise
    else:
        for bak in backups.values():
            if bak is not None:
                try:
                    bak.unlink()
                except OSError:
                    pass


def _restore(backups: dict[Path, bytes | None]) -> None:
    for path, data in backups.items():
        try:
            if data is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(data)
        except OSError:
            pass


# ── checkout / prune ───────────────────────────────────────────────
def checkout(sha: str, *, log=print) -> tuple[int, str]:
    zb = _zephyr_dir()
    if not (zb / ".git").exists():
        return 0, "skip"
    rc, out = bootstrap._git(zb, "fetch", "--tags", "origin", timeout=900)
    if rc != 0:
        log(f"[kharon] ! git fetch 失败（用本地已有对象继续）：{out.strip().splitlines()[-1:]}")
        log(f"[kharon]   网络提示：{bootstrap.proxy_hint()}")
    rc, out = bootstrap._git(zb, "checkout", sha, timeout=600)
    return rc, out


def prune_modules(old_lock: dict, keep: set[str], *, log=print) -> list[str]:
    """删掉旧 lock 里有、新闭包里没有的模块目录（只动干净 git 树）。"""
    pruned: list[str] = []
    root = Path(bootstrap.WEST)
    for item in old_lock.get("modules") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "")
        rel = str(item.get("path") or "")
        if not name or name in keep or not rel:
            continue
        target = root / rel
        if not target.is_dir():
            continue
        if (target / ".git").exists():
            rc, out = bootstrap._run(["git", "-C", str(target), "status", "--porcelain"],
                                     timeout=60)
            if rc != 0 or out.strip():
                log(f"[kharon] ! 跳过 {rel}：有未提交改动")
                continue
        try:
            shutil.rmtree(target)
        except OSError as exc:
            log(f"[kharon] ! 跳过 {rel}：{exc}")
            continue
        pruned.append(rel)
    return pruned


# ── use ────────────────────────────────────────────────────────────
def _short(sha: str) -> str:
    return f"{sha[:12]}…" if sha else "(未解析)"


def _build_plan(ref: str, *, refresh: bool, runner, raw_reader,
                dry_run: bool, chips=(), full: bool = False,
                pinned: bool = False) -> dict:
    """解析目标 + 生成本次要写的文件与变更说明（不写盘）。

    拉取模式（``scope``，2026-12-16 起**默认全量**，与 Zephyr 教程一致）：
      - ``full``（默认）：不动 pinned 列表，lock 记 ``channel=learning``，bootstrap 全量拉；
      - ``chip``（``--chip``）：按芯片收敛 ``pinned_modules``（芯片必需 + 公共最小集）；
      - ``pinned``（``--pinned``）：现有 pinned 列表原样，只刷 revision（CI / 复现）。
    """
    mp = manifest_path()
    chips = [str(c).strip() for c in (chips or []) if str(c).strip()]
    scope = "chip" if chips else ("pinned" if pinned else "full")
    plan: dict = {
        "ok": False, "dryRun": dry_run, "ref": ref, "sha": "", "tag": "",
        "verified": False, "needAccept": False, "baseline": baseline(),
        "changes": [], "files": [], "modules": {"updated": 0, "dropped": []},
        "closure": "", "sdk": {"packId": "", "sdkVersion": ""},
        "overrides": [], "checkout": "", "prune": [],
        "scope": scope, "chips": chips,
    }
    if (chips and (full or pinned)) or (pinned and full):
        plan["error"] = "全量 / --pinned / 按需芯片只能选一个"
        return plan
    if not mp.is_file():
        plan["error"] = f"找不到工作区清单：{mp}"
        return plan

    manifest = load_manifest()
    if not derived_commit(manifest):
        plan["error"] = "west.yml 没有 zephyr 版本（manifest.projects[zephyr].revision）"
        return plan

    resolved = resolve(ref, refresh=refresh, runner=runner, allow_network=not dry_run)
    sha, tag = resolved["sha"], resolved["tag"]
    plan.update({"sha": sha, "tag": tag})
    if not sha:
        plan["error"] = (f"无法解析 {ref!r}：离线且本地没有该 tag。"
                         "联网后重试，或直接用 40 位 commit")
        plan["hint"] = bootstrap.proxy_hint()
        plan["ok"] = True                          # dry-run 仍算“计划成功，但需联网”
        return plan

    verified = sha == plan["baseline"]["commit"]
    plan["verified"] = verified
    plan["needAccept"] = not verified

    closure, source = read_closure(sha, allow_network=not dry_run, raw_reader=raw_reader)
    plan["closure"] = source

    west_text = mp.read_text(encoding="utf-8", errors="replace")
    try:
        new_west = set_manifest_revision(west_text, sha)
    except ValueError as exc:
        plan["error"] = str(exc)
        return plan
    plan["changes"].append(
        f"west.yml: manifest.projects[zephyr].revision "
        f"{_short(derived_commit(manifest))} → {_short(sha)}")

    new_west, dropped_commit = drop_snapshot_commit(new_west)
    if dropped_commit:
        plan["changes"].append("west.yml: 删除 zephyr.commit（改由 revision 派生）")

    snapshot = manifest.get("zephyr") if isinstance(manifest.get("zephyr"), dict) else {}
    pinned = [str(n) for n in snapshot.get("pinned_modules") or [] if str(n).strip()]
    by_name = {str(p.get("name")): p for p in manifest.get("projects") or []
               if isinstance(p, dict)}

    # 按需：芯片 → 模块（确定性映射），并在目标版本的闭包里校验
    if plan["scope"] == "chip":
        if not closure:
            plan["error"] = ("按需模式需要目标版本的 west.yml 来定位模块（当前拿不到）；"
                             "联网重试，或改用全量模式")
            return plan
        names, families, err = chip_modules(chips)
        if err:
            plan["error"] = err
            return plan
        missing = [n for n in names if n not in closure]
        if missing:
            plan["error"] = (f"目标版本没有这些模块：{', '.join(missing)}；"
                             "换一个版本或改用全量模式")
            return plan
        pinned = names
        new_west = set_pinned_modules(new_west, pinned)
        plan["changes"].append(
            f"west.yml: pinned_modules 收敛到 {len(pinned)} 个"
            f"（{', '.join(chips)} → {families}）")

    updates: dict[str, str] = {}
    dropped: list[str] = []
    if closure:
        for name in pinned:
            if name in closure:
                updates[name] = closure[name]["revision"]
            else:
                dropped.append(name)
    else:
        updates = {name: str(by_name.get(name, {}).get("revision") or "")
                   for name in pinned}
        updates = {k: v for k, v in updates.items() if HEX40.match(v)}
    if updates:
        new_west, changed = update_snapshot_projects(new_west, updates)
        for name in changed:
            old = str(by_name.get(name, {}).get("revision") or "")
            if old != updates[name]:
                plan["changes"].append(
                    f"west.yml: {name} revision {_short(old)} → {_short(updates[name])}")
        plan["modules"]["updated"] = len(updates)
    for name in dropped:
        new_west, _ = remove_pinned_module(new_west, name)
        new_west, _ = remove_snapshot_project(new_west, name)
        plan["changes"].append(f"west.yml: 目标版本已无 {name}，从闭包移除")
    plan["modules"]["dropped"] = dropped
    if not closure:
        plan["changes"].append("west.yml: 拿不到目标版本的 west.yml，模块 revision 保持不变"
                               "（lock 记 closure=fallback）")
    if plan["scope"] == "chip":
        # 新模块可能原先不在顶层 projects：补一条，bootstrap._pin_modules 才认得
        for name in pinned:
            entry = (closure or {}).get(name) or {}
            new_west = upsert_snapshot_project(
                new_west, name, str(entry.get("path") or ""), updates.get(name, ""))
    elif plan["scope"] == "full":
        plan["changes"].append(
            "全量模式：pinned 列表不动，lock 记 channel=learning（bootstrap 全量 west update）")

    # 本地 fork 覆盖只提示不删：那是工作区自己的决定（如自有板的 HAL）
    for name, entry in by_name.items():
        if not name or name == "zephyr":
            continue
        want = (closure or {}).get(name, {}).get("revision", "")
        have = str(entry.get("revision") or "")
        if want and have and want != have:
            plan["overrides"].append({"name": name, "local": have, "upstream": want})

    version = (str(plan["baseline"].get("version") or "") if verified
               else (tag.lstrip("v") if tag else ""))
    if not version:
        version = zephyr_version()
    plan["sdk"] = sdk_for(version)
    if not plan["sdk"]["sdkVersion"]:
        plan["changes"].append("envpacks.json: 该版本没有 SDK 兼容映射，需人工安装 SDK")

    modules = []
    if plan["scope"] != "full":
        for name in pinned:
            if name in dropped:
                continue
            revision = updates.get(name) or str(by_name.get(name, {}).get("revision") or "")
            if not HEX40.match(revision):
                continue
            path = (closure or {}).get(name, {}).get("path") or str(
                by_name.get(name, {}).get("path") or "")
            modules.append({"name": name, "path": path, "revision": revision})
    lock = {
        "schema_version": 1,
        "channel": "learning" if plan["scope"] == "full" else "pinned",
        "scope": plan["scope"],
        "chips": plan["chips"],
        "zephyr": {"commit": sha, "tag": tag or ""},
        "modules": modules,
        "sdk": plan["sdk"],
        "verified": verified,
        "closure": source,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }

    files: list[tuple[Path, str]] = [(mp, new_west)]
    ws = workspace_yaml_path()
    if ws.is_file():
        ws_text = ws.read_text(encoding="utf-8", errors="replace")
        try:
            new_ws = set_west_revision(ws_text, sha)
            files.append((ws, new_ws))
            plan["changes"].append(
                f"workspace.yaml: requires.west_revision → {_short(sha)}（建议值）")
        except ValueError:
            plan["changes"].append("workspace.yaml: 没有 requires.west_revision，已跳过")
    else:
        plan["changes"].append("workspace.yaml: 不存在，已跳过")
    files.append((lock_path(), json.dumps(lock, ensure_ascii=False, indent=2) + "\n"))
    plan["changes"].append(f"新增/更新 {lock_path().name}（{len(modules)} 个模块）")

    plan["files"] = [str(p) for p, _t in files]
    plan["_files"] = files
    zb = _zephyr_dir()
    plan["checkout"] = (f"git -C {zb} fetch --tags origin && git -C {zb} checkout {sha}"
                        if (zb / ".git").exists()
                        else "（工作区还没有 zephyr/.git：先 bootstrap 时按 lock 拉取）")
    plan["ok"] = True
    return plan


def _render_plan(plan: dict, log=print) -> None:
    base = plan["baseline"]
    log("[kharon] 计划（--dry-run：不写盘、不联网、不 checkout）")
    log(f"  目标      {plan['tag'] or '(commit)'} → {_short(plan['sha'])}")
    log(f"  基线      {base.get('label')} · {_short(base.get('commit') or '')}")
    scope = plan.get("scope") or "pinned"
    mode = {"chip": f"按需（{', '.join(plan.get('chips') or [])}）",
            "full": "全量（learning，默认）"}.get(scope, "pinned 闭包")
    log(f"  模式      {mode}")
    log(f"  闭包      {plan['closure']} · 模块 {plan['modules']['updated']} 条")
    if plan["sdk"]["sdkVersion"]:
        log(f"  SDK       {plan['sdk']['packId']} / {plan['sdk']['sdkVersion']}")
    else:
        log("  SDK       该版本没有兼容映射：需人工安装 SDK")
    log("  变更")
    for line in plan["changes"]:
        log(f"    - {line}")
    for item in plan["overrides"]:
        log(f"    ! 保留本地覆盖 {item['name']}：{_short(item['local'])}"
            f"（上游 {_short(item['upstream'])}）")
    log("  将写入")
    for path in plan["files"]:
        log(f"    - {path}")
    log(f"  checkout  {plan['checkout']}")
    if plan["needAccept"]:
        log("  ! 作者未实测：真正写入时必须 --accept-unverified（面板上勾选确认）")


def use(ref: str, *, dry_run: bool = False, accept_unverified: bool = False,
        prune: bool = False, refresh: bool = False, runner=None,
        raw_reader=None, as_json: bool = False, chips=(), full: bool = False,
        pinned: bool = False, log=print) -> int:
    plan = _build_plan(ref, refresh=refresh, runner=runner,
                       raw_reader=raw_reader, dry_run=dry_run,
                       chips=chips, full=full, pinned=pinned)
    files = plan.pop("_files", [])
    plan["files"] = [str(p) for p, _t in files]

    if not plan["sha"]:
        if as_json:
            print(json.dumps(plan, ensure_ascii=False, indent=2))
        else:
            log(f"[kharon] ! {plan.get('error') or '目标版本未解析'}")
            log("[kharon]   --dry-run 不联网；联网跑一次 `kharon platform versions --refresh` 后重试")
            if plan.get("hint"):
                log(f"[kharon]   网络提示：{plan['hint']}")
        return 0 if plan["ok"] else 1
    if plan.get("error"):
        if as_json:
            print(json.dumps(plan, ensure_ascii=False, indent=2))
        else:
            log(f"[kharon] ✗ {plan['error']}")
        return 1

    if plan["needAccept"] and not accept_unverified and not dry_run:
        msg = ("该版本不是作者实测基线：" + _short(plan["sha"]) +
               "；确认要装就加 --accept-unverified（面板上是勾选框）")
        if as_json:
            print(json.dumps({**plan, "ok": False, "error": msg}, ensure_ascii=False, indent=2))
        else:
            log(f"[kharon] ✗ {msg}")
        return 1

    if dry_run:
        if as_json:
            print(json.dumps(plan, ensure_ascii=False, indent=2))
        else:
            _render_plan(plan, log=log)
        return 0

    emit = (lambda *_a, **_k: None) if as_json else log
    emit(f"[kharon] {'作者实测基线' if plan['verified'] else '作者未实测版本'}："
         f"{plan['tag'] or plan['sha'][:12]} → {_short(plan['sha'])}")
    for line in plan["changes"]:
        emit(f"  · {line}")
    for item in plan["overrides"]:
        emit(f"  ! 保留本地覆盖 {item['name']}：{_short(item['local'])}"
             f"（上游 {_short(item['upstream'])}）—— platform use 不删工作区自己的 fork")

    old_lock = load_lock()
    before = {path: (path.read_bytes() if path.is_file() else None) for path, _t in files}
    pruned: list[str] = []
    try:
        with bootstrap.write_lock("platform use"):
            _write_all(files)
            rc, out = checkout(plan["sha"], log=emit)
            if rc != 0:
                _restore(before)
                raise RuntimeError(
                    "checkout 失败，清单已回滚："
                    f"{(out or '').strip().splitlines()[-1:] or ''}。"
                    f"网络提示：{bootstrap.proxy_hint()}")
            if plan["checkout"].startswith("（"):
                emit("[kharon] ! 工作区还没有 zephyr/.git：版本已写进清单与 lock，"
                     "下次 bootstrap 会按 lock 拉取")
            if prune and plan.get("scope") == "full":
                emit("  · 全量模式：不清模块目录（--prune 只对 pinned/按需生效）")
            elif prune:
                keep = {m["name"] for m in (load_lock().get("modules") or [])}
                pruned = prune_modules(old_lock, keep, log=emit)
                for rel in pruned:
                    emit(f"  · 已清理旧模块目录 {rel}")
    except bootstrap.BusyError as exc:
        if as_json:
            print(json.dumps({**plan, "ok": False, "error": str(exc)}, ensure_ascii=False, indent=2))
        else:
            log(f"[kharon] ✗ {exc}")
        return 1
    except Exception as exc:                           # noqa: BLE001 - 写盘失败要能看懂
        if as_json:
            print(json.dumps({**plan, "ok": False, "error": str(exc)},
                             ensure_ascii=False, indent=2))
        else:
            log(f"[kharon] ✗ {exc}")
        return 1

    try:
        bootstrap._write_state(
            bootstrap.LEARNING if plan.get("scope") == "full" else bootstrap.PINNED)
    except Exception:                                  # noqa: BLE001 - 状态文件不重要
        pass

    if as_json:
        print(json.dumps({**plan, "ok": True, "written": [str(p) for p, _t in files],
                          "pruned": pruned}, ensure_ascii=False, indent=2))
    else:
        log(f"[kharon] ✓ 平台版本已切换到 {_short(plan['sha'])}；"
            "下一步：kharon bootstrap --pinned --check")
    return 0


# ── CLI ────────────────────────────────────────────────────────────
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="kharon platform",
        description="Zephyr 版本索引（官方 tag + 作者实测基线）与当前工作区切版")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sp = sub.add_parser("versions", help="列版本：作者实测基线 + 官方 tag")
    sp.add_argument("--refresh", action="store_true", help="强制刷新缓存（联网）")
    sp.add_argument("--offline", action="store_true",
                    help="只读缓存，不发 ls-remote（面板打开时用）")
    sp.add_argument("--rc", action="store_true", help="展开 RC（默认折叠）")
    sp.add_argument("--json", action="store_true", help="机读输出")

    sp = sub.add_parser("use", help="把当前工作区切到某个 tag / commit")
    sp.add_argument("ref", help="官方 tag（v4.5.0 / 4.5.0）、40 位 commit 或 baseline")
    sp.add_argument("--dry-run", action="store_true", dest="dry_run",
                    help="只打印计划：不写盘、不联网、不 checkout")
    sp.add_argument("--accept-unverified", action="store_true", dest="accept_unverified",
                    help="确认安装作者未实测的版本（面板上是勾选框）")
    sp.add_argument("--prune", action="store_true",
                    help="切换后清掉不在新闭包里的旧模块目录（只动干净的 git 树）")
    sp.add_argument("--chip", action="append", default=[], metavar="BOARD",
                    help="按需模式：只拉这块板需要的模块（可重复 / 逗号分隔）")
    sp.add_argument("--full", action="store_true",
                    help="全量模式（默认）：lock 记 learning，由 bootstrap 全量 west update")
    sp.add_argument("--pinned", action="store_true",
                    help="复现模式：保持现有 pinned 列表，只刷 revision（CI / 回归）")
    sp.add_argument("--refresh", action="store_true", help="解析 tag 前强制刷新版本缓存")
    sp.add_argument("--json", action="store_true", help="机读输出")

    args = ap.parse_args(argv)
    if args.cmd == "versions":
        info = versions(refresh=args.refresh, offline=args.offline)
        if args.json:
            print(json.dumps(info, ensure_ascii=False, indent=2))
        else:
            render_versions(info, show_rc=args.rc)
        return 0
    chips = [c.strip() for raw in args.chip for c in str(raw).split(",") if c.strip()]
    return use(args.ref, dry_run=args.dry_run, accept_unverified=args.accept_unverified,
               prune=args.prune, refresh=args.refresh, as_json=args.json,
               chips=chips, full=args.full, pinned=args.pinned)


if __name__ == "__main__":                             # pragma: no cover
    raise SystemExit(main())
