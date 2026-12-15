"""workspace provider 的发现与生命周期（P3）。

四件事，别的一律不做
--------------------
1. **发现**：扫 ``workspace_provider.yaml``（``WORKSPACE_PROVIDER_ROOTS`` >
   默认 ``<IDE_ROOT>/providers/workspace``）；manifest 是**静态数据**，
   加载阶段不执行插件的一行代码（流程可审计，§4.3）；
2. **校验**：``schema_version`` / ``provider_api`` / ``id`` / ``version`` /
   ``transport`` 逐项 fail-soft —— 不合格的 manifest **记进 errors 并跳过**，
   绝不抛（一个坏插件不该让驾驶舱打不开）；
3. **拉起**：懒 —— 第一次真正调用才 spawn（首屏没用到的工作区不付进程代价）；
4. **回收**：空闲 ``health.idle_stop_s`` 回收；Windows 用 ``taskkill /T /F`` 杀树。

事实注入（ADR-001 D3）
----------------------
核心注入 :func:`host_facts`（``ide_root`` / ``workspace_roots`` / host 键路径）
与环境变量（``PYTHONPATH`` / ``WORKSPACE_ROOTS`` / ``PROVIDER_CACHE_DIR``），
插件**不读** ``host.local.yaml``。进程外化只改变"在哪运行"，不改变"谁给事实"。

为什么缓存是模块级的
--------------------
``topology`` / ``workspace_tree`` / ``cockpit`` 每处都各自
``WorkspaceRegistry(cfg)``；若 ``load()`` 每次返回新实例，就会变成"每个请求
一个 python 子进程"。所以按（IDE 根 + 工作区根 + 发现根）缓存：同一套事实
共享一个进程，``host`` 变化在 ``initialize`` 那一刻固定，需重启核心生效
（与 DSH 插件托管同口径）。
"""

from __future__ import annotations

import atexit
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from elab.core import _yaml
from elab.core.config import ElabError, to_fwd
from elab.platform._winproc import proc_kwargs
from elab.workspaces import rpc

#: manifest 文件名（与 ``provider.yaml`` 同名不同物：一个声明"怎么编"，
#: 一个声明"工作区长什么样"—— 两者生命周期不同，见技术方案 §1.2）。
MANIFEST_NAME = "workspace_provider.yaml"
#: 发现根的环境变量（``os.pathsep`` 分隔多根）。
ROOTS_ENV = "WORKSPACE_PROVIDER_ROOTS"
#: 支持的本轮 schema / 协议版本。
SCHEMA_VERSION = 1
PROVIDER_API = 1
DEFAULT_TIMEOUT_S = 5.0
DEFAULT_IDLE_STOP_S = 1800.0
#: ``command`` 首项是这些名字时替换成 ``sys.executable``。
_PY_NAMES = frozenset({"python", "python.exe", "python3", "python3.exe",
                       "py", "py.exe"})
_SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:[+-][0-9A-Za-z.+-]+)?$")
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*$")

#: ``key -> (providers, manifest_errors)``；见模块 docstring 的缓存说明。
_CACHE: dict[tuple, tuple[list, list]] = {}


# ── 发现根 / manifest 扫描 ──────────────────────────────────────
def roots(cfg) -> list[Path]:
    """provider 发现根（环境变量优先，默认 ``<IDE_ROOT>/providers/workspace``）。"""
    raw = (os.environ.get(ROOTS_ENV) or "").strip()
    items = [x for x in raw.split(os.pathsep) if x.strip()]
    out: list[Path] = []
    for item in items or [to_fwd(Path(cfg.root) / "providers" / "workspace")]:
        p = Path(item)
        if not p.is_absolute():
            p = Path(cfg.root) / p
        p = p.resolve()
        if p not in out:
            out.append(p)
    return out


def _manifest_paths(cfg) -> list[Path]:
    """扫出所有 manifest；发现根本身是 manifest 文件时也接受。"""
    out: list[Path] = []
    seen: set[Path] = set()
    for root in roots(cfg):
        if root.is_file():
            cands = [root] if root.name == MANIFEST_NAME else []
        elif root.is_dir():
            cands = sorted(root.rglob(MANIFEST_NAME))
        else:
            cands = []
        for cand in cands:
            key = cand.resolve()
            if key not in seen:
                seen.add(key)
                out.append(cand)
    return out


def validate(manifest) -> list[str]:
    """静态校验 manifest；返回问题清单（空 = 通过）。"""
    if not isinstance(manifest, dict):
        return ["manifest 必须是映射"]
    problems: list[str] = []
    if manifest.get("schema_version") != SCHEMA_VERSION:
        problems.append(
            f"schema_version 必须是 {SCHEMA_VERSION}（收到 {manifest.get('schema_version')!r}）")
    if manifest.get("provider_api") != PROVIDER_API:
        problems.append(
            f"provider_api 必须是 {PROVIDER_API}（收到 {manifest.get('provider_api')!r}）")
    pid = manifest.get("id")
    if not isinstance(pid, str) or not _ID_RE.match(pid.strip()):
        problems.append(f"id 必须是非空的 [a-z0-9._-] 标识（收到 {pid!r}）")
    version = manifest.get("version")
    if not isinstance(version, str) or not _SEMVER_RE.match(version.strip()):
        problems.append(f"version 必须是 semver（收到 {version!r}）")
    transport = manifest.get("transport")
    if not isinstance(transport, dict):
        problems.append("transport 必须是映射")
    else:
        if transport.get("kind") != "stdio":
            problems.append(
                f"transport.kind 目前只支持 stdio（收到 {transport.get('kind')!r}）")
        command = transport.get("command")
        if (not isinstance(command, list) or not command
                or not all(isinstance(x, str) and x.strip() for x in command)):
            problems.append("transport.command 必须是非空字符串列表")
    env = manifest.get("env")
    if env is not None:
        inject = (env or {}).get("inject") if isinstance(env, dict) else env
        if not isinstance(inject, (list, tuple)) or not all(
                isinstance(x, str) for x in inject):
            problems.append("env.inject 必须是字符串列表")
    health = manifest.get("health")
    if health is not None and not isinstance(health, dict):
        problems.append("health 必须是映射")
    return problems


# ── 事实注入 ────────────────────────────────────────────────────
def host_facts(cfg) -> dict:
    """``initialize`` 注入的 host 事实（插件拿到它之后不再读任何本机文件）。

    只放"路径类事实"：``ide_root``（插值基）、``workspace_roots``（候选工作区根）、
    ``host``（``host.*.profile.yaml`` + ``host.local.yaml`` 合并后的原始键路径，
    仍是 ``${ELAB_ROOT}`` 形式的模板 —— 由插件用注入的 ide_root 展开）。
    """
    try:
        host = dict(cfg.host or {})
    except (ElabError, OSError):
        host = {}
    ws_roots = [to_fwd(p) for p in cfg.workspace_roots]
    return {
        "api": rpc.API,
        "ide_root": to_fwd(cfg.root),
        "workspace_roots": ws_roots,
        "host": host,
    }


def _services_dir() -> str:
    """``services/`` 目录（``elab`` 包的上一级）—— 子进程的 import 根。"""
    try:
        import elab
        return os.path.dirname(os.path.dirname(os.path.abspath(elab.__file__)))
    except (ImportError, OSError):
        return ""


def _cache_dir(cfg, manifest: dict) -> str:
    """插件自己的缓存根（``PROVIDER_CACHE_DIR``）；建不出来就返回空（不抛）。"""
    path = Path(cfg.root) / ".work" / "providers" / str(manifest.get("id") or "workspace")
    try:
        path.mkdir(parents=True, exist_ok=True)
        return to_fwd(path)
    except OSError:
        return ""


def _command(manifest: dict) -> list[str]:
    """manifest 的 ``transport.command``；``python`` 换成当前解释器。

    为什么替换：插件包没有独立安装（``PYTHONPATH`` 指到 ``services/``），
    用宿主解释器才能保证"核心能 import 的，插件也能 import"；PATH 里那个
    ``python`` 可能是另一个解释器甚至不存在。
    """
    argv = [str(x) for x in (manifest.get("transport") or {}).get("command") or []]
    if argv and Path(argv[0]).name.lower() in _PY_NAMES:
        argv[0] = sys.executable
    return argv


def _env_for(cfg, manifest: dict) -> dict:
    """子进程环境：继承宿主 + 注入 import 根与白名单事实。"""
    env = dict(os.environ)
    services = _services_dir()
    if services:
        existing = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = os.pathsep.join(
            [p for p in (services, existing) if p])
    facts = {
        "WORKSPACE_ROOTS": os.pathsep.join(to_fwd(p) for p in cfg.workspace_roots),
        "PROVIDER_CACHE_DIR": _cache_dir(cfg, manifest),
    }
    inject = ((manifest.get("env") or {}).get("inject")
              if isinstance(manifest.get("env"), dict) else None) or list(facts)
    for name in inject:
        name = str(name)
        if facts.get(name):
            env[name] = facts[name]
    return env


def _spawner(cfg, manifest: dict, provider_dir: Path):
    """返回一个"拉起子进程"的闭包（供 :class:`rpc.RpcProvider` 懒调用）。"""
    argv = _command(manifest)
    env = _env_for(cfg, manifest)

    def spawn() -> subprocess.Popen:
        return subprocess.Popen(
            argv, cwd=str(provider_dir), env=env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            # stderr 不参与协议，也不接管道：插件写满管道会把自己憋死；
            # 诊断信息走协议里的 {error}，这是唯一可归因的通道。
            stderr=subprocess.DEVNULL,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
            **proc_kwargs(),
        )

    return spawn


def _number(value, default: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return float(default)
    return float(value) if value > 0 else float(default)


def _provider(cfg, manifest: dict, manifest_path: str):
    provider_dir = Path(manifest_path).parent
    health = manifest.get("health") or {}
    return rpc.RpcProvider(
        manifest, host_facts(cfg), _spawner(cfg, manifest, provider_dir),
        manifest_path=manifest_path,
        timeout_s=_number(health.get("timeout_s"), DEFAULT_TIMEOUT_S),
        idle_stop_s=_number(health.get("idle_stop_s"), DEFAULT_IDLE_STOP_S),
    )


# ── 加载 ────────────────────────────────────────────────────────
def manifests(cfg, errors: list | None = None) -> list[tuple[dict, str]]:
    """扫 + 校验；坏 manifest 进 ``errors`` 并跳过（**不抛**）。"""
    out: list[tuple[dict, str]] = []
    for path in _manifest_paths(cfg):
        shown = to_fwd(path)
        try:
            manifest = _yaml.load_file(path) or {}
        except Exception as exc:                        # noqa: BLE001
            _note(errors, shown, f"manifest 解析失败：{type(exc).__name__}: {exc}")
            continue
        problems = validate(manifest)
        if problems:
            pid = manifest.get("id") if isinstance(manifest, dict) else None
            _note(errors, str(pid or shown), "manifest 不合格，已跳过：" + "；".join(problems))
            continue
        out.append((dict(manifest), shown))
    return out


def _note(errors: list | None, provider: str, message: str) -> None:
    if errors is None:
        return
    errors.append({"provider": provider, "op": "manifest", "message": message})


def _key(cfg) -> tuple:
    try:
        ws_roots = tuple(to_fwd(p) for p in cfg.workspace_roots)
    except (ElabError, OSError):
        ws_roots = ()
    return (to_fwd(cfg.root), ws_roots, tuple(to_fwd(p) for p in roots(cfg)))


def load(cfg, errors: list | None = None) -> list:
    """发现全部进程外 provider（**只读 manifest，不 spawn**）。

    ``errors`` 是可选的错误收集器：registry 把自己的 ``errors`` 传进来，
    于是"坏 manifest / 拉不起来"与"调用失败"落在同一处（渲染方只需看一处）。
    """
    key = _key(cfg)
    hit = _CACHE.get(key)
    if hit is not None:
        providers, recorded = hit
        if errors is not None:
            errors.extend(dict(item) for item in recorded)
        reap_idle()
        return list(providers)

    recorded: list[dict] = []
    found: list = []
    for manifest, manifest_path in manifests(cfg, recorded):
        try:
            found.append(_provider(cfg, manifest, manifest_path))
        except Exception as exc:                        # noqa: BLE001
            _note(recorded, str(manifest.get("id") or manifest_path),
                  f"provider 构造失败：{type(exc).__name__}: {exc}")
    _CACHE[key] = (found, recorded)
    if errors is not None:
        errors.extend(dict(item) for item in recorded)
    return list(found)


def reap_idle(now: float | None = None) -> int:
    """回收空闲超时的子进程；返回回收个数（调用点：每次 ``load``）。"""
    stamp = time.time() if now is None else float(now)
    stopped = 0
    for providers, _ in list(_CACHE.values()):
        for provider in providers:
            try:
                if provider.stop_if_idle(stamp):
                    stopped += 1
            except Exception:                           # noqa: BLE001
                continue
    return stopped


def reset() -> None:
    """丢弃缓存并收掉所有子进程（核心退出 / 测试 / 配置热重载用）。"""
    for providers, _ in list(_CACHE.values()):
        for provider in providers:
            try:
                provider.shutdown()
            except Exception:                           # noqa: BLE001
                continue
    _CACHE.clear()


#: 核心退出（含正常退出）时收尸：先 ``shutdown`` 再等 2s，超时杀树。
atexit.register(reset)


__all__ = [
    "DEFAULT_IDLE_STOP_S", "DEFAULT_TIMEOUT_S", "MANIFEST_NAME", "PROVIDER_API",
    "ROOTS_ENV", "SCHEMA_VERSION", "host_facts", "load", "manifests", "reap_idle",
    "reset", "roots", "validate",
]
