"""workspace provider 的 stdio JSON-RPC —— 协议的两半都在这里（零第三方依赖）。

为什么不引 JSON-RPC 库
----------------------
仓库的卖点是"clone 下来只装 Python 就能跑"（``cockpit/server.py`` §5.6 / N3）。
方法表只有 7 条、线格式就是"一行一个 JSON"，一个 reader 线程 + 一个队列就是
全部实现 —— 引依赖只会把"能不能跑"变成"pip 装没装"。

线格式（设计稿 §4.2）
--------------------
请求：``{"jsonrpc": "2.0", "id": 1, "method": "targets", "params": {...}}``
成功：``{"jsonrpc": "2.0", "id": 1, "result": {...}}``
失败：``{"jsonrpc": "2.0", "id": 1, "error": {"code": "...", "message": "...", "hint": "..."}}``

方法表：``initialize / discover / listWorkspaces / targets / views / view / shutdown``。
**host 事实只在 ``initialize`` 注入**（§4.4）：插件永远不自己读
``host.local.yaml`` / 注册表，于是它仍是"被喂事实的适配器"（ADR-001 D3）。

错误口径（§4.2）
----------------
``code`` 取 :data:`ERROR_CODES`。其中 ``path-escape`` / ``bad-request`` 是**插件缺陷**
（核心记进 ``registry.errors`` 后回落），其余是 4xx 业务错误（用户可修复）。
子进程崩溃 / 超时 / 非法 JSON 一律收敛成 :class:`ProviderUnavailable` ——
调用方永远不会看到裸 ``subprocess`` / ``OSError`` 异常。

两半的分工
----------
* :class:`RpcProvider` —— **客户端**：spawn（由 loader 注入）、请求 id、超时、
  读线程、返回体校验（模型重建 + 路径围栏）；
* :func:`serve` —— **服务端**：逐行分发到 provider 实例，任何异常转 ``{error}``，
  绝不让异常打穿协议。
"""

from __future__ import annotations

import itertools
import json
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable

from elab.contracts.workspace import (
    HEALTH_DEGRADED, HEALTH_OK, HEALTH_UNAVAILABLE, ProviderInfo, Target, ViewDecl,
    Workspace, WorkspaceError, contained,
)
from elab.core.config import to_fwd
from elab.platform._winproc import proc_kwargs

#: 协议版本（与 manifest 的 ``provider_api`` 同一套纪律）。
API = 1

CODE_PROVIDER_UNAVAILABLE = "provider-unavailable"
CODE_WORKSPACE_NOT_FOUND = "workspace-not-found"
CODE_VIEW_NOT_FOUND = "view-not-found"
CODE_TARGET_NOT_FOUND = "target-not-found"
CODE_PATH_ESCAPE = "path-escape"
CODE_BAD_REQUEST = "bad-request"
#: 动作失败（写闸没过 / 未知动作 / 命令返回非零）：**业务错误**，不是插件缺陷。
#: 单独一个 code 的理由：``bad-request`` 会触发"回落进程内重跑"，而动作（尤其
#: ``update``）没有幂等保证 —— 一次失败被当成插件缺陷就会执行两遍。
CODE_ACTION_FAILED = "action-failed"

ERROR_CODES: frozenset[str] = frozenset({
    CODE_PROVIDER_UNAVAILABLE, CODE_WORKSPACE_NOT_FOUND, CODE_VIEW_NOT_FOUND,
    CODE_TARGET_NOT_FOUND, CODE_PATH_ESCAPE, CODE_BAD_REQUEST,
    CODE_ACTION_FAILED,
})

#: 视为**插件缺陷**的 code：不是用户改配置能修的，核心记进 errors 后回落。
PLUGIN_DEFECT_CODES: frozenset[str] = frozenset({CODE_PATH_ESCAPE, CODE_BAD_REQUEST})

#: 普通请求的超时（秒）。协议转发应当是毫秒级，5s 只用来兜住"卡死"。
DEFAULT_TIMEOUT_S = 5.0
#: ``view`` / ``targets`` 会读盘甚至跑一次 ``west list``（实测 5s 量级），
#: 因此单独给预算 —— 否则契约上的 5s 会把"依赖视图"永远判成超时。
VIEW_TIMEOUT_S = 120.0
TARGETS_TIMEOUT_S = 60.0
#: 动作的预算：``update`` 会 clone 仓库（与 ``westexec`` 的上限同量级）。
ACTION_TIMEOUT_S = 600.0

#: 正常退出：先 ``shutdown`` 再等这么久；超时才杀树（§4.3）。
GRACEFUL_EXIT_S = 2.0
#: 失败后的冷却窗口：崩溃一次就每请求重拉一次，等于把崩溃变成风暴。
RETRY_BACKOFF_S = 30.0

#: 服务端在 provider 抛 ``WorkspaceError`` 时的缺省 code（按方法语义）。
_METHOD_ERROR_CODE = {
    "discover": CODE_PROVIDER_UNAVAILABLE,
    "listWorkspaces": CODE_PROVIDER_UNAVAILABLE,
    "targets": CODE_TARGET_NOT_FOUND,
    "views": CODE_VIEW_NOT_FOUND,
    "view": CODE_VIEW_NOT_FOUND,
    "action": CODE_ACTION_FAILED,
}


# ── 异常口径 ────────────────────────────────────────────────────
class ProviderUnavailable(WorkspaceError):
    """provider 进程不可用：启动失败 / 崩溃 / 超时 / 非法 JSON / 未应答。

    继承 ``WorkspaceError`` 的理由：上层（registry / HTTP）已经按它统一降级并
    记一条错误，不值得为"进程外"再开一套异常通道。调用方**永远**抓不到裸的
    ``subprocess`` / ``OSError`` —— 它们都在本模块里被收敛成这一类。
    """


class ProviderDefect(ProviderUnavailable):
    """插件缺陷：坏 schema / 越界路径 / 坏请求。

    与父类分开只为**归因**：这类错误不是用户改配置能修的，核心记进
    ``registry.errors`` 与回落进程内实现，而不是弹"请检查你的 host 配置"。
    """

    def __init__(self, message: str, *, code: str = CODE_BAD_REQUEST, hint: str = ""):
        super().__init__(message)
        self.code = code
        self.hint = hint


class ProviderNotStarted(ProviderUnavailable):
    """请求**根本没发出去**（懒拉起失败 / 冷却窗口内）。

    与父类的区别是"副作用发生了没有"：只有这一类允许**自动重试**（回落到
    进程内实现）。已经写进管道的动作（尤其 ``update``）不重试 —— 一次超时后
    再跑一遍等于让同一件事执行两次，那比报错严重得多。
    """


class _RpcFailure(Exception):
    """服务端内部用：带 code 的失败（不会逃出 :func:`serve`）。"""

    def __init__(self, code: str, message: str, hint: str = ""):
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint


# ── 返回体校验（客户端）：模型重建 + 路径围栏 ────────────────────
def _as_str(value, field: str, *, required: bool = False) -> str:
    if value is None:
        if required:
            raise ProviderDefect(f"{field} 缺失")
        return ""
    if not isinstance(value, str):
        raise ProviderDefect(f"{field} 必须是字符串（收到 {type(value).__name__}）")
    if required and not value.strip():
        raise ProviderDefect(f"{field} 不能为空")
    return value


def _as_str_list(value, field: str) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, (list, tuple)) or not all(isinstance(x, str) for x in value):
        raise ProviderDefect(f"{field} 必须是字符串数组")
    return [str(x) for x in value]


def info_from_dict(data, *, manifest: str = "") -> ProviderInfo:
    """``initialize`` 的 ``info`` → :class:`ProviderInfo`（插件自描述）。"""
    if not isinstance(data, dict):
        raise ProviderDefect("initialize.info 必须是 JSON 对象")
    pid = _as_str(data.get("id"), "info.id", required=True).strip()
    api = data.get("api", API)
    if isinstance(api, bool) or not isinstance(api, int):
        raise ProviderDefect("info.api 必须是整数")
    if api != API:
        raise ProviderDefect(
            f"provider_api 不匹配：插件声明 {api}，核心要求 {API}",
            hint="升级插件或核心；不做运行时降级（§8 版本矩阵）")
    caps = _as_str_list(data.get("capabilities"), "info.capabilities")
    version = _as_str(data.get("version"), "info.version")
    return ProviderInfo(id=pid, version=version, api=api,
                        capabilities=frozenset(caps), transport="rpc",
                        manifest=manifest)


def workspace_from_dict(data, provider_id: str) -> Workspace:
    """线格式的 workspace → :class:`Workspace`（``provider`` 由核心钉死）。

    为什么不信任插件自报的 ``provider``：路由按 ``provider id`` 找实现，
    让它自报等于允许插件改变路由 —— 这是核心唯一不能交出去的判断。
    """
    if not isinstance(data, dict):
        raise ProviderDefect("workspace 必须是 JSON 对象（或 null）")
    wid = _as_str(data.get("id"), "workspace.id", required=True).strip()
    root = _as_str(data.get("root"), "workspace.root", required=True)
    if not Path(to_fwd(root)).is_absolute():
        raise ProviderDefect(f"workspace.root 必须是绝对路径：{root!r}")
    caps = _as_str_list(data.get("capabilities"), "workspace.capabilities")
    health = data.get("health") or HEALTH_OK
    if health not in (HEALTH_OK, HEALTH_DEGRADED, HEALTH_UNAVAILABLE):
        raise ProviderDefect(f"workspace.health 取值非法：{health!r}")
    label = _as_str(data.get("label"), "workspace.label")
    hint = _as_str(data.get("hint"), "workspace.hint")
    return Workspace(
        id=wid, root=to_fwd(root), provider=provider_id,
        label=label or Path(to_fwd(root)).name, capabilities=frozenset(caps),
        health=str(health), hint=hint,
    )


def target_from_dict(data) -> Target:
    """线格式的 target → :class:`Target`（只做类型校验，围栏另走）。"""
    if not isinstance(data, dict):
        raise ProviderDefect("target 必须是 JSON 对象")
    tid = _as_str(data.get("id"), "target.id", required=True).strip()
    artifacts = data.get("artifacts") or {}
    if not isinstance(artifacts, dict):
        raise ProviderDefect("target.artifacts 必须是 JSON 对象")
    return Target(
        id=tid,
        label=_as_str(data.get("label"), "target.label"),
        board=_as_str(data.get("board"), "target.board"),
        root=to_fwd(_as_str(data.get("root"), "target.root")),
        build_dir=to_fwd(_as_str(data.get("build_dir"), "target.build_dir")),
        artifacts={str(k): to_fwd(str(v)) for k, v in artifacts.items()
                   if str(v or "").strip()},
    )


def view_from_dict(data) -> ViewDecl:
    """线格式的 view 声明 → :class:`ViewDecl`。"""
    if not isinstance(data, dict):
        raise ProviderDefect("view 必须是 JSON 对象")
    return ViewDecl(
        id=_as_str(data.get("id"), "view.id", required=True).strip(),
        label=_as_str(data.get("label"), "view.label"),
        scope=_as_str(data.get("scope"), "view.scope") or "target",
        kind=_as_str(data.get("kind"), "view.kind") or "json",
    )


def fence_target(root: str, target: Target) -> None:
    """target 的每个路径都必须落在 ``root`` 之内（越界 = 插件缺陷）。

    这是核心**必须**替 provider 做的安全检查：进程外化之后返回体就是外部输入，
    而路径一旦越界，下游（构建 / 视图）就会去读工作区之外的文件。
    """
    checks = [("root", target.root), ("build_dir", target.build_dir)]
    checks += [(f"artifacts.{k}", v) for k, v in target.artifacts.items()]
    for field, path in checks:
        if not str(path or "").strip():
            continue
        if not contained(root, path):
            raise ProviderDefect(
                f"target {target.id!r} 的 {field} 越出工作区：{path}",
                code=CODE_PATH_ESCAPE, hint=f"围栏根：{root}")


# ── 客户端 ──────────────────────────────────────────────────────
class RpcProvider:
    """把 stdio 服务当作 :class:`WorkspaceProvider` 用（核心侧唯一入口）。

    ``spawn`` 由 :mod:`elab.workspaces.loader` 注入（它才知道 argv / env / cwd）；
    本类只负责"懒拉起 + 请求 id + 超时 + 校验"，因此可以脱离进程单独测试。
    """

    def __init__(self, manifest: dict, host_facts: dict,
                 spawn: Callable[[], subprocess.Popen], *,
                 manifest_path: str = "",
                 timeout_s: float = DEFAULT_TIMEOUT_S,
                 idle_stop_s: float = 1800.0):
        self._manifest = dict(manifest or {})
        self._host_facts = dict(host_facts or {})
        self._spawn = spawn
        self._ids = itertools.count(1)
        self._proc: subprocess.Popen | None = None
        self._queue: queue.Queue | None = None
        self._reader: threading.Thread | None = None
        self._started = False
        self._started_at = 0.0
        self._last_used = 0.0
        self._failed = ""
        self._failed_at = 0.0
        self.timeout_s = float(timeout_s)
        self.idle_stop_s = float(idle_stop_s)
        transport = (self._manifest.get("transport") or {})
        self.argv: tuple[str, ...] = tuple(
            str(x) for x in (transport.get("command") or []))
        #: 静态自描述（manifest 的静态字段）：registry 在**不执行插件**的前提下
        #: 就要能渲染"有哪些 provider / 什么能力"，``initialize`` 之后会被覆盖。
        self.info = ProviderInfo(
            id=str(self._manifest.get("id") or "").strip(),
            version=str(self._manifest.get("version") or ""),
            api=int(self._manifest.get("provider_api") or API),
            capabilities=frozenset(
                _as_str_list(self._manifest.get("capabilities"), "capabilities")),
            transport="rpc", manifest=str(manifest_path or ""),
        )

    # ── WorkspaceProvider ───────────────────────────────────────
    def discover(self, start: str = "") -> Workspace | None:
        res = self._call("discover", {"start": str(start or "")})
        raw = res.get("workspace")
        if raw is None:
            return None
        return workspace_from_dict(raw, self.info.id)

    def list_workspaces(self) -> list[Workspace]:
        res = self._call("listWorkspaces", {})
        rows = res.get("workspaces")
        if not isinstance(rows, list):
            raise ProviderDefect("listWorkspaces 必须返回 workspaces 数组")
        return [workspace_from_dict(row, self.info.id) for row in rows]

    def targets(self, workspace: Workspace, *, refresh: bool = False) -> list[Target]:
        res = self._call("targets",
                         {"workspace_id": workspace.id, "refresh": bool(refresh)},
                         timeout=TARGETS_TIMEOUT_S)
        rows = res.get("targets")
        if not isinstance(rows, list):
            raise ProviderDefect("targets 必须返回 targets 数组")
        out = [target_from_dict(row) for row in rows]
        for target in out:
            fence_target(workspace.root, target)
        return out

    def views(self, workspace: Workspace) -> list[ViewDecl]:
        res = self._call("views", {"workspace_id": workspace.id})
        rows = res.get("views")
        if not isinstance(rows, list):
            raise ProviderDefect("views 必须返回 views 数组")
        return [view_from_dict(row) for row in rows]

    def view(self, workspace: Workspace, view_id: str, target: str = "",
             **options) -> dict:
        # 视图参数（如渲染深度）原样进 params：核心不解释，provider 自己认。
        params = {"workspace_id": workspace.id,
                  "view_id": str(view_id or ""),
                  "target": str(target or "")}
        params.update(options)
        res = self._call("view", params, timeout=VIEW_TIMEOUT_S)
        payload = res.get("payload")
        # payload 是 provider 自定义 JSON：核心只保证"是个对象"，不认识里面的
        # 键是不是路径（kconfig 的 SYMBOL、devicetree 的节点名都不是路径）。
        # 围栏落在**有声明语义**的模型字段上（Workspace.root / Target.*）。
        if not isinstance(payload, dict):
            raise ProviderDefect("view 必须返回 payload 对象")
        return payload

    def action(self, workspace: Workspace, action: str, **options) -> dict:
        params = {"workspace_id": workspace.id, "action": str(action or "")}
        params.update(options)
        # ★ 先把"请求发不出去"与"发出去后失败"分开：只有前者可以安全回落重试。
        try:
            self._guard_backoff()
        except ProviderUnavailable as exc:
            raise ProviderNotStarted(str(exc)) from exc
        if not self._started:
            try:
                self._start()
            except ProviderUnavailable as exc:
                raise ProviderNotStarted(str(exc)) from exc
        res = self._exchange("action", params, max(self.timeout_s, ACTION_TIMEOUT_S))
        payload = res.get("payload")
        if not isinstance(payload, dict):
            raise ProviderDefect("action 必须返回 payload 对象")
        return payload

    # ── 生命周期（loader 用）────────────────────────────────────
    @property
    def is_alive(self) -> bool:
        proc = self._proc
        return bool(proc is not None and proc.poll() is None)

    @property
    def last_used(self) -> float:
        return self._last_used

    @property
    def failure(self) -> str:
        """最近一次失败原因（渲染成 UI 的修复提示用）。"""
        return self._failed

    def stop_if_idle(self, now: float | None = None) -> bool:
        """空闲超过 ``idle_stop_s`` 就回收进程；回收了返回 True。"""
        if not self.is_alive or self.idle_stop_s <= 0:
            return False
        stamp = time.time() if now is None else float(now)
        if stamp - max(self._last_used, self._started_at) < self.idle_stop_s:
            return False
        self.shutdown()
        return True

    def shutdown(self) -> None:
        """正常收尾：先 ``shutdown`` 再等 2s，超时才杀树（§4.3）。"""
        proc = self._proc
        if proc is None:
            self._started = False
            return
        if self._started and proc.poll() is None:
            try:
                self._exchange("shutdown", {}, GRACEFUL_EXIT_S)
            except ProviderUnavailable:
                pass
            try:
                proc.wait(timeout=GRACEFUL_EXIT_S)
            except subprocess.TimeoutExpired:
                pass
        self._kill()

    # ── 内部：请求/应答 ────────────────────────────────────────
    def _timeout_for(self, method: str) -> float:
        if method in ("targets",):
            return max(self.timeout_s, TARGETS_TIMEOUT_S)
        if method in ("view",):
            return max(self.timeout_s, VIEW_TIMEOUT_S)
        return self.timeout_s

    def _call(self, method: str, params: dict, *, timeout: float | None = None) -> dict:
        self._guard_backoff()
        if not self._started:
            self._start()
        return self._exchange(method, params, timeout or self._timeout_for(method))

    def _guard_backoff(self) -> None:
        """失败冷却：崩溃一次就每请求重拉一次，等于把崩溃变成进程风暴。"""
        if not self._failed_at:
            return
        wait = RETRY_BACKOFF_S - (time.time() - self._failed_at)
        if wait > 0:
            raise ProviderUnavailable(
                f"{self._failed}；{int(wait) + 1}s 内不再重试")
        self._failed_at = 0.0
        self._failed = ""

    def _start(self) -> None:
        try:
            proc = self._spawn()
        except OSError as exc:
            raise self._record(
                f"provider 进程启动失败（{self._cmd_hint()}）：{exc}")
        self._proc = proc
        self._queue = queue.Queue()
        self._reader = threading.Thread(
            target=_pump, args=(proc.stdout, self._queue),
            name=f"workspace-rpc-{self.info.id or 'provider'}", daemon=True)
        self._reader.start()
        self._started = True
        self._started_at = time.time()
        # host 事实**只在这里**注入（§4.4）：之后插件不得再问核心要事实。
        res = self._exchange("initialize",
                             {"api": API, "host_facts": self._host_facts},
                             self.timeout_s)
        raw = res.get("info")
        if raw is None:
            raise self._record("initialize 必须返回 info")
        try:
            self.info = info_from_dict(raw, manifest=self.info.manifest)
        except ProviderDefect as exc:
            raise self._record(str(exc), exc)

    def _record(self, message: str, exc: Exception | None = None) -> ProviderUnavailable:
        """把失败钉住（冷却窗口）+ 收尸，然后返回可抛的异常。"""
        self._failed = message
        self._failed_at = time.time()
        self._kill()
        if exc is not None:
            return exc
        return ProviderUnavailable(message)

    def _exchange(self, method: str, params: dict, timeout: float) -> dict:
        proc = self._proc
        if proc is None or proc.stdin is None:
            raise ProviderUnavailable(f"provider 未启动（{method}）")
        req_id = next(self._ids)
        line = json.dumps({"jsonrpc": "2.0", "id": req_id, "method": method,
                           "params": params}, ensure_ascii=False)
        try:
            proc.stdin.write(line + "\n")
            proc.stdin.flush()
        except (OSError, ValueError) as exc:
            raise self._record(f"provider 管道已关闭（{method}）：{exc}")
        try:
            msg = self._read(req_id, method, timeout)
            self._last_used = time.time()
            if msg.get("error") is not None:
                raise error_from_payload(msg.get("error"), method)
            result = msg.get("result")
            if not isinstance(result, dict):
                raise ProviderDefect(f"{method} 的 result 必须是 JSON 对象")
            return result
        except ProviderUnavailable as exc:
            raise self._record(str(exc), exc)

    def _read(self, req_id: int, method: str, timeout: float) -> dict:
        queue_ = self._queue
        if queue_ is None:
            raise ProviderUnavailable(f"provider 读通道未就绪（{method}）")
        deadline = time.monotonic() + max(0.1, float(timeout))
        while True:
            remain = deadline - time.monotonic()
            if remain <= 0:
                raise ProviderUnavailable(
                    f"provider 应答超时（{timeout:g}s）：{method}")
            try:
                raw = queue_.get(timeout=remain)
            except queue.Empty:
                continue
            if raw is None:                    # reader 线程读到 EOF
                raise ProviderUnavailable(f"provider 进程已退出（{method}）")
            text = str(raw).strip()
            if not text:
                continue
            try:
                msg = json.loads(text)
            except json.JSONDecodeError:
                raise ProviderUnavailable(f"provider 返回非法 JSON：{text[:120]!r}")
            if not isinstance(msg, dict):
                raise ProviderUnavailable("provider 返回的不是 JSON 对象")
            if "id" not in msg:
                continue                       # 无名通知：协议里没有，忽略而不炸
            if msg.get("id") != req_id:
                raise ProviderUnavailable(
                    f"provider 应答 id 不匹配（期望 {req_id}，收到 {msg.get('id')!r}）")
            return msg

    def _cmd_hint(self) -> str:
        return " ".join(self.argv) or "manifest 未声明 transport.command"

    def _kill(self) -> None:
        proc, self._proc = self._proc, None
        self._started = False
        if proc is None:
            return
        try:
            if proc.poll() is None:
                _kill_tree(proc)
        except OSError:
            pass
        for stream in (proc.stdin, proc.stdout):
            try:
                if stream is not None:
                    stream.close()
            except (OSError, ValueError):
                pass


def error_from_payload(payload, method: str) -> WorkspaceError:
    """服务端的 ``{code, message, hint}`` → 客户端可抛的异常。"""
    if not isinstance(payload, dict):
        return ProviderUnavailable(f"{method} 返回了非对象 error")
    code = str(payload.get("code") or "")
    message = str(payload.get("message") or "")
    hint = str(payload.get("hint") or "")
    text = f"{code}: {message}" if code else (message or f"{method} 失败")
    if hint:
        text += f"（{hint}）"
    if code in PLUGIN_DEFECT_CODES:
        return ProviderDefect(text, code=code, hint=hint)
    if not code or code == CODE_PROVIDER_UNAVAILABLE:
        return ProviderUnavailable(text)
    exc = WorkspaceError(text)
    exc.code = code                          # 4xx 业务错误：用户可修复
    if hint:
        exc.hint = hint
    return exc


def _pump(stream, sink: queue.Queue) -> None:
    """读进程：把每一行塞进队列（``None`` = EOF）。"""
    try:
        for line in stream:
            sink.put(line)
    except (OSError, ValueError):
        pass
    finally:
        sink.put(None)


def _kill_tree(proc: subprocess.Popen) -> None:
    """杀整棵树：插件可能自己又拉起了 west / cmake / gcc。

    Windows 必须 ``taskkill /T /F``（§4.3）：``Popen.kill`` 只杀直接子进程，
    孙进程会变成孤儿继续握着串口 / 构建目录。
    """
    try:
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                           capture_output=True, timeout=10, **proc_kwargs())
        else:
            proc.terminate()
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        proc.wait(timeout=GRACEFUL_EXIT_S)
    except (subprocess.TimeoutExpired, OSError):
        try:
            proc.kill()
        except OSError:
            pass


# ── 服务端 ──────────────────────────────────────────────────────
def serve(factory: Callable[[dict], object], *, stdin=None, stdout=None) -> int:
    """stdio 服务端：逐行读请求 → 逐行写回复。

    ``factory(host_facts)`` 在收到 ``initialize`` 时被调用，返回一个带
    ``info / discover / list_workspaces / targets / views / view`` 的对象
    （即 :class:`~elab.contracts.workspace.WorkspaceProvider`）。

    ★ 任何异常都转成 ``{error}``：协议通道是外部契约，"抛出去"等于让核心
      只看到"子进程挂了"，丢掉可归因的 code。
    """
    inp = stdin if stdin is not None else sys.stdin
    out = stdout if stdout is not None else sys.stdout
    # ★ 插件里的一句 print 就能污染协议通道：把 stdout 改道到 stderr，
    #   只有本函数的 out 才是"线"。零成本的自保。
    saved = sys.stdout
    sys.stdout = sys.stderr
    provider = None
    known: dict[str, Workspace] = {}
    try:
        while True:
            try:
                line = inp.readline()
            except (OSError, ValueError):
                break
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            req_id = None
            method = ""
            try:
                req = json.loads(line)
                if not isinstance(req, dict):
                    raise _RpcFailure(CODE_BAD_REQUEST, "请求必须是 JSON 对象")
                req_id = req.get("id")
                method = str(req.get("method") or "")
                params = req.get("params") or {}
                if not isinstance(params, dict):
                    raise _RpcFailure(CODE_BAD_REQUEST, "params 必须是 JSON 对象")
                if method == "shutdown":
                    _emit(out, {"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
                    break
                if method == "initialize":
                    provider = factory(dict(params.get("host_facts") or {}))
                    if provider is None:
                        raise _RpcFailure(CODE_PROVIDER_UNAVAILABLE,
                                          "initialize 未能构造 provider")
                    known.clear()
                    _emit(out, {"jsonrpc": "2.0", "id": req_id,
                                "result": {"info": _model_dict(provider.info, "info")}})
                    continue
                if provider is None:
                    raise _RpcFailure(CODE_BAD_REQUEST, "必须先 initialize")
                result = _dispatch(provider, method, params, known)
                _emit(out, {"jsonrpc": "2.0", "id": req_id, "result": result})
            except Exception as exc:                   # noqa: BLE001
                _emit(out, {"jsonrpc": "2.0", "id": req_id,
                            "error": _failure_from(exc, method)})
    finally:
        sys.stdout = saved
    return 0


def _dispatch(provider, method: str, params: dict, known: dict) -> dict:
    if method == "discover":
        ws = provider.discover(str(params.get("start") or ""))
        if ws is None:
            return {"workspace": None}
        known[getattr(ws, "id", "")] = ws
        return {"workspace": _model_dict(ws, "workspace")}
    if method == "listWorkspaces":
        out = []
        for ws in provider.list_workspaces() or []:
            known[getattr(ws, "id", "")] = ws
            out.append(_model_dict(ws, "workspace"))
        return {"workspaces": out}
    if method == "targets":
        ws = _need_workspace(provider, known, params.get("workspace_id"))
        rows = provider.targets(ws, refresh=bool(params.get("refresh"))) or []
        return {"targets": [_model_dict(t, "target") for t in rows]}
    if method == "views":
        ws = _need_workspace(provider, known, params.get("workspace_id"))
        return {"views": [_model_dict(v, "view") for v in (provider.views(ws) or [])]}
    if method == "view":
        ws = _need_workspace(provider, known, params.get("workspace_id"))
        view_id = str(params.get("view_id") or "").strip()
        if not view_id:
            raise _RpcFailure(CODE_BAD_REQUEST, "view 缺 view_id")
        payload = provider.view(ws, view_id, str(params.get("target") or ""),
                                **_options(params, ("workspace_id", "view_id",
                                                    "target")))
        if not isinstance(payload, dict):
            raise _RpcFailure(CODE_BAD_REQUEST, "view 的返回值必须是 JSON 对象")
        return {"payload": payload}
    if method == "action":
        ws = _need_workspace(provider, known, params.get("workspace_id"))
        action = str(params.get("action") or "").strip()
        if not action:
            raise _RpcFailure(CODE_BAD_REQUEST, "action 缺动作名")
        payload = provider.action(ws, action,
                                  **_options(params, ("workspace_id", "action")))
        if not isinstance(payload, dict):
            raise _RpcFailure(CODE_BAD_REQUEST, "action 的返回值必须是 JSON 对象")
        return {"payload": payload}
    raise _RpcFailure(CODE_BAD_REQUEST, f"未知方法 {method!r}")


def _options(params: dict, reserved: tuple) -> dict:
    """把 params 里除协议字段之外的键当成**视图/动作自己的选项**。

    为什么不定义白名单：选项归 provider（例如 ``depth``），核心一旦列出
    "合法键"，新增一个参数就要同时改核心与 HTTP ICD —— 这正是本方案要砍掉
    的那条耦合。
    """
    return {str(k): v for k, v in params.items() if k not in reserved}


def _need_workspace(provider, known: dict, workspace_id) -> Workspace:
    """协议只传 ``workspace_id``：服务端负责把它还原成 Workspace。"""
    wid = str(workspace_id or "").strip()
    if not wid:
        raise _RpcFailure(CODE_BAD_REQUEST, "缺 workspace_id")
    ws = known.get(wid)
    if ws is not None:
        return ws
    for item in provider.list_workspaces() or []:
        known[getattr(item, "id", "")] = item
    ws = known.get(wid)
    if ws is None:
        raise _RpcFailure(CODE_WORKSPACE_NOT_FOUND, f"未知工作区 {wid!r}",
                          "先调用 discover / listWorkspaces")
    return ws


def _model_dict(obj, name: str) -> dict:
    """把契约模型转成线格式；不是模型就是插件缺陷。"""
    to_dict = getattr(obj, "to_dict", None)
    if not callable(to_dict):
        raise ProviderDefect(f"{name} 必须是带 to_dict() 的契约模型")
    data = to_dict()
    if not isinstance(data, dict):
        raise ProviderDefect(f"{name}.to_dict() 必须返回 JSON 对象")
    return data


def _failure_from(exc: Exception, method: str) -> dict:
    """异常 → ``{code, message, hint}``（服务端唯一出口）。"""
    if isinstance(exc, _RpcFailure):
        return {"code": exc.code, "message": exc.message, "hint": exc.hint}
    code = str(getattr(exc, "code", "") or "")
    if code in ERROR_CODES:
        return {"code": code, "message": str(exc),
                "hint": str(getattr(exc, "hint", "") or "")}
    if isinstance(exc, WorkspaceError):
        return {"code": _METHOD_ERROR_CODE.get(method, CODE_PROVIDER_UNAVAILABLE),
                "message": str(exc), "hint": ""}
    return {"code": CODE_PROVIDER_UNAVAILABLE,
            "message": f"{type(exc).__name__}: {exc}",
            "hint": "provider 内部异常；请查看插件自己的日志"}


def _emit(out, message: dict) -> None:
    out.write(json.dumps(message, ensure_ascii=False) + "\n")
    out.flush()


__all__ = [
    "ACTION_TIMEOUT_S", "API", "CODE_ACTION_FAILED", "CODE_BAD_REQUEST",
    "CODE_PATH_ESCAPE", "CODE_PROVIDER_UNAVAILABLE", "CODE_TARGET_NOT_FOUND",
    "CODE_VIEW_NOT_FOUND", "CODE_WORKSPACE_NOT_FOUND", "DEFAULT_TIMEOUT_S",
    "ERROR_CODES", "GRACEFUL_EXIT_S", "PLUGIN_DEFECT_CODES", "ProviderDefect",
    "ProviderNotStarted", "ProviderUnavailable", "RpcProvider",
    "TARGETS_TIMEOUT_S", "VIEW_TIMEOUT_S", "error_from_payload", "fence_target",
    "info_from_dict", "serve", "target_from_dict", "view_from_dict",
    "workspace_from_dict",
]
