"""把仓库 docs/tutorials 下的教程打成官网静态快照。

用法：python website/build_docs.py
产物：website/data/docs-index.json、website/data/docs/<id>.json、website/tut-assets/**

教程自动发现：递归扫描 docs/tutorials/**/*.md，按分组与文件名自然排序；
索引只含元数据，单篇 Markdown 按需加载；引用到的本地图片复制到 website/tut-assets/
并把 Markdown 里的路径改写为站内相对路径。
"""
from __future__ import annotations

import json
import re
import shutil
import time
import urllib.parse
from pathlib import Path

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
DOCS = ROOT / "docs" / "tutorials"
DATA = SITE / "data"
TUT_ASSETS = SITE / "tut-assets"

GROUPS = [
    ("root", "入门与 IDE"),
    ("zephyr", "Zephyr 主线"),
    ("can", "CAN 实战"),
]

ROOT_ORDER = [
    "README.md",
    "zephyr-101.md",
    "ide-101.md",
    "workspace-plugin.md",
    "00-项目全览与架构解读.md",
    "07-串口面板使用.md",
    "09-协议上手_Modbus.md",
    "10-Zephyr模式上手.md",
    "11-Zephyr_Modbus从站.md",
    "12-Zephyr工作区三形态.md",
    "13-Zephyr_OTA局域网升级.md",
    "14-Zephyr调试区操作.md",
    "15-Zephyr工作区双根与板级APP产品.md",
    "16-F411新建工程与DAC-ADC直连波形.md",
]

IMG_RE = re.compile(r"(!\[(?:[^\[\]]|\[[^\]]*\])*\]\()([^)\s]+)(\))")
LINK_RE = re.compile(r"(\[[^\]]+\]\()([^)\s]+)(\))")


def natural_key(text: str) -> list:
    parts = re.split(r"(\d+)", text)
    key = []
    for part in parts:
        if not part:
            continue
        if part.isdigit():
            key.append((0, int(part)))
        else:
            key.append((1, part.lower()))
    return key


def group_of(rel_dir: str) -> str:
    head = rel_dir.split("/")[0] if rel_dir else ""
    if head == "zephyr":
        return "Zephyr 主线"
    if head == "can":
        return "CAN 实战"
    return "入门与 IDE"


def sort_key(rel: Path) -> tuple:
    rel_str = rel.as_posix()
    if rel.parent == Path("."):
        try:
            return (0, 0, ROOT_ORDER.index(rel.name))
        except ValueError:
            return (0, 1, natural_key(rel_str))
    group_rank = {"zephyr": 1, "can": 2}.get(rel.parts[0], 3)
    # 每个目录的 README 排在该目录最前
    return (group_rank, 1, natural_key(rel_str.replace("/README.md", "/0-README.md")))


def pick_desc(md: str) -> str:
    lines = md.splitlines()
    started = False
    buf = []
    for line in lines:
        s = line.strip()
        if not started:
            if s.startswith("# "):
                started = True
            continue
        if not s:
            if buf:
                break
            continue
        if s.startswith(("#", ">", "|", "```", "![", "- ", "* ", "---")):
            if buf:
                break
            continue
        buf.append(s)
    text = " ".join(buf)
    text = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"[`*_~]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:120]


def stage_assets(md: str, src_file: Path, copied: dict[str, str], missing: list[str]) -> str:
    def repl(m: re.Match) -> str:
        url = m.group(2)
        if url.startswith(("http://", "https://", "data:", "mailto:", "#")):
            return m.group(0)
        raw_path = urllib.parse.unquote(url)
        candidates = [
            (src_file.parent / raw_path).resolve(),
            (DOCS / raw_path).resolve(),
            (ROOT / raw_path).resolve(),
        ]
        target = next((c for c in candidates if c.is_file()), None)
        if target is None:
            missing.append(f"{src_file.relative_to(DOCS).as_posix()} -> {url}")
            return m.group(0)
        try:
            rel = target.relative_to(DOCS.resolve())
            dest_rel = rel
        except ValueError:
            try:
                rel = target.relative_to(ROOT.resolve())
                dest_rel = Path("repo") / rel
            except ValueError:
                dest_rel = Path("misc") / target.name
        dest = TUT_ASSETS / dest_rel
        key = dest_rel.as_posix()
        if key not in copied:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(target, dest)
            copied[key] = dest_rel.as_posix()
        url_path = "tut-assets/" + urllib.parse.quote(dest_rel.as_posix(), safe="/")
        return m.group(1) + url_path + m.group(3)

    return IMG_RE.sub(repl, md)


def main() -> None:
    if not DOCS.is_dir():
        raise SystemExit(f"找不到教程目录：{DOCS}")
    DATA.mkdir(parents=True, exist_ok=True)
    if TUT_ASSETS.exists():
        shutil.rmtree(TUT_ASSETS)
    TUT_ASSETS.mkdir(parents=True, exist_ok=True)

    md_files = sorted(DOCS.rglob("*.md"), key=lambda p: sort_key(p.relative_to(DOCS)))
    if not md_files:
        raise SystemExit("docs/tutorials 下没有 Markdown 教程")

    docs_dir = DATA / "docs"
    if docs_dir.exists():
        shutil.rmtree(docs_dir)
    docs_dir.mkdir(parents=True)

    copied: dict[str, str] = {}
    missing: list[str] = []
    docs = []
    counts = {name: 0 for _, name in GROUPS}
    body_bytes = 0

    for path in md_files:
        rel = path.relative_to(DOCS)
        raw = path.read_text(encoding="utf-8").lstrip("\ufeff")
        md = stage_assets(raw, path, copied, missing)
        title = ""
        for line in raw.splitlines():
            if line.startswith("# "):
                title = line[2:].strip()
                break
        if not title:
            title = rel.stem
        name = re.sub(r"^\s*(?:\d+(?:\.\d+)*\s*[·.:：\-—]?\s*)+", "", title).strip() or title
        chars = len(re.sub(r"\s", "", md))
        group = group_of(rel.parent.as_posix() if rel.parent != Path(".") else "")
        counts[group] = counts.get(group, 0) + 1
        doc_id = rel.with_suffix("").as_posix()
        body = {"id": doc_id, "md": md}
        encoded = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        body_bytes += len(encoded.encode("utf-8"))
        body_path = docs_dir / (doc_id + ".json")
        body_path.parent.mkdir(parents=True, exist_ok=True)
        body_path.write_text(encoded, encoding="utf-8")
        docs.append(
            {
                "id": doc_id,
                "file": rel.as_posix(),
                "title": title,
                "name": name,
                "desc": pick_desc(raw),
                "group": group,
                "section": rel.parent.as_posix() if rel.parent != Path(".") else "tutorials",
                "minutes": max(3, round(chars / 420)),
                "chars": chars,
                "images": len(IMG_RE.findall(md)),
            }
        )

    payload = {
        "generated_at": time.strftime("%Y-%m-%d", time.gmtime()),
        "count": len(docs),
        "groups": [{"name": name, "count": counts.get(name, 0)} for _, name in GROUPS],
        "docs": docs,
    }
    out = DATA / "docs-index.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for m in missing:
        print("缺图:", m)
    print(f"docs-index.json {len(docs)} 篇 {out.stat().st_size // 1024} KB")
    print(f"单篇 Markdown {len(docs)} 个 {body_bytes / 1048576:.1f} MB")
    print(f"tut-assets {len(copied)} 张 {sum((TUT_ASSETS / k).stat().st_size for k in copied) / 1048576:.1f} MB")
    print("分组:", ", ".join(f"{g['name']} {g['count']}" for g in payload["groups"]))


if __name__ == "__main__":
    main()
