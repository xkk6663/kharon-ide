"""contracts（P4 分包）：核心与 workspace provider 之间的**运行时契约**。

与仓根 ``contracts/``（JSON / 生成物 / 跨语言线格式）分工明确：

* 仓根 ``contracts/*.schema.json`` = 跨进程、跨语言的**线格式**，有生成器与门禁；
* 本包 = 同语言（Python）内的 Protocol 与值对象，只在进程内 import。

**纯度纪律**：本包内不得出现任何生态词汇（具体词表见
``tests/test_workspace_contract.py::test_contract_purity``）。
provider 负责把"当期格式"翻译成这里的值；执行器 / HTTP / UI 只消费这些值。

模块按需懒加载（``__getattr__``），与 ``core`` / ``platform`` / ``workflow`` 同一写法。
"""

__all__ = ['workspace']


def __getattr__(name):
    if name in __all__:
        import importlib

        return importlib.import_module(f"{__name__}.{name}")
    raise AttributeError(name)


def __dir__():
    return sorted(set(globals()) | set(__all__))
