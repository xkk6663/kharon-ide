"""kharon.examples —— 把随仓的「默认工作区骨架」落盘（首次安装的最后一步）。

    kharon examples                       # 列出骨架里有什么（只读，不碰盘）
    kharon examples --check               # 体检：磁盘上哪些已存在、哪些还缺
    kharon examples --init                # 落盘到工作区（**不覆盖**已存在文件）
    kharon examples --init --dry-run      # 只说要写哪些文件
    kharon examples --json                # 机读（插件设置页用）

为什么这件事单独成命令，而不塞进 ``bootstrap``
----------------------------------------------
``bootstrap`` 只做「重建 Zephyr 与工具链」这类**可重复推导**的事（west / SDK / 模块）；
工作区里的工程与板级是**用户会改**的东西（改一行代码就是他的工程了）。两者的失败代价与
幂等语义不同：bootstrap 可以反复全量补齐，骨架只该在"这里还没有"的时候补一份，
之后**永不覆盖**。

落点
----
骨架随**插件包**发布（``<IDE_ROOT>/packages/dsh-kharon-cockpit/zephyr-workspace-exp``，
``npm install`` / ``dsh plugin add`` 都带它）；也兼容直接放在 IDE 根的老位置
（``<IDE_ROOT>/zephyr-workspace-exp``）。宿主可以用 ``KHARON_WORKSPACE_TEMPLATE``
显式指定 —— 插件在 node_modules 里时就靠这个变量把路径告诉内核。

落点是**工作区根**（``ZEPHYR_ROOT``，与 ``bootstrap`` 用的是同一个根）。复制时保持
相对路径，于是 ``applications/**`` 与 ``kharon-manifest/products/kharon/**`` 直接对上
内核的递归发现规则（``Config.projects`` 是 ``rglob``）。

骨架**不含** Zephyr 源码 / 模块 / SDK（可重建、每机器一份，归 ``bootstrap``），
所以这里只要 IDE 根可解析就能跑 —— 全新机器上工作区目录可能压根不存在。

★ 判据只有一条：**目标文件已存在就跳过**。不删、不改、不合并。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from kharon import roots

#: 骨架目录（相对 IDE 根）：首选插件包内那份（npm / dsh plugin add 都带它），
#: 其次兼容直接放在 IDE 根的老位置。宿主可用 `KHARON_WORKSPACE_TEMPLATE` 覆盖。
TEMPLATE_REL = Path("packages") / "dsh-kharon-cockpit" / "zephyr-workspace-exp"
TEMPLATE_REL_LEGACY = Path("zephyr-workspace-exp")
#: 产品定义在骨架里的位置（相对骨架根）：与工作区产品命名空间一致
PRODUCTS_REL = Path("kharon-manifest") / "products" / "kharon"
#: 「新建工程」模板的位置（scaffold 复制它）
TEMPLATE_APP_REL = Path("applications") / "_template"

#: 等价的手工命令：面板失败时原样给人复制
MANUAL_COMMAND = "cd kharon-ide && kharon.cmd examples --init"

#: 骨架里**只给人读、不落盘**的文件：骨架自己的 README 说的是骨架，
#: 复制成工作区根 README.md 只会让人以为"整个工作区就是示例"。
DOC_ONLY = ("README.md",)

#: 模板里不带点的名字 → 落盘时还原成点文件。
#: npm 打包**永远**剥掉 `.gitignore`，所以骨架里存成 `gitignore`，复制时补回点。
RESTORE_DOTS = {Path("gitignore"): Path(".gitignore")}
_UNRESTORE_DOTS = {v: k for k, v in RESTORE_DOTS.items()}

_CHIP_RE = re.compile(r"(?m)^chip:\s*(\S+)\s*$")


def template_root() -> Path:
    """骨架目录：显式环境变量 > 插件包内 > IDE 根老位置。

    插件可能被装在 ``node_modules`` 里，那时 IDE 根下没有骨架 —— 宿主会设
    ``KHARON_WORKSPACE_TEMPLATE`` 指到自己包里那份。
    """
    raw = (os.environ.get("KHARON_WORKSPACE_TEMPLATE") or "").strip()
    if raw:
        return Path(raw).expanduser().resolve()
    ide = roots.ide_root()
    for rel in (TEMPLATE_REL, TEMPLATE_REL_LEGACY):
        candidate = ide / rel
        if candidate.is_dir():
            return candidate
    return ide / TEMPLATE_REL


def target_root(explicit: str = "") -> Path:
    """落点：显式 ``--root`` > 内核解析出的工作区根（与 bootstrap 同源）。"""
    if str(explicit or "").strip():
        return Path(explicit).expanduser().resolve()
    return roots.zephyr_root()


def _kind(rel: Path) -> str:
    if rel.parts[:2] == ("applications", "_template"):
        return "template"
    if rel.parts[:3] == ("kharon-manifest", "products", "kharon"):
        return "product"
    if rel.parts[:1] == ("applications",):
        return "app"
    return "other"


def _chip_of(path: Path) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    m = _CHIP_RE.search(text)
    return m.group(1) if m else ""


def _files(tpl: Path) -> list[Path]:
    """骨架里的文件（相对路径，已还原点文件），``DOC_ONLY`` 的除外。"""
    out: list[Path] = []
    for path in tpl.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(tpl)
        rel = RESTORE_DOTS.get(rel, rel)
        if rel.as_posix() not in DOC_ONLY:
            out.append(rel)
    return sorted(out)


def examples_of(tpl: Path) -> list[dict]:
    """骨架里的示例（一个产品 yaml = 一个示例）。"""
    out: list[dict] = []
    base = tpl / PRODUCTS_REL
    for path in sorted(base.glob("*.yaml")):
        rel = path.relative_to(tpl)
        name = path.stem
        # 应用目录按产品名反查：`root:` 里的 …/applications/<family>/<name>
        app = ""
        for candidate in sorted((tpl / "applications").glob(f"*/{name}")):
            app = candidate.relative_to(tpl).as_posix()
            break
        out.append({"product": name, "app": app, "chip": _chip_of(path),
                    "path": rel.as_posix()})
    return out


def plan(dest: Path, tpl: Path | None = None) -> dict:
    """只读：列出骨架、落点、每个文件在磁盘上的状态。"""
    tpl = Path(tpl or template_root())
    dest = Path(dest)
    rows: list[dict] = []
    for rel in _files(tpl) if tpl.is_dir() else []:
        rows.append({
            "path": rel.as_posix(),
            "kind": _kind(rel),
            "exists": (dest / rel).is_file(),
        })
    exists = sum(1 for r in rows if r["exists"])
    return {
        "ok": tpl.is_dir(),
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "template": {"dir": tpl.as_posix(), "ok": tpl.is_dir()},
        "target": dest.as_posix(),
        "examples": examples_of(tpl) if tpl.is_dir() else [],
        "rows": rows,
        "counts": {"files": len(rows), "new": len(rows) - exists, "existing": exists},
        "command": MANUAL_COMMAND,
        "message": "" if tpl.is_dir() else f"骨架目录不存在：{tpl.as_posix()}",
        "hint": "" if tpl.is_dir() else "IDE 仓不完整（缺 packages/dsh-kharon-cockpit/zephyr-workspace-exp）；重新安装插件或拉全仓",
    }


def apply(dest: Path, tpl: Path | None = None, dry_run: bool = False) -> dict:
    """落盘：已存在的一律跳过；``dry_run`` 只返回同样的清单。"""
    info = plan(dest, tpl)
    if not info["ok"]:
        return {**info, "created": 0, "dryRun": dry_run}
    tpl = Path(info["template"]["dir"])
    dest = Path(info["target"])
    created: list[str] = []
    skipped: list[str] = []
    for row in info["rows"]:
        rel = Path(row["path"])
        if row["exists"]:
            skipped.append(row["path"])
            continue
        created.append(row["path"])
        if dry_run:
            continue
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes((tpl / _UNRESTORE_DOTS.get(rel, rel)).read_bytes())
    return {**info, "created": len(created), "skipped": len(skipped),
            "createdFiles": created, "skippedFiles": skipped, "dryRun": dry_run}


def render_human(result: dict) -> None:
    print(f"[kharon] 骨架：{result['template']['dir']}")
    print(f"[kharon] 落点：{result['target']}")
    for row in result["rows"]:
        mark = "skip" if row["exists"] else "new "
        tail = "（已存在，跳过）" if row["exists"] else ""
        print(f"  [{mark}] {row['path']}{tail}")
    counts = result["counts"]
    print(f"[kharon] 文件 {counts['files']} · 示例 {len(result['examples'])}")
    if "created" in result:
        if result.get("dryRun"):
            print(f"[kharon] --dry-run：会写 {counts['new']} 个文件，磁盘未改动")
        else:
            print(f"[kharon] 已写 {result['created']} 个 · 跳过 {result['skipped']} 个")
    if result["examples"]:
        # 优先推荐这条链在实机上验收过的那个（F411 + DAP-Link），没有就按名字取第一
        first = next((e["product"] for e in result["examples"] if e["product"] == "hello_f411"),
                     result["examples"][0]["product"])
        print(f"[kharon] 下一步：kharon run -p {first} --steps doctor,build")
    if not result["ok"]:
        print(f"[kharon] ✗ {result['message']}", file=sys.stderr)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="kharon examples",
        description="列出 / 落盘默认工作区骨架（applications/** + kharon-boards/** + "
                    "elab-app-common/** + kharon-manifest/**）")
    ap.add_argument("--init", action="store_true", help="落盘（不覆盖已存在文件）")
    ap.add_argument("--check", action="store_true", help="只体检：哪些文件还缺（默认行为）")
    ap.add_argument("--dry-run", action="store_true", dest="dry_run", help="配合 --init：只说要写什么")
    ap.add_argument("--root", default="", help="落点工作区根（默认由内核解析 ZEPHYR_ROOT）")
    ap.add_argument("--json", action="store_true", help="机读输出")
    args = ap.parse_args(argv)

    result = apply(target_root(args.root), dry_run=args.dry_run or not args.init)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        render_human(result)
    if not result["ok"]:
        return 2
    return 0


if __name__ == "__main__":                       # pragma: no cover
    raise SystemExit(main())
