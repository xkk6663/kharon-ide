"""``kharon workspace`` —— 登记与切换**整个工作区**。

与 ``kharon ws`` 的分工：``ws`` 是"看当前工作区长什么样"（只读事实），
``workspace`` 是"这台机器上有哪些工作区、现在用哪个"（可写登记簿与指针）。

切换的生效范围（说清楚，免得误以为一切都热）：
  * **CLI / 脚本**：指针文件每条命令重读 → 下一条命令就生效；
  * **驾驶舱 / DSH**：根在进程启动时固化 → 需要换实例 / 重启（命令会提示）。

用法：
    kharon workspace list [--json]
    kharon workspace add D:\\my-ws [--name my-ws] [--use]
    kharon workspace use my-ws
    kharon workspace current [--json]
    kharon workspace remove my-ws
    kharon workspace init D:\\new-ws [--use]
    kharon workspace pack [--root R] [--out my-ws.zip]
    kharon workspace pull my-ws.zip [--to D:\\my-ws] [--use]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from elab.core import wsregistry
from kharon import roots, wspack


def _ide_root():
    return roots.ide_root()


def _print_table(ide, rows: list[dict], active_path: str) -> None:
    if not rows:
        print(f"[kharon] 还没有登记任何工作区（{wsregistry.registry_path(ide)}）")
        print("[kharon] 下一步：kharon workspace add <工作区目录> --use")
        return
    width = max(len(str(r.get("name") or "")) for r in rows)
    for row in rows:
        info = wsregistry.describe(row.get("path") or "")
        mark = "*" if info["path"].lower() == active_path.lower() else " "
        flags = "west" if info["west"] else "无 west"
        if not info["exists"]:
            flags = "目录不存在"
        print(f"  {mark} {str(row.get('name') or ''):<{width}}  {info['path']}")
        print(f"    {' ' * width}  {flags} · apps {info['apps']} · products {info['products']}")


def cmd_list(args) -> int:
    ide = _ide_root()
    rows = wsregistry.entries(ide)
    active = wsregistry.active(ide)
    active_path = str(active) if active else ""
    if args.json:
        print(json.dumps({
            "registry": str(wsregistry.registry_path(ide)),
            "active": active_path,
            "workspaces": [{**row, **wsregistry.describe(row.get("path") or "")} for row in rows],
        }, ensure_ascii=False, indent=2))
        return 0
    print(f"[kharon] 工作区登记：{wsregistry.registry_path(ide)}")
    _print_table(ide, rows, active_path)
    if not active_path:
        print("[kharon] 当前没有活动指针：按环境变量或默认派生回落（见 kharon workspace current）")
    return 0


def cmd_current(args) -> int:
    ide = _ide_root()
    info = wsregistry.resolution(ide)
    desc = wsregistry.describe(info["root"])
    if args.json:
        print(json.dumps({**info, "root": str(info["root"]), **desc},
                         ensure_ascii=False, indent=2, default=str))
        return 0
    print(f"[kharon] 工作区：{desc['path']}")
    print(f"[kharon] 来源  ：{info['source']}")
    print(f"[kharon] 形态  ：{'west 工作区' if desc['west'] else '无 .west/config（可降级直编）'}"
          f" · apps {desc['apps']} · products {desc['products']}")
    if desc["name"] or desc["description"]:
        print(f"[kharon] 自述  ：{desc['name']} {('— ' + desc['description']) if desc['description'] else ''}")
    if not desc["exists"]:
        print("[kharon] ✗ 目录不存在：先 kharon workspace list 看登记，或修环境变量")
        return 1
    return 0


def cmd_add(args) -> int:
    ide = _ide_root()
    path = args.path
    try:
        entry = wsregistry.add(ide, path, name=args.name or "")
    except (FileNotFoundError, ValueError) as exc:
        print(f"[kharon] ✗ {exc}", file=sys.stderr)
        return 1
    except OSError as exc:
        print(f"[kharon] ✗ 写登记簿失败（{ide}）：{exc}", file=sys.stderr)
        print("[kharon]   IDE 根需要可写（登记簿在 .kharon/）；插件装在只读目录时显式设 IDE_ROOT",
              file=sys.stderr)
        return 2
    info = wsregistry.describe(entry["path"])
    print(f"[kharon] ✓ 已登记 {entry['name']} → {info['path']}")
    if not info["west"]:
        print("[kharon] ! 该目录没有 .west/config：能当普通工程根用，但没有 west 语义"
              "（模块闭包 / west flash）；需要时跑 kharon bootstrap")
    if not info["products"]:
        print("[kharon] ! 没找到产品 yaml（kharon-manifest/products/**）："
              "kharon run -p 会看不到工程；用 kharon adapt --write 登记工程")
    if args.use:
        return cmd_use(argparse.Namespace(target=entry["name"]))
    print(f"[kharon] 下一步：kharon workspace use {entry['name']}")
    return 0


def cmd_use(args) -> int:
    ide = _ide_root()
    entry = wsregistry.find(ide, args.target)
    if entry is None:
        print(f"[kharon] ✗ 没有找到工作区 {args.target!r}（kharon workspace list 看已登记）",
              file=sys.stderr)
        return 1
    if entry.get("unregistered"):
        try:
            entry = wsregistry.add(ide, entry["path"])
        except (FileNotFoundError, ValueError) as exc:
            print(f"[kharon] ✗ {exc}", file=sys.stderr)
            return 1
        except OSError as exc:
            print(f"[kharon] ✗ 写登记簿失败（{ide}）：{exc}", file=sys.stderr)
            return 2
        print(f"[kharon] ✓ 顺手登记 {entry['name']} → {entry['path']}")
    try:
        wsregistry.set_active(ide, entry["path"])
    except FileNotFoundError as exc:
        print(f"[kharon] ✗ {exc}", file=sys.stderr)
        return 1
    except OSError as exc:
        print(f"[kharon] ✗ 写指针失败（{ide}）：{exc}", file=sys.stderr)
        return 2
    info = wsregistry.describe(entry["path"])
    print(f"[kharon] ✓ 当前工作区 → {info['path']}（{entry['name']}）")
    print("[kharon] 下一条：kharon.cmd list / kharon.cmd ws --app <应用目录>")
    print("[kharon] ! 已经在跑的驾驶舱与 DSH 实例不会自动换根（根在启动时固化）："
          "换实例或重启后生效")
    return 0


def cmd_remove(args) -> int:
    ide = _ide_root()
    entry = wsregistry.remove(ide, args.target)
    if entry is None:
        print(f"[kharon] ✗ 没有找到工作区 {args.target!r}", file=sys.stderr)
        return 1
    print(f"[kharon] ✓ 已移除登记 {entry.get('name')} → {entry.get('path')}")
    if not wsregistry.active(ide):
        print("[kharon] 当前指针已清空：回落到环境变量或默认派生")
    return 0


def cmd_init(args) -> int:
    """把官方骨架写到指定目录（导入示例工作区），只补缺、不覆盖。"""
    from kharon import examples

    ide = _ide_root()
    dest = Path(args.path).expanduser().resolve()
    result = examples.apply(dest)
    if not result.get("ok"):
        print(f"[kharon] ✗ {result.get('message') or '骨架不可用'}", file=sys.stderr)
        print(f"[kharon]   {result.get('hint') or ''}", file=sys.stderr)
        return 2
    print(f"[kharon] ✓ 已写入示例工作区：{result['target']}")
    print(f"[kharon]   文件 {result['counts']['files']} · 新写 {result['created']} · "
          f"跳过（已存在）{result['skipped']} · 示例 {len(result['examples'])}")
    try:
        # 落到新目录时默认用**目录名**登记：骨架自述的 name 是模板名，
        # 照抄会让两份示例工作区在登记簿里重名。
        entry = wsregistry.add(ide, dest, name=args.name or dest.name)
    except (FileNotFoundError, ValueError) as exc:
        print(f"[kharon] ! 已落盘但登记失败：{exc}", file=sys.stderr)
        return 1
    if args.use:
        wsregistry.set_active(ide, entry["path"])
        print(f"[kharon] ✓ 当前工作区 → {entry['path']}")
    product = (result["examples"][0]["product"] if result["examples"] else "")
    print(f"[kharon] 下一步：kharon bootstrap --check"
          + (f" && kharon run -p {product} --steps doctor,build" if product else ""))
    return 0


def cmd_pack(args) -> int:
    """把当前（或指定）工作区打成 zip：白名单 + 只要源文件。"""
    ide = _ide_root()
    root = Path(args.root).expanduser().resolve() if args.root else wsregistry.resolution(ide)["root"]
    try:
        info = wspack.pack(root, args.out or None)
    except (FileNotFoundError, ValueError) as exc:
        print(f"[kharon] ✗ {exc}", file=sys.stderr)
        return 1
    print(f"[kharon] ✓ 已打包 {info['files']} 个文件 → {info['zip']}（{info['bytes'] / 1024:.1f} KiB）")
    if info["generatedManifest"]:
        print("[kharon] ! 源里没有 kharon-manifest/workspace.yaml：已只往包里生成一份（未回写你的工作区）")
    if info.get("westRevision"):
        print(f"[kharon]   平台版本要求：{info['westRevision']}")
    print("[kharon] 分发：zip 发给对方 → kharon workspace pull <zip> --use；"
          "或用 git 推自己的仓（工作区不入发布仓，但可以有自己的仓）")
    return 0


def cmd_pull(args) -> int:
    """拉别人的工作区：只写不存在的文件，版本不一致只告警不静默升级。"""
    ide = _ide_root()
    src = Path(args.src).expanduser().resolve()
    name = args.name or (src.stem if src.suffix.lower() == ".zip" else src.name)
    dest = Path(args.to).expanduser().resolve() if args.to else (ide.parent / name)
    try:
        info = wspack.pull(src, dest, overwrite=args.overwrite)
    except (FileNotFoundError, ValueError) as exc:
        print(f"[kharon] ✗ {exc}", file=sys.stderr)
        return 1
    print(f"[kharon] ✓ 已拉到 {info['target']}（新写 {info['created']} · 跳过 {info['skipped']}）")
    try:
        entry = wsregistry.add(ide, dest, name=args.name or info.get("name") or "")
    except (FileNotFoundError, ValueError) as exc:
        print(f"[kharon] ! 登记失败：{exc}", file=sys.stderr)
        return 1
    print(f"[kharon] ✓ 已登记工作区 {entry['name']} → {entry['path']}")
    want = str(info.get("westRevision") or "")
    have = wspack.platform_revision(ide)
    if want and have and want != have:
        print(f"[kharon] ! 平台版本不一致：包要 {want[:12]}…，本机 manifest 是 {have[:12]}…")
        print("[kharon]   对齐：kharon bootstrap --pinned（或按包的 west.yml 手工钉）")
    if args.use:
        wsregistry.set_active(ide, entry["path"])
        print(f"[kharon] ✓ 当前工作区 → {entry['path']}")
    if info.get("entry"):
        print(f"[kharon] 下一步：kharon run -p {info['entry']} --steps doctor,build --dry-run")
    else:
        print("[kharon] 下一步：kharon workspace use {0}；kharon list 看工程".format(entry["name"]))
    print("[kharon] ! 已经在跑的驾驶舱与 DSH 实例需要换实例或重启才会用新根")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        prog="kharon workspace",
        description="登记 / 切换整个工作区（.kharon/workspaces.json + active-workspace）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sp = sub.add_parser("list", help="列出已登记的工作区与当前指针")
    sp.add_argument("--json", action="store_true")
    sp.set_defaults(fn=cmd_list)

    sp = sub.add_parser("add", help="登记一个工作区")
    sp.add_argument("path", help="工作区目录（含 applications/ 与 kharon-manifest/ 的那种）")
    sp.add_argument("--name", help="登记名（默认取 workspace.yaml 的 name，再退目录名）")
    sp.add_argument("--use", action="store_true", help="登记后立即切过去")
    sp.set_defaults(fn=cmd_add)

    sp = sub.add_parser("use", help="切换到某个工作区（写指针，下一条命令生效）")
    sp.add_argument("target", help="登记名或目录路径")
    sp.set_defaults(fn=cmd_use)

    sp = sub.add_parser("current", help="当前工作区根 + 它从哪来")
    sp.add_argument("--json", action="store_true")
    sp.set_defaults(fn=cmd_current)

    sp = sub.add_parser("remove", help="移除登记（若正是当前工作区，指针一并作废）")
    sp.add_argument("target", help="登记名或目录路径")
    sp.set_defaults(fn=cmd_remove)

    sp = sub.add_parser("init", help="把官方骨架（6 个示例）写到指定目录并登记")
    sp.add_argument("path", help="工作区落点目录（不存在会自动建；已有文件一律跳过）")
    sp.add_argument("--name", help="登记名（默认取目录名）")
    sp.add_argument("--use", action="store_true", help="写完立即切过去")
    sp.set_defaults(fn=cmd_init)

    sp = sub.add_parser("pack", help="打包工作区（白名单，只收源文件与清单）")
    sp.add_argument("--root", help="要打包的工作区（默认当前活动工作区）")
    sp.add_argument("--out", help="输出 zip 路径（默认 ./<目录名>.zip）")
    sp.set_defaults(fn=cmd_pack)

    sp = sub.add_parser("pull", help="拉入别人打包的工作区（只写不存在的文件）")
    sp.add_argument("src", help="zip 或已解压的目录")
    sp.add_argument("--to", help="落点目录（默认 IDE 根的兄弟目录/<名字>）")
    sp.add_argument("--name", help="登记名（默认取包内 workspace.yaml 的 name）")
    sp.add_argument("--use", action="store_true", help="拉完立即切过去")
    sp.add_argument("--overwrite", action="store_true", help="覆盖已存在的文件（默认跳过）")
    sp.set_defaults(fn=cmd_pull)

    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":                             # pragma: no cover
    raise SystemExit(main())
