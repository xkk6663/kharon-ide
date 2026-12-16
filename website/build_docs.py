"""把仓库 docs/tutorials 下的教程打成官网静态快照。

用法：python website/build_docs.py
产物：website/data/docs-index.json、website/data/docs/<id>.json、website/tut-assets/**

教程自动发现：递归扫描 docs/tutorials/**/*.md，按文件路径规则归入 10 个教程分区与分区内小节；
索引只含元数据与分区配置，单篇 Markdown 按需加载；引用到的本地图片复制到 website/tut-assets/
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

SECTIONS = [
    {
        "id": "start",
        "name": "入门与总览",
        "tone": "violet",
        "icon": "i-book-open",
        "entry": "开始阅读",
        "desc": "先读这 5 篇：项目全览、Zephyr 101、IDE 101 与工作区模型，建立 Kharon 的完整心智模型。",
        "parts": [],
    },
    {
        "id": "zephyr-basics",
        "name": "Zephyr 基础与环境",
        "tone": "cyan",
        "icon": "i-terminal",
        "entry": "进入基础篇",
        "desc": "从版本、开发环境、拉取代码到编译烧录，把第一份 Zephyr 工程在本机跑起来。",
        "parts": ["上手与环境", "应用入门"],
    },
    {
        "id": "zephyr-practice",
        "name": "Zephyr 实机实战",
        "tone": "emerald",
        "icon": "i-cpu",
        "entry": "进入实战篇",
        "desc": "串口面板、Modbus、模式切换、调试区、工程搭建与板级分层，全部来自 F411 实机流程。",
        "parts": ["面板 · 协议 · 调试", "工程 · 工作区 · 外设"],
    },
    {
        "id": "drivers",
        "name": "驱动开发",
        "tone": "amber",
        "icon": "i-workflow",
        "entry": "进入驱动篇",
        "desc": "Zephyr 驱动模型入门，以及 GPIO、I2C、ADC、WS2812 在 Korvo-1 上的实机写法。",
        "parts": [],
    },
    {
        "id": "apps",
        "name": "应用与外设进阶",
        "tone": "pink",
        "icon": "i-layers",
        "entry": "进入应用篇",
        "desc": "RGB 动画、按键与功放、input 子系统、S3 能力地图与硬件加密加速。",
        "parts": ["应用层实战", "外设进阶"],
    },
    {
        "id": "wireless",
        "name": "无线与蓝牙 USB",
        "tone": "blue",
        "icon": "i-network",
        "entry": "进入无线篇",
        "desc": "Wi-Fi 配网、远程 Shell、OTA 链路、BLE / GATT、USB CDC 与抓包，共 22 篇。",
        "parts": ["Wi-Fi 与联网", "蓝牙与 USB"],
    },
    {
        "id": "ota",
        "name": "OTA 与固件升级",
        "tone": "orange",
        "icon": "i-upload-cloud",
        "entry": "进入 OTA 篇",
        "desc": "从局域网升级到 MCUboot 双槽、USB 单线闭环与公网全量验收，把升级链路做成可交付能力。",
        "parts": [],
    },
    {
        "id": "systems",
        "name": "系统与跨芯片",
        "tone": "indigo",
        "icon": "i-git-branch",
        "entry": "进入系统篇",
        "desc": "系统层服务、跨芯片移植、树外模块与原生 / 封装边界，一套方法覆盖多块板。",
        "parts": ["系统层", "跨芯片", "树外模块与边界"],
    },
    {
        "id": "can",
        "name": "CAN 实战专题",
        "tone": "rose",
        "icon": "i-radio",
        "entry": "进入 CAN 专题",
        "desc": "CT117E-M4 上车实战：硬件引脚、驱动验收、BCM-lite 执行计划与风机节点方案。",
        "parts": [],
    },
    {
        "id": "reference",
        "name": "参考与归档",
        "tone": "slate",
        "icon": "i-folder-search",
        "entry": "查看参考与归档",
        "desc": "速查手册、平台坑位、课程同款改写版与历史归档，不作为主线阅读顺序。",
        "parts": ["参考速查", "课程同款", "历史归档"],
    },
]

ROOT_MAP = {
    "README.md": ("start", ""),
    "00-项目全览与架构解读.md": ("start", ""),
    "zephyr-101.md": ("start", ""),
    "ide-101.md": ("start", ""),
    "workspace-plugin.md": ("start", ""),
    "07-串口面板使用.md": ("zephyr-practice", "面板 · 协议 · 调试"),
    "09-协议上手_Modbus.md": ("zephyr-practice", "面板 · 协议 · 调试"),
    "10-Zephyr模式上手.md": ("zephyr-practice", "面板 · 协议 · 调试"),
    "11-Zephyr_Modbus从站.md": ("zephyr-practice", "面板 · 协议 · 调试"),
    "14-Zephyr调试区操作.md": ("zephyr-practice", "面板 · 协议 · 调试"),
    "12-Zephyr工作区三形态.md": ("zephyr-practice", "工程 · 工作区 · 外设"),
    "15-Zephyr工作区双根与板级APP产品.md": ("zephyr-practice", "工程 · 工作区 · 外设"),
    "16-F411新建工程与DAC-ADC直连波形.md": ("zephyr-practice", "工程 · 工作区 · 外设"),
    "13-Zephyr_OTA局域网升级.md": ("ota", ""),
}

START_ORDER = [
    "README.md",
    "00-项目全览与架构解读.md",
    "zephyr-101.md",
    "ide-101.md",
    "workspace-plugin.md",
]

CAN_ORDER = [
    "README.md",
    "CT117E-CAN总线-上车实战教程.md",
    "CT117E-硬件引脚总表.md",
    "CT117E-板载驱动验收计划.md",
    "CT117E-实板验收记录.md",
    "CT117E-CAN节点-源码调研与实施计划.md",
    "CT117E-CAN节点-P1P2执行计划.md",
    "CT117E-CAN节点-验收与简历方案.md",
    "G431车载风机CAN节点-可执行方案.md",
    "F411车载风机CAN节点-可执行方案.md",
]

IMG_RE = re.compile(r"(!\[(?:[^\[\]]|\[[^\]]*\])*\]\()([^)\s]+)(\))")
RAW_IMG_RE = re.compile(r'(<img\b[^>]*?\bsrc=")([^"]+)(")', re.I)

warnings: list[str] = []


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


def classify(rel: str) -> tuple[str, str]:
    """按路径把教程归入分区与分区内小节。"""
    if rel in ROOT_MAP:
        return ROOT_MAP[rel]
    if rel.startswith("can/"):
        return ("can", "")
    if rel.startswith("zephyr/参考/"):
        return ("reference", "参考速查")
    if rel.startswith("zephyr/课程同款/"):
        return ("reference", "课程同款")
    if rel.startswith("zephyr/archive/"):
        return ("reference", "历史归档")
    if rel.startswith("zephyr/11-Zephyr驱动/"):
        return ("drivers", "")
    if rel.startswith("zephyr/13-Zephyr应用/"):
        return ("apps", "应用层实战")
    if rel.startswith("zephyr/16-Zephyr外设进阶/"):
        return ("apps", "外设进阶")
    if rel.startswith("zephyr/17-Zephyr无线能力/"):
        return ("wireless", "Wi-Fi 与联网")
    if rel.startswith("zephyr/28-Zephyr蓝牙与USB/") or rel.startswith(("zephyr/26-", "zephyr/27-")):
        return ("wireless", "蓝牙与 USB")
    if rel.startswith(("zephyr/19-", "zephyr/20-", "zephyr/22-")):
        return ("ota", "")
    if rel.startswith("zephyr/14-Zephyr系统与进阶/"):
        return ("systems", "系统层")
    if rel.startswith("zephyr/15-Zephyr跨芯片/"):
        return ("systems", "跨芯片")
    if rel.startswith("zephyr/18-Zephyr树外模块/") or rel.startswith("zephyr/25-"):
        return ("systems", "树外模块与边界")
    if rel == "zephyr/12-Zephyr组件.md":
        return ("zephyr-practice", "工程 · 工作区 · 外设")
    if rel == "zephyr/README.md" or rel == "zephyr/zephyr-cli-guide.md" or re.match(r"zephyr/0[0-6]-", rel):
        return ("zephyr-basics", "上手与环境")
    if rel == "zephyr/10-Zephyr应用-阶段0到4.md":
        return ("zephyr-basics", "应用入门")
    if rel.startswith("zephyr/18-现状校准") or rel.startswith("zephyr/附录A"):
        return ("reference", "参考速查")
    warnings.append(f"未显式分类，归入 参考速查: {rel}")
    return ("reference", "参考速查")


def part_index(section_id: str, part: str) -> int:
    for sec in SECTIONS:
        if sec["id"] == section_id:
            if not sec["parts"]:
                return 0
            try:
                return sec["parts"].index(part)
            except ValueError:
                warnings.append(f"分区 {section_id} 未声明小节: {part}")
                return len(sec["parts"])
    return 0


def sort_key(rel: Path, section_id: str, part: str) -> tuple:
    rel_str = rel.as_posix()
    if section_id == "start" and rel_str in START_ORDER:
        return (0, START_ORDER.index(rel_str), [])
    if section_id == "can" and rel.name in CAN_ORDER:
        return (0, CAN_ORDER.index(rel.name), [])
    is_readme = 0 if rel.name == "README.md" else 1
    return (1, is_readme, natural_key(rel_str))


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
    def map_url(url: str) -> str | None:
        if url.startswith(("http://", "https://", "data:", "mailto:", "#")):
            return None
        raw_path = urllib.parse.unquote(url)
        candidates = [
            (src_file.parent / raw_path).resolve(),
            (DOCS / raw_path).resolve(),
            (ROOT / raw_path).resolve(),
        ]
        target = next((c for c in candidates if c.is_file()), None)
        if target is None:
            missing.append(f"{src_file.relative_to(DOCS).as_posix()} -> {url}")
            return None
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
        return "tut-assets/" + urllib.parse.quote(dest_rel.as_posix(), safe="/")

    def repl(m: re.Match) -> str:
        url_path = map_url(m.group(2))
        if url_path is None:
            return m.group(0)
        return m.group(1) + url_path + m.group(3)

    def raw_repl(m: re.Match) -> str:
        url_path = map_url(m.group(2))
        if url_path is None:
            return m.group(0)
        return m.group(1) + url_path + m.group(3)

    md = IMG_RE.sub(repl, md)
    md = RAW_IMG_RE.sub(raw_repl, md)
    return md


def main() -> None:
    if not DOCS.is_dir():
        raise SystemExit(f"找不到教程目录：{DOCS}")
    DATA.mkdir(parents=True, exist_ok=True)
    if TUT_ASSETS.exists():
        shutil.rmtree(TUT_ASSETS)
    TUT_ASSETS.mkdir(parents=True, exist_ok=True)

    md_files = sorted(DOCS.rglob("*.md"))
    if not md_files:
        raise SystemExit("docs/tutorials 下没有 Markdown 教程")

    docs_dir = DATA / "docs"
    if docs_dir.exists():
        shutil.rmtree(docs_dir)
    docs_dir.mkdir(parents=True)

    copied: dict[str, str] = {}
    missing: list[str] = []
    by_section: dict[str, list[dict]] = {sec["id"]: [] for sec in SECTIONS}
    body_bytes = 0
    section_rank = {sec["id"]: i for i, sec in enumerate(SECTIONS)}

    for path in md_files:
        rel = path.relative_to(DOCS)
        rel_str = rel.as_posix()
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
        section_id, part = classify(rel_str)
        doc_id = rel.with_suffix("").as_posix()
        body = {"id": doc_id, "md": md}
        encoded = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        body_bytes += len(encoded.encode("utf-8"))
        body_path = docs_dir / (doc_id + ".json")
        body_path.parent.mkdir(parents=True, exist_ok=True)
        body_path.write_text(encoded, encoding="utf-8")
        by_section[section_id].append(
            {
                "id": doc_id,
                "file": rel_str,
                "title": title,
                "name": name,
                "desc": pick_desc(raw),
                "section": section_id,
                "part": part,
                "minutes": max(3, round(chars / 420)),
                "chars": chars,
                "images": len(IMG_RE.findall(md)),
                "_rel": rel,
                "_sort": sort_key(rel, section_id, part),
            }
        )

    docs: list[dict] = []
    sections_payload: list[dict] = []
    for sec in SECTIONS:
        sec_docs = by_section[sec["id"]]
        part_order = {name: i for i, name in enumerate(sec["parts"])}
        sec_docs.sort(key=lambda d: (part_order.get(d["part"], 0), d["_sort"]))
        for idx, doc in enumerate(sec_docs):
            doc["num"] = f"{idx + 1:02d}"
            doc["partOrder"] = part_order.get(doc["part"], 0)
            doc["sectionName"] = sec["name"]
            docs.append({k: v for k, v in doc.items() if not k.startswith("_")})
        parts_payload = []
        if sec["parts"]:
            for part in sec["parts"]:
                part_docs = [d for d in sec_docs if d["part"] == part]
                parts_payload.append(
                    {
                        "name": part,
                        "count": len(part_docs),
                        "minutes": sum(d["minutes"] for d in part_docs),
                    }
                )
        sections_payload.append(
            {
                "id": sec["id"],
                "name": sec["name"],
                "desc": sec["desc"],
                "tone": sec["tone"],
                "icon": sec["icon"],
                "entry": sec["entry"],
                "count": len(sec_docs),
                "minutes": sum(d["minutes"] for d in sec_docs),
                "parts": parts_payload,
            }
        )

    payload = {
        "generated_at": time.strftime("%Y-%m-%d", time.gmtime()),
        "count": len(docs),
        "sections": sections_payload,
        "docs": docs,
    }
    out = DATA / "docs-index.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for m in missing:
        print("缺图:", m)
    for w in warnings:
        print("警告:", w)
    print(f"docs-index.json {len(docs)} 篇 {out.stat().st_size // 1024} KB")
    print(f"单篇 Markdown {len(docs)} 个 {body_bytes / 1048576:.1f} MB")
    print(f"tut-assets {len(copied)} 张 {sum((TUT_ASSETS / k).stat().st_size for k in copied) / 1048576:.1f} MB")
    print("分区:", ", ".join(f"{s['name']} {s['count']}" for s in sections_payload))


if __name__ == "__main__":
    main()
