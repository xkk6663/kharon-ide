"""elab.provider —— 工具链 Provider：声明式数据包 + 内置默认链。

设计依据：``docs/design/技术方案_Provider工具链架构.md``（D1–D4）。

- **provider 不是可执行插件**：它只是 ``provider.yaml`` 数据包；执行器只接受
  不可变的 :class:`ResolvedToolchain`，不把数据当代码 import。
- **默认链是代码**（:class:`NativeProvider`）：``.map`` 解析、GDB/MI、串口三态
  等依赖内核状态的能力无法用命令模板表达。
- **缺步骤不回退**（D3）：项目声明了 ``provider:`` 而该步骤没被提供时，
  生成 ``kind=unavailable`` 的 :class:`StepDecl`，执行/预览阶段直接报错。
- **``monitor`` / ``doctor_deep`` 永远不由 provider 提供**：前者是内核串口契约，
  后者依赖内核 configure 探测；项目只可内联 ``tool:`` 覆盖。

发现根（与 ``packs.roots`` 同构）：``ELAB_PROVIDER_ROOTS`` >
``elab.host.yaml: providers.roots`` > ``${ELAB_ROOT}/providers/installed``。
"""

from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Literal, Mapping, Protocol

from elab.core import _yaml
from elab.platform import pkg
from elab.core.config import Config, ElabError, to_fwd

PROVIDER_FILE = "provider.yaml"
INSTALL_META = ".installed.json"
PROVIDER_API_VERSION = 1
#: 内核保留、任何 provider 都不可提供的步骤。
CORE_ONLY_STEPS: tuple[str, ...] = ("monitor", "doctor_deep")
#: 外部步骤未声明 timeout 时的默认值（秒）。0/负数在加载时即报错。
DEFAULT_TIMEOUTS = {"doctor": 120, "build": 1800, "flash": 600,
                    "debug_verify": 300}
#: 已知调试能力集合（与 ``cockpit/server.py`` 的 ``DEBUG_META`` 同源口径）。
KNOWN_DEBUG_FEATURES = frozenset({
    "session", "control", "stack", "variables", "registers", "breakpoints",
    "memory", "disasm", "watch", "svd", "rtos", "flash_verify",
})

_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*$")
_SEMVER_RE = re.compile(r"^([0-9]+)\.([0-9]+)\.([0-9]+)(?:[+-][0-9A-Za-z.+-]+)?$")
_ALLOWED_TOP_KEYS = {
    "schema_version", "provider_api", "name", "version", "license",
    "description", "requires", "defaults", "artifacts", "steps", "debug",
    "toolchain",
}
#: ``toolchain`` 块的展示字段（纯数据，永不执行）；未知平台/键在加载时 fail-fast。
_TOOLCHAIN_KEYS = {"name", "version", "docs", "install", "host_keys"}
_INSTALL_PLATFORMS = ("windows", "linux", "macos")


class ProviderError(ElabError):
    """Provider 加载 / 绑定 / 安装相关的可预期错误。"""


# ── 数据结构（不可变）────────────────────────────────────────────
@dataclass(frozen=True)
class ProviderRef:
    name: str
    version: str
    source: str                       # builtin | provider
    path: str = ""


@dataclass(frozen=True)
class StepDecl:
    step: str
    kind: Literal["native", "external", "unavailable"]
    native: str = ""
    tool_name: str = ""
    label: str = ""
    cmd: tuple[str, ...] = ()
    cwd: str = ""
    env: Mapping[str, str] = field(default_factory=dict)
    env_from_cmd: Mapping = field(default_factory=dict)
    env_prepend_path: tuple[str, ...] = ()
    timeout_s: int = 0
    result: Mapping = field(default_factory=dict)
    reason: str = ""
    hint: str = ""
    provider: str = ""                # 提供者名（external 时）
    #: 主命令成功后的**第二条**命令（同一 cwd/env，共享超时预算）。
    #: 为什么需要：``cmake`` 的"配置"与"构建"是两个命令，而 ``west build`` 是一个。
    #: 降级链（``when_no_workspace: native-cmake``）必须能表达"先 -S/-B 再 --build"，
    #: 否则只能拼 shell —— 与本项目"不经 shell"的纪律冲突。
    #: ★ 放在**最后**：StepDecl 有位置构造的调用点，中间插字段会静默错位。
    post_cmd: tuple[str, ...] = ()
    #: 增量规则（**数据**，由 provider 声明，核心只执行）。
    #:
    #: 键：``cache_file``（缓存文件名）/ ``cmd``（缓存存在时的命令模板）/
    #: ``carry_prefixes``（可直接追加到增量命令的参数前缀）/ ``check_prefixes``
    #: （需要与缓存比对后再决定能否保留的参数前缀）。空 = 该步不支持增量。
    incremental: Mapping = field(default_factory=dict)


@dataclass(frozen=True)
class ResolvedToolchain:
    provider: ProviderRef
    steps: Mapping[str, StepDecl]
    artifacts: Mapping[str, str]
    debug: Mapping
    unavailable: tuple[dict, ...] = ()


class ToolchainProvider(Protocol):
    ref: ProviderRef

    def resolve(self, cfg: Config, proj: dict) -> ResolvedToolchain: ...


# ── 发现根 / 安装落点 ────────────────────────────────────────────
def _as_list(raw) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, (list, tuple)):
        return [str(x) for x in raw if str(x).strip()]
    return [x.strip() for x in str(raw).replace(",", os.pathsep).split(os.pathsep)
            if x.strip()]


def provider_roots(cfg: Config) -> list[Path]:
    raw = os.environ.get("ELAB_PROVIDER_ROOTS")
    if not raw:
        try:
            # ★ P1 起不再读"另一份 host"的隐式兜底：Zephyr 的源码发现根由
            #   ``ELAB_HOST=kharon`` 对应的 profile 显式声明（见 config/）。
            raw = ((cfg.host or {}).get("providers") or {}).get("roots")
        except ElabError:
            raw = None
    items = _as_list(raw) or [to_fwd(Path(cfg.root) / "providers" / "installed")]
    out: list[Path] = []
    for item in items:
        p = Path(cfg.resolve(str(item), {"ELAB_ROOT": to_fwd(cfg.root)}))
        if p not in out:
            out.append(p)
    # ★ 源码目录 ``providers/official`` **不是**发现根：未安装 = 不可用（D3）。
    #   安装时由 ``elab provider install`` 从市场索引/本地源码复制到 installed。
    return out


def install_root(cfg: Config) -> Path:
    return provider_roots(cfg)[0]


def official_root(cfg: Config) -> Path:
    return Path(cfg.root) / "providers" / "official"


# ── manifest 读取 / 校验 ─────────────────────────────────────────
def read_manifest(path) -> dict:
    p = Path(path)
    if p.is_dir():
        p = p / PROVIDER_FILE
    if not p.exists():
        raise ProviderError(f"不是 provider 目录（缺少 {PROVIDER_FILE}）：{p}")
    try:
        man = _yaml.load_file(p) or {}
    except Exception as exc:                        # noqa: BLE001
        raise ProviderError(f"provider 清单解析失败：{p}：{exc}") from exc
    if not isinstance(man, dict):
        raise ProviderError(f"provider 清单必须是映射：{p}")
    man["_path"] = to_fwd(p)
    return man


def _kernel_steps() -> tuple[str, ...]:
    from elab.workflow import run as run_mod
    return tuple(run_mod.ALL_STEPS)


def _check_cmd(step: str, spec) -> list[str]:
    problems: list[str] = []
    if not isinstance(spec, dict):
        return [f"steps.{step} 必须是映射"]
    # ★ 显式交回内核（`native: true`）：provider 承认"这一步不归我"，命令由
    #   内核原生实现（flash / debug_verify）。这不是"缺步骤静默回退"——
    #   缺步骤仍然是 unavailable 并报错（D3）；这里必须由 provider **写出来**。
    if spec.get("native"):
        extra = set(spec) - {"native"}
        if extra:
            return [f"steps.{step} 声明 native: true 时不允许再带 {', '.join(sorted(extra))}"]
        return problems
    cmd = spec.get("cmd")
    if isinstance(cmd, str):
        cmd = cmd.split()
    if not cmd:
        problems.append(f"steps.{step}.cmd 为空（外部步骤必须有命令）")
    elif not isinstance(cmd, (list, tuple)):
        problems.append(f"steps.{step}.cmd 必须是字符串列表")
    elif not all(isinstance(a, str) and a.strip() for a in cmd):
        problems.append(f"steps.{step}.cmd 的每一项必须是非空字符串")
    ts = spec.get("timeout_s")
    if ts is not None:
        if not isinstance(ts, int) or isinstance(ts, bool) or ts <= 0:
            problems.append(f"steps.{step}.timeout_s 必须是正整数：{ts!r}")
    # ★ 「无工作区怎么办」只有**一个**合法值（2026-11-18，三形态计划 §3.4）：
    #   ``native-cmake`` = 降级成 cmake 直编（需要 ZEPHYR_BASE）。写别的值立刻报错，
    #   免得后来者以为这里能挂表达式 —— provider 是数据包，不是脚本。
    wnw = spec.get("when_no_workspace")
    if wnw is not None and str(wnw) != "native-cmake":
        problems.append(
            f"steps.{step}.when_no_workspace 只接受 native-cmake：{wnw!r}"
            "（其余降级形态请提需求，别在这里挂模板）")
    post = spec.get("post_cmd")
    if post is not None:
        if isinstance(post, str):
            post = post.split()
        if not isinstance(post, (list, tuple)) or not all(
                isinstance(a, str) and a.strip() for a in post):
            problems.append(f"steps.{step}.post_cmd 必须是非空字符串列表")
    # ★ 增量规则是**数据**（内核不解析 argv 语法）：只校验形状，语义归 provider。
    inc = spec.get("incremental")
    if inc is not None:
        if not isinstance(inc, dict):
            problems.append(f"steps.{step}.incremental 必须是映射")
        else:
            icmd = inc.get("cmd")
            if isinstance(icmd, str):
                icmd = icmd.split()
            if not icmd or not isinstance(icmd, (list, tuple)) or not all(
                    isinstance(a, str) and a.strip() for a in icmd):
                problems.append(f"steps.{step}.incremental.cmd 必须是非空字符串列表")
            for key in ("carry_prefixes", "check_prefixes"):
                val = inc.get(key)
                if val is not None and (
                        not isinstance(val, (list, tuple))
                        or not all(isinstance(a, str) and a for a in val)):
                    problems.append(
                        f"steps.{step}.incremental.{key} 必须是字符串列表")
    return problems


def validate_manifest(man: dict) -> list[str]:
    """结构 / 兼容性 / fail-fast 校验；返回问题列表（空 = 通过）。"""
    problems: list[str] = []
    for key in man:
        if key == "_path" or key.startswith("x-"):
            continue
        if key not in _ALLOWED_TOP_KEYS:
            problems.append(f"未知顶层字段 {key!r}（扩展字段请用 x- 前缀）")
    if man.get("schema_version") != 1:
        problems.append(f"schema_version 必须为 1：{man.get('schema_version')!r}")
    if man.get("provider_api") != PROVIDER_API_VERSION:
        problems.append(
            f"provider_api 必须为 {PROVIDER_API_VERSION}：{man.get('provider_api')!r}")
    name = str(man.get("name") or "")
    if not name or not _NAME_RE.match(name):
        problems.append(f"name 必须为 vendor/toolchain 形式（小写）：{name!r}")
    ver = str(man.get("version") or "")
    if not _SEMVER_RE.match(ver):
        problems.append(f"version 必须是严格 semver：{ver!r}")
    if not str(man.get("license") or "").strip():
        problems.append("缺少 license（SPDX 标识）")

    req = man.get("requires") or {}
    if not isinstance(req, dict):
        problems.append("requires 必须是映射")
        req = {}
    spec = str(req.get("kernel_api") or "")
    if not spec:
        problems.append("requires.kernel_api 必填（如 \">=1 <2\"）")
    else:
        try:
            if not pkg.satisfies(pkg.KERNEL_API_VERSION, spec):
                problems.append(
                    f"requires.kernel_api {spec} 不满足当前内核 v{pkg.KERNEL_API_VERSION}")
        except pkg.PackError as exc:
            problems.append(str(exc))
    host = req.get("host")
    if host is not None:
        if not isinstance(host, list):
            problems.append("requires.host 必须是列表")
        else:
            for i, item in enumerate(host):
                if not isinstance(item, dict):
                    problems.append(f"requires.host[{i}] 必须是映射")
                    continue
                if "any_of" in item:
                    # ★ 「或」组（2026-11-18）：三形态里"有工作区"与"只有 ZEPHYR_BASE"
                    #   必须二选一满足，否则降级路径会被可用性检查提前判死。
                    members = item.get("any_of")
                    if not isinstance(members, list) or not members:
                        problems.append(f"requires.host[{i}].any_of 必须是非空列表")
                        continue
                    for j, sub in enumerate(members):
                        if not isinstance(sub, dict) or not sub.get("key"):
                            problems.append(f"requires.host[{i}].any_of[{j}] 缺少 key")
                            continue
                        if str(sub.get("check") or "file") not in (
                                "file", "dir", "exe", "nonempty"):
                            problems.append(
                                f"requires.host[{i}].any_of[{j}].check 只能是 "
                                f"file/dir/exe/nonempty：{sub.get('check')!r}")
                    continue
                if not item.get("key"):
                    problems.append(f"requires.host[{i}] 缺少 key")
                    continue
                if str(item.get("check") or "file") not in ("file", "dir", "exe", "nonempty"):
                    problems.append(
                        f"requires.host[{i}].check 只能是 file/dir/exe/nonempty："
                        f"{item.get('check')!r}")
    for key in ("probe", "serial"):
        if key in req and not isinstance(req[key], bool):
            problems.append(f"requires.{key} 必须是布尔值")

    steps = man.get("steps")
    if not isinstance(steps, dict) or not steps:
        problems.append("steps 必填且至少包含一个步骤")
        steps = {}
    allowed = set(_kernel_steps()) - set(CORE_ONLY_STEPS)
    for step, spec_ in steps.items():
        if step in CORE_ONLY_STEPS:
            problems.append(
                f"steps.{step} 不允许由 provider 提供（内核保留：串口/深度体检）")
            continue
        if step not in allowed:
            problems.append(f"未知步骤 steps.{step}（可选：{', '.join(sorted(allowed))}）")
            continue
        problems += _check_cmd(step, spec_)

    defaults = man.get("defaults") or {}
    if not isinstance(defaults, dict):
        problems.append("defaults 必须是映射")
    else:
        if "timeout_s" in defaults and (
                not isinstance(defaults["timeout_s"], int)
                or isinstance(defaults["timeout_s"], bool)
                or defaults["timeout_s"] <= 0):
            problems.append(f"defaults.timeout_s 必须是正整数：{defaults['timeout_s']!r}")
        if "env" in defaults and not isinstance(defaults["env"], dict):
            problems.append("defaults.env 必须是映射")

    dbg = man.get("debug") or {}
    if dbg:
        if not isinstance(dbg, dict):
            problems.append("debug 必须是映射")
        else:
            backend = str(dbg.get("backend") or "native")
            if backend not in ("native", "esp-idf", "gdb-mi"):
                problems.append(f"debug.backend 不支持：{backend!r}")
            feats = dbg.get("features")
            if feats is not None:
                if not isinstance(feats, list):
                    problems.append("debug.features 必须是列表")
                else:
                    bad = [f for f in feats if str(f) not in KNOWN_DEBUG_FEATURES]
                    if bad:
                        problems.append(
                            f"debug.features 含未知能力：{', '.join(map(str, bad))}")

    tc = man.get("toolchain")
    if tc is not None:
        problems += _check_toolchain(tc)
    return problems


def _check_toolchain(tc) -> list[str]:
    """``toolchain`` 是纯展示块（安装引导），结构错误必须 fail-fast。"""
    if not isinstance(tc, dict):
        return ["toolchain 必须是映射"]
    problems: list[str] = []
    for key in tc:
        if key.startswith("x-"):
            continue
        if key not in _TOOLCHAIN_KEYS:
            problems.append(f"toolchain 含未知字段 {key!r}")
    for key in ("name", "version", "docs"):
        if key in tc and not isinstance(tc[key], str):
            problems.append(f"toolchain.{key} 必须是字符串")
    install = tc.get("install")
    if install is not None:
        if not isinstance(install, dict):
            problems.append("toolchain.install 必须是映射（平台 → 多行命令）")
        else:
            for osname, cmd in install.items():
                if osname not in _INSTALL_PLATFORMS:
                    problems.append(
                        f"toolchain.install 平台未知：{osname!r}"
                        f"（可选：{'/'.join(_INSTALL_PLATFORMS)}）")
                if isinstance(cmd, str):
                    if not cmd.strip():
                        problems.append(
                            f"toolchain.install.{osname} 不能为空")
                elif not (
                        isinstance(cmd, list)
                        and all(isinstance(x, str) and x.strip() for x in cmd)):
                    problems.append(
                        f"toolchain.install.{osname} 必须是命令字符串或命令列表")
    host_keys = tc.get("host_keys")
    if host_keys is not None and (
            not isinstance(host_keys, list)
            or not all(isinstance(k, str) and k.strip() for k in host_keys)):
        problems.append("toolchain.host_keys 必须是字符串列表")
    return problems


# ── 版本约束 ────────────────────────────────────────────────────
def _ver_tuple(s: str) -> tuple[int, int, int]:
    m = _SEMVER_RE.match(str(s))
    if not m:
        m2 = re.match(r"^v?([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?", str(s))
        if not m2:
            return (0, 0, 0)
        return tuple(int(x or 0) for x in m2.groups())  # type: ignore[return-value]
    return tuple(int(x) for x in m.groups())


def _cmp(version: tuple[int, int, int], token: str) -> bool:
    token = token.strip()
    if not token:
        return True
    m = re.match(r"^(>=|<=|>|<|==|=|\^|~)?\s*v?([0-9]+(?:\.[0-9]+){0,2})$", token)
    if not m:
        raise ProviderError(f"无法解析版本约束：{token!r}")
    op = m.group(1) or "=="
    rhs = _ver_tuple(m.group(2))
    if op in ("==", "="):
        return version == rhs
    if op == ">=":
        return version >= rhs
    if op == "<=":
        return version <= rhs
    if op == ">":
        return version > rhs
    if op == "<":
        return version < rhs
    if op == "^":
        return version >= rhs and version[0] == rhs[0]
    if op == "~":
        return version >= rhs and version[:2] == rhs[:2]
    return False


def satisfies_version(version: str, spec: str) -> bool:
    tokens = [t for t in re.split(r"[, ]+", str(spec or "").strip()) if t]
    v = _ver_tuple(version)
    return all(_cmp(v, t) for t in tokens) if tokens else True


def split_ref(ref: str) -> tuple[str, str]:
    """``espressif/idf@>=1 <2`` → ``("espressif/idf", ">=1 <2")``。"""
    s = str(ref or "").strip()
    if "@" not in s:
        return s, ""
    name, _, spec = s.partition("@")
    return name.strip(), spec.strip()


# ── 内置默认链 ──────────────────────────────────────────────────
def _native_decl(step: str) -> StepDecl:
    label = {"doctor": "环境体检", "doctor_deep": "深度体检",
             "build": "原生构建", "flash": "原生烧录",
             "debug_verify": "原生调试校验", "monitor": "内核串口"}.get(step, step)
    return StepDecl(step=step, kind="native", native=step, label=label,
                    provider="elab/native")


def native_decl(step: str) -> StepDecl:
    return _native_decl(step)


class NativeProvider:
    """内置默认链：只把既有内核函数包成统一的 ``StepDecl``，不改变任何行为。"""

    ref = ProviderRef(name="elab/native", version="builtin", source="builtin")

    def resolve(self, cfg: Config, proj: dict) -> ResolvedToolchain:
        steps = {s: _native_decl(s) for s in _kernel_steps()}
        artifacts: dict[str, str] = {}
        try:
            from elab.workflow.plan import plan_for
            artifacts = dict(plan_for(cfg, proj.get("name", "")).artifacts)
        except ElabError:
            artifacts = {}
        return ResolvedToolchain(provider=self.ref, steps=steps,
                                 artifacts=artifacts, debug={})


# ── 外带链（provider.yaml）───────────────────────────────────────
def _merge_step(step: str, defaults: dict, spec: dict, provider_name: str) -> StepDecl:
    if spec.get("native"):
        # 交回内核原生步：label / 行为与无 provider 时**完全一致**，
        # 只是"由谁提供"这件事在 provider.yaml 里留了痕（可审计）。
        return _native_decl(step)
    env = dict(defaults.get("env") or {})
    env.update(spec.get("env") or {})
    from_cmd: dict = {}
    if isinstance(defaults.get("env_from_cmd"), dict):
        from_cmd.update(defaults["env_from_cmd"])
    if isinstance(spec.get("env_from_cmd"), dict):
        from_cmd.update(spec["env_from_cmd"])
    cmd = spec.get("cmd") or []
    if isinstance(cmd, str):
        cmd = cmd.split()
    post = spec.get("post_cmd") or []
    if isinstance(post, str):
        post = post.split()
    timeout = spec.get("timeout_s")
    if timeout is None:
        timeout = defaults.get("timeout_s")
    if timeout is None:
        timeout = DEFAULT_TIMEOUTS.get(step, 0)
    return StepDecl(
        step=step, kind="external", tool_name=step, label=step,
        cmd=tuple(str(a) for a in cmd),
        post_cmd=tuple(str(a) for a in post),
        cwd=str(spec.get("cwd") or defaults.get("cwd") or ""),
        env={str(k): str(v) for k, v in env.items()},
        env_from_cmd=dict(from_cmd),
        env_prepend_path=tuple(str(d) for d in
                               (spec.get("env_prepend_path")
                                or defaults.get("env_prepend_path") or [])),
        timeout_s=int(timeout or 0),
        result=dict(spec.get("result") or {}),
        provider=provider_name,
        incremental=dict(spec.get("incremental") or {}),
    )


def _cmake_fallback(cfg: Config, proj: dict, step: str, decl: StepDecl,
                    facts) -> StepDecl:
    """没有 west 工作区时的降级步：cmake 配置 + 构建（复用内核既有 plan 命令）。

    ``west build`` 一条命令同时"配置 + 构建"，降级后必须拆成两条 —— 这里不拼
    shell（本项目不经 shell），而是主命令 + :attr:`StepDecl.post_cmd`。

    连 ``ZEPHYR_BASE`` 都没有时**不降级**：让 ``requires.host`` 的 ``any_of`` 组
    把它报成"缺工作区也缺内核"，比在 cmake 里报一句找不到 Zephyr 好懂。
    """
    if not facts.cmake_usable:
        return decl
    from elab.workflow.plan import plan_for
    try:
        plan = plan_for(cfg, proj.get("name", ""))
    except ElabError:
        return decl
    if not plan.work_dir or not plan.source_dir:
        return decl
    return StepDecl(
        step=step, kind="external", tool_name=decl.tool_name or step,
        label=f"{step}（cmake 直编 · 无 west 工作区）",
        cmd=tuple(plan.configure_cmd()),
        post_cmd=tuple(plan.build_cmd()),
        cwd=plan.source_dir,
        env=dict(decl.env),
        env_prepend_path=decl.env_prepend_path,
        timeout_s=decl.timeout_s,
        provider=decl.provider,
    )


#: ``steps.<step>: {...}`` 的工程级覆盖键（R8「可手动管理」）。
#: ★ 只允许**参数级**覆盖：``cmd`` 是整条替换的逃生门，一旦使用就不再复用
#:   provider 模板；``args_append`` 则按参数类别决定能否留在增量命令上
#:   （见 ``_incremental_with_override``），不是一刀切全量。
_OVERRIDE_COMMON = {"args_append", "cmd", "cwd", "env", "timeout_s", "label"}
_OVERRIDE_BY_STEP: dict[str, set[str]] = {
    "build": {"jobs"},
    "flash": {"runner"},
}


def _arg_list(raw, where: str) -> list[str]:
    """覆盖参数必须是数组；空串/空元素一律拒绝（空参数在 argv 里是噪声）。"""
    if raw is None:
        return []
    if isinstance(raw, str) or not isinstance(raw, (list, tuple)):
        raise ProviderError(
            f"{where} 必须是数组（写在一行内，如 [\"-DCONFIG_ASSERT=y\"]）：{raw!r}")
    out: list[str] = []
    for a in raw:
        if isinstance(a, (dict, list, tuple)):
            raise ProviderError(f"{where} 的元素必须是标量：{a!r}")
        s = str(a)
        if not s.strip():
            raise ProviderError(f"{where} 含空参数；不需要就整项删掉")
        out.append(s)
    return out


def _rewrite_jobs(cmd: tuple[str, ...], jobs: int) -> tuple[str, ...]:
    """把 ``--build-opt=-jN`` 改成项目指定的并行度；没有就追加一条。"""
    hit = False
    out: list[str] = []
    for tok in cmd:
        if tok.startswith("--build-opt=-j"):
            out.append(f"--build-opt=-j{jobs}")
            hit = True
        else:
            out.append(tok)
    if not hit:
        out.append(f"--build-opt=-j{jobs}")
    return tuple(out)


def _step_override(step: str, base: StepDecl, spec: dict,
                   project: str, proj: dict, clean: bool = False) -> StepDecl:
    """把项目 ``steps.<step>`` 映射合并到 provider 解析出的 ``StepDecl``。

    优先级：``cmd``（整条替换）> ``args_append``/``jobs``/``cwd``/``env`` 合并。
    失败一律 ``ProviderError``（spawn 之前、预览阶段就暴露）。
    """
    where = f"项目 {project} 的 steps.{step}"
    allowed = _OVERRIDE_COMMON | _OVERRIDE_BY_STEP.get(step, set())
    unknown = set(spec) - allowed
    if unknown:
        hint = "、".join(sorted(allowed))
        raise ProviderError(
            f"{where} 含未知键 {', '.join(sorted(unknown))}；可用：{hint}")
    if step == "monitor":
        raise ProviderError(f"{where} 不允许覆盖：串口三态与 serial/* 事件必须走内核")
    if base.kind == "unavailable":
        raise ProviderError(f"{where} 无法覆盖：{base.reason}")

    if base.kind == "native":
        # flash 是内核原生步，但它的 runner/args_append 由 flash.py 从**同一份
        # proj** 读取（不做第二套命令构造），这里只校验形状。
        if step != "flash":
            raise ProviderError(
                f"{where} 是内核原生步骤，不接受命令覆盖；"
                f"只有 flash 可设 runner / args_append")
        extra = set(spec) - {"runner", "args_append", "label"}
        if extra:
            raise ProviderError(
                f"{where}（原生烧录）只接受 runner / args_append / label，"
                f"收到 {', '.join(sorted(extra))}")
        runner = spec.get("runner")
        if runner is not None and not str(runner).strip():
            raise ProviderError(f"{where}.runner 不能为空")
        _arg_list(spec.get("args_append"), f"{where}.args_append")
        label = str(spec.get("label") or base.label or step)
        return replace(base, label=label)

    if base.kind != "external":
        raise ProviderError(f"{where} 无法覆盖（kind={base.kind}）")

    if "runner" in spec:
        raise ProviderError(
            f"{where}.runner 只对内核原生 flash 生效；当前 flash 由 provider "
            f"命令执行，请改用 args_append（如 [\"--runner\", \"jlink\"]）")

    def _env_merge(raw) -> dict[str, str]:
        if raw is None:
            return dict(base.env)
        if not isinstance(raw, dict):
            raise ProviderError(f"{where}.env 必须是映射")
        out = dict(base.env)
        out.update({str(k): str(v) for k, v in raw.items()})
        return out

    if spec.get("cmd") is not None:
        if spec.get("args_append") is not None:
            raise ProviderError(f"{where} 的 cmd 与 args_append 互斥（整条替换 or 追加参数）")
        cmd = _arg_list(spec["cmd"], f"{where}.cmd")
        if not cmd:
            raise ProviderError(f"{where}.cmd 不能为空")
        return StepDecl(
            step=step, kind="external", tool_name=step,
            label=str(spec.get("label") or f"{base.label or step} · 工程覆盖"),
            cmd=tuple(cmd),
            cwd=str(spec.get("cwd") or base.cwd or ""),
            env=_env_merge(spec.get("env")),
            env_prepend_path=base.env_prepend_path,
            timeout_s=int(spec.get("timeout_s") or base.timeout_s or 0),
            provider=base.provider,
        )

    cmd = tuple(base.cmd)
    args = _arg_list(spec.get("args_append"), f"{where}.args_append")
    jobs = spec.get("jobs")
    note = "工程覆盖"
    if step == "build" and (args or jobs is not None):
        # ★ 不是“有覆盖就全量” —— 让参数类别说了算：
        #   jobs / --build-opt / 缓存里已同值的 -D 都能留在增量命令上；
        #   只有真正改变 configure 语义的参数才走全量 reconfigure。
        inc = (_incremental_with_override(proj, base, args, where, clean=clean)
               if args else _incremental(proj, base, clean=clean))
        if inc is not None:
            cmd = inc.cmd
            note = "增量 + 工程覆盖"
        else:
            cmd = cmd + tuple(args)
    elif args:
        cmd = cmd + tuple(args)
    if jobs is not None:
        try:
            n = int(jobs)
        except (TypeError, ValueError):
            raise ProviderError(f"{where}.jobs 必须是正整数：{jobs!r}") from None
        if n <= 0 or n > 128:
            raise ProviderError(f"{where}.jobs 超出范围 1..128：{n}")
        cmd = _rewrite_jobs(cmd, n)
    cwd = str(spec.get("cwd") or base.cwd or "")
    timeout = int(spec.get("timeout_s") or base.timeout_s or 0)
    changed = bool(args) or jobs is not None or spec.get("cwd") or spec.get("env") \
        or spec.get("timeout_s")
    label = str(spec.get("label") or
                (f"{base.label or step} · {note}" if changed else (base.label or step)))
    return replace(
        base, cmd=cmd, cwd=cwd, env=_env_merge(spec.get("env")),
        timeout_s=timeout, label=label,
    )


def _cmake_cache_value(work_dir: str, var: str) -> str | None:
    """读 CMakeCache 里的 ``VAR:TYPE=VALUE``；读不到返回 None。"""
    if not work_dir or not var:
        return None
    p = Path(work_dir) / "CMakeCache.txt"
    if not p.is_file():
        return None
    prefix = f"{var}:"
    try:
        for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith(prefix):
                _, _, value = line.partition("=")
                return value.strip().strip('"')
    except OSError:
        return None
    return None


def _cache_eq(a: str, b: str) -> bool:
    """CMake 布尔/字符串的等价判定（ON/on、TRUE/1 视为同一个值）。"""
    left = str(a).strip().strip('"').casefold()
    right = str(b).strip().strip('"').casefold()
    if left == right:
        return True
    truthy = {"1", "on", "true", "yes", "y"}
    falsy = {"0", "off", "false", "no", "n", ""}
    if left in truthy and right in truthy:
        return True
    if left in falsy and right in falsy:
        return True
    return False


def _incremental(proj: dict, decl: StepDecl,
                 clean: bool = False) -> StepDecl | None:
    """缓存已存在时改用 provider 声明的**增量命令模板**。

    核心不解析 argv 语法（"哪个参数是 configure 期、哪个是构建期"是生态知识），
    只执行 provider 在 ``steps.<step>.incremental`` 里声明的规则：

    ``cache_file``
        缓存文件名（相对 ``proj.build.work_dir``）；存在才走增量。
    ``cmd``
        缓存存在时的完整命令模板（与 ``cmd`` 走同一套 ``${...}`` 插值）。
    ``carry_prefixes`` / ``check_prefixes``
        工程级 ``args_append`` 的参数分类前缀，见 :func:`_incremental_with_override`。

    ``clean=True``（``--clean``）时缓存马上会被删掉，必须保持全量 configure
    命令；否则会生成一条"缓存已不存在"的残命令。规则为空同样返回 None
    （该步不支持增量，保持全量）。
    """
    rule = dict(decl.incremental or {})
    if clean or not rule or not rule.get("cmd"):
        return None
    work_dir = str((proj.get("build") or {}).get("work_dir") or "")
    cache_file = str(rule.get("cache_file") or "CMakeCache.txt")
    if not work_dir or not (Path(work_dir) / cache_file).is_file():
        return None
    return replace(decl, cmd=tuple(str(a) for a in rule["cmd"]),
                   label=f"{decl.label or decl.step} · 增量")


def _incremental_with_override(proj: dict, base: StepDecl,
                              args: list[str], where: str,
                              clean: bool = False) -> StepDecl | None:
    """覆盖参数能否留在**增量**命令上；不能则返回 None（走全量 configure）。

    分类依据是 provider 声明的两个前缀表（数据），不是内核里的语法猜测：
      - ``carry_prefixes``（如 ``--build-opt=``）→ 建筑期参数，缓存存在时合法；
      - ``check_prefixes``（如 ``-D``）→ configure 期参数：缓存里已是同值就
        等价于没改，可以丢掉继续增量；不同/不存在则必须重新 configure；
      - 其余参数一律视为 configure 期语义，必须走全量。
    """
    inc = _incremental(proj, base, clean=clean)
    if inc is None:
        return None
    rule = dict(base.incremental or {})
    carry = tuple(str(p) for p in (rule.get("carry_prefixes") or []))
    check = tuple(str(p) for p in (rule.get("check_prefixes") or []))
    work_dir = str((proj.get("build") or {}).get("work_dir") or "")
    extra: list[str] = []
    for a in args:
        if any(a.startswith(p) for p in carry):
            extra.append(a)
            continue
        prefix = next((p for p in check if a.startswith(p)), "")
        if prefix:
            var, sep, value = a[len(prefix):].partition("=")
            cached = _cmake_cache_value(work_dir, var) if var and sep else None
            if cached is None or not _cache_eq(cached, value):
                return None          # 需要重新 configure
            continue                  # 缓存里已是同值，丢掉这条 -D 仍等价
        return None                   # 其它参数都是 configure 期语义
    return replace(inc, cmd=inc.cmd + tuple(extra),
                   label=f"{base.label or 'build'} · 增量 + 工程覆盖")


def _reuse_incremental(proj: dict, decl: StepDecl,
                       clean: bool = False) -> StepDecl:
    """无覆盖时：有缓存就增量，没有就保持全量命令。"""
    return _incremental(proj, decl, clean=clean) or decl


class DataProvider:
    """外带链：``provider.yaml`` 声明式命令模板。"""
    def __init__(self, man: dict, path: str):
        self.man = man
        self.path = path
        self.ref = ProviderRef(name=str(man["name"]), version=str(man["version"]),
                               source="provider", path=path)

    def resolve(self, cfg: Config, proj: dict) -> ResolvedToolchain:
        from elab.workflow import run as run_mod
        defaults = self.man.get("defaults") or {}
        raw_steps = self.man.get("steps") or {}
        steps = {s: _merge_step(s, defaults, spec or {}, self.ref.name)
                 for s, spec in raw_steps.items()}
        # ★ 降级链（三形态计划 §3.4 / D2）：无 west 工作区但有 ZEPHYR_BASE 时，
        #   声明了 `when_no_workspace: native-cmake` 的步骤改走 cmake 直编。
        #   不这么做的话，"独立应用 + 只有 ZEPHYR_BASE" 会被 requires 提前判死。
        facts = None
        for step in list(steps):
            spec = raw_steps.get(step) or {}
            if str(spec.get("when_no_workspace") or "") != "native-cmake":
                continue
            if facts is None:
                from elab.platform import wszephyr
                facts = wszephyr.discover(cfg, str(proj.get("root") or ""))
            if facts.west_usable:
                continue
            steps[step] = _cmake_fallback(cfg, proj, step, steps[step], facts)

        artifacts = dict(self.man.get("artifacts") or {})
        if artifacts:
            build = proj.get("build") or {}
            subs = {
                "root": to_fwd(proj.get("root", "")),
                "work_dir": to_fwd(build.get("work_dir", "")),
                "name": proj.get("name", ""),
                "runs_dir": str(run_mod.runs_dir_for(cfg)),
                "serial_port": "",
            }
            artifacts = {
                k: run_mod._sub_text(str(v), subs, {}, self.ref.name, cfg)
                for k, v in artifacts.items()
            }
        steps = dict(steps)
        # ★ 增量复用（_reuse_incremental）移到**工程覆盖之后**执行：
        #   项目自定义了 args_append 时不能再剥 -D / -b，否则用户参数会被
        #   增量逻辑静默吞掉（见全局 resolve() 的 overridden 判定）。
        return ResolvedToolchain(provider=self.ref, steps=steps,
                                 artifacts=artifacts,
                                 debug=dict(self.man.get("debug") or {}))


# ── 注册表 ──────────────────────────────────────────────────────
class ProviderRegistry:
    """扫描 provider roots，按名字/版本解析引用。"""

    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.providers: dict[str, DataProvider] = {}
        for root in provider_roots(cfg):
            if not root.is_dir():
                continue
            for path in sorted(root.rglob(PROVIDER_FILE),
                               key=lambda p: p.as_posix()):
                man = read_manifest(path)
                problems = validate_manifest(man)
                if problems:
                    raise ProviderError(
                        f"provider 校验失败：{path}\n  - " + "\n  - ".join(problems))
                name = str(man["name"])
                prev = self.providers.get(name)
                if prev is not None and prev.path != to_fwd(path):
                    raise ProviderError(
                        f"provider 重名：{name}（{prev.path} 与 {to_fwd(path)}）")
                self.providers[name] = DataProvider(man, to_fwd(path))

    def installed_names(self) -> list[str]:
        return sorted(self.providers)

    def get(self, name: str) -> DataProvider | None:
        return self.providers.get(name)

    def resolve_ref(self, ref: str) -> DataProvider | NativeProvider:
        name, spec = split_ref(ref)
        if name in ("elab/native", "native"):
            return NativeProvider()
        prov = self.providers.get(name)
        if prov is None:
            hints = ", ".join(self.installed_names()) or "(无)"
            raise ProviderError(
                f"未安装 provider：{name}（已安装：{hints}）\n"
                f"  修复：elab provider install {name}")
        if spec and not satisfies_version(prov.ref.version, spec):
            raise ProviderError(
                f"provider {name} 版本不满足 {spec}：已安装 {prov.ref.version}"
                f"（可用：{', '.join(sorted(self.installed_versions(name)))}）")
        return prov

    def installed_versions(self, name: str) -> list[str]:
        p = self.providers.get(name)
        return [p.ref.version] if p else []


# ── 解析：项目绑定 → 不可变 ResolvedToolchain ────────────────────
def inline_decl(cfg: Config, project: str, proj: dict, step: str,
                spec: str) -> StepDecl:
    """项目内联 ``steps.<step>: tool:<name>`` → ``StepDecl``（与 provider 同构）。"""
    from elab.workflow import run as run_mod
    name = spec[len(run_mod.TOOL_PREFIX):].strip()
    tools = proj.get("tools") or {}
    t = tools.get(name)
    if not isinstance(t, dict):
        raise ProviderError(
            f"项目 {project} 的 steps.{step} 委托给未声明的 tools.{name}")
    return StepDecl(
        step=step, kind="external", tool_name=name,
        label=str(t.get("label") or name),
        cmd=tuple(str(a) for a in (t.get("cmd") or [])),
        cwd=str(t.get("cwd") or ""),
        env={str(k): str(v) for k, v in (t.get("env") or {}).items()},
        env_from_cmd=dict(t.get("env_from_cmd") or {}),
        env_prepend_path=tuple(str(d) for d in (t.get("env_prepend_path") or [])),
        timeout_s=int(t.get("timeout_s") or 0),
        result=dict(t.get("result") or {}),
        provider="project",
    )


def resolve(cfg: Config, project: str,
            registry: ProviderRegistry | None = None,
            clean: bool = False) -> ResolvedToolchain:
    """项目绑定 + provider 步骤 + 内联覆盖 → 不可变工具链视图。

    优先级（高 → 低）：项目 ``steps.<step>`` 覆盖 → 项目 ``steps: tool:<name>``
    → provider ``steps`` → 无 provider 时原生链。

    ``steps.<step>`` 支持两种写法：
      - ``tool:<name>``：整步委托给 ``tools.<name>``（历史行为）；
      - 映射：``{args_append, cmd, jobs, cwd, env, timeout_s, label}``（参数级
        覆盖，只有 ``build`` 可用 ``jobs``；``flash`` 只允许 ``runner/args_append``，
        由 ``flash.py`` 从同一份 proj 消费）。
    """
    from elab.workflow import run as run_mod
    proj = cfg.resolved_project(project)
    ref = str(proj.get("provider") or "").strip()
    reg = registry or ProviderRegistry(cfg)
    if ref:
        provider = reg.resolve_ref(ref)
        base = provider.resolve(cfg, proj)
    else:
        base = NativeProvider().resolve(cfg, proj)

    declared = proj.get("steps") or {}
    steps: dict[str, StepDecl] = {}
    unavailable: list[dict] = []
    overridden: set[str] = set()
    for step in run_mod.ALL_STEPS:
        spec = declared.get(step)
        if isinstance(spec, str):
            if not spec.startswith(run_mod.TOOL_PREFIX):
                raise ProviderError(
                    f"项目 {project} 的 steps.{step} 只接受 tool:<name> 或覆盖映射：{spec!r}")
            steps[step] = inline_decl(cfg, project, proj, step, spec)
            continue
        if spec is not None and not isinstance(spec, dict):
            raise ProviderError(
                f"项目 {project} 的 steps.{step} 只接受 tool:<name> 或覆盖映射：{spec!r}")
        if step in CORE_ONLY_STEPS:
            # ★ 内核保留步骤（monitor / doctor_deep）**永远**走原生实现：
            #   provider 按定义不能提供它们（validate_manifest 直接拒），
            #   若不在这里放行，凡是有 provider 的工程都会把这两步标成
            #   "provider 未提供"—— 等于自己造了一个必然为假的不可用。
            steps[step] = _native_decl(step)
            if isinstance(spec, dict):
                steps[step] = _step_override(step, steps[step], spec,
                                             project, proj, clean)
                overridden.add(step)
            continue
        if step in base.steps:
            base_decl = base.steps[step]
        elif ref:
            reason = f"{ref} 未提供 steps.{step}"
            hint = (f"在 provider 的 provider.yaml 增加 steps.{step}，或"
                    f"用项目 steps.{step}: tool:<name> / 覆盖映射显式声明")
            base_decl = StepDecl(step=step, kind="unavailable", label=step,
                                 reason=reason, hint=hint)
            unavailable.append({"step": step, "code": "provider.step-missing",
                                "message": reason, "hint": hint})
        else:
            base_decl = _native_decl(step)
        if isinstance(spec, dict):
            steps[step] = _step_override(step, base_decl, spec,
                                         project, proj, clean)
            overridden.add(step)
        else:
            steps[step] = base_decl

    # ★ 增量复用必须在工程覆盖之后：用户显式写了 args_append/cmd 时，
    #   `_reuse_incremental` 会剥掉 -D / -b —— 那等于把用户参数静默吞掉。
    #   未覆盖时才做这条优化（首次全量、之后 5s 级增量）。
    if "build" in steps and "build" not in overridden:
        steps["build"] = _reuse_incremental(proj, steps["build"], clean=clean)

    artifacts = dict(base.artifacts or {})
    for k, v in (proj.get("artifacts") or {}).items():
        if str(v or "").strip():
            artifacts[str(k)] = str(v)
    return ResolvedToolchain(provider=base.provider, steps=steps,
                             artifacts=artifacts, debug=base.debug,
                             unavailable=tuple(unavailable))


# ── 可用性（host / probe / serial）───────────────────────────────
def _host_fact(cfg: Config, key: str) -> str:
    from elab.workflow import run as run_mod
    try:
        return str(run_mod._host_value(cfg, key))
    except ElabError:
        return ""


def _check_one(value: str, kind: str) -> bool:
    if kind == "nonempty":
        return bool(value.strip())
    p = Path(value)
    if kind == "file":
        return p.is_file()
    if kind == "dir":
        return p.is_dir()
    if kind == "exe":
        if not p.is_file():
            return False
        if os.name == "nt":
            return p.suffix.lower() in (".exe", ".cmd", ".bat", ".com")
        return os.access(p, os.X_OK)
    return False


def _check_host_item(cfg: Config, item: dict) -> list[dict]:
    """检查 ``requires.host`` 的**一项**（``any_of`` 组会展开成多条）。

    单个成员的口径与原实现逐字一致（``host.missing`` / ``host.invalid`` / ``host.ok``）。
    """
    members = item.get("any_of")
    if not isinstance(members, list):
        members = [item]
    out: list[dict] = []
    for sub in members:
        key = str((sub or {}).get("key") or "")
        kind = str((sub or {}).get("check") or "file")
        val = _host_fact(cfg, key)
        if not val:
            out.append({"key": key, "check": kind, "value": "", "ok": False,
                        "code": "host.missing",
                        "message": f"主机事实源未声明：${{host:{key}}}",
                        "hint": f"在 elab.host.yaml 声明 {key}"})
        elif not _check_one(val, kind):
            out.append({"key": key, "check": kind, "value": val, "ok": False,
                        "code": "host.invalid",
                        "message": f"{key}={val} 不是有效的 {kind}",
                        "hint": f"检查 elab.host.yaml: {key}（或环境变量覆盖）"})
        else:
            out.append({"key": key, "check": kind, "value": val, "ok": True,
                        "code": "host.ok", "message": val, "hint": ""})
    return out


def host_checks(cfg: Config, man: dict) -> list[dict]:
    """检查 provider ``requires.host``（不依赖项目，供 ``elab setup`` 使用）。

    返回每项 ``{key, check, value, ok, code, message, hint}``；``code`` 与
    :func:`evaluate` 的口径一致（``host.missing`` / ``host.invalid``）。
    ``any_of`` 组：组内任一成员通过即整组通过（整组失败才逐条列出）。
    """
    out: list[dict] = []
    for item in ((man.get("requires") or {}).get("host") or []):
        rows = _check_host_item(cfg, item)
        if "any_of" in (item or {}) and any(r["ok"] for r in rows):
            first = next(r for r in rows if r["ok"])
            out.append({**first, "any_of": True})
            continue
        out.extend({**r, "any_of": True} if "any_of" in (item or {}) else r
                   for r in rows)
    return out


def evaluate(cfg: Config, project: str,
             toolchain: ResolvedToolchain | None = None) -> dict:
    """求 provider ``requires``（host/probe/serial）→ ``{available, reasons}``。"""
    proj = cfg.resolved_project(project)
    tc = toolchain or resolve(cfg, project)
    reasons: list[dict] = []
    if tc.provider.source == "builtin":
        # 内置链：探针/串口归属由各步骤原生判定（保持既有行为）
        return {"available": True, "reasons": []}

    reg = ProviderRegistry(cfg)
    prov = reg.get(tc.provider.name)
    if prov is None:
        return {"available": False,
                "reasons": [{"code": "provider.missing", "key": tc.provider.name,
                             "message": f"未安装 provider：{tc.provider.name}",
                             "hint": f"elab provider install {tc.provider.name}"}]}
    req = prov.man.get("requires") or {}
    for item in req.get("host") or []:
        rows = _check_host_item(cfg, item)
        if "any_of" in (item or {}):
            # ★ 「或」组：任一成员通过即整组通过；全失败才报，且**一次报全**，
            #   否则用户会拿"缺 workspace"的提示去补 workspace，而真正缺的是 base。
            if any(r["ok"] for r in rows):
                continue
            keys = " / ".join(r["key"] for r in rows)
            reasons.append({
                "code": "host.missing", "key": keys,
                "message": f"以下至少要有一样可用：{keys}",
                "hint": "kharon bootstrap 建工作区，或在 host.yaml 声明其中一项",
            })
            continue
        for r in rows:
            if not r["ok"]:
                reasons.append({"code": r["code"], "key": r["key"],
                                "message": r["message"], "hint": r["hint"]})
    if req.get("probe"):
        probe = str((proj.get("debug") or {}).get("probe") or "")
        probes = ((cfg.host or {}).get("probes") or {}).get("list") or {}
        if not probe or probe not in probes:
            reasons.append({"code": "probe.missing", "key": probe,
                            "message": f"该项目要求探针，但 debug.probe={probe or '空'}",
                            "hint": "在项目 YAML 声明 debug.probe，并确认它在 elab.host.yaml: probes.list"})
    if req.get("serial"):
        from elab.serial import serialport as serialport_mod
        spec = ((proj.get("serial") or {}).get("port")) or "auto"
        ports, _layer = serialport_mod.list_ports()
        port, why, _cands = serialport_mod.select_port(spec, ports)
        if not port:
            reasons.append({"code": "serial.unavailable", "key": spec,
                            "message": f"串口不可用（{spec}）：{why}",
                            "hint": "插上串口 / 关闭占用它的程序"})
    return {"available": not reasons, "reasons": reasons}


# ── 安装 / 卸载（P2）─────────────────────────────────────────────
def _find_provider_root(path: Path) -> Path:
    path = Path(path).resolve()
    if (path / PROVIDER_FILE).exists():
        return path
    found = sorted(path.rglob(PROVIDER_FILE))
    if len(found) == 1:
        return found[0].parent
    if not found:
        raise ProviderError(f"目录中没有 {PROVIDER_FILE}：{path}")
    raise ProviderError(f"目录包含 {len(found)} 个 provider，请指定具体目录：{path}")


def _materialize_provider(*, local=None, git=None, ref=None):
    if local:
        p = Path(local).expanduser()
        if not p.exists():
            raise ProviderError(f"本地路径不存在：{p}")
        return _find_provider_root(p), {"type": "local", "path": to_fwd(p)}
    if git:
        url = str(git).replace("git+", "", 1)
        td = tempfile.mkdtemp(prefix="elab-provider-")
        cmd = ["clone", "--depth", "1"]
        if ref:
            cmd += ["--branch", str(ref)]
        cmd += [url, td]
        try:
            pkg._git(cmd)
        except Exception:
            shutil.rmtree(td, ignore_errors=True)
            raise
        return _find_provider_root(Path(td)), {"type": "git", "url": url,
                                               "ref": str(ref or ""), "_temp": td}
    raise ProviderError("缺少 provider 来源（--from 或市场索引）")


def install(cfg: Config, name: str = "", *, local=None, git=None, ref=None,
            sha256: str | None = None, force: bool = False, log=print) -> dict:
    src, origin = _materialize_provider(local=local, git=git, ref=ref)
    try:
        man = read_manifest(src)
        problems = validate_manifest(man)
        if problems:
            raise ProviderError("provider 校验失败：\n  - " + "\n  - ".join(problems))
        real = str(man["name"])
        if name and split_ref(name)[0] != real:
            raise ProviderError(f"安装目标 {name} 与清单 name={real} 不一致")
        h = pkg.tree_hash(src)
        if sha256 and h != sha256:
            raise ProviderError(f"内容 sha256 不匹配：期望 {sha256}，实际 {h}")
        dest = install_root(cfg) / real
        if dest.resolve() == Path(src).resolve():
            raise ProviderError(f"provider 已在安装目录：{dest}（无需重复安装）")
        if dest.exists() and not force:
            raise ProviderError(f"已安装 {real}（{dest}）。升级加 --force，或先 elab provider remove {real}")
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(src, dest, ignore=shutil.ignore_patterns(
            ".git", INSTALL_META, "__pycache__"))
        got = pkg.tree_hash(dest)
        if got != h:
            shutil.rmtree(dest, ignore_errors=True)
            raise ProviderError("安装后内容哈希不一致，已回滚")
        meta = {"name": real, "version": str(man["version"]),
                "license": str(man["license"]), "sha256": got,
                "source": {k: v for k, v in origin.items() if not k.startswith("_")}}
        (dest / INSTALL_META).write_text(
            json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        log(f"[kharon] ✓ 已安装 provider {real}@{meta['version']} → {to_fwd(dest)}")
        return {**meta, "dir": to_fwd(dest)}
    finally:
        td = origin.get("_temp")
        if td:
            shutil.rmtree(td, ignore_errors=True)


def remove(cfg: Config, name: str, *, force: bool = False, log=print) -> dict:
    name = split_ref(name)[0]
    dest = install_root(cfg) / name
    if not (dest / PROVIDER_FILE).exists():
        raise ProviderError(f"未安装 provider：{name}（{to_fwd(dest)}）")
    root = install_root(cfg)
    if not force and root.resolve() not in dest.resolve().parents:
        raise ProviderError(f"拒绝删除非安装目录：{dest}")
    shutil.rmtree(dest)
    log(f"[kharon] ✓ 已卸载 provider {name}（{to_fwd(dest)}）")
    return {"name": name, "dir": to_fwd(dest)}


# ── 状态 / 市场 ──────────────────────────────────────────────────
def status(cfg: Config, *, include_market: bool = True, query: str = "") -> dict:
    installed: list[dict] = []
    reg = ProviderRegistry(cfg)
    for name, prov in sorted(reg.providers.items()):
        meta = {}
        meta_path = Path(prov.path).parent / INSTALL_META
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
        installed.append({
            "name": name, "version": prov.ref.version,
            "license": str(prov.man.get("license") or ""),
            "description": str(prov.man.get("description") or ""),
            "dir": to_fwd(Path(prov.path).parent),
            "installed": bool(meta),
            "sha256": meta.get("sha256") or "",
            "steps": sorted((prov.man.get("steps") or {})),
            "requires": prov.man.get("requires") or {},
        })
    out = {"roots": [to_fwd(p) for p in provider_roots(cfg)],
           "install_root": to_fwd(install_root(cfg)),
           "installed": installed, "provider_api": PROVIDER_API_VERSION}
    if include_market:
        out["market"] = _market_entries(cfg, query)
    return out


def _market_entries(cfg: Config, query: str = "") -> list[dict]:
    data = pkg.load_market(cfg)
    base = data.get("_base", "")
    entries = list(data.get("providers") or [])
    # 本仓 market/index.json 的 provider 条目也参与展示/安装：
    # 远端包市场可能尚未收录 provider；本地索引是官方源的确定入口。
    local_path = Path(cfg.root) / "market" / "index.json"
    if local_path.exists():
        try:
            local = json.loads(local_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            local = {}
        known = {str(e.get("name")) for e in entries}
        for e in local.get("providers") or []:
            if str(e.get("name")) not in known:
                entries.append({**e, "_base": to_fwd(Path(cfg.root))})
    installed = {p["name"] for p in status(cfg, include_market=False)["installed"]
                 if p["installed"]}
    out: list[dict] = []
    for entry in entries:
        if str(entry.get("kind") or "provider") != "provider":
            continue
        blob = " ".join(str(entry.get(k) or "") for k in
                        ("name", "description", "license"))
        if query and query.lower() not in blob.lower():
            continue
        out.append({**entry,
                    "_base": entry.get("_base") or base,
                    "installed": entry.get("name") in installed})
    return out


def market_entry(cfg: Config, name: str) -> dict | None:
    name = split_ref(name)[0]
    for entry in _market_entries(cfg):
        if entry.get("name") == name:
            return entry
    return None


def entry_source(entry: dict, base: str) -> dict:
    src = entry.get("source") or {}
    typ = str(src.get("type") or "local")
    if typ == "local":
        return {"local": str((Path(base) / str(src.get("path") or "")).resolve())}
    if typ == "git":
        return {"git": str(src.get("url") or ""), "ref": src.get("ref") or ""}
    raise ProviderError(f"未知 provider source.type：{typ!r}")


def index_entries(cfg: Config) -> list[dict]:
    """由 ``providers/official/**`` 生成市场 provider 条目（确定性）。"""
    out: list[dict] = []
    base = Path(cfg.root)
    for path in sorted(official_root(cfg).rglob(PROVIDER_FILE),
                       key=lambda p: p.as_posix()):
        man = read_manifest(path)
        problems = validate_manifest(man)
        if problems:
            raise ProviderError(f"生成索引时 provider 校验失败：{path}\n  - "
                                + "\n  - ".join(problems))
        pdir = path.parent
        try:
            rel = pdir.resolve().relative_to(base.resolve()).as_posix()
        except ValueError:
            rel = to_fwd(pdir)
        out.append({
            "name": str(man["name"]),
            "kind": "provider",
            "version": str(man["version"]),
            "license": str(man["license"]),
            "description": str(man.get("description") or ""),
            "provider_api": int(man.get("provider_api") or 0),
            "requires": man.get("requires") or {},
            "steps": sorted((man.get("steps") or {})),
            "source": {"type": "local", "path": rel},
            "sha256": pkg.tree_hash(pdir),
        })
    return sorted(out, key=lambda e: str(e.get("name")))


def index_problems(cfg: Config, index_path: Path) -> list[str]:
    """``elab pkg index --check`` 的 provider 部分。"""
    try:
        actual = json.loads(Path(index_path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"索引不可读：{exc}"]
    expected = index_entries(cfg)
    by = {e.get("name"): e for e in actual.get("providers") or []}
    problems: list[str] = []
    for e in expected:
        cur = by.get(e["name"])
        if not cur:
            problems.append(f"索引缺少 provider：{e['name']}")
            continue
        if str(cur.get("kind") or "") != "provider":
            problems.append(f"{e['name']} 的 kind 必须为 provider：{cur.get('kind')!r}")
        for key in ("version", "sha256", "license", "requires", "provider_api", "steps", "source"):
            if cur.get(key) != e.get(key):
                problems.append(f"{e['name']} 的 {key} 漂移：索引={cur.get(key)!r}，"
                                f"实际={e.get(key)!r}")
    names = {e["name"] for e in expected}
    for name, cur in by.items():
        src = (cur.get("source") or {}).get("type") or "local"
        if src == "local" and name not in names:
            problems.append(f"索引含已删除的内置 provider：{name}")
        if str(cur.get("kind") or "") != "provider":
            problems.append(f"provider 条目 {name} 缺少 kind: provider")
        if str(cur.get("provider_api") or "") != str(PROVIDER_API_VERSION):
            problems.append(f"provider 条目 {name} 的 provider_api 必须为 {PROVIDER_API_VERSION}")
        sha = str(cur.get("sha256") or "")
        if not re.fullmatch(r"[0-9a-f]{64}", sha):
            problems.append(f"provider 条目 {name} 的 sha256 格式非法：{sha!r}")
    return problems


__all__ = [
    "CORE_ONLY_STEPS", "DataProvider", "DEFAULT_TIMEOUTS", "NativeProvider",
    "PROVIDER_API_VERSION", "PROVIDER_FILE", "ProviderError", "ProviderRef",
    "ProviderRegistry", "ResolvedToolchain", "StepDecl", "ToolchainProvider",
    "entry_source", "evaluate", "host_checks", "index_entries", "index_problems", "inline_decl",
    "install", "install_root", "market_entry", "native_decl", "official_root",
    "provider_roots", "read_manifest", "remove", "resolve", "satisfies_version",
    "split_ref", "status", "validate_manifest",
]
