"""Zephyr 工作区 provider 的**进程外**形态（P3）。

包内只有两件事：

1. :func:`build_provider` —— 把核心在 ``initialize`` 注入的 host 事实钉成一个
   "事实已定"的 ``Config`` 视图，再交给仓内既有适配器
   （``elab.workspaces.providers.zephyr.ZephyrWorkspaces``）—— 适配逻辑只写一份，
   进程内兜底与进程外服务共用它；
2. ``__main__`` —— 用 :func:`elab.workspaces.rpc.serve` 把这套能力暴露成
   stdio JSON-RPC 服务。

★ **本包不读** ``host.local.yaml`` / ``host.*.profile.yaml`` / 环境变量里的
  主机事实：一切来自 ``initialize`` 的 ``host_facts``。这不是洁癖 —— ADR-001 D3
  的结论是"provider 是被喂事实的适配器"；进程外化只改变"在哪运行"，
  一旦让它自己找事实，它就会在受限环境里"假成功"。
"""

from __future__ import annotations

import os
from pathlib import Path

#: 本包的 provider id（与 ``workspace_provider.yaml`` 的 ``id`` 一致）。
PROVIDER_ID = "zephyr"


class FactsConfig:
    """只读的"事实已定"配置视图（鸭子类型喂给 ``ZephyrWorkspaces``）。

    为什么不用 ``Config`` 子类而是组合：``Config`` 的 ``host`` / ``workspace_roots``
    都是**属性**，子类要覆盖它们就得绕开父类的懒加载缓存；组合只需要显式
    转发真正被用到的少数几个成员（``root`` / ``workspace_roots`` / ``host`` /
    其余一律委托宿主 Config），把"哪些事实算注入"钉在这一处，可审计。

    实际用到的成员（核对过 ``providers/zephyr.py`` + ``platform.wszephyr``）：
    ``root`` / ``workspace_roots`` / ``host`` / ``host_selection`` / ``resolve`` /
    ``resolve_deep`` / ``root_ctx`` / ``projects`` / ``targets_of`` /
    ``resolved_project`` / ``chip_of`` / ``packs`` / ``active_pack`` / ``products_dir``。
    """

    def __init__(self, facts: dict):
        from elab.core.config import Config

        facts = dict(facts or {})
        ide_root = str(facts.get("ide_root") or "").strip()
        self._base = Config(root=ide_root or None)
        self._facts = facts
        self._roots: list[Path] = []
        for item in facts.get("workspace_roots") or []:
            text = str(item or "").strip()
            if text:
                self._roots.append(Path(text))
        self._host_cache: dict | None = None

    # ── 注入事实 ────────────────────────────────────────────────
    @property
    def root(self) -> Path:
        return self._base.root

    @property
    def ide_root(self) -> Path:
        return self._base.root

    @property
    def workspace_roots(self) -> list[Path]:
        # 核心没给候选根时才回落到 Config 的推导（不是为了读文件，
        # 而是为了"没有注入 ≠ 空列表"这类调用点不至于崩）。
        return list(self._roots) if self._roots else self._base.workspace_roots

    @property
    def host(self) -> dict:
        """只认 ``initialize`` 注入的 host 事实（**绝不**回落 host.local.yaml）。"""
        if self._host_cache is None:
            data = self._facts.get("host")
            self._host_cache = dict(data) if isinstance(data, dict) else {}
        return self._host_cache

    # ── 其余一律委托宿主 Config（纯计算，不涉及新的本机事实源）──
    def __getattr__(self, name):
        return getattr(self._base, name)


def build_provider(host_facts: dict, *, align_cwd: bool = True):
    """``initialize`` 的 ``host_facts`` → 一个可直接 serve 的 provider 实例。"""
    from elab.workspaces.providers.zephyr import ZephyrWorkspaces

    cfg = FactsConfig(host_facts)
    if align_cwd:
        _align_cwd(Path(cfg.ide_root))
    return ZephyrWorkspaces(cfg)


def _align_cwd(ide_root: Path) -> None:
    """把子进程 cwd 切到 IDE 根，让 ``start=""`` 的发现语义与核心进程一致。

    为什么需要：``wszephyr.discover(cfg, "")`` 以**进程 cwd** 为起点向上找
    ``.west/config``；子进程的 cwd 是 manifest 所在目录，与核心的 cwd 不同，
    于是同一次调用可能得到不同答案。切到注入的 ``ide_root`` 后两边一致，
    且仍然只用注入事实（没有自己去找"事实从哪来"）。
    """
    try:
        if ide_root.is_dir():
            os.chdir(str(ide_root))
    except OSError:
        pass


__all__ = ["PROVIDER_ID", "FactsConfig", "build_provider"]
