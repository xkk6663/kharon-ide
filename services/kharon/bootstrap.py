"""kharon.bootstrap —— Zephyr 工作区引导（学习 / 可复现双通道）。

    kharon bootstrap                 # 学习通道：跟随上游 + 全量 west update（全新 clone 默认）
    kharon bootstrap --pinned        # 复现通道：manifest 钉 commit + pinned_modules 闭包
    kharon bootstrap --check         # 只读体检（离线可跑；默认沿用当前工作区通道）
    kharon bootstrap --offline       # 只用本机已有目录，不联网
    kharon bootstrap --json          # 体检结果机读
    kharon bootstrap --write-local   # 把检测到的 SDK 路径写入 host.local.yaml

    kharon bootstrap --full          # 上面全部 + 环境包（Zephyr SDK / 工具链）下载
    kharon bootstrap --env           # 只下载环境包（SDK + 工具链），不碰 venv/工作区
    kharon bootstrap --sdk           # 只处理 Zephyr SDK
    kharon bootstrap --tools         # 只处理 arm-gcc / cmake / ninja / openocd
    kharon bootstrap --full --dry-run  # 只打印计划：不发网络请求、不写盘
    kharon bootstrap --tag v4.5.0    # 先切平台版本（等价 `kharon platform use`）再补齐

环境包（``--full`` / ``--env`` / ``--sdk`` / ``--tools``）
--------------------------------------------------------
清单在 ``services/kharon/envpacks.json``（schema 1，与 DSH 插件的 envpacks 同构），
只记官方直链 + sha256 + 注入口径；二进制一律现下，不入库。落点
``%USERPROFILE%\\.kharon\\env\\<packId>\\<toolId>``（``KHARON_ENV_ROOT`` 可覆盖），
下载后流式校验 sha256（清单留空 = 首次记录 TOFU 并警告）、解压、跑一次
``--version`` 探测，最后把路径写进 ``kharon.local.yaml``（Config 里优先级最高、
已在 .gitignore 的本机覆盖），内核 ``elab`` 下次读 host 就吃到。

7z / .exe 安装器（如 Zephyr SDK）**不硬解**：下载 + 校验 + 打印"请运行安装器"
后标记为跳过 —— 假装成功比报错更贵。

没有代理时的储备通道（按省事程度排序）：

1. ``KHARON_GITHUB_MIRROR``：GitHub 直链走镜像（前缀或含 ``{url}`` 的模板），官方源兜底；
2. ``KHARON_ENVPACKS``：指向内网/离线 ``envpacks.json``，URL 可写 ``file://`` 本地包；
3. 整目录拷贝 ``%USERPROFILE%\\.kharon\\env``（含 ``env-state.json``），到新机器设
   ``KHARON_ENV_ROOT`` 指过去，已装工具直接跳过；
4. ``bootstrap --offline``：不联网，只体检与复用已有目录；模块靠已有工作区/手工 clone。

通道语义
--------
- ``learning``：跟 Zephyr 教程/官方文档一致。``west init`` 不钉分支，``west update``
  全量拉 manifest 里的所有 project。适合第一次学 Zephyr、看完整 boards/samples/drivers。
- ``pinned``：按工作区清单（没有工作区时回落到 ``manifests/zephyr.west.yml`` 快照）的
  zephyr 版本初始化，只 ``west update`` ``zephyr.pinned_modules`` 里的模块。
  适合 CI、回归、复现某次实验。

版本对齐（2026-12-16 起，见 ``kharon platform``）
------------------------------------------------
``manifest.projects[zephyr].revision`` 是**唯一**手写事实源，``zephyr.commit`` 改为可选：
两处都在但不同值时以 revision 为准并告警。工作区里有 ``kharon-manifest/platform.lock.json``
时优先认 lock（``kharon platform use`` 的产物）—— 这样"选过版本"与"拉什么"不会各说各话。
``requires.west_revision`` 降级为建议值：doctor 发现不符只报 warning，不阻断。

两条通道只影响“拉多少、跟不跟上游”，不会改构建链。切换通道只做增量补齐，不删除
已有模块；``west`` 是 junction 时拒绝联网更新，避免把旧仓工作区改掉。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import unicodedata
import urllib.parse
import urllib.request
import zipfile
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from kharon import roots

ROOT = roots.ide_root()
IDE_ROOT = ROOT
ZEPHYR_ROOT = roots.zephyr_root()
#: 目标布局用 workspace 内的 kharon-manifest；旧布局仍用 IDE 的 manifests 快照
MANIFEST = (ZEPHYR_ROOT / "kharon-manifest" / "west.yml"
            if (ZEPHYR_ROOT / "kharon-manifest" / "west.yml").is_file()
            else ROOT / "manifests" / "zephyr.west.yml")
VENV = ROOT / ".deps" / "venv"
BOARDS_MODULE = (ZEPHYR_ROOT / "kharon-boards"
                 if (ZEPHYR_ROOT / "kharon-boards").is_dir()
                 else ROOT / "zephyr_modules" / "elab-boards")
WEST = ZEPHYR_ROOT
STATE = ((ZEPHYR_ROOT / ".kharon" / "bootstrap.json")
         if (ZEPHYR_ROOT / "kharon-manifest").is_dir()
         else (ROOT / ".kharon" / "bootstrap.json"))

LEARNING = "learning"
PINNED = "pinned"
VALID_CHANNELS = (LEARNING, PINNED)

#: manifest 没写 ``zephyr.pinned_modules`` 时的兜底；旧仓实测就是这样 6 个。
PINNED_FALLBACK = (
    "hal_espressif",
    "hal_stm32",
    "cmsis_6",
    "mbedtls",
    "tf-psa-crypto",
    "mcuboot",
)

#: zephyr 树内本地补丁（唯一事实源入库，bootstrap 自动重放；见 docs/current/ADR-001）
PATCH_DIR = ROOT / "patches" / "zephyr"


def _venv_python() -> Path:
    if sys.platform.startswith("win"):
        return VENV / "Scripts" / "python.exe"
    return VENV / "bin" / "python"


def _load_manifest() -> dict:
    from elab import _yaml

    return _yaml.load_file(MANIFEST) or {}


def _host() -> dict:
    os.environ.setdefault("ELAB_HOST", "kharon")
    from elab.config import Config

    return Config(ROOT).host


def _resolve(value) -> str:
    s = str(value or "")
    return (s.replace("${IDE_ROOT}", IDE_ROOT.as_posix())
             .replace("${ELAB_ROOT}", IDE_ROOT.as_posix())
             .replace("${ZEPHYR_ROOT}", ZEPHYR_ROOT.as_posix()))


def _run(cmd: list[str], cwd: Path | None = None,
         timeout: int = 300) -> tuple[int, str]:
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(cwd or ROOT),
            capture_output=True,
            text=True,
            timeout=timeout,
            **_winproc_kwargs(),
        )
        return proc.returncode, (proc.stdout or "") + (proc.stderr or "")
    except (OSError, subprocess.TimeoutExpired) as exc:
        return 1, str(exc)


def _winproc_kwargs() -> dict:
    """Windows 下不弹窗；非 Windows 返回空表。"""
    if not sys.platform.startswith("win"):
        return {}
    try:
        from elab import _winproc

        return _winproc.proc_kwargs()
    except Exception:                                    # noqa: BLE001
        return {}


def _fix(py: str) -> str:
    return f"{py} -m kharon.bootstrap"


#: 代理环境变量（Python urllib 与 curl 都认，大小写习惯不同，全部看一遍）
PROXY_ENV_KEYS = ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy",
                  "ALL_PROXY", "all_proxy")
PROXY_EXAMPLE = "http://127.0.0.1:7890"


def proxy_state() -> dict:
    """当前进程看到的代理配置：环境变量 + git 全局 ``http.proxy``。

    只读查询（git config 本地执行，不联网），用于失败时给一句可执行的提示。
    """
    env = [(key, os.environ[key]) for key in PROXY_ENV_KEYS if os.environ.get(key)]
    git_proxy = ""
    rc, out = _run(["git", "config", "--global", "--get", "http.proxy"], timeout=10)
    if rc == 0:
        lines = [line.strip() for line in out.splitlines() if line.strip()]
        git_proxy = lines[0] if lines else ""
    return {"env": env, "git": git_proxy, "active": bool(env or git_proxy)}


def proxy_hint() -> str:
    """网络失败时的一句话：要不要代理、怎么设、设了还失败查什么。

    不猜"你必须挂代理"：只说明当前有没有检测到，以及直连失败时的下一步。
    """
    state = proxy_state()
    if state["env"]:
        shown = "、".join(f"{key}={value}" for key, value in state["env"])
        return (f"检测到代理环境变量（{shown}）：仍失败就确认代理进程在跑、端口没变，"
                "且 github.com / cdn.khronos.org 没被 NO_PROXY 排除；"
                "git 若单独报错，再补 `git config --global http.proxy <url>`")
    if state["git"]:
        # 关键区别：git 的 http.proxy 只作用于 git，Python 下载（urllib）不会读它
        return (f"只检测到 git 代理（http.proxy={state['git']}），Python 下载不会用它；"
                f"请同时设 `HTTPS_PROXY={state['git']}`（PowerShell："
                f"`$env:HTTPS_PROXY='{state['git']}'`）后重试；"
                "已下好的模块/环境包不会重复下载")
    return ("当前没检测到代理。直连 GitHub / Zephyr SDK 超时或 TLS 报错时，"
            f"先设 `HTTPS_PROXY={PROXY_EXAMPLE}`（PowerShell："
            f"`$env:HTTPS_PROXY='{PROXY_EXAMPLE}'`），"
            f"git 另配 `git config --global http.proxy {PROXY_EXAMPLE}`，再重试；"
            "已下好的模块/环境包不会重复下载")


def _pinned_modules(manifest: dict) -> list[str]:
    zephyr = manifest.get("zephyr") or {}
    names = zephyr.get("pinned_modules") or list(PINNED_FALLBACK)
    return [str(n) for n in names if str(n).strip()]


def _state() -> dict:
    try:
        data = json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_state(channel: str) -> None:
    zephyr = (_load_manifest().get("zephyr") or {})
    base = WEST / str(zephyr.get("path") or "zephyr")
    head = ""
    if (base / ".git").exists():
        rc, out = _run(["git", "-C", str(base), "rev-parse", "HEAD"], timeout=30)
        head = out.strip() if rc == 0 else ""
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps({
        "channel": channel,
        "zephyr_commit": head,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class BusyError(RuntimeError):
    """同一时间只允许一轮写操作（``bootstrap`` / ``platform use`` 共用一把锁）。"""


#: 锁超过这么久没释放视为上轮异常退出，可被接管（避免一条 stale 锁把工具锁死）
LOCK_STALE_SECONDS = 2 * 60 * 60


@contextmanager
def write_lock(owner: str):
    """写操作单飞：``<工作区>/.kharon/write.lock``（O_EXCL，异常退出可过期接管）。"""
    path = STATE.parent / "write.lock"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise BusyError(f"无法创建锁目录 {path.parent}：{exc}") from exc

    for attempt in (1, 2):
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
            break
        except FileExistsError:
            age = LOCK_STALE_SECONDS + 1
            try:
                age = datetime.now().timestamp() - path.stat().st_mtime
            except OSError:
                pass
            if attempt == 2 or age < LOCK_STALE_SECONDS:
                raise BusyError(
                    f"另一个写操作正在进行（{path}，{int(age)}s）：等它结束，"
                    f"或确认没人跑后删掉该文件")
            try:
                path.unlink()
            except OSError:
                pass
    else:                                              # pragma: no cover - 循环必有出口
        raise BusyError(f"拿不到写锁：{path}")

    try:
        os.write(fd, f"{owner} pid={os.getpid()}".encode("utf-8"))
        os.close(fd)
        yield path
    finally:
        try:
            path.unlink()
        except OSError:
            pass


def _platform_lock() -> dict:
    """工作区里的 ``kharon-manifest/platform.lock.json``（``kharon platform use`` 的产物）。"""
    path = MANIFEST.parent / "platform.lock.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _locked_commit() -> str:
    lock = _platform_lock()
    zephyr = lock.get("zephyr") if isinstance(lock.get("zephyr"), dict) else {}
    return str(zephyr.get("commit") or "").strip()


def _workspace_requires() -> str:
    """``workspace.yaml#requires.west_revision``（建议值，只用于体检告警）。"""
    path = MANIFEST.parent / "workspace.yaml"
    if not path.is_file():
        return ""
    try:
        from elab import _yaml

        data = _yaml.load_file(path) or {}
    except Exception:                                  # noqa: BLE001 - 坏文件由门禁报
        return ""
    requires = data.get("requires") if isinstance(data.get("requires"), dict) else {}
    return str(requires.get("west_revision") or "").strip()


def _zephyr_commit(manifest: dict | None = None) -> str:
    """zephyr 版本：lock > ``manifest.projects[zephyr].revision`` > ``zephyr.commit``。

    后两者是"手写 → 派生"的演进：新格式只有 revision；旧的 ``zephyr.commit`` 仍认，
    两处都存在且不同值时以 revision 为准（``_commit_conflict`` 负责告警文案）。
    """
    locked = _locked_commit()
    if locked:
        return locked
    data = _load_manifest() if manifest is None else manifest
    projects = ((data.get("manifest") or {}).get("projects")
                if isinstance(data.get("manifest"), dict) else []) or []
    for item in projects:
        if isinstance(item, dict) and item.get("name") == "zephyr":
            rev = str(item.get("revision") or "").strip()
            if rev:
                return rev
    return str((data.get("zephyr") or {}).get("commit") or "").strip()


def _commit_conflict(manifest: dict) -> str:
    """两处都写了但不同值 → 一行告警（revision 优先）。"""
    projects = ((manifest.get("manifest") or {}).get("projects")
                if isinstance(manifest.get("manifest"), dict) else []) or []
    revision = ""
    for item in projects:
        if isinstance(item, dict) and item.get("name") == "zephyr":
            revision = str(item.get("revision") or "").strip()
            break
    snapshot = str((manifest.get("zephyr") or {}).get("commit") or "").strip()
    if revision and snapshot and revision != snapshot:
        return f"（zephyr.commit={snapshot[:12]}… 与 revision={revision[:12]}… 不同，以 revision 为准）"
    return ""


def _is_redirect(path: Path) -> bool:
    """``path`` 是否指向别处（Windows junction / symlink）。"""
    try:
        return path.resolve() != path.absolute()
    except OSError:
        return False


def _workspace_exists() -> bool:
    return (WEST / ".west" / "config").is_file()


def _present_projects(py: str) -> list[dict]:
    """``west list`` 实际声明了哪些 project（离线，不联网）。"""
    rc, out = _run([py, "-m", "west", "list", "--format", "{name}|{path}"],
                   cwd=WEST, timeout=90)
    if rc != 0:
        return []
    projects: list[dict] = []
    for line in (out or "").splitlines():
        line = line.strip()
        if not line or "|" not in line:
            continue
        name, path = line.split("|", 1)
        name, path = name.strip(), path.strip()
        if not name or name == "manifest" or not path:
            continue
        projects.append({"name": name, "path": path})
    return projects


def _required_modules(channel: str, manifest: dict, py: str) -> tuple[list[dict], str]:
    """返回当前通道需要检查的模块和标签。

    - pinned：只认 ``zephyr.pinned_modules``，路径从 manifest 取；
    - learning：认 workspace 当前 ``west list`` 的全部 project（排除 optional），
      这样上游新增/删除模块时不会被仓库里的旧快照误判。
    """
    projects = manifest.get("projects") or []
    optional = {str(p.get("name")) for p in projects if p.get("optional")}

    if channel == PINNED:
        paths = {str(p.get("name")): str(p.get("path") or "") for p in projects}
        return [
            {"name": name, "path": paths.get(name, "")}
            for name in _pinned_modules(manifest)
        ], "钉版本模块"

    actual = _present_projects(py)
    if actual:
        return [p for p in actual if p["name"] not in optional], "模块"

    return [p for p in projects if str(p.get("name")) not in optional], "清单"


def _missing(modules: list[dict]) -> list[dict]:
    return [
        p for p in modules
        if not str(p.get("path") or "")
        or not (WEST / str(p["path"])).is_dir()
    ]


def _zephyr_dir(manifest: dict | None = None) -> Path:
    """zephyr 本体（= ZEPHYR_BASE）在工作区里的落点。"""
    z = (manifest or _load_manifest()).get("zephyr") or {}
    return WEST / str(z.get("path") or "zephyr")


def _git(zb: Path, *args: str, timeout: int = 120) -> tuple[int, str]:
    return _run(["git", "-C", str(zb), *args], timeout=timeout)


def _git_head(path: Path) -> str:
    rc, out = _git(path, "rev-parse", "HEAD")
    return out.strip() if rc == 0 else ""


def _project_paths(manifest: dict) -> dict[str, str]:
    return {str(p.get("name")): str(p.get("path") or "")
            for p in (manifest.get("projects") or [])}


def _pinned_revisions(manifest: dict) -> dict[str, str]:
    return {str(p.get("name")): str(p.get("revision") or "")
            for p in (manifest.get("projects") or [])
            if str(p.get("name")) and str(p.get("revision") or "")}


def _patches() -> list[Path]:
    """``patches/zephyr/*.patch``，按文件名排序（顺序即补丁序）。"""
    return sorted(PATCH_DIR.glob("*.patch")) if PATCH_DIR.is_dir() else []


def _patch_state(zb: Path, patch: Path) -> str:
    """``applied`` / ``pending`` / ``conflict``（只读，不落盘）。"""
    if _git(zb, "apply", "--check", "--reverse", str(patch))[0] == 0:
        return "applied"
    if _git(zb, "apply", "--check", str(patch))[0] == 0:
        return "pending"
    return "conflict"


def _apply_patches(manifest: dict) -> int:
    """把本地补丁重放到 zephyr 树（幂等：已应用则跳过，冲突则报错不动手）。"""
    zb = _zephyr_dir(manifest)
    files = _patches()
    if not files:
        return 0
    if not (zb / ".git").exists():
        print(f"[kharon] 跳过补丁：{zb} 不是 git 工作树", file=sys.stderr)
        return 0
    for patch in files:
        state = _patch_state(zb, patch)
        if state == "applied":
            continue
        if state == "conflict":
            print(f"[kharon] 补丁冲突：{patch.name}（上游改到同一行？需人工 rebase）",
                  file=sys.stderr)
            return 1
        rc, out = _git(zb, "apply", str(patch))
        if rc != 0:
            print(out, file=sys.stderr)
            return rc
        print(f"[kharon] 已重放补丁 {patch.name} → {zb.name}/")
    return 0


def _pin_modules(manifest: dict) -> int:
    """pinned 通道：把模块 checkout 到清单钉住的 revision（不跟随上游 import）。"""
    paths = _project_paths(manifest)
    revs = _pinned_revisions(manifest)
    for name in _pinned_modules(manifest):
        rel, want = paths.get(name, ""), revs.get(name, "")
        if not rel or not want:
            continue
        p = WEST / rel
        if not (p / ".git").exists():
            continue                     # 缺模块由 modules 检查兜底，不在半成品上 git
        head = _git_head(p)
        if head == want:
            continue
        print(f"[kharon] 钉版本 {name}: {head[:12]} → {want[:12]}")
        rc, out = _git(p, "checkout", "--detach", want)
        if rc != 0:
            print(out, file=sys.stderr)
            return rc
    return 0


def _infer_channel() -> str:
    """没有状态文件时，从盘上形态推断通道。

    全新 clone（没有 west）→ learning；已有工作区里只落了少数模块 → pinned；
    已经落了大部分模块 → learning。
    """
    if not _workspace_exists():
        return LEARNING
    manifest = _load_manifest()
    projects = manifest.get("projects") or []
    present = sum(
        1 for p in projects
        if str(p.get("path") or "") and (WEST / str(p["path"])).is_dir()
    )
    return LEARNING if present >= 10 else PINNED


def _resolve_channel(explicit: str) -> str:
    # 优先级：显式 CLI > platform.lock.json（用户选过的拉取模式）> 状态文件 > 盘上形态
    lock_channel = str(_platform_lock().get("channel") or "")
    active = lock_channel if lock_channel in VALID_CHANNELS else _state().get("channel")
    if active not in VALID_CHANNELS:
        active = _infer_channel()
    if explicit and explicit != active:
        print(f"[kharon] 通道 {active} → {explicit}；只增量补齐，不删除已有模块")
    return explicit or active


def collect(channel: str) -> list[dict]:
    """跑全部检查，返回 ``[{name, ok, detail, fix}]``（不改盘、不联网）。"""
    checks: list[dict] = []
    py = str(_venv_python())

    def add(name: str, ok: bool, detail: str, fix: str = "") -> None:
        checks.append({"name": name, "ok": ok, "detail": detail, "fix": fix})

    # 1. manifest / host profile
    manifest = _load_manifest()
    zephyr = manifest.get("zephyr") or {}
    commit = _zephyr_commit(manifest)
    source = "lock" if _locked_commit() else "revision"
    add("manifest", bool(commit),
        f"{MANIFEST.name}: zephyr@{commit[:12] or '(未声明)'} / {channel} / {source}"
        + _commit_conflict(manifest),
        "在 manifest.projects[zephyr].revision 写 40 位 commit（或用 kharon platform use 切版本）")
    try:
        _host()
        add("host.profile", True, "ELAB_HOST=kharon（profile + host.local.yaml）")
    except Exception as exc:                            # noqa: BLE001
        add("host.profile", False, str(exc),
            "set ELAB_HOST=kharon  # bash: export ELAB_HOST=kharon")
        return checks

    # 2. venv + west
    venv_ok = _venv_python().is_file()
    add("venv", venv_ok, py if venv_ok else f"缺少 {py}",
        f"{sys.executable} -m venv {VENV} && {py} -m pip install -U west")
    west_ok = False
    if venv_ok:
        rc, out = _run([py, "-c",
                        "import importlib.metadata as m; print(m.version('west'))"])
        west_ok = rc == 0
        add("west", west_ok, out.strip().splitlines()[-1] if out.strip() else "import west 失败",
            f"{py} -m pip install -U west")

    # 3. workspace + zephyr commit
    ws_ok = _workspace_exists()
    if channel == PINNED:
        init_fix = (f"{py} -m west init -m {zephyr.get('remote')} "
                    f"--mr {commit} {WEST}")
    else:
        init_fix = f"{py} -m west init -m {zephyr.get('remote')} {WEST}"
    add("workspace", ws_ok, str(WEST / ".west" / "config"), init_fix)
    head = ""
    zb = WEST / str(zephyr.get("path") or "zephyr")
    if (zb / ".git").exists():
        rc, out = _run(["git", "-C", str(zb), "rev-parse", "HEAD"])
        head = out.strip() if rc == 0 else ""
    if channel == PINNED:
        pinned = commit not in ("", "HEAD")
        add("zephyr.commit", (not pinned) or head == commit,
            f"HEAD={head[:12] or '?'} 期望={commit[:12] or '?'}",
            f"git -C {zb} checkout {commit}")
    else:
        add("zephyr.commit", bool(head),
            f"HEAD={head[:12] or '?'}（learning 跟随上游，不钉版本）",
            init_fix)

    # 3b. 工作区自述的建议版本：只告警，不阻断（可能是有意的多工作区并行）
    requires = _workspace_requires()
    if requires and commit and requires != commit:
        add("platform.mismatch", True,
            f"警告：workspace.yaml 的 requires.west_revision={requires[:12]}… "
            f"与当前平台 {commit[:12]}… 不一致（建议值，不阻断）")

    # 4. modules：pinned 只认 6 个闭包；learning 认当前 workspace 的全部 project
    modules, label = _required_modules(channel, manifest, py)
    missing = _missing(modules)
    total = len(modules)
    detail = f"{total - len(missing)}/{total} {label}就绪"
    if missing:
        detail += f"；缺：{', '.join(str(p['name']) for p in missing[:8])}"
        if total > 8 and len(missing) > 8:
            detail += " …"
    fix = ""
    if missing:
        if channel == PINNED:
            fix = f"{py} -m west update {' '.join(str(p['name']) for p in missing)}  # cwd={WEST}"
        elif _is_redirect(WEST):
            fix = "先移除 west junction，再运行 kharon bootstrap --learning 重建工作区"
        else:
            fix = f"{py} -m west update  # cwd={WEST}（全量）"
    add("modules", not missing, detail, fix)

    # 5. 板级 module（真相）与树内残留副本（必须不存在）
    boards_ok = (BOARDS_MODULE / "boards").is_dir()
    add("boards.module", boards_ok, str(BOARDS_MODULE),
        f"git checkout -- {BOARDS_MODULE}")
    stale: list[str] = []
    try:
        for bm in (BOARDS_MODULE / "boards").rglob("board.yml"):
            name = bm.parent.name
            for hit in zb.glob(f"boards/*/{name}"):
                stale.append(str(hit))
    except OSError:
        pass
    add("boards.no-tree-copy", not stale,
        "无树内副本" if not stale else f"树内残留：{', '.join(stale[:3])}",
        "删除上列目录（module 化后树内不得保留副本）")

    # 6. SDK / 工具链 / 构建三件套
    host = _host()
    tools = host.get("tools") or {}
    z = tools.get("zephyr") or {}
    sdk = _resolve(z.get("sdk"))
    add("zephyr.sdk", bool(sdk) and Path(sdk).is_dir(), sdk or "未声明",
        f"{_fix(py)} --full  # 下载清单里的 SDK/工具链；或 --write-local 只写已有路径")
    for key in ("cmake", "ninja", "ccache"):
        path = _resolve((tools.get(key) or {}).get("path"))
        add(f"tool.{key}", bool(path) and Path(path).is_file(), path or "未声明",
            (f"{_fix(py)} --tools  # 或 {py} -m pip install {key}"
             if key != "ccache" else "安装 ccache 后重跑检查"))

    # 7. 本地补丁（patches/zephyr/*.patch 必须全部已重放，否则构建结果与登记不符）
    pfiles = _patches()
    if pfiles:
        zb_p = _zephyr_dir(manifest)
        states = {p.name: _patch_state(zb_p, p) for p in pfiles}
        todo = [f"{n}:{s}" for n, s in states.items() if s != "applied"]
        add("patches", not todo,
            f"{len(states) - len(todo)}/{len(states)} 已重放" if pfiles else "无补丁",
            f"{py} -m kharon bootstrap  # 自动重放；conflict 需人工 rebase" if todo else "")

    # 8. pinned 通道：模块 HEAD 必须等于清单钉住的 revision
    if channel == PINNED:
        paths = _project_paths(manifest)
        revs = _pinned_revisions(manifest)
        drift: list[str] = []
        checked = 0
        for name in _pinned_modules(manifest):
            rel, want = paths.get(name, ""), revs.get(name, "")
            if not rel or not want:
                continue
            p = WEST / rel
            if not (p / ".git").exists():
                continue
            checked += 1
            head = _git_head(p)
            if head and head != want:
                drift.append(f"{name}:{head[:8]}≠{want[:8]}")
        add("modules.pin", not drift,
            f"{checked}/{checked} 与清单一致" if not drift else "漂移：" + ", ".join(drift[:3]),
            f"{py} -m kharon bootstrap --pinned")
    return checks


def _first_fix(checks: list[dict]) -> str:
    for c in checks:
        if not c["ok"] and c.get("fix"):
            return c["fix"]
    return ""


def write_local() -> int:
    """把检测到的 SDK / gnu bin 写入 host.local.yaml 的 kharon: 分节。"""
    host = _host()
    z = ((host.get("tools") or {}).get("zephyr") or {})
    sdk = _resolve(z.get("sdk")) or os.environ.get("ZEPHYR_SDK_INSTALL_DIR", "")
    gnu = _resolve(z.get("gnu_bin_dir"))
    if not sdk:
        print("[kharon] 未检测到 Zephyr SDK：设置 ZEPHYR_SDK_INSTALL_DIR 后重试",
              file=sys.stderr)
        return 1
    lines = [
        "# 由 kharon.bootstrap --write-local 生成（本机路径，不入库）",
        "kharon:",
        "  tools:",
        "    zephyr:",
    ]
    lines.append(f"      sdk: {Path(sdk).as_posix()}")
    if gnu:
        lines.append(f"      gnu_bin_dir: {Path(gnu).as_posix()}")
    out = ROOT / "host.local.yaml"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[kharon] 已写入 {out.relative_to(ROOT)}")
    return 0


# ── 环境包：Zephyr SDK / 工具链下载（--full / --env / --sdk / --tools）──────
#
# 为什么放在 kharon 而不是 elab 内核：下载 / 校验 / 解压是**安装器**行为，
# 内核只读主机事实源。装完把路径写进 kharon.local.yaml（Config 里优先级最高、
# 且已在 .gitignore 的本机覆盖），内核下次读 host 就吃到，不必改 profile。
#
# 清单与 DSH 插件的 envpacks/manifest.json 同构：两边共用同一批已实机校验的
# 直链与 sha256，kharon 只是换了自己的落点根。

ENVPACKS = ROOT / "services" / "kharon" / "envpacks.json"
ENV_ROOT_ENV = "KHARON_ENV_ROOT"
#: 清单覆盖：企业内网/离线包可以指向自己的 envpacks.json（URL 可写 file:// 或镜像）
ENVPACKS_ENV = "KHARON_ENVPACKS"
#: GitHub 下载镜像前缀：`https://ghproxy.net` → 前缀拼接；含 `{url}` 按模板替换。
#: 只作用于 GitHub 直链，官方源永远作为兜底再试一次。
GITHUB_MIRROR_ENV = "KHARON_GITHUB_MIRROR"
GITHUB_PREFIX = "https://github.com/"
HOST_OVERLAY = ROOT / "kharon.local.yaml"
ENV_STATE_NAME = "env-state.json"

#: 环境包 ``env`` 里的变量名 → host 键（**按 Host 现有口径**，见 elab.core.config）。
#: 刻意不做"猜键"：对不上的变量落到 host 的 ``env:`` 段 —— 宁可少一个生效点，
#: 也不要悄悄写到内核不读的地方。
ENV_TO_HOST_KEY = {
    "ELAB_ARM_GCC_ROOT": ("toolchains", "arm-none-eabi", "root"),
    "ELAB_CMAKE": ("tools", "cmake", "path"),
    "ELAB_NINJA": ("tools", "ninja", "path"),
    "ELAB_OPENOCD": ("tools", "openocd", "path"),
    "ELAB_OPENOCD_SCRIPTS": ("tools", "openocd", "scripts"),
    "ZEPHYR_SDK_INSTALL_DIR": ("tools", "zephyr", "sdk"),
}


class EnvPackError(RuntimeError):
    """环境包清单 / 安装的可预期错误（用户可修复）。"""


def _posix(path) -> str:
    return str(path).replace("\\", "/")


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _env_root() -> Path:
    """工具解压根：``%USERPROFILE%\\.kharon\\env``（``KHARON_ENV_ROOT`` 可覆盖，测试指向 tmp）。"""
    raw = (os.environ.get(ENV_ROOT_ENV) or "").strip()
    return Path(raw).expanduser() if raw else Path.home() / ".kharon" / "env"


def _platform_key() -> str:
    """平台键（与 DSH 那份清单同名：``win32-x64`` / ``linux-x64`` …）。"""
    if os.name == "nt":
        os_key = "win32"
    elif sys.platform == "darwin":
        os_key = "darwin"
    else:
        os_key = "linux"
    machine = platform.machine().lower()
    arch = {"amd64": "x64", "x86_64": "x64",
            "arm64": "arm64", "aarch64": "arm64"}.get(machine, machine)
    return f"{os_key}-{arch}"


def load_envpacks(path: Path | None = None) -> dict:
    p = Path(path or os.environ.get(ENVPACKS_ENV) or ENVPACKS)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise EnvPackError(f"环境包清单不可用：{p}（{exc}）") from exc
    if not isinstance(data, dict) or not isinstance(data.get("packs"), list):
        raise EnvPackError(f"环境包清单格式不对（缺 packs[]）：{p}")
    return data


def find_pack(manifest: dict, key: str = "") -> dict | None:
    want = key or _platform_key()
    for pack in manifest.get("packs") or []:
        if isinstance(pack, dict) and str(pack.get("id") or "") == want:
            return pack
    return None


def select_tools(pack: dict, mode: str = "all") -> list[dict]:
    """``mode``：``all`` / ``sdk``（只 kind=sdk）/ ``tools``（其余）。"""
    tools = [t for t in (pack.get("tools") or [])
             if isinstance(t, dict) and t.get("id")]
    if mode == "sdk":
        return [t for t in tools if t.get("kind") == "sdk"]
    if mode == "tools":
        return [t for t in tools if t.get("kind") != "sdk"]
    return tools


def _env_state_path(pack_id: str) -> Path:
    return _env_root() / pack_id / ENV_STATE_NAME


def _read_env_state(pack_id: str) -> dict:
    try:
        data = json.loads(_env_state_path(pack_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_env_state(pack_id: str, state: dict) -> None:
    path = _env_state_path(pack_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8")


def _tool_root(pack_id: str, tool_id: str) -> Path:
    return _env_root() / pack_id / tool_id


def _installed_record(pack_id: str, tool: dict, state: dict) -> dict | None:
    """已装且版本 / 直链都没变才算就绪（目录在但内容不是这一版要重装）。"""
    rec = (state.get("tools") or {}).get(str(tool.get("id")))
    if not isinstance(rec, dict):
        return None
    if rec.get("version") != tool.get("version") or rec.get("sourceUrl") != tool.get("url"):
        return None
    target = Path(str(rec.get("root") or _tool_root(pack_id, str(tool["id"]))))
    return rec if target.exists() else None


def _archive_suffix(url: str) -> str:
    suffix = Path(urllib.parse.urlparse(url).path).suffix.lower()
    return suffix or ".zip"


def _download_once(url: str, dest: Path, timeout: int = 60) -> tuple[bool, str, str]:
    """流式写盘 + 边写边算 sha256（不把整个包读进内存）。

    另外核一次 ``Content-Length``：连接被中途掐断时 ``read(n)`` 只会"少给"，
    不会报错 —— 而清单里 TOFU（sha256 留空）的条目会把这种半截文件当成
    合法产物记录下来，必须在这里挡住。
    """
    digest = hashlib.sha256()
    received = 0
    req = urllib.request.Request(url, headers={"User-Agent": "kharon-bootstrap"})
    with urllib.request.urlopen(req, timeout=timeout) as resp, dest.open("wb") as out:
        expect = (resp.headers.get("Content-Length") or "").strip()
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            received += len(chunk)
            digest.update(chunk)
            out.write(chunk)
    if expect.isdigit() and int(expect) != received:
        raise OSError(f"连接提前结束：收到 {received}/{expect} 字节")
    return True, "", digest.hexdigest()


def _sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(chunk), b""):
            digest.update(block)
    return digest.hexdigest()


def _mirror_url(url: str) -> str:
    """``KHARON_GITHUB_MIRROR`` → 镜像 URL（未配置 / 非 GitHub 返回空）。

    两种写法：
      - 前缀：``https://ghproxy.net`` + 原 URL；
      - 模板：``https://mirror.example.com/{url}``（把原 URL 塞进去）。
    """
    base = (os.environ.get(GITHUB_MIRROR_ENV) or "").strip()
    if not base or not url.startswith(GITHUB_PREFIX):
        return ""
    if "{url}" in base:
        return base.replace("{url}", url)
    return base.rstrip("/") + "/" + url


def _download(url: str, dest: Path) -> tuple[bool, str, str]:
    """下载；任何失败都删掉半成品。镜像优先，官方源兜底。

    为什么重试一次（无镜像时）：代理链路上首个连接被掐断很常见
    （ECONNRESET / IncompleteRead），重跑就好。为什么必须删半成品：留着会让
    下一次 sha256 校验把"坏文件"判成"版本对不上"，把排查引到错误方向。
    """
    dest.parent.mkdir(parents=True, exist_ok=True)
    candidates = [item for item in (_mirror_url(url), url) if item]
    tries = 1 if len(candidates) > 1 else 2
    last: tuple[bool, str, str] = (False, "未开始", "")
    for candidate in candidates:
        for _ in range(tries):
            try:
                last = _download_once(candidate, dest)
            except Exception as exc:                 # noqa: BLE001 —— 网络栈异常类型跨版本不一
                last = (False, f"{candidate} → {type(exc).__name__}: {exc}", "")
            if last[0]:
                return last
            try:
                dest.unlink()
            except OSError:
                pass
    return last


def _unwrap_single_dir(root: Path) -> Path:
    """解压后若只有唯一顶层目录（上游归档惯例），逐层下探（最多 3 层）。"""
    cur = root
    for _ in range(3):
        entries = list(cur.iterdir())
        if len(entries) != 1 or not entries[0].is_dir():
            break
        cur = entries[0]
    return cur


def _extract_zip(archive: Path, dest: Path) -> Path:
    base = dest.resolve()
    with zipfile.ZipFile(archive) as zf:
        for member in zf.infolist():
            # 归档来自网络：先确认每个条目都落在 dest 内（防 ../ 跳出）
            if not (dest / member.filename).resolve().is_relative_to(base):
                raise EnvPackError(f"归档条目跳出了解压目录：{member.filename}")
        zf.extractall(dest)
    return _unwrap_single_dir(dest)


def _probe(root: Path, probe) -> str:
    """按清单跑一次 ``--version``；失败只返回空串（不让安装失败）。"""
    items = [str(x) for x in (probe or []) if str(x)]
    if not items:
        return ""
    exe = root / items[0]
    if not exe.exists():
        return ""
    _rc, out = _run([str(exe), *items[1:]], timeout=60)
    lines = (out or "").strip().splitlines()
    return lines[0][:160] if lines else ""


def _expand(value, root) -> str:
    return str(value).replace("${root}", _posix(root))


def _install_tool(pack_id: str, tool: dict, log=print) -> dict:
    """下载 → 校验 → 解压 → 探测；返回一条状态记录（不抛异常，失败也给可执行提示）。"""
    tid = str(tool["id"])
    label = str(tool.get("label") or tid)
    url = str(tool.get("url") or "")
    root = _tool_root(pack_id, tid)
    base_row = {"id": tid, "label": label, "version": str(tool.get("version") or ""),
                "dest": _posix(root), "sourceUrl": url}
    if not url:
        return {**base_row, "status": "失败", "error": "清单缺 url",
                "fix": f"在 {_posix(ENVPACKS)} 补上官方直链"}

    archive = root.parent / f"{tid}{_archive_suffix(url)}"
    part = archive.with_name(archive.name + ".part")
    want = str(tool.get("sha256") or "").strip().lower()
    warnings: list[str] = []
    got = ""

    # 储备通道：用户手动下载的归档（文件名保持 <toolId><后缀>）直接复用，不联网
    if archive.is_file():
        got = _sha256_file(archive)
        if want and got != want:
            log(f"[kharon] ! 本地归档 {archive.name} sha256 不匹配，改为重新下载")
            got = ""
        else:
            log(f"[kharon] 复用本地归档 {archive.name}（跳过下载）")

    if not got:
        log(f"[kharon] 下载 {label} {tool.get('version', '')} → {_posix(archive)}")
        ok, err, got = _download(url, part)
        if not ok:
            return {**base_row, "status": "失败", "error": f"下载失败：{err}",
                    "fix": (f"重试 kharon bootstrap --env；没有代理可设 "
                            f"`KHARON_GITHUB_MIRROR=<镜像前缀>`（如 https://ghproxy.net），"
                            f"或用 `KHARON_ENVPACKS` 指向内网清单；也可手动下载 {url} "
                            f"存为 {_posix(archive)} 后重试（会校验 sha 并直接使用）。"
                            f"{proxy_hint()}")}

    if want and want != got:
        part.unlink(missing_ok=True)
        return {**base_row, "status": "失败",
                "error": f"sha256 不匹配：期望 {want}，实际 {got}（下载文件已删除，未解压）",
                "fix": "确认上游版本没被替换；改 envpacks.json 的 url/version 后重试"}
    if part.exists():
        os.replace(part, archive)
    if not want:
        warnings.append(f"{label} 清单未钉 sha256，已按首次下载记录（TOFU）：{got}；"
                        f"核对后写回 envpacks.json 即变成硬校验")

    if tool.get("install") == "manual":
        # 7z / .exe 安装器：标准库解不了，也不能假装解了 —— 交给人工，并留档不重复下载。
        hint = str(tool.get("hint") or "")
        log(f"[kharon] {label} 需要人工安装：请运行 {_posix(archive)}"
            + (f"（{hint}）" if hint else ""))
        return {**base_row, "status": "跳过", "manual": True,
                "root": _posix(archive), "sha256": got, "verified": bool(want),
                "probeVersion": "", "warnings": warnings}

    log(f"[kharon] 解压 {label} → {_posix(root)}")
    shutil.rmtree(root, ignore_errors=True)
    try:
        base = _extract_zip(archive, root)
    except (OSError, zipfile.BadZipFile, EnvPackError) as exc:
        archive.unlink(missing_ok=True)
        shutil.rmtree(root, ignore_errors=True)
        return {**base_row, "status": "失败", "error": f"解压失败：{exc}",
                "fix": f"删除 {_posix(root)} 后重试；仍失败请手动解压 {url}"}
    archive.unlink(missing_ok=True)                  # 归档不留：重装会重新下载（磁盘友好）

    version_text = _probe(base, tool.get("probe") or [])
    if tool.get("probe") and not version_text:
        warnings.append(f"{label} 已解压但版本探测失败（{(tool.get('probe') or ['?'])[0]}）"
                        f"—— 可能缺运行库，编译时再确认")
    return {**base_row, "status": "新装", "root": _posix(base),
            "sha256": got, "verified": bool(want),
            "probeVersion": version_text, "warnings": warnings}


def _env_from_records(pack: dict, records: dict[str, dict]) -> dict[str, str]:
    """只把"真的解压到位"的工具映射成环境变量（manual / 失败的不注入）。"""
    env: dict[str, str] = {}
    for tool in pack.get("tools") or []:
        rec = records.get(str((tool or {}).get("id")))
        if not rec or rec.get("manual") or rec.get("status") == "失败":
            continue
        root = str(rec.get("root") or "")
        if not root:
            continue
        for name, tpl in (tool.get("env") or {}).items():
            env[str(name)] = _expand(tpl, root)
    return env


def _env_host_tree(env: dict[str, str]) -> dict:
    """env 变量名 → host 树；对不上的变量落到 ``env:`` 段。"""
    tree: dict = {}
    for name, value in env.items():
        key_path = ENV_TO_HOST_KEY.get(name)
        if key_path is None:
            tree.setdefault("env", {})[name] = value
            continue
        node = tree
        for part in key_path[:-1]:
            child = node.get(part)
            if not isinstance(child, dict):
                child = {}
                node[part] = child
            node = child
        node[key_path[-1]] = value
    return tree


def _yaml_scalar(value) -> str:
    s = _posix(value)
    if s == "" or s != s.strip() or "#" in s or s.startswith(("{", "[", "-", "&", "*")):
        return "'" + s.replace("'", "''") + "'"
    return s


def _dump_yaml(node: dict, indent: int = 0) -> list[str]:
    pad = "  " * indent
    lines: list[str] = []
    for key, value in node.items():
        if isinstance(value, dict):
            if not value:
                lines.append(f"{pad}{key}: {{}}")
                continue
            lines.append(f"{pad}{key}:")
            lines += _dump_yaml(value, indent + 1)
        else:
            lines.append(f"{pad}{key}: {_yaml_scalar(value)}")
    return lines


def write_host_env(env: dict[str, str], path: Path | None = None) -> Path:
    """把环境包的路径写进 ``kharon.local.yaml``（内核 host 视图的最高优先级覆盖）。

    为什么不写 ``host.local.yaml``：那份是人工维护、带注释的（本机 SDK / 探针 /
    串口都在里面），而仓库自带的 YAML 只有读取器 —— 整份重写会把注释与人工分组
    一起丢掉。``Config.host`` 早已把 ``kharon.local.yaml`` 定为"bootstrap 的产物、
    优先级最高"，写它既能让 ``elab`` 直接吃到，也不动人工文件。
    """
    from elab import _yaml
    from elab.core.config import deep_merge

    out = Path(path or HOST_OVERLAY)
    old: dict = {}
    if out.is_file():
        try:
            loaded = _yaml.load_file(out) or {}
            old = loaded if isinstance(loaded, dict) else {}
        except Exception:                            # noqa: BLE001 —— 旧文件坏了就整体重建
            old = {}
    tree = deep_merge(old, _env_host_tree(env))
    lines = [
        "# 由 `kharon bootstrap --env / --full` 生成（本机路径，.gitignore 已忽略）",
        "# 清单：services/kharon/envpacks.json；工具解到 <KHARON_ENV_ROOT>/<packId>/<toolId>",
        "# 只放下载来的工具；SDK 安装位置 / 探针 / 串口这些手写事实归 host.local.yaml。",
        "# 注意：本文件优先级高于 host.local.yaml（Config 的 kharon.local.yaml 覆盖），",
        "# 要手改或让 host.local.yaml 生效，删掉本文件（下一条 bootstrap 会重建）。",
    ]
    lines += _dump_yaml(tree)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out


def _cjk_width(text: str) -> int:
    return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1 for ch in text)


def _pad(text: str, width: int) -> str:
    return text + " " * max(0, width - _cjk_width(text))


def print_env_table(rows: list[dict]) -> None:
    """末尾清单：工具 / 版本 / 状态 / 落点（状态只有 已就绪|新装|跳过|失败）。"""
    table = [("工具", "版本", "状态", "落点")]
    for r in rows:
        table.append((str(r.get("label") or r.get("id") or ""),
                      str(r.get("version") or "-"),
                      str(r.get("status") or "-"),
                      str(r.get("root") or r.get("dest") or "-")))
    widths = [max(_cjk_width(row[i]) for row in table) for i in range(4)]
    for idx, row in enumerate(table):
        print("  " + "  ".join(_pad(cell, widths[i])
                               for i, cell in enumerate(row)).rstrip())
        if idx == 0:
            print("  " + "  ".join("-" * w for w in widths))


def _row(pack_id: str, tool: dict, rec: dict | None, status: str) -> dict:
    tid = str(tool["id"])
    root = _tool_root(pack_id, tid)
    return {"id": tid, "label": str(tool.get("label") or tid),
            "version": str(tool.get("version") or ""), "url": str(tool.get("url") or ""),
            "sha256": str(tool.get("sha256") or ""), "sizeHintMB": tool.get("sizeHintMB") or 0,
            "dest": _posix(root), "status": status,
            "installed": rec is not None, "needsDownload": rec is None,
            "manual": bool(tool.get("install") == "manual"),
            "path": list(tool.get("path") or []),
            "root": str((rec or {}).get("root") or "")}


def _print_plan_row(row: dict) -> None:
    """--dry-run 的逐工具计划：id/版本/URL/落点/是否已装/是否需要下载。"""
    print(f"  - {row['id']} {row['version']}  "
          f"已装={'是' if row['installed'] else '否'} "
          f"需下载={'是' if row['needsDownload'] else '否'}"
          f"（约 {row['sizeHintMB']} MB）")
    print(f"      url : {row['url'] or '(清单缺 url)'}")
    print(f"      落点: {row['dest']}"
          + ("（需人工运行安装器）" if row["manual"] else ""))


def install_env(mode: str = "all", dry_run: bool = False,
                log=print, quiet: bool = False, show_table: bool = True) -> dict:
    """装环境包：已装跳过 → 下载 → sha256 → 解压 → 探测 → 写状态 + host。"""
    manifest = load_envpacks()
    pack = find_pack(manifest)
    if pack is None:
        raise EnvPackError(
            f"清单里没有当前平台的环境包（{_platform_key()}）："
            f"{_posix(ENVPACKS)} 只列了 "
            f"{', '.join(str(p.get('id')) for p in manifest.get('packs') or [])}")
    pack_id = str(pack.get("id"))
    tools = select_tools(pack, mode or "all")
    if not tools:
        raise EnvPackError(f"环境包 {pack_id} 里没有 {mode} 对应的工具")

    say = log if not quiet else (lambda *a, **k: None)
    state = _read_env_state(pack_id)
    records: dict[str, dict] = {}
    rows: list[dict] = []
    if dry_run and not quiet:
        total = sum(int(t.get("sizeHintMB") or 0) for t in tools)
        print(f"[kharon] 环境包 {pack_id} → {_posix(_env_root())}"
              f"（{len(tools)} 个工具，全量约 {total} MB）")
        print(f"[kharon] 网络：{proxy_hint()}")

    for tool in tools:
        tid = str(tool["id"])
        prev = _installed_record(pack_id, tool, state)
        if prev is not None:
            records[tid] = prev
            row = _row(pack_id, tool, prev,
                       "跳过" if prev.get("manual") else "已就绪")
            rows.append(row)
            say(f"[kharon] {tool.get('label') or tid} {tool.get('version', '')} 已就绪，跳过")
            if prev.get("manual"):
                print(f"[kharon] {tool.get('label') or tid} 仍需人工安装：{prev.get('root')}",
                      file=sys.stderr)
            if dry_run and not quiet:
                _print_plan_row(row)
            continue
        if dry_run:
            row = _row(pack_id, tool, None, "需下载")
            rows.append(row)
            if not quiet:
                _print_plan_row(row)
            continue
        rec = _install_tool(pack_id, tool, log=say)
        records[tid] = rec
        status = ("跳过" if rec.get("manual")
                  else "失败" if rec.get("status") == "失败" else "新装")
        rows.append(_row(pack_id, tool, rec, status))
        if rec.get("status") == "失败":
            print(f"[kharon] ✗ {rec.get('label')}: {rec.get('error')}", file=sys.stderr)
            if rec.get("fix"):
                print(f"[kharon]   修复：{rec['fix']}", file=sys.stderr)
        for warn in rec.get("warnings") or []:
            print(f"[kharon] ! {warn}", file=sys.stderr)
        if rec.get("probeVersion"):
            say(f"[kharon]   {rec['probeVersion']}")

    env: dict[str, str] = {}
    if not dry_run:
        # 失败的记录不落状态（下次重试），其余的合并进 env-state.json
        keep = {tid: rec for tid, rec in records.items() if rec.get("status") != "失败"}
        merged = dict(state.get("tools") or {})
        merged.update(keep)
        _write_env_state(pack_id, {"packId": pack_id, "updatedAt": _now(),
                                   "tools": merged})
        env = _env_from_records(pack, keep)
        if env:
            written = write_host_env(env)
            say(f"[kharon] 已写入 host 覆盖：{_posix(written)}（{len(env)} 个变量）")

    if show_table:
        print_env_table(rows)
    return {"pack": pack_id, "dryRun": dry_run, "rows": rows, "env": env,
            "ok": all(r["status"] != "失败" for r in rows)}


def _env_mode(args) -> str:
    if args.sdk:
        return "sdk"
    if args.tools:
        return "tools"
    if args.env_only or args.full:
        return "all"
    return ""


def dry_run(channel: str, want_ws: bool, mode: str, as_json: bool = False) -> int:
    """只打印计划：**不发网络请求、不写盘**（--dry-run 的全部职责）。"""
    plan: dict = {"ok": True, "dryRun": True, "channel": channel, "env": {}}
    if want_ws:
        plan["workspace"] = [
            {"step": "venv", "path": _posix(_venv_python()),
             "ready": _venv_python().is_file()},
            {"step": "workspace", "path": _posix(WEST),
             "ready": _workspace_exists()},
        ]
    if as_json:
        try:
            plan["env"] = install_env(mode=mode or "all", dry_run=True,
                                      quiet=True, show_table=False)
        except EnvPackError as exc:
            print(json.dumps({"ok": False, "error": str(exc)},
                             ensure_ascii=False, indent=2))
            return 1
        print(json.dumps(plan, ensure_ascii=False, indent=2))
        return 0

    print(f"[kharon] 计划（--dry-run：不发网络请求、不写任何文件）；通道={channel}")
    for item in plan.get("workspace") or []:
        print(f"  [{'ok' if item['ready'] else '!!'}] {item['step']:<10} {item['path']}")
    if not mode:
        print("  （本次只要工作区：环境包需 --full / --env / --sdk / --tools）")
    try:
        plan["env"] = install_env(mode=mode or "all", dry_run=True)
    except EnvPackError as exc:
        print(f"[kharon] {exc}", file=sys.stderr)
        return 1
    return 0


def _init_workspace(py: str, channel: str, zephyr: dict) -> int:
    """建 ``.west/config``。

    工作区里已经有 ``kharon-manifest/west.yml``（`kharon examples --init` 落的骨架、
    或手工 clone 的清单仓）时走 ``west init -l``：本地清单不再联网克隆，也不再要求
    目标目录是空的。否则按 ``zephyr.remote`` 从上游拉 —— 这时目录必须是空的，
    所以「先落骨架、再 bootstrap」和「先 bootstrap、再落骨架」都能成立。
    """
    local = WEST / "kharon-manifest" / "west.yml"
    if local.is_file():
        cmd = [py, "-m", "west", "init", "-l", str(WEST / "kharon-manifest"), str(WEST)]
        print(f"[kharon] 初始化 workspace（本地清单）：{WEST}")
    else:
        remote = str(zephyr.get("remote") or "").strip()
        if not remote:
            print("[kharon] manifest 缺少 zephyr.remote", file=sys.stderr)
            return 1
        cmd = [py, "-m", "west", "init", "-m", remote]
        if channel == PINNED:
            commit = _zephyr_commit()
            if not commit:
                print("[kharon] pinned 通道缺少 zephyr 版本："
                      "在 manifest.projects[zephyr].revision 写 40 位 commit，"
                      "或先跑 kharon platform use <tag>", file=sys.stderr)
                return 1
            cmd += ["--mr", commit]
        cmd.append(str(WEST))
        print(f"[kharon] 初始化 workspace（{channel}）：{WEST}")
    rc, out = _run(cmd, timeout=600)
    if rc != 0:
        print(out, file=sys.stderr)
    return rc


def _update_workspace(py: str, channel: str, manifest: dict) -> int:
    if channel == PINNED:
        modules, _ = _required_modules(channel, manifest, py)
        missing = _missing(modules)
        if not missing:
            print("[kharon] pinned 模块已齐，跳过 west update")
            return 0
    else:
        missing = []

    if _is_redirect(WEST):
        print("[kharon] west 是 junction / symlink，联网更新会改到目标仓库；"
              "已拒绝。请先移除 west 链接，再重建工作区。", file=sys.stderr)
        return 1

    if channel == PINNED:
        names = [str(p["name"]) for p in missing]
        cmd = [py, "-m", "west", "update", *names]
        print(f"[kharon] 拉取 pinned 模块：{' '.join(names)}")
    else:
        cmd = [py, "-m", "west", "update"]
        print("[kharon] learning 通道：全量 west update（首次约 1.1G，可能较久）")

    rc, out = _run(cmd, cwd=WEST, timeout=3600)
    if rc != 0:
        print(out, file=sys.stderr)
    return rc


def apply(channel: str, offline: bool) -> int:
    """幂等补齐：venv → workspace → 通道模块。"""
    py = str(_venv_python())
    if not _venv_python().is_file():
        if offline:
            print(f"[kharon] --offline：缺少 venv，跳过创建。修复：{sys.executable} -m venv {VENV}",
                  file=sys.stderr)
            return 1
        print(f"[kharon] 创建 venv：{VENV}")
        rc, out = _run([sys.executable, "-m", "venv", str(VENV)])
        if rc != 0:
            print(out, file=sys.stderr)
            return rc
        rc, out = _run([py, "-m", "pip", "install", "-U", "west"])
        if rc != 0:
            print(out, file=sys.stderr)
            return rc

    manifest = _load_manifest()
    zephyr = manifest.get("zephyr") or {}

    if not _workspace_exists():
        if offline:
            print("[kharon] --offline：缺少 workspace，跳过 west init。修复："
                  f"{py} -m west init -m <zephyr-remote> {WEST}", file=sys.stderr)
            return 1
        rc = _init_workspace(py, channel, zephyr)
        if rc != 0:
            return rc

    rc = _update_workspace(py, channel, manifest)
    if rc != 0:
        return rc

    # west update 只会把模块带到"上游 import 给的 revision"；pinned 要再钉回清单那一条
    if channel == PINNED:
        rc = _pin_modules(manifest)
        if rc != 0:
            return rc

    # 树内本地补丁（唯一事实源在 IDE 仓 patches/zephyr/，不留在工作区手工改）
    rc = _apply_patches(manifest)
    if rc != 0:
        return rc

    _write_state(channel)

    # 全新 clone：自动安装随仓的官方适配包（packs/official/zephyr）。
    # 只在"一个已装包都没有"时生效；用户卸载内置包后不会被悄悄装回来。
    from elab.config import Config
    from elab.platform import pkg as pkg_mod
    pkg_mod.ensure_bootstrap(Config(ROOT), log=print)

    checks = collect(channel)
    bad = [c for c in checks if not c["ok"]]
    if bad:
        print("[kharon] 仍有缺失：", file=sys.stderr)
        for c in bad:
            print(f"  - {c['name']}: {c['detail']}", file=sys.stderr)
        print(f"修复：{_first_fix(bad)}", file=sys.stderr)
        return 1
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="kharon bootstrap",
        description="Zephyr 工作区引导（learning 全量跟随上游 / pinned 模块闭包复现）"
                    " + 环境包（Zephyr SDK / 工具链）下载")
    ap.add_argument("--check", action="store_true", help="只读体检（默认行为）")
    ap.add_argument("--offline", action="store_true", help="只用本机已有目录，不联网")
    ap.add_argument("--write-local", action="store_true", dest="write_local",
                    help="把检测到的 SDK 路径写入 host.local.yaml")
    ap.add_argument("--full", action="store_true",
                    help="venv + west 工作区 + 环境包（Zephyr SDK / 工具链）")
    ap.add_argument("--env", action="store_true", dest="env_only",
                    help="只下载环境包（SDK + 工具链），不碰 venv / 工作区")
    ap.add_argument("--sdk", action="store_true",
                    help="只处理 Zephyr SDK（清单里 kind=sdk 的项）")
    ap.add_argument("--tools", action="store_true",
                    help="只处理工具链（arm-gcc / cmake / ninja / openocd）")
    ap.add_argument("--dry-run", action="store_true", dest="dry_run",
                    help="只打印计划：不发网络请求、不写盘")
    ap.add_argument("--json", action="store_true", help="机读输出")
    ap.add_argument("--tag", default="", metavar="TAG",
                    help="先切平台版本（等价 kharon platform use TAG）再补齐；"
                         "与最新版同步下载，供面板一次调用")
    ap.add_argument("--accept-unverified", action="store_true", dest="accept_unverified",
                    help="配合 --tag：确认安装作者未实测的版本")
    channel_group = ap.add_mutually_exclusive_group()
    channel_group.add_argument(
        "--learning", action="store_true",
        help="学习通道：跟随上游 + 全量 west update（全新 clone 默认）")
    channel_group.add_argument(
        "--pinned", action="store_true",
        help="复现通道：manifest 钉 commit + pinned_modules 闭包")
    args = ap.parse_args(argv)

    if args.write_local:
        return write_local()

    explicit = LEARNING if args.learning else PINNED if args.pinned else ""
    channel = _resolve_channel(explicit)

    mode = _env_mode(args)
    # 工作区侧（venv / west / 体检）在默认、--full、--check 下都要走；
    # --env / --sdk / --tools 是"只补工具链"，不该被"先拉 1.1G 上游"挡在门口。
    do_ws = not (args.env_only or args.sdk or args.tools)
    # --check 与 --offline 都只读：只做体检，不动盘。
    apply_ws = do_ws and not (args.check or args.offline)

    if args.tag:
        # 切版本是写操作：--check 下拒绝，--dry-run 下交给 platform 打计划（不写盘）
        if args.check:
            print("[kharon] --check 只读：不能用 --tag 切版本（去掉 --check，"
                  "或先 `kharon platform use --dry-run` 看计划）", file=sys.stderr)
            return 2
        from kharon import platform as platform_mod

        if args.dry_run:
            return platform_mod.use(args.tag, dry_run=True,
                                    accept_unverified=args.accept_unverified)
        rc = platform_mod.use(args.tag, accept_unverified=args.accept_unverified)
        if rc != 0:
            return rc

    if args.dry_run:
        return dry_run(channel, do_ws, mode, as_json=args.json)

    # 环境包先装、工作区后拉：apply() 结尾的体检会用到 SDK / cmake，
    # 先装完再体检，报出来的才是"真缺"而不是"还没下载"。
    env_result: dict = {}
    if mode and args.check:
        print("[kharon] --check 只做只读体检：跳过环境包下载（去掉 --check，"
              "或用 --dry-run 先看计划）", file=sys.stderr)
    elif mode:
        if args.offline:
            print("[kharon] --offline：跳过环境包（SDK / 工具链）下载", file=sys.stderr)
        else:
            try:
                env_result = install_env(mode=mode, show_table=not do_ws)
            except EnvPackError as exc:
                print(f"[kharon] {exc}", file=sys.stderr)
                return 1

    rc = 0
    if apply_ws:
        try:
            with write_lock("bootstrap"):
                rc = apply(channel, offline=False)
        except BusyError as exc:
            print(f"[kharon] {exc}", file=sys.stderr)
            return 1
        if rc != 0:
            if env_result.get("rows"):
                print()
                print_env_table(env_result["rows"])
            return rc

    if not do_ws:
        # 只装环境包时不做工作区体检（否则满屏"缺 venv / 缺 workspace"，与本次目的无关）
        if args.json:
            print(json.dumps({"ok": bool(env_result.get("ok", True)),
                              "env": env_result}, ensure_ascii=False, indent=2))
        return 0 if env_result.get("ok", True) else 1

    if env_result.get("rows"):
        print()
        print_env_table(env_result["rows"])

    checks = collect(channel)
    if args.json:
        print(json.dumps({
            "ok": all(c["ok"] for c in checks),
            "channel": channel,
            "checks": checks,
            "env": env_result,
        }, ensure_ascii=False, indent=2))
    else:
        print(f"[kharon] 通道：{channel}")
        for c in checks:
            print(f"  [{'ok' if c['ok'] else '!!'}] {c['name']:<22} {c['detail']}")
    bad = [c for c in checks if not c["ok"]]
    if bad:
        print(f"修复：{_first_fix(bad)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
