"""工作区 provider 适配器集合（ACL 层）。

**唯一允许出现生态词汇的目录**。每个文件 = 一个 provider：

* 负责"认领"（哪个目录属于我）、"翻译"（当期格式 → 统一模型）、"视图"（有哪些可展示事实）；
* 不负责执行构建/烧录（那是 ``provider.yaml`` 的命令契约）；
* 不直接读宿主机配置（host 事实由核心注入，见方案 §4 决策 D-3）。

新增一个 provider = 新增一个文件 + 在 registry 的 ``_BUILTIN`` 登记一行；
核心与 UI 一行不改。
"""

__all__ = ['zephyr']


def __getattr__(name):
    if name in __all__:
        import importlib

        return importlib.import_module(f"{__name__}.{name}")
    raise AttributeError(name)


def __dir__():
    return sorted(set(globals()) | set(__all__))
