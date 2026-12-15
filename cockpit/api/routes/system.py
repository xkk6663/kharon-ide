"""cockpit.api.routes.system —— 能力/工程/矩阵（GET）。"""

from __future__ import annotations

from __future__ import annotations

import json
import base64
import mimetypes
import os
import queue
import signal
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

_ROOT = Path(__file__).resolve()
for _anc in _ROOT.parents:
    if (_anc / "services" / "elab").is_dir():
        _ROOT = _anc
        break
_HERE = _ROOT / "cockpit"
for _p in (str(_ROOT), str(_ROOT / "services")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from cockpit.core import *  # noqa: F401,F403
from cockpit.run.manager import *  # noqa: F401,F403
from cockpit.platform.summary import *  # noqa: F401,F403
from cockpit.platform.modes import *  # noqa: F401,F403
from cockpit.platform.state import *  # noqa: F401,F403
from cockpit.platform.jobs import *  # noqa: F401,F403
from cockpit.debug.helpers import *  # noqa: F401,F403
from cockpit.debug.manager import *  # noqa: F401,F403
from elab.topology import topology  # noqa: F401
from elab.architecture_edit import read_source, write_source, create_project  # noqa: F401


def _source_args(qs) -> tuple[str, str]:
    return ((qs.get("kind") or [""])[0], (qs.get("name") or [""])[0])


def handle_get(h, path, qs):
    if path == "/api/capabilities":
        return h._json(capabilities(h.cfg, h.mgr))
    if path == "/api/projects":
        return h._json(project_cards(h.cfg))
    if path == "/api/architecture":
        return h._json(topology(h.cfg))
    if path == "/api/workspace/tree":
        # 首屏全屏工作区树：内核 / 板级 / 产品 / 依赖 / 工具链 / 芯片包。
        # 只读聚合，不复制执行链；点产品后仍回原来的 /api/plan + /api/run。
        # ?refresh=1 绕过 5 分钟缓存（前端「刷新」按钮用）。
        from elab.workspace_tree import workspace_tree
        refresh = (qs.get("refresh") or [""])[0] in ("1", "true", "yes")
        return h._json(workspace_tree(h.cfg, refresh=refresh, cards_fn=project_cards))
    if path == "/api/architecture/source":
        kind, name = _source_args(qs)
        try:
            return h._json(read_source(h.cfg, kind, name))
        except ElabError as e:
            return h._err(400, str(e))
    if path == "/api/matrix":
        # 多板对照：按 projects yaml 的 `matrix:` 分组聚合（只读 run 留档 + 构建产物）
        return h._json(matrix_view(
            h.cfg, group=(qs.get("group") or [""])[0]))
    return False


def handle_post(h, u, qs):
    if getattr(u, "path", u) == "/api/workspace/tools/install":
        # 工作区树里「缺失」的工具链节点：装 Zephyr SDK（long-running）。
        # 与 /api/chip/* 同一套 202 + 轮询范式，进度看 GET /api/pkg/job?job=。
        from elab.workspace_modules import install_toolchain

        body = h._body()
        if not isinstance(body, dict) or body.get("confirm") is not True:
            return h._err(400, "安装工具链会下载并写盘：请求体需要 {confirm: true}")
        toolchain = str(body.get("toolchain") or "arm-zephyr-eabi")
        sdk_dir = str(body.get("dir") or "")
        try:
            snap = h.pkg_jobs.start(
                "tools_install", toolchain,
                lambda log, stage: install_toolchain(
                    h.cfg, toolchain=toolchain, sdk_dir=sdk_dir, log=log))
        except ElabError as e:
            return h._err(400, str(e))
        return h._json(snap, 202)
    if getattr(u, "path", u) == "/api/workspace/modules/pull":
        # 工作区树里单个未拉取模块的「下载」按钮：同步跑 west update <name>。
        # 失败也返回结构化结果（ok=false + 原始输出），由前端显示，不吞网络错误。
        from elab.workspace_modules import pull_module
        body = h._body()
        try:
            return h._json(pull_module(h.cfg, str(body.get("name") or "")))
        except ElabError as e:
            return h._err(400, str(e))
    if getattr(u, "path", u) == "/api/architecture/project":
        try:
            return h._json(create_project(h.cfg, h._body()))
        except ElabError as e:
            return h._err(400, str(e))
    if getattr(u, "path", u) != "/api/architecture/source":
        return False
    body = h._body()
    kind = str(body.get("kind") or "")
    name = str(body.get("name") or "")
    text = body.get("text")
    try:
        return h._json(write_source(h.cfg, kind, name, text))
    except ElabError as e:
        return h._err(400, str(e))
