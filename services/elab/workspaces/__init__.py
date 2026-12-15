"""workspaces（P4 分包）：工作区注册表 + provider 适配器 + 进程外协议。

* :mod:`elab.workspaces.registry` —— 核心侧门面：聚合 provider、缓存、降级；
* :mod:`elab.workspaces.providers` —— 各生态的适配器（ACL，唯一允许出现生态词汇的地方）；
* :mod:`elab.workspaces.rpc` —— stdio JSON-RPC 的客户端与服务端（零第三方依赖）；
* :mod:`elab.workspaces.loader` —— manifest 发现 / 校验 / 懒拉起 / 空闲回收。

调用纪律：**除本包之外，任何模块都不得直接 import 某个 provider 适配器**；
CLI / HTTP / UI 一律走 :class:`elab.workspaces.registry.WorkspaceRegistry`。
"""

__all__ = ['loader', 'providers', 'registry', 'rpc']


def __getattr__(name):
    if name in __all__:
        import importlib

        return importlib.import_module(f"{__name__}.{name}")
    raise AttributeError(name)


def __dir__():
    return sorted(set(globals()) | set(__all__))
