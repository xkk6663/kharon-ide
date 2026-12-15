"""elab.platform.scaffold —— 从骨架复制出**用户自建**的最小工程（写盘）。

为什么只复制 4 个文件
--------------------
``applications/_template`` 就是 Zephyr 承认的最小应用集：``CMakeLists.txt``
（``find_package(Zephyr)`` 是唯一的工程指纹）、``prj.conf``、``src/main.c``，
再加一份 ``app.yaml``（工作区 provider 用它给工程分类）。多复制一份就多一份
"要跟着上游改"的维护面。

与"我们的示例工程"的分区
------------------------
- 骨架 / 用户工程 → ``applications/user/<工程名>`` + ``products/user/<工程名>.yaml``
- 我们自己的示例   → ``applications/<示例名>`` + ``products/kharon/**``

``Config.projects`` 是 ``rglob``（core/config.py），所以分区**只是目录约定**，
内核一行都不用改：既不会把用户工程当成示例，也不会让示例污染用户命名空间。
"""

from __future__ import annotations

import re
from pathlib import Path

from elab.core.config import Config, ElabError, to_fwd

#: 骨架目录（相对 zephyr 工作区根）
TEMPLATE_REL = Path("applications") / "_template"
#: 用户工程根（相对 zephyr 工作区根）
USER_APPS_REL = Path("applications") / "user"
#: 产品命名空间：用户工程一律写这里
USER_PRODUCT_NS = "user"

#: 从骨架复制的最小文件集（顺序只影响展示）
_COPY = ("CMakeLists.txt", "prj.conf", "app.yaml", "src/main.c")

_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")


def user_apps_dir(cfg: Config) -> Path:
    return Path(cfg.workspace_root) / USER_APPS_REL


def template_dir(cfg: Config) -> Path:
    return Path(cfg.workspace_root) / TEMPLATE_REL


def valid_name(name: str) -> bool:
    return bool(_NAME_RE.match(str(name or "")))


def default_name(model: str) -> str:
    """型号 → 默认工程名：``STM32F401RET6`` → ``stm32f401ret6``。"""
    low = re.sub(r"[^a-z0-9]+", "_", str(model or "").strip().lower()).strip("_")
    if not low or not low[0].isalpha():
        low = f"app_{low}" if low else "app"
    return low[:40]


def _rewrite_cmake(text: str, name: str) -> str:
    out, n = re.subn(r"project\s*\([^)]*\)", f"project({name})", text, count=1)
    if n == 0:
        raise ElabError("骨架 CMakeLists.txt 里没有 project(...)，无法按工程名改写")
    return out


def _rewrite_app_yaml(text: str, name: str) -> str:
    out, n = re.subn(r"(?m)^name:.*$", f"name: {name}", text, count=1)
    if n == 0:
        return f"name: {name}\n" + text
    return out


def _rewrite_main(text: str, name: str) -> str:
    # 只改"这是谁的工程"这类字面量，不碰逻辑：用户拿到的是"能跑起来的空壳"，改哪里由他自己决定。
    out = text.replace("=== template 启动 ===", f"=== {name} 启动 ===")
    return out.replace("_template — 新建工程的最小骨架",
                       f"{name} — kharon 按料号生成的最小工程")


def create(cfg: Config, *, name: str, board: str = "", force: bool = False,
           log=print) -> dict:
    """把骨架复制成 ``applications/user/<name>``；已存在时**幂等**（不覆盖）。"""
    if not valid_name(name):
        raise ElabError(
            f"工程名不合法：{name!r}（小写字母开头，只含 a-z0-9_，2–41 个字符）")
    tpl = template_dir(cfg)
    if not tpl.is_dir():
        raise ElabError(f"骨架目录不存在：{to_fwd(tpl)}")
    dest = user_apps_dir(cfg) / name
    existed = dest.is_dir()
    if existed and not force:
        return {"name": name, "dir": to_fwd(dest), "board": board,
                "created": False, "exists": True, "files": []}

    log(f"[scaffold] 复制骨架 → {to_fwd(dest)}")
    files: list[dict] = []
    for rel in _COPY:
        src = tpl / rel
        if not src.is_file():
            if rel == "app.yaml":
                text = f"name: {name}\nkind: app\nboard_scope: portable\n"
            else:
                raise ElabError(f"骨架缺文件：{to_fwd(src)}")
        else:
            text = src.read_text(encoding="utf-8", errors="replace")
        if rel == "CMakeLists.txt":
            text = _rewrite_cmake(text, name)
        elif rel == "app.yaml":
            text = _rewrite_app_yaml(text, name)
        elif rel.endswith("main.c"):
            text = _rewrite_main(text, name)
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
        files.append({"path": to_fwd(out), "rel": rel})
    return {"name": name, "dir": to_fwd(dest), "board": board,
            "created": True, "exists": existed, "files": files}
