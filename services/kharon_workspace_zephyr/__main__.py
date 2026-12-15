"""``python -m kharon_workspace_zephyr`` —— stdio JSON-RPC 服务入口。

线格式与错误口径见 ``elab.workspaces.rpc``；本文件只做"把适配器接到协议上"，
不放任何生态判断（判断全在 ``elab.workspaces.providers.zephyr``）。
"""

from __future__ import annotations

import sys

from elab.workspaces.rpc import serve

from kharon_workspace_zephyr import build_provider


def main() -> int:
    # serve 阻塞到 stdin EOF（核心退出 / 主进程被杀）：那时子进程自然收尾，
    # 不额外装信号处理 —— 强杀走 taskkill /T，正常退出走 shutdown 请求。
    serve(build_provider)
    return 0


if __name__ == "__main__":
    sys.exit(main())
