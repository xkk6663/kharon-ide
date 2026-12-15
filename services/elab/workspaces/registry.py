"""工作区注册表 —— 核心侧的唯一门面。

**所有**消费方（CLI / HTTP / UI / MCP）都只跟这一个对象打交道，谁也不 import
某个具体 provider。它负责四件事：

1. **聚合**：把各 provider 认领的工作区合成一个列表（去重、稳定排序）；
2. **路由**：按 ``workspace_id`` 找到实现并转发 targets/views/view；
3. **缓存**：``targets`` / ``list`` 都带 TTL，避免首屏每次都扫盘；
4. **降级**：provider 抛异常时**不把异常抛给调用方**，而是记进 ``errors``
   并让该工作区诚实缺席 —— 面板宁可少一块，也不能整页 500。

★ 本模块唯一的"生态词汇"是 :func:`_builtin_providers` 里的一行登记；
**判断逻辑**一律不得出现（认领、翻译、视图全部在 provider 里）。这是全仓
两处例外之一，另一处是 ``providers/`` 目录本身。
"""

from __future__ import annotations

import time
from typing import Iterable

from elab.contracts.workspace import (
    HEALTH_UNAVAILABLE, ProviderInfo, Target, ViewDecl,
    Workspace, WorkspaceError, WorkspaceProvider,
)
from elab.workspaces.rpc import ProviderNotStarted, ProviderUnavailable

#: 缓存有效期（秒）。与 ``wszephyr`` 的 30s 同量级：首屏够快，切换工程够新。
CACHE_TTL_S = 30.0


class _RpcWithBuiltinFallback:
    """进程外 provider + **同 id** 的进程内兜底（P3 的降级点）。

    为什么判定放在这里而不是 ``loader.load()`` 里：loader 是**懒拉起**的
    （manifest 是静态数据、加载阶段不 spawn），所以"插件到底能不能用"只有
    第一次真正调用时才知道。把开关放在这一层，既保住懒拉起，又保住
    "RPC 不可用也不整页 500"（设计稿 §8：某个 provider 崩溃时驾驶舱仍能打开）。

    切换只发生在**传输/协议级**失败（``ProviderUnavailable`` 及其子类
    ``ProviderDefect``）：业务错误（``workspace-not-found`` 等）照旧上报，
    那本来就是用户视野里的信息。失败原因进 ``registry.errors``，不吞。
    """

    def __init__(self, primary: WorkspaceProvider, backup: WorkspaceProvider,
                 errors: list[dict]):
        self._primary = primary
        self._backup = backup
        self._errors = errors
        self._switched = False
        self.info = primary.info

    @property
    def transport(self) -> str:
        return self.info.transport

    def _switch(self, op: str, exc: Exception) -> None:
        self._switched = True
        self._errors.append({
            "provider": self.info.id, "op": op,
            "message": (f"RPC provider 不可用（{type(exc).__name__}: {exc}）；"
                        f"已回落进程内实现"),
        })
        self.info = self._backup.info          # transport 随之变 builtin

    def _run(self, op: str, via_rpc, via_builtin):
        if self._switched:
            return via_builtin()
        try:
            return via_rpc()
        except ProviderUnavailable as exc:
            self._switch(op, exc)
            return via_builtin()

    # ── WorkspaceProvider ───────────────────────────────────────
    def discover(self, start: str = "") -> Workspace | None:
        return self._run("discover", lambda: self._primary.discover(start),
                         lambda: self._backup.discover(start))

    def list_workspaces(self) -> list[Workspace]:
        return self._run("list", self._primary.list_workspaces,
                         self._backup.list_workspaces)

    def targets(self, workspace: Workspace, *, refresh: bool = False) -> list[Target]:
        return self._run(
            "targets",
            lambda: self._primary.targets(workspace, refresh=refresh),
            lambda: self._backup.targets(workspace, refresh=refresh))

    def views(self, workspace: Workspace) -> list[ViewDecl]:
        return self._run("views", lambda: self._primary.views(workspace),
                         lambda: self._backup.views(workspace))

    def view(self, workspace: Workspace, view_id: str, target: str = "",
             **options) -> dict:
        return self._run(
            "view",
            lambda: self._primary.view(workspace, view_id, target, **options),
            lambda: self._backup.view(workspace, view_id, target, **options))

    def action(self, workspace: Workspace, action: str, **options) -> dict:
        """动作**只在"请求没发出去"时回落**。

        为什么不能照抄 ``_run``：动作会改工作区（``update`` / ``init``），
        没有幂等保证。RPC 超时意味着插件可能已经把命令跑起来了，此时再回落
        到进程内"重跑一遍"就是让同一件事执行两次。``ProviderNotStarted``
        明确表示请求从未发出，那一次回落才是安全的。
        """
        if self._switched:
            return self._backup.action(workspace, action, **options)
        try:
            return self._primary.action(workspace, action, **options)
        except ProviderNotStarted as exc:
            self._switch("action", exc)
            return self._backup.action(workspace, action, **options)


def _builtin_providers(cfg, errors: list[dict]) -> list[WorkspaceProvider]:
    """内置 provider 清单：**优先 manifest 声明的进程外 provider**。

    新增 provider 唯一要改的一行就是这里 —— 它同时也是"核心知不知道某个生态"
    的唯一检查点：本文件里出现生态名字不算违约，出现**判断逻辑**才算。

    两条路都保留的理由（设计稿 §4.3 / §8）：

    * 有 manifest → 走 RPC（崩溃隔离、可独立发布）；RPC 失败就地回落；
    * 没有 manifest（全新 clone 只装了 Python）→ 直接进程内，
      保住"clone 下来就能跑"这个卖点，不因为缺一份 YAML 就少一块能力。

    失败原因一律进 ``errors``：回落是降级，不是假装无事发生。
    """
    from elab.workspaces.providers import zephyr

    found: list[WorkspaceProvider] = []
    if cfg is not None:      # 没有配置就没有发现根：只有内置实现（测试里常见）
        try:
            from elab.workspaces.loader import load

            found = list(load(cfg, errors))
        except Exception as exc:                        # noqa: BLE001
            errors.append({"provider": "loader", "op": "load",
                           "message": f"{type(exc).__name__}: {exc}"})
            found = []

    out: list[WorkspaceProvider] = []
    seen: set[str] = set()
    for prov in found:
        seen.add(prov.info.id)
        if prov.info.id == zephyr.PROVIDER_ID:
            out.append(_RpcWithBuiltinFallback(
                prov, zephyr.ZephyrWorkspaces(cfg), errors))
        else:
            out.append(prov)
    if zephyr.PROVIDER_ID not in seen:
        out.append(zephyr.ZephyrWorkspaces(cfg))
    return out


class WorkspaceRegistry:
    """provider 聚合 + 缓存 + 降级。"""

    def __init__(self, cfg=None, providers: Iterable[WorkspaceProvider] | None = None,
                 *, ttl: float = CACHE_TTL_S):
        self.cfg = cfg
        self.ttl = float(ttl)
        #: 最近一次调用的 provider 失败记录（``{provider, op, message}``）。
        #: 渲染方用它显示"某 provider 不可用"，而不是吞掉错误。
        #: ★ 必须在 provider 之前建好：``_builtin_providers`` 会把 manifest 错误
        #:   与"RPC 回落"的原因直接写进来（回落是一次可审计的降级）。
        self.errors: list[dict] = []
        if providers is not None:
            self._providers: list[WorkspaceProvider] = list(providers)
        else:
            self._providers = _builtin_providers(cfg, self.errors)
        self._by_id: dict[str, Workspace] = {}
        self._cache: dict[tuple, tuple[float, object]] = {}

    # ── 自描述（CLI / 测试用）──────────────────────────────────
    def providers(self) -> list[ProviderInfo]:
        return [p.info for p in self._providers]

    def describe(self) -> dict:
        """给 CLI / UI 的一句话清单：有哪些 provider、各有什么能力。"""
        return {
            "providers": [p.info.to_dict() for p in self._providers],
            "errors": list(self.errors),
        }

    # ── 内部：统一异常口径 ──────────────────────────────────────
    def _fail(self, provider: str, op: str, exc: Exception) -> None:
        self.errors.append({"provider": provider, "op": op,
                            "message": f"{type(exc).__name__}: {exc}"})

    def _get(self, key: tuple) -> object | None:
        hit = self._cache.get(key)
        if hit is None:
            return None
        stamp, value = hit
        if self.ttl >= 0 and time.time() - stamp > self.ttl:
            self._cache.pop(key, None)
            return None
        return value

    def _put(self, key: tuple, value: object) -> None:
        self._cache[key] = (time.time(), value)

    # ── Q1：发现 ────────────────────────────────────────────────
    def discover(self, start: str = "", *, refresh: bool = False) -> Workspace | None:
        """``start`` 落在哪个工作区；没有 provider 认领返回 None。"""
        for prov in self._providers:
            pid = prov.info.id
            try:
                ws = prov.discover(start)
            except Exception as exc:                        # noqa: BLE001
                self._fail(pid, "discover", exc)
                continue
            if ws is not None:
                self._by_id[ws.id] = ws
                return ws
        return None

    def list(self, *, refresh: bool = False) -> list[Workspace]:
        """全部已知工作区（按 provider 顺序，id 去重）。"""
        if not refresh:
            cached = self._get(("list",))
            if cached is not None:
                return list(cached)                         # type: ignore[arg-type]
        out: list[Workspace] = []
        seen: set[str] = set()
        for prov in self._providers:
            pid = prov.info.id
            try:
                found = prov.list_workspaces()
            except Exception as exc:                        # noqa: BLE001
                self._fail(pid, "list", exc)
                continue
            for ws in found or []:
                if ws.id in seen:
                    continue
                seen.add(ws.id)
                self._by_id[ws.id] = ws
                out.append(ws)
        self._put(("list",), tuple(out))
        return out

    def get(self, workspace_id: str) -> Workspace | None:
        """按 id 取工作区（命中缓存则不必再扫一遍）。"""
        ws = self._by_id.get(str(workspace_id or ""))
        if ws is not None:
            return ws
        return next((w for w in self.list() if w.id == workspace_id), None)

    # ── Q2：目标 ────────────────────────────────────────────────
    def targets(self, workspace_id: str, *, refresh: bool = False) -> list[Target]:
        ws = self.get(workspace_id)
        if ws is None:
            return []
        key = ("targets", ws.id)
        if not refresh:
            cached = self._get(key)
            if cached is not None:
                return list(cached)                         # type: ignore[arg-type]
        prov = self._provider_of(ws)
        if prov is None:
            return []
        try:
            rows = prov.targets(ws, refresh=refresh) or []
        except Exception as exc:                            # noqa: BLE001
            self._fail(ws.provider, "targets", exc)
            return []
        self._put(key, tuple(rows))
        return rows

    # ── Q4：视图 ────────────────────────────────────────────────
    def views(self, workspace_id: str) -> list[ViewDecl]:
        ws = self.get(workspace_id)
        prov = self._provider_of(ws) if ws is not None else None
        if ws is None or prov is None:
            return []
        try:
            return list(prov.views(ws) or [])
        except Exception as exc:                            # noqa: BLE001
            self._fail(ws.provider, "views", exc)
            return []

    def view(self, workspace_id: str, view_id: str, target: str = "",
             **options) -> dict:
        """读一条视图；``options`` 是视图自己的参数，注册表只搬不解释。

        为什么空 options 时仍按三参调用：契约里 ``view`` 只有三个位置参数，
        视图参数是**可选**扩展。不这么写，任何实现了最小 Protocol 的 provider
        都会在 ``**options`` 上被误伤（P1 的假 provider 就是三参签名）。
        """
        ws = self.get(workspace_id)
        if ws is None:
            raise WorkspaceError(f"未发现工作区：{workspace_id!r}")
        prov = self._provider_of(ws)
        if prov is None:
            raise WorkspaceError(
                f"工作区 {ws.id} 的 provider {ws.provider!r} 不可用"
                + (f"：{ws.hint}" if ws.hint else ""))
        if options:
            return prov.view(ws, view_id, target, **options)
        return prov.view(ws, view_id, target)

    def action(self, workspace_id: str, action: str, **options) -> dict:
        """执行一条工作区动作（写动作的门控在 provider 里，见契约 docstring）。"""
        ws = self.get(workspace_id)
        if ws is None:
            raise WorkspaceError(f"未发现工作区：{workspace_id!r}")
        prov = self._provider_of(ws)
        if prov is None:
            raise WorkspaceError(
                f"工作区 {ws.id} 的 provider {ws.provider!r} 不可用"
                + (f"：{ws.hint}" if ws.hint else ""))
        return prov.action(ws, action, **options)

    # ── 内部：id → provider ────────────────────────────────────
    def _provider_of(self, ws: Workspace | None) -> WorkspaceProvider | None:
        if ws is None:
            return None
        for prov in self._providers:
            if prov.info.id == ws.provider:
                return prov
        # provider 不在场：把工作区标成 unavailable，但**不**丢出异常（渲染方要能继续）。
        if ws.health != HEALTH_UNAVAILABLE:
            self.errors.append({
                "provider": ws.provider, "op": "resolve",
                "message": f"provider {ws.provider!r} 不在场（工作区 {ws.id}）",
            })
        return None


__all__ = ["CACHE_TTL_S", "WorkspaceRegistry"]
