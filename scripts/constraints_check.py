#!/usr/bin/env python3
"""架构约束门禁：把「能用机器判定」的文字约束收成脚本。

文字约束的权威出处（本脚本只做判定，不重复解释）：
  - ``ARCHITECTURE.md``  §2 五条不变量（I1–I5）与 §5「什么不进 git」
  - ``docs/design/设计约束.md`` C1–C37（运行时行为类由 ``tests/`` 覆盖）
  - ``packages/dsh-kharon-cockpit/zephyr-workspace-exp/README.md`` C1–C8

规则一览（``--rule`` 可按名字只跑一条）：

  repo.tracked_artifact     产物 / 机器状态 / 本机配置不入库（I5、§5、骨架 C6）
  repo.large_file           入库的源码树里不放二进制与大文件（§6.5）
  skeleton.layout           骨架必须含可重建的最小结构（I5 推论的「只带源文件」）
  west.single_platform      平台版本只钉一份，且 revision 与 commit 同值（I4）
  west.pinned_module        快照里的 pinned_modules 每项都有钉定 revision
  workspace.manifest        工作区自述（name / entry.product / requires.west_revision）齐全且与清单一致
  app.four_files            一个工程 = 一个目录 + 四件套（骨架 C1）
  app.no_board_truth        APP 内不出现板级真相（骨架 C1/C3）
  app.portable_source       示例源码不碰板级设备树与 SoC 分支（骨架 C3/C7）
  product.required_field    产品 yaml 必备字段齐全（骨架 C2）
  product.serial_baud       串口波特率固定 115200（骨架 §4 开发规范）
  product.close_on          闭环判据存在，且不是启动横幅（骨架 C8、ARCHITECTURE §4）
  app.product_pairing       工程目录 ↔ 产品 yaml 一对一，名字与 root 对齐（骨架 C5）
  kernel.device_literal     内核不对具体板 / 芯片开分支（I1）
  docs.relative_link        现行文档（索引 / 教程 / 约束 / 验收 / agent）里的相对链接能解析

历史文档（`docs/design/` 的 classic 时代方案、`CHANGELOG.md` 的历史条目）不参与链接检查：
它们按当时的路径记录，改动历史条目等于伪造日志。


用法:
    python scripts/constraints_check.py [--repo ROOT] [--rule NAME ...] [--json]

退出码: 0 通过；1 有违规；2 参数 / 环境错误。
"""
from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

SKELETON_REL = "packages/dsh-kharon-cockpit/zephyr-workspace-exp"

# ── repo.tracked_artifact ────────────────────────────────────────────────
ARTIFACT_SEGMENT = re.compile(
    r"(^|/)(build|\.west|\.kharon|\.work|node_modules|__pycache__|\.pytest_cache"
    r"|packs/installed|providers/installed|\.screenshots)(/|$)"
)
ARTIFACT_SUFFIX = {
    ".elf", ".bin", ".hex", ".uf2", ".o", ".a", ".lib", ".so", ".dll", ".exe",
    ".zip", ".7z", ".tar", ".gz", ".img", ".log", ".map", ".pyc",
}
LOCAL_CONFIGS = {"kharon.local.yaml", "host.local.yaml", "elab.host.yaml",
                 "kharon.host.yaml", "kharon.local.yml", "host.local.yml"}

# ── repo.large_file ──────────────────────────────────────────────────────
MAX_TRACKED_BYTES = 1 << 20            # 1 MiB
IMAGE_SUFFIX = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".pdf", ".ico"}
IMAGE_DIRS = ("docs/", "assets/", SKELETON_REL + "/kharon-boards/")

# ── app / product ────────────────────────────────────────────────────────
APP_REQUIRED = ("CMakeLists.txt", "prj.conf", "app.yaml", "src/main.c")
BOARD_TRUTH_NAMES = re.compile(r"^(board\.yml|board\.cmake|Kconfig(\.\w+)?|.*\.dts|.*\.dtsi|.*_defconfig)$")
DEVICE_MACROS = ("DT_NODELABEL", "DT_ALIAS", "DT_PROP", "GPIO_DT_SPEC_GET")
PRODUCT_REQUIRED = ("name", "root", "chip", "build", "artifacts", "serial", "monitor")
PRODUCT_BAUD = 115200
RULE_KINDS = {"regex", "contains", "exact"}
# 只匹配启动横幅的判据证明不了「主循环还活着」（骨架 C8 / ARCHITECTURE §4）
BANNER_WORDS = ("booting", "banner", "startup", "启动", "上电")
HEX40 = re.compile(r"^[0-9a-f]{40}$")

# ── docs.relative_link ───────────────────────────────────────────────────
MD_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
MD_REF = re.compile(r"^\s*\[[^\]]+\]:\s*(\S+)")
HTML_LINK = re.compile(r"(?:src|href)=\"([^\"]+)\"")
FENCE = re.compile(r"^\s*(```|~~~)")
# 参与链接检查的「现行文档」；其余（历史方案、变更日志）按当时路径记录，不改写
LINK_SCOPE_FILES = {"README.md", "ARCHITECTURE.md", "AGENTS.md", "DEV-GUIDE.md",
                    "docs/README.md"}
LINK_SCOPE_DIRS = ("docs/tutorials/", "docs/current/", "docs/agent/", "docs/验收/",
                   SKELETON_REL + "/")


def _v(rule: str, path: str, msg: str, fix: str = "") -> dict:
    out = {"rule": rule, "path": path, "msg": msg}
    if fix:
        out["fix"] = fix
    return out


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def _yaml(path: Path) -> dict:
    import yaml  # 本仓 dev 依赖；缺失时由 CLI 统一报环境错误

    data = yaml.safe_load(_read(path)) or {}
    return data if isinstance(data, dict) else {}


def _yaml_or_error(path: Path) -> tuple[dict, str]:
    """解析失败要变成一条违规，而不是让整个门禁崩掉。"""
    try:
        return _yaml(path), ""
    except Exception as exc:                       # noqa: BLE001 - YAML 语法错误一律视为违规
        return {}, str(exc)


# ── repo.* ───────────────────────────────────────────────────────────────
def tracked_files(repo: Path) -> list[str] | None:
    try:
        proc = subprocess.run(["git", "-C", str(repo), "ls-files", "-z"],
                              capture_output=True, check=False)
    except OSError:
        return None
    if proc.returncode != 0:
        return None
    return [p for p in proc.stdout.decode("utf-8", "replace").split("\0") if p]


def check_tracked_artifacts(repo: Path, paths: list[str]) -> list[dict]:
    out: list[dict] = []
    for rel in paths:
        if ARTIFACT_SEGMENT.search(rel.replace("\\", "/")):
            out.append(_v("repo.tracked_artifact", rel,
                          "构建产物 / 工具状态目录被跟踪；它们在 .gitignore 里",
                          "git rm --cached 并确认 .gitignore 覆盖"))
            continue
        name = rel.rsplit("/", 1)[-1]
        if name.endswith(".example") or name.endswith(".template"):
            continue
        if name in LOCAL_CONFIGS:
            out.append(_v("repo.tracked_artifact", rel,
                          "本机绝对路径配置不允许入库（模板用 .example）",
                          "git rm --cached 该文件，保留 *local.yaml.example"))
            continue
        suffix = Path(rel).suffix.lower()
        if suffix in ARTIFACT_SUFFIX:
            out.append(_v("repo.tracked_artifact", rel,
                          f"二进制 / 日志 / 映射产物（{suffix}）不允许入库",
                          "证据留文本（行数、占用、判定），二进制放 Release"))
    return out


def check_large_files(repo: Path, paths: list[str]) -> list[dict]:
    out: list[dict] = []
    for rel in paths:
        if Path(rel).suffix.lower() in IMAGE_SUFFIX and rel.replace("\\", "/").startswith(IMAGE_DIRS):
            continue
        target = repo / rel
        try:
            size = target.stat().st_size
        except OSError:
            continue
        if size > MAX_TRACKED_BYTES:
            out.append(_v("repo.large_file", rel,
                          f"入库文件 {size / 1048576:.1f} MiB，超过 {MAX_TRACKED_BYTES >> 20} MiB 上限",
                          "换台机器能一条命令重建的就不入库"))
    return out


# ── 骨架 ─────────────────────────────────────────────────────────────────
def skeleton_root(repo: Path) -> Path:
    return repo / SKELETON_REL


def check_skeleton_layout(skel: Path) -> list[dict]:
    if not skel.is_dir():
        return [_v("skeleton.layout", SKELETON_REL, "骨架目录不存在")]
    required = [
        "README.md",
        "gitignore",
        "kharon-manifest/west.yml",
        "applications/_template/CMakeLists.txt",
        "applications/_template/prj.conf",
        "applications/_template/app.yaml",
        "applications/_template/src/main.c",
        "kharon-boards/zephyr/module.yml",
        "elab-app-common/zephyr/module.yml",
    ]
    return [_v("skeleton.layout", f"{SKELETON_REL}/{rel}", "骨架缺文件")
            for rel in required if not (skel / rel).is_file()]


WORKSPACE_MANIFEST_REL = "kharon-manifest/workspace.yaml"


def check_workspace_manifest(skel: Path) -> list[dict]:
    """工作区自述：拉包的人与 agent 读的第一份文件，字段必须能指路。

    判据（对应 ``workspace.yaml`` 注释里写的三件事）：
      1. ``schema_version: 1`` / ``name`` 非空；
      2. ``entry.product`` 指向真实存在的产品 yaml；
      3. ``requires.west_revision`` 是 40 位 commit，且等于 ``west.yml`` 的 ``zephyr.commit``。
    """
    rel = f"{SKELETON_REL}/{WORKSPACE_MANIFEST_REL}"
    path = skel / WORKSPACE_MANIFEST_REL
    if not path.is_file():
        return [_v("workspace.manifest", rel,
                   "工作区缺自述清单（name / entry / requires）",
                   "按骨架模板补一份；pack/pull 与面板都靠它指路")]
    data, err = _yaml_or_error(path)
    if err:
        return [_v("workspace.manifest", rel, f"自述无法解析：{err}")]
    out: list[dict] = []

    if data.get("schema_version") != 1:
        out.append(_v("workspace.manifest", rel,
                      f"schema_version 应为 1，实际 {data.get('schema_version')!r}"))
    if not str(data.get("name") or "").strip():
        out.append(_v("workspace.manifest", rel, "缺 name（工作区登记名取它）"))

    entry = data.get("entry") if isinstance(data.get("entry"), dict) else {}
    product = str(entry.get("product") or "").strip()
    if not product:
        out.append(_v("workspace.manifest", rel,
                      "缺 entry.product（拉下来第一条命令跑哪个工程）"))
    elif not (skel / "kharon-manifest" / "products" / "kharon" / f"{product}.yaml").is_file():
        out.append(_v("workspace.manifest", rel,
                      f"entry.product={product!r} 在 products/kharon/ 下不存在",
                      "改成确有的产品名，或补上产品 yaml"))

    requires = data.get("requires") if isinstance(data.get("requires"), dict) else {}
    revision = str(requires.get("west_revision") or "").strip()
    if not HEX40.match(revision):
        out.append(_v("workspace.manifest", rel,
                      f"requires.west_revision={revision!r} 不是 40 位 commit",
                      "与 kharon-manifest/west.yml 的 zephyr.commit 同值"))

    west = skel / "kharon-manifest" / "west.yml"
    if west.is_file():
        west_data, west_err = _yaml_or_error(west)
        commit = ""
        if not west_err and isinstance(west_data.get("zephyr"), dict):
            commit = str(west_data["zephyr"].get("commit") or "").strip()
        if commit and revision and revision != commit:
            out.append(_v("workspace.manifest", rel,
                          f"requires.west_revision={revision[:12]}… 与 west.yml 的 commit={commit[:12]}… 不一致",
                          "两处必须同值：一次升级只改这两个位置"))
    return out


def check_west(skel: Path) -> list[dict]:
    west = skel / "kharon-manifest" / "west.yml"
    if not west.is_file():
        return [_v("west.single_platform", f"{SKELETON_REL}/kharon-manifest/west.yml", "清单不存在")]
    data, err = _yaml_or_error(west)
    rel = f"{SKELETON_REL}/kharon-manifest/west.yml"
    if err:
        return [_v("west.single_platform", rel, f"清单无法解析：{err}")]
    out: list[dict] = []

    manifest = data.get("manifest") if isinstance(data.get("manifest"), dict) else {}
    projects = manifest.get("projects") if isinstance(manifest.get("projects"), list) else []
    zephyr_entries = [p for p in projects if isinstance(p, dict) and p.get("name") == "zephyr"]
    snapshot = data.get("zephyr") if isinstance(data.get("zephyr"), dict) else {}
    commit = str(snapshot.get("commit") or "").strip()

    if len(zephyr_entries) != 1:
        out.append(_v("west.single_platform", rel,
                      f"manifest.projects 里 name=zephyr 的条目应恰好 1 条，实际 {len(zephyr_entries)}"))
    else:
        revision = str(zephyr_entries[0].get("revision") or "").strip()
        if not HEX40.match(revision):
            out.append(_v("west.single_platform", rel,
                          f"manifest.projects[zephyr].revision={revision!r} 不是 40 位 commit",
                          "钉 commit，不要用 main / master / tag"))
        if commit and revision and revision != commit:
            out.append(_v("west.single_platform", rel,
                          f"revision={revision} 与 zephyr.commit={commit} 不一致（两处必须同值）",
                          "改升级脚本或手工同步这两行"))
    if not HEX40.match(commit):
        out.append(_v("west.single_platform", rel,
                      f"zephyr.commit={commit!r} 不是 40 位 commit",
                      "平台版本必须钉到不可变 commit"))

    # pinned_modules 的闭包必须能在 projects 里查到钉定版本
    pinned = snapshot.get("pinned_modules") if isinstance(snapshot.get("pinned_modules"), list) else []
    snap_projects = data.get("projects") if isinstance(data.get("projects"), list) else []
    by_name = {str(p.get("name")): p for p in snap_projects if isinstance(p, dict)}
    for item in pinned:
        name = str(item).strip()
        entry = by_name.get(name)
        if entry is None:
            out.append(_v("west.pinned_module", rel,
                          f"pinned_modules 里的 {name} 在顶层 projects 中没有钉定条目",
                          "补一条 {name, path, revision}"))
            continue
        revision = str(entry.get("revision") or "").strip()
        if not HEX40.match(revision):
            out.append(_v("west.pinned_module", rel,
                          f"pinned 模块 {name} 的 revision={revision!r} 不是 40 位 commit"))
    for entry in snap_projects:
        if not isinstance(entry, dict):
            out.append(_v("west.single_platform", rel, f"顶层 projects 条目不是映射：{entry!r}"))
            continue
        revision = str(entry.get("revision") or "").strip()
        if revision and not HEX40.match(revision):
            out.append(_v("west.single_platform", rel,
                          f"顶层 projects[{entry.get('name')}].revision={revision!r} 不是 40 位 commit"))
    return out


def iter_apps(skel: Path) -> list[Path]:
    """``applications/<family>/<app>``；``applications/_template`` 本身就是一个工程模板。"""
    apps = skel / "applications"
    if not apps.is_dir():
        return []
    out: list[Path] = []
    for family in sorted(p for p in apps.iterdir() if p.is_dir()):
        if family.name == "_template":
            out.append(family)
            continue
        for app in sorted(p for p in family.iterdir() if p.is_dir()):
            if app.name == "src":
                continue
            out.append(app)
    return out


def check_app(app: Path, skel: Path) -> list[dict]:
    rel = app.relative_to(skel).as_posix()
    out = [_v("app.four_files", f"{SKELETON_REL}/{rel}/{name}", "工程缺四件套之一")
           for name in APP_REQUIRED if not (app / name).is_file()]

    if (app / "CMakePresets.json").is_file():
        out.append(_v("app.no_board_truth", f"{SKELETON_REL}/{rel}/CMakePresets.json",
                      "APP 内不允许 CMakePresets.json（绝对路径的旧入口）"))
    boards = app / "boards"
    if boards.is_dir():
        for sub in sorted(p for p in boards.iterdir() if p.is_dir()):
            hit = [f.name for f in sub.iterdir() if f.is_file() and BOARD_TRUTH_NAMES.match(f.name)]
            if hit:
                out.append(_v("app.no_board_truth", f"{SKELETON_REL}/{rel}/boards/{sub.name}",
                              f"APP 内出现板级真相（{', '.join(hit[:3])}）；板级只进 kharon-boards"))
    if (app / "common").is_dir():
        out.append(_v("app.no_board_truth", f"{SKELETON_REL}/{rel}/common",
                      "APP 内不允许 common/；复用能力上提到 elab-app-common"))

    for src in sorted(app.rglob("*")):
        if not src.is_file() or src.suffix.lower() not in {".c", ".h"}:
            continue
        text = _read(src)
        for macro in DEVICE_MACROS:
            if macro in text:
                out.append(_v("app.portable_source", src.relative_to(skel).as_posix(),
                              f"示例源码引用了 {macro}；示例必须换芯片照跑（差异下沉到板级）"))
        if re.search(r"#\s*if(def)?\s+.*CONFIG_SOC_", text):
            out.append(_v("app.portable_source", src.relative_to(skel).as_posix(),
                          "APP 里出现 SoC 条件编译；芯片差异应下沉到 kharon-boards / 芯片包"))
    return out


def check_products(skel: Path) -> list[dict]:
    out: list[dict] = []
    root_dir = skel / "kharon-manifest" / "products"
    products: dict[str, Path] = {}
    if root_dir.is_dir():
        for yml in sorted(root_dir.rglob("*.yaml")):
            products[yml.stem] = yml

    for stem, yml in products.items():
        rel = yml.relative_to(skel).as_posix()
        data, err = _yaml_or_error(yml)
        if err:
            out.append(_v("product.required_field", rel, f"产品 yaml 无法解析：{err}"))
            continue
        for key in PRODUCT_REQUIRED:
            if key not in data or data.get(key) in (None, "", [], {}):
                out.append(_v("product.required_field", rel, f"缺字段 {key}"))
        if str(data.get("name") or "").strip() != stem:
            out.append(_v("app.product_pairing", rel,
                          f"name={data.get('name')!r} 与文件名 {stem!r} 不一致（kharon run -p 用的就是它）"))

        expect_root = f"${{ZEPHYR_ROOT}}/applications"
        root = str(data.get("root") or "").strip()
        if root and not root.startswith(expect_root):
            out.append(_v("app.product_pairing", rel,
                          f"root={root!r} 不在 {expect_root}/<family>/<name> 之下"))
        elif root:
            app_dir = skel / root.replace("${ZEPHYR_ROOT}/", "", 1)
            if not app_dir.is_dir():
                out.append(_v("app.product_pairing", rel, f"root 指向的工程目录不存在：{root}"))
            elif app_dir.name != stem:
                out.append(_v("app.product_pairing", rel,
                              f"工程目录名 {app_dir.name!r} 与产品名 {stem!r} 不一致"))

        serial = data.get("serial") if isinstance(data.get("serial"), dict) else {}
        baud = serial.get("baud")
        if baud != PRODUCT_BAUD:
            out.append(_v("product.serial_baud", rel,
                          f"serial.baud={baud!r}；工作区约定固定 {PRODUCT_BAUD}",
                          "改 yaml，不要改每个工程"))

        monitor = data.get("monitor") if isinstance(data.get("monitor"), dict) else {}
        rules = monitor.get("close_on")
        if not isinstance(rules, list) or not rules:
            out.append(_v("product.close_on", rel,
                          "monitor.close_on 为空：monitor 会落 inconclusive，等于没有闭环判据"))
            continue
        patterns: list[str] = []
        for item in rules:
            if not isinstance(item, dict):
                out.append(_v("product.close_on", rel, f"close_on 条目不是映射：{item!r}"))
                continue
            kind = str(item.get("kind") or "regex").lower()
            text = str(item.get("pattern") or item.get("text") or "").strip()
            if kind not in RULE_KINDS:
                out.append(_v("product.close_on", rel, f"close_on kind={kind!r} 不在 {sorted(RULE_KINDS)}"))
            if not text:
                out.append(_v("product.close_on", rel, "close_on 条目缺 pattern/text"))
            patterns.append(text)
        if patterns and all(any(w in p.lower() for w in BANNER_WORDS) for p in patterns):
            out.append(_v("product.close_on", rel,
                          "close_on 只匹配启动横幅：它证明不了主循环还活着",
                          "改成心跳行（如 t=<秒> s <工程名>）"))

    for app in iter_apps(skel):
        if app.name == "_template":
            continue  # 模板不参与构建，也没有产品 yaml
        if app.name not in products:
            out.append(_v("app.product_pairing", f"{SKELETON_REL}/{app.relative_to(skel).as_posix()}",
                          "工程没有对应的产品 yaml；kharon run 找不到它",
                          f"kharon adapt --write 或手工加 products/kharon/{app.name}.yaml"))
    return out


def device_names(repo: Path, skel: Path) -> set[str]:
    """内核不该认识的具体设备名：板名 + 芯片包名（产品/工程名不算硬件事实）。"""
    names: set[str] = set()
    chips = repo / "packs" / "official" / "zephyr" / "framework" / "chips"
    if chips.is_dir():
        names.update(p.stem.lower() for p in chips.glob("*.yaml"))
    boards = skel / "kharon-boards" / "boards"
    if boards.is_dir():
        for vendor in boards.iterdir():
            if vendor.is_dir():
                names.update(p.name.lower() for p in vendor.iterdir() if p.is_dir())
    return names


def check_kernel(repo: Path, names: set[str]) -> list[dict]:
    out: list[dict] = []
    services = repo / "services"
    if not services.is_dir() or not names:
        return out
    for py in sorted(services.rglob("*.py")):
        if "__pycache__" in py.parts:
            continue
        try:
            tree = ast.parse(_read(py), filename=str(py))
        except SyntaxError as exc:
            out.append(_v("kernel.device_literal", py.relative_to(repo).as_posix(),
                          f"无法解析：{exc}"))
            continue
        for node in ast.walk(tree):
            if not isinstance(node, ast.Compare):
                continue
            for side in [node.left, *node.comparators]:
                for lit in ast.walk(side):
                    if isinstance(lit, ast.Constant) and isinstance(lit.value, str):
                        if lit.value.strip().lower() in names:
                            out.append(_v(
                                "kernel.device_literal",
                                f"{py.relative_to(repo).as_posix()}:{lit.lineno}",
                                f"内核里按具体设备名 {lit.value!r} 开分支",
                                "把差异下沉到 packs/**（芯片包）或 kharon-boards（板级）"))
    return out


# ── 文档链接 ─────────────────────────────────────────────────────────────
def _in_link_scope(rel: str) -> bool:
    posix = rel.replace("\\", "/")
    return posix in LINK_SCOPE_FILES or posix.startswith(LINK_SCOPE_DIRS)


def check_docs_links(repo: Path, paths: list[str]) -> list[dict]:
    out: list[dict] = []
    for rel in paths:
        if not rel.lower().endswith(".md") or not _in_link_scope(rel):
            continue
        target = repo / rel
        if not target.is_file():
            continue
        in_fence = False
        for lineno, line in enumerate(_read(target).splitlines(), 1):
            if FENCE.match(line):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            links = MD_LINK.findall(line) + HTML_LINK.findall(line)
            ref = MD_REF.match(line)
            if ref:
                links.append(ref.group(1))
            for link in links:
                link = link.strip()
                if not link or link.startswith(("#", "http://", "https://", "mailto:", "tel:", "data:")):
                    continue
                if link.startswith("file:") or "{{" in link or link.startswith("<"):
                    continue
                raw = unquote(link.split("#", 1)[0].split("?", 1)[0])
                if not raw:
                    continue
                base = repo if raw.startswith("/") else target.parent
                resolved = (base / raw.lstrip("/")).resolve()
                if not resolved.exists():
                    out.append(_v("docs.relative_link", f"{rel}:{lineno}",
                                  f"相对链接解析不到：{link}"))
    return out


# ── 入口 ─────────────────────────────────────────────────────────────────
def run(repo: Path, only: set[str] | None = None) -> dict:
    skel = skeleton_root(repo)
    paths = tracked_files(repo)
    violations: list[dict] = []
    skipped: list[str] = []

    def wanted(name: str) -> bool:
        return not only or name in only

    if wanted("repo.tracked_artifact") or wanted("repo.large_file") or wanted("docs.relative_link"):
        if paths is None:
            skipped.append("不是 git 仓库或没有 git：跳过入库文件类检查")
            paths = []

    if wanted("repo.tracked_artifact") and paths is not None:
        violations += check_tracked_artifacts(repo, paths)
    if wanted("repo.large_file") and paths is not None:
        violations += check_large_files(repo, paths)
    if wanted("skeleton.layout"):
        violations += check_skeleton_layout(skel)
    if wanted("west.single_platform") or wanted("west.pinned_module"):
        violations += check_west(skel)
    if wanted("workspace.manifest"):
        violations += check_workspace_manifest(skel)
    if wanted("app.four_files") or wanted("app.no_board_truth") or wanted("app.portable_source"):
        for app in iter_apps(skel):
            violations += [v for v in check_app(app, skel) if wanted(v["rule"])]
    if wanted("product.required_field") or wanted("product.serial_baud") \
            or wanted("product.close_on") or wanted("app.product_pairing"):
        violations += [v for v in check_products(skel) if wanted(v["rule"])]
    if wanted("kernel.device_literal"):
        violations += check_kernel(repo, device_names(repo, skel))
    if wanted("docs.relative_link") and paths is not None:
        violations += check_docs_links(repo, paths)

    return {"repo": str(repo), "violations": violations, "skipped": skipped}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="架构约束门禁（产物 / 平台 / 骨架 / 内核 / 文档）")
    ap.add_argument("--repo", default=str(Path(__file__).resolve().parents[1]),
                    help="仓库根（默认本脚本上一级）")
    ap.add_argument("--rule", action="append", default=None,
                    help="只跑指定规则（可重复）")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    args = ap.parse_args(argv)

    repo = Path(args.repo).resolve()
    if not repo.is_dir():
        print(f"[constraints] 仓库根不存在：{repo}", file=sys.stderr)
        return 2
    try:
        result = run(repo, set(args.rule) if args.rule else None)
    except SystemExit as exc:                     # yaml 缺失等环境错误
        print(f"[constraints] {exc}", file=sys.stderr)
        return 2

    violations = result["violations"]
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        for note in result["skipped"]:
            print(f"[constraints] 跳过：{note}")
        if not violations:
            print("[constraints] OK：产物 / 平台 / 骨架 / 内核 / 文档链接均符合约束")
        else:
            print(f"[constraints] {len(violations)} 条违规：")
            for v in violations:
                print(f"  - [{v['rule']}] {v['path']}: {v['msg']}")
                if v.get("fix"):
                    print(f"      修复：{v['fix']}")
    return 0 if not violations else 1


def _widen_stdio() -> None:
    """Windows 控制台默认 charmap 打印中文会 UnicodeEncodeError（同 app_boundary_check）。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
        except Exception:
            pass


if __name__ == "__main__":
    _widen_stdio()
    raise SystemExit(main())
