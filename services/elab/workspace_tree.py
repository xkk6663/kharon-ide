"""工作区树 —— 驾驶舱首屏的只读聚合视图。

它不是第二套事实源：板级/产品来自 ``topology``，依赖来自 provider 的
``deps`` 视图（经 ``WorkspaceRegistry``），工具版本来自主机配置与工具自身
``--version``，芯片包来自 ``Config.packs``。
这里只负责把已有事实拼成一棵 **可逐层展开的树**，并给每个节点留下
``project`` 入口 —— 前端点产品/target 后仍回到原来的驾驶舱，不复制执行链。
"""

from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from elab.core.config import Config, ElabError, Host, to_fwd
from elab.platform._winproc import proc_kwargs
from elab.topology import topology

_CACHE: dict[str, tuple[float, dict]] = {}
_CACHE_TTL_S = 300.0
_BUILD_LOCK = threading.Lock()


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _short(text: str, n: int = 54) -> str:
    text = str(text or "")
    return text if len(text) <= n else text[: n - 1] + "…"


def _node(
    node_id: str,
    label: str,
    kind: str = "group",
    *,
    subtitle: str = "",
    badge: str = "",
    status: str = "ok",
    facts: list[dict] | None = None,
    children: list[dict] | None = None,
    project: dict | None = None,
    actions: dict | None = None,
) -> dict:
    out = {
        "id": node_id,
        "label": label,
        "kind": kind,
        "subtitle": subtitle,
        "badge": badge,
        "status": status,
        "facts": [f for f in (facts or []) if str(f.get("value") or "").strip()],
        "children": children or [],
    }
    if project:
        out["project"] = project
    if actions:
        # 可执行动作（例如 `{"pull": ["hal_gigadevice"]}`）：树只描述"缺什么、能做什么"，
        # 真正执行仍走 /api/workspace/modules/pull —— 前端按这个字段决定要不要给按钮。
        out["actions"] = actions
    return out


def _fact(label: str, value: str) -> dict:
    return {"label": label, "value": _short(value, 70)}


def _run_version(argv: list[str], timeout: int = 4) -> str:
    """跑一次 ``--version``；只取第一行，失败返回空串。"""
    if not argv or not argv[0]:
        return ""
    exe = argv[0]
    if exe != "python" and not Path(exe).is_file():
        return ""
    try:
        proc = subprocess.run(
            argv, capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=timeout, **proc_kwargs(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    text = (proc.stdout or proc.stderr or "").strip()
    for line in text.splitlines():
        if line.strip():
            return line.strip()[:120]
    return ""


def _compact_version(text: str) -> str:
    """从 `cmake version 3.30.2` / `West version: v1.5.0` 里抽版本号。"""
    m = re.search(r"(\d+\.\d+(?:\.\d+)?)", text or "")
    return m.group(1) if m else (text or "")


def _zephyr_version(root: Path) -> str:
    text = _read(root / "zephyr" / "VERSION")
    vals = {}
    for key in ("VERSION_MAJOR", "VERSION_MINOR", "PATCHLEVEL"):
        m = re.search(rf"^{key}\s*=\s*(\d+)", text, re.M)
        if m:
            vals[key] = m.group(1)
    if not vals:
        return ""
    extra = re.search(r"^EXTRAVERSION\s*=\s*(.*)$", text, re.M)
    tail = (extra.group(1).strip() if extra else "")
    base = ".".join(vals.get(k, "0") for k in ("VERSION_MAJOR", "VERSION_MINOR", "PATCHLEVEL"))
    return base + tail


def _sdk_from_disk(cfg: Config) -> str:
    """host 配置里没写 SDK 时，去磁盘上把**已装好的** SDK 找出来。

    为什么需要：SDK 常常是用户自己装过一次（``%USERPROFILE%\\zephyr-sdk-1.0.1``）
    或 IDE 的 ``.deps`` 拉过，但 ``kharon.local.yaml`` 里没登记。此时树里报「缺失」
    是假警报 —— 构建用的是 provider 环境里的 SDK，两边应该看到同一份事实。

    顺序：``ZEPHYR_SDK_INSTALL_DIR`` → ``<IDE>/.deps/zephyr-sdk`` → 用户目录下
    版本号最大的 ``zephyr-sdk-*``（多版本共存时取新的）。
    """
    cands: list[Path] = []
    env_dir = os.environ.get("ZEPHYR_SDK_INSTALL_DIR") or ""
    if env_dir:
        cands.append(Path(env_dir))
    cands.append(Path(cfg.root) / ".deps" / "zephyr-sdk")
    home = Path(os.environ.get("USERPROFILE") or os.path.expanduser("~"))
    try:
        cands += sorted((p for p in home.glob("zephyr-sdk-*") if p.is_dir()),
                        key=lambda p: p.name, reverse=True)
    except OSError:
        pass
    for p in cands:
        # 判据：有 sdk_version 或 gnu/ 目录（工具链根），避免把半截目录认成 SDK。
        if p.is_dir() and ((p / "sdk_version").is_file() or (p / "gnu").is_dir()):
            return str(p)
    return ""


def _sdk(cfg: Config, host: Host) -> tuple[str, str, str]:
    """→ ``(SDK 根, 版本, 来源)``；来源用于区分"host 声明"与"磁盘扫描"。"""
    gdb = host.tool("gdb_zephyr_arm") or host.tool("gdb_zephyr_riscv")
    sdk = ""
    source = ""
    if gdb:
        # <sdk>/gnu/<toolchain>/bin/<gdb>
        p = Path(gdb)
        if len(p.parents) >= 4:
            sdk = str(p.parents[3])
            source = "host 声明"
    raw = ((cfg.host.get("tools") or {}).get("zephyr") or {}).get("sdk")
    if not sdk and raw:
        try:
            sdk = cfg.resolve(str(raw), cfg.root_ctx())
        except Exception:                              # noqa: BLE001
            sdk = str(raw)
        source = "host 声明"
    if not sdk:
        sdk = _sdk_from_disk(cfg)
        if sdk:
            source = "磁盘扫描"
    version = _read(Path(sdk) / "sdk_version").strip() if sdk else ""
    return to_fwd(sdk), version, (source or ("未发现" if not sdk else "host 声明"))


def _workspace_deps(cfg: Config, root: Path) -> list[dict]:
    """工作区依赖清单 —— 来自 provider 的 ``deps`` 视图（核心不认识 west）。

    provider 不可用时返回空表：首屏宁可少一块「依赖」，也不能整页报错。
    """
    from elab.workspaces.registry import WorkspaceRegistry

    try:
        reg = WorkspaceRegistry(cfg)
        ws = reg.discover(to_fwd(root))
        if ws is None:
            return []
        return list((reg.view(ws.id, "deps") or {}).get("modules") or [])
    except ElabError:
        return []


def _west_python(cfg: Config) -> str:
    """当前工作区的 python（host 声明 → IDE 自带 venv → PATH ``python``）。

    这里只给**候选**，不验证能否 import west —— 调用方本来就会跑
    ``-m west --version`` 并把结果展示出来，验证一次就够。
    """
    host = Host(cfg)
    explicit = host.tool("west_python")
    if explicit:
        return explicit
    exe = "Scripts/python.exe" if host.is_windows else "bin/python"
    for cand in (Path(cfg.root) / ".deps" / "venv" / exe,
                 Path(cfg.root) / ".venv" / exe):
        if cand.is_file():
            return to_fwd(cand)
    return "python"


def _environment(cfg: Config) -> dict:
    host = Host(cfg)
    west_py = _west_python(cfg)
    sdk, sdk_ver, sdk_src = _sdk(cfg, host)
    arm_gcc = ""
    xtensa_gcc = ""
    riscv_gcc = ""
    if sdk:
        root = Path(sdk) / "gnu"
        xtensa_prefix = "xtensa-espressif_esp32s3_zephyr-elf"
        arm_gcc = str(root / "arm-zephyr-eabi" / "bin" / "arm-zephyr-eabi-gcc.exe")
        xtensa_gcc = str(root / "xtensa-espressif_esp32s3_zephyr-elf" / "bin"
                         / f"{xtensa_prefix}-gcc.exe")
        riscv_gcc = str(root / "riscv64-zephyr-elf" / "bin" / "riscv64-zephyr-elf-gcc.exe")
        arm_gcc = arm_gcc if Path(arm_gcc).is_file() else ""
        xtensa_gcc = xtensa_gcc if Path(xtensa_gcc).is_file() else ""
        riscv_gcc = riscv_gcc if Path(riscv_gcc).is_file() else ""
    arm_gdb = host.tool("gdb_zephyr_arm")
    xtensa_gdb = host.tool("gdb_zephyr_xtensa")
    riscv_gdb = host.tool("gdb_zephyr_riscv")
    if sdk:
        root = Path(sdk) / "gnu"
        if not (arm_gdb and Path(arm_gdb).is_file()):
            arm_gdb = str(root / "arm-zephyr-eabi" / "bin" / "arm-zephyr-eabi-gdb.exe")
        if not (xtensa_gdb and Path(xtensa_gdb).is_file()):
            xtensa_gdb = str(root / "xtensa-espressif_esp32s3_zephyr-elf" / "bin"
                             / "xtensa-espressif_esp32s3_zephyr-elf-gdb.exe")
        if not (riscv_gdb and Path(riscv_gdb).is_file()):
            riscv_gdb = str(root / "riscv64-zephyr-elf" / "bin" / "riscv64-zephyr-elf-gdb.exe")
    cmake = host.cmake
    ninja = host.ninja
    openocd = host.tool("openocd")
    openocd_esp32 = host.tool("openocd_esp32")
    ccache = host.tool("ccache")

    # 各架构的 --version 都是独立子进程；并行只等最慢那条。
    jobs = {
        "west": [west_py, "-m", "west", "--version"] if west_py else [],
        "python": [west_py, "--version"] if west_py else [],
        "cmake": [cmake, "--version"] if cmake else [],
        "ninja": [ninja, "--version"] if ninja else [],
        "openocd": [openocd, "--version"] if openocd else [],
        "openocd_esp32": [openocd_esp32, "--version"] if openocd_esp32 else [],
        "ccache": [ccache, "--version"] if ccache else [],
        "gcc_arm": [arm_gcc, "--version"] if arm_gcc else [],
        "gdb_arm": [arm_gdb, "--version"] if arm_gdb else [],
        "gcc_xtensa": [xtensa_gcc, "--version"] if xtensa_gcc else [],
        "gdb_xtensa": [xtensa_gdb, "--version"] if xtensa_gdb else [],
        "gcc_riscv": [riscv_gcc, "--version"] if riscv_gcc else [],
        "gdb_riscv": [riscv_gdb, "--version"] if riscv_gdb else [],
    }
    with ThreadPoolExecutor(max_workers=min(6, len(jobs))) as ex:
        futures = {k: ex.submit(_run_version, argv) for k, argv in jobs.items()}
        versions = {k: f.result() for k, f in futures.items()}
    # 同时拉起太多 .exe 时 Windows 偶发空输出；空的那条串行补一次。
    for k, v in list(versions.items()):
        if not v:
            versions[k] = _run_version(jobs[k], timeout=6)
    return {
        "west_python": to_fwd(west_py),
        "west": versions["west"],
        "python": versions["python"],
        "cmake": versions["cmake"],
        "ninja": versions["ninja"],
        "openocd": versions["openocd"],
        "openocd_esp32": versions["openocd_esp32"],
        "ccache": versions["ccache"],
        "gcc": versions["gcc_arm"],
        "gdb": versions["gdb_arm"],
        "gcc_arm": versions["gcc_arm"],
        "gdb_arm": versions["gdb_arm"],
        "gcc_xtensa": versions["gcc_xtensa"],
        "gdb_xtensa": versions["gdb_xtensa"],
        "gcc_riscv": versions["gcc_riscv"],
        "gdb_riscv": versions["gdb_riscv"],
        "sdk": sdk,
        "sdk_version": sdk_ver,
        "sdk_source": sdk_src,
        "gcc_path": to_fwd(arm_gcc),
        "gdb_path": to_fwd(arm_gdb),
        "gcc_xtensa_path": to_fwd(xtensa_gcc),
        "gdb_xtensa_path": to_fwd(xtensa_gdb),
        "gcc_riscv_path": to_fwd(riscv_gcc),
        "gdb_riscv_path": to_fwd(riscv_gdb),
        "openocd_path": to_fwd(openocd),
        "openocd_esp32_path": to_fwd(openocd_esp32),
        "ccache_path": to_fwd(ccache),
    }


def _tool_nodes(cfg: Config, env: dict) -> list[dict]:
    host = Host(cfg)

    def tool(node_id: str, label: str, version: str, path: str, note: str = "") -> dict:
        exists = bool(path) and Path(path).exists()
        return _node(
            node_id, label, "tool",
            subtitle=version or "版本未检测到",
            badge="就绪" if exists else "缺失",
            status="ok" if exists else "missing",
            facts=[_fact("版本", version or "—"), _fact("路径", path), _fact("说明", note)],
        )

    return [
        tool("tool-sdk", "Zephyr SDK", f"SDK {env['sdk_version']}" if env["sdk_version"] else "",
             env["sdk"], f"交叉工具链根目录 · 来源 {env.get('sdk_source') or '—'}"),
        tool("tool-west", "west", env["west"], env["west_python"], "工作区/依赖管理器"),
        tool("tool-cmake", "CMake", env["cmake"], host.cmake, "构建系统"),
        tool("tool-ninja", "Ninja", env["ninja"], host.ninja, "构建后端"),
        tool("tool-python", "Python", env["python"], env["west_python"], "west 运行解释器"),
        tool("tool-openocd", "OpenOCD", env["openocd"], host.tool("openocd"), "烧录 / 调试"),
        tool("tool-gcc", "arm-zephyr-eabi-gcc", env["gcc"], env["gcc_path"], "ARM 交叉编译器"),
        tool("tool-gdb", "arm-zephyr-eabi-gdb", env["gdb"], env["gdb_path"], "GDB 调试器"),
    ]


def _arch_of(core: str) -> str:
    c = (core or "").lower()
    if "xtensa" in c:
        return "xtensa"
    if "risc" in c:
        return "riscv"
    return "arm"


def _tool_nodes_for_core(cfg: Config, env: dict, core: str, vendor_slug: str,
                         prefix: str = "") -> list[dict]:
    """单颗芯片实际会用到的工具链；不再把 ARM 工具链套到 Xtensa/RISC-V 上。"""
    def tool(node_id: str, label: str, version: str, path: str, note: str = "") -> dict:
        exists = bool(path) and Path(path).exists()
        return _node(
            f"{prefix}:{node_id}" if prefix else node_id, label, "tool",
            subtitle=version or "版本未检测到",
            badge="就绪" if exists else "缺失",
            status="ok" if exists else "missing",
            facts=[_fact("版本", version or "—"), _fact("路径", path), _fact("说明", note)],
        )

    arch = _arch_of(core)
    if arch == "xtensa":
        gcc_label = "xtensa-espressif_esp32s3-zephyr-elf-gcc"
        gdb_label = "xtensa-espressif_esp32s3-zephyr-elf-gdb"
        gcc_ver, gcc_path = env.get("gcc_xtensa", ""), env.get("gcc_xtensa_path", "")
        gdb_ver, gdb_path = env.get("gdb_xtensa", ""), env.get("gdb_xtensa_path", "")
    elif arch == "riscv":
        gcc_label = "riscv64-zephyr-elf-gcc"
        gdb_label = "riscv64-zephyr-elf-gdb"
        gcc_ver, gcc_path = env.get("gcc_riscv", ""), env.get("gcc_riscv_path", "")
        gdb_ver, gdb_path = env.get("gdb_riscv", ""), env.get("gdb_riscv_path", "")
    else:
        gcc_label = "arm-zephyr-eabi-gcc"
        gdb_label = "arm-zephyr-eabi-gdb"
        gcc_ver, gcc_path = env.get("gcc_arm", ""), env.get("gcc_path", "")
        gdb_ver, gdb_path = env.get("gdb_arm", ""), env.get("gdb_path", "")

    if vendor_slug == "espressif":
        ocd_label, ocd_ver, ocd_path = "OpenOCD (ESP32)", env.get("openocd_esp32", ""), env.get("openocd_esp32_path", "")
    else:
        ocd_label, ocd_ver, ocd_path = "OpenOCD", env.get("openocd", ""), env.get("openocd_path", "")

    return [
        tool("tool-sdk", "Zephyr SDK", f"SDK {env['sdk_version']}" if env["sdk_version"] else "",
             env["sdk"], f"交叉工具链根目录 · 来源 {env.get('sdk_source') or '—'}"),
        tool("tool-gcc", gcc_label, gcc_ver, gcc_path, f"{arch} 交叉编译器"),
        tool("tool-gdb", gdb_label, gdb_ver, gdb_path, f"{arch} 调试器"),
        tool("tool-openocd", ocd_label, ocd_ver, ocd_path, "烧录 / 调试"),
        tool("tool-west", "west", env["west"], env["west_python"], "工作区/依赖管理器"),
        tool("tool-cmake", "CMake", env["cmake"], Host(cfg).cmake, "构建系统"),
        tool("tool-ninja", "Ninja", env["ninja"], Host(cfg).ninja, "构建后端"),
        tool("tool-python", "Python", env["python"], env["west_python"], "west 运行解释器"),
        tool("tool-ccache", "ccache", env["ccache"], env["ccache_path"], "编译缓存"),
    ]


def _module_group(name: str) -> str:
    n = name.lower()
    if n in ("manifest", "zephyr"):
        return "核心"
    if n.startswith("hal_"):
        return "HAL / SoC"
    if any(k in n for k in ("cmsis", "mbedtls", "tf-", "psa", "tinycrypt")):
        return "安全 / CMSIS"
    if any(k in n for k in ("littlefs", "fatfs", "lvgl", "lib", "open-amp",
                            "nanopb", "zcbor", "hostap", "openthread", "lora",
                            "mctp", "sbc", "lc3", "dhara", "picolibc")):
        return "协议 / 组件"
    return "其他"


def _module_leaf(m: dict, prefix: str = "module") -> dict:
    name = str(m.get("name") or "")
    present = bool(m.get("present"))
    rev = str(m.get("revision") or "")
    return _node(
        f"{prefix}:{name}", name, "module",
        subtitle=str(m.get("path") or ""),
        badge="已拉取" if present else "未拉取",
        status="ok" if present else "missing",
        facts=[_fact("revision", rev[:12] if rev else "—"),
               _fact("path", str(m.get("path") or ""))],
        # 未拉取的模块带上"可以拉"的事实：前端据此给「拉取」按钮，
        # 拉取仍走 /api/workspace/modules/pull（按需，不触发全量 west update）。
        actions=None if present else {"pull": name},
    )


def _module_nodes(mods: list[dict]) -> list[dict]:
    groups: dict[str, list[dict]] = {}
    for m in mods:
        name = str(m.get("name") or "")
        if not name:
            continue
        child = _module_leaf(m)
        groups.setdefault(_module_group(name), []).append(child)
    order = ["核心", "HAL / SoC", "安全 / CMSIS", "协议 / 组件", "其他"]
    out = []
    for g in order:
        if g not in groups:
            continue
        kids = sorted(groups[g], key=lambda x: x["label"])
        ready = sum(1 for x in kids if x["status"] == "ok")
        out.append(_node(
            f"modules:{g}", g, "group",
            subtitle=f"{len(kids)} 个 west 项目",
            # ★ 口径：缺 ≠ 坏。west 清单里 71 个项目是**上游全集**，缺的那些是别的
            #   厂商的 HAL，用不到就不该拉（按需取用）。
            badge=f"就位 {ready} · 缺 {len(kids) - ready}",
            children=kids,
        ))
    return out


def _pack_nodes(cfg: Config, chips: list[dict]) -> list[dict]:
    active = (cfg.active_pack or {}).get("name") if cfg.active_pack else ""
    out = []
    for name, rec in sorted(cfg.packs.items()):
        man = rec.get("manifest") or {}
        is_overlay = man.get("overlay") is True
        mine = [c for c in chips if str(c.get("pack") or "") == name]
        badge = "当前启用" if name == active else ("overlay" if is_overlay else "已安装")
        kids = [
            _node(
                f"pack:{name}:{c.get('id')}",
                str(c.get("part") or c.get("id") or ""),
                "chip",
                subtitle=f"{c.get('core') or '—'} · {c.get('target') or ''}",
                badge=str(c.get("id") or ""),
                status="ok",
                facts=[_fact("chip id", str(c.get("id") or "")),
                       _fact("target", str(c.get("target") or "")),
                       _fact("pack", name)],
            )
            for c in sorted(mine, key=lambda x: str(x.get("id") or ""))
        ]
        out.append(_node(
            f"pack:{name}", name, "pack",
            subtitle=str(man.get("description") or ""),
            badge=badge,
            status="active" if name == active else ("overlay" if is_overlay else "ok"),
            facts=[_fact("版本", str(man.get("version") or "")),
                   _fact("状态", str(man.get("status") or "")),
                   _fact("芯片", f"{len(mine)} 个"),
                   _fact("路径", str(rec.get("dir") or ""))],
            children=kids,
        ))
    return out


def _board_nodes(topo: dict) -> list[dict]:
    chips_by_board: dict[str, list[dict]] = {}
    for c in topo.get("chips") or []:
        chips_by_board.setdefault(str(c.get("board") or ""), []).append(c)

    out = []
    for b in topo.get("boards") or []:
        bid = str(b.get("id") or "")
        kids = []
        for c in sorted(chips_by_board.get(bid, []), key=lambda x: str(x.get("id") or "")):
            local = str(c.get("pack") or "").endswith("/local")
            kids.append(_node(
                f"board:{bid}:chip:{c.get('id')}", str(c.get("part") or c.get("id") or ""),
                "chip",
                subtitle=f"{c.get('core') or '—'} · {c.get('target') or ''}",
                badge="本地描述" if local else str(c.get("pack") or ""),
                status="overlay" if local else "ok",
                facts=[_fact("chip id", str(c.get("id") or "")),
                       _fact("target", str(c.get("target") or "")),
                       _fact("pack", str(c.get("pack") or ""))],
            ))
        dts = b.get("dts") or {}
        out.append(_node(
            f"board:{bid}", bid, "board",
            subtitle=f"{b.get('vendor') or '—'} · {', '.join(b.get('socs') or []) or 'SoC 未声明'}",
            badge="自研板" if b.get("source") == "kharon" else "上游板",
            status="ok",
            facts=[_fact("console", str(dts.get("console") or "—")),
                   _fact("aliases", " · ".join((dts.get("aliases") or [])[:4])),
                   _fact("板级文件", f"{len(b.get('files') or [])} 个")],
            children=kids,
        ))
    return out


def _product_nodes(topo: dict, cards: list[dict] | None) -> list[dict]:
    by_name = {str(c.get("name") or ""): c for c in (cards or [])}
    out = []
    for p in topo.get("products") or []:
        name = str(p.get("name") or "")
        card = by_name.get(name) or {}
        targets = p.get("targets") or []
        tids = []
        for t in targets:
            tid = str(t.get("target") or "")
            tids.append(tid)
        default_tid = str(card.get("target") or (tids[0] if tids else ""))
        kids = []
        for t in targets:
            tid = str(t.get("target") or "")
            work = ""
            if tid == default_tid:
                work = str(card.get("work_dir") or "")
            built = bool((card.get("derived") or {}).get("built")) and tid == default_tid
            kids.append(_node(
                f"product:{name}:target:{tid or 'default'}",
                tid or "default",
                "target",
                subtitle=f"{t.get('chip') or '—'} · {t.get('board_target') or t.get('board') or ''}",
                badge="已构建" if built else "未构建",
                status="ok" if built else "idle",
                facts=[_fact("chip", str(t.get("chip") or "")),
                       _fact("board target", str(t.get("board_target") or "")),
                       _fact("APP", str(t.get("app") or "")),
                       _fact("work_dir", work)],
                project={"name": name, "target": tid},
            ))
        out.append(_node(
            f"product:{name}", name, "product",
            subtitle=f"{len(targets)} target · {p.get('archetype') or '—'}",
            badge="已构建" if (card.get("derived") or {}).get("built") else "未构建",
            status="ok" if (card.get("derived") or {}).get("built") else "idle",
            facts=[_fact("root", str(p.get("root") or "")),
                   _fact("manifest", str(p.get("yaml") or "")),
                   _fact("默认 target", default_tid or "default")],
            children=kids,
            project={"name": name, "target": default_tid},
        ))
    return out


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-") or "other"


def _part_label(part: str) -> str:
    p = str(part or "")
    low = p.lower()
    if low.startswith("nrf"):
        return "nRF" + p[3:]
    if low.startswith("stm32") or p.upper().startswith("ESP"):
        return p.upper()
    return p or "未声明芯片"


def _vendor_of(part: str, board_vendor: str = "") -> tuple[str, str]:
    p = str(part or "").upper()
    if p.startswith("ESP"):
        return "espressif", "Espressif 乐鑫"
    if p.startswith("STM32") or p.startswith("STM8"):
        return "st", "STMicroelectronics 意法半导体"
    if p.startswith("NRF"):
        return "nordic", "Nordic Semiconductor"
    if p.startswith(("RP2040", "RP2350")):
        return "raspberrypi", "Raspberry Pi"
    if p.startswith(("MIMXRT", "MK")):
        return "nxp", "NXP 恩智浦"
    if p.startswith(("SAMD", "SAME", "SAMG")):
        return "microchip", "Microchip"
    b = str(board_vendor or "").lower()
    if b == "espressif":
        return "espressif", "Espressif 乐鑫"
    if b == "st":
        return "st", "STMicroelectronics 意法半导体"
    return "other", "其他 / 未声明厂商"


def _family_of(part: str) -> str:
    p = str(part or "").upper()
    m = re.match(r"STM32([A-Z])(\d)", p)
    if m:
        return f"STM32{m.group(1)}{m.group(2)} 系列"
    m = re.match(r"NRF(\d{2})", p)
    if m:
        return f"nRF{m.group(1)} 系列"
    m = re.match(r"ESP32-?([A-Z]\d+)", p)
    if m:
        return f"ESP32-{m.group(1)} 系列"
    if p.startswith("ESP32"):
        return "ESP32 系列"
    return _part_label(part)


def _hal_modules_for(part: str, core: str) -> list[str]:
    p = str(part or "").upper()
    if p.startswith("ESP"):
        # ESP32 的 Xtensa 支持在 Zephyr 树内 + hal_espressif，不依赖 west 的
        # hal_xtensa 模块；把它列进来会误报「未拉取」。
        return ["hal_espressif"]
    if p.startswith("STM32"):
        return ["hal_stm32", "cmsis_6"]
    if p.startswith("NRF"):
        return ["hal_nordic", "cmsis_6"]
    return []


def _chip_index(topo: dict) -> list[dict]:
    boards = {str(b.get("id") or ""): b for b in topo.get("boards") or []}
    out = []
    for c in topo.get("chips") or []:
        cid = str(c.get("id") or "")
        part = str(c.get("part") or cid)
        board = str(c.get("board") or cid)
        meta = boards.get(board) or {}
        vendor_slug, vendor_label = _vendor_of(part, str(meta.get("vendor") or ""))
        out.append({
            "id": cid,
            "part": part,
            "part_label": _part_label(part),
            "family": _family_of(part),
            "vendor_slug": vendor_slug,
            "vendor_label": vendor_label,
            "core": str(c.get("core") or ""),
            "target": str(c.get("target") or ""),
            "board": board,
            "pack": str(c.get("pack") or ""),
            "board_meta": meta,
        })
    return out


def _product_nodes_scoped(topo: dict, cards: list[dict] | None, scope: str,
                          keep_target, include_no_targets: bool = False) -> list[dict]:
    """同一产品按 target 的 chip 分到不同芯片分支；点产品仍回原驾驶舱。"""
    by_name = {str(c.get("name") or ""): c for c in (cards or [])}
    out = []
    for p in topo.get("products") or []:
        name = str(p.get("name") or "")
        card = by_name.get(name) or {}
        all_targets = p.get("targets") or []
        targets = [t for t in all_targets if keep_target(t)]
        if not targets:
            if not (include_no_targets and not all_targets):
                continue
        tids = [str(t.get("target") or "") for t in targets]
        default_tid = str(card.get("target") or (tids[0] if tids else ""))
        entry_tid = default_tid if default_tid in tids else (tids[0] if tids else "")
        built_any = False
        kids = []
        for t in targets:
            tid = str(t.get("target") or "")
            built = bool((card.get("derived") or {}).get("built")) and tid == default_tid
            built_any = built_any or built
            work = str(card.get("work_dir") or "") if tid == default_tid else ""
            kid = _node(
                f"{scope}:product:{name}:target:{tid or 'default'}",
                tid or "default",
                "target",
                subtitle=f"{t.get('chip') or '—'} · {t.get('board_target') or t.get('board') or ''}",
                badge="已构建" if built else "未构建",
                status="ok" if built else "idle",
                facts=[_fact("chip", str(t.get("chip") or "")),
                       _fact("board target", str(t.get("board_target") or "")),
                       _fact("APP", str(t.get("app") or "")),
                       _fact("work_dir", work)],
                project={"name": name, "target": tid},
            )
            kids.append(kid)
        out.append(_node(
            f"{scope}:product:{name}", name, "product",
            subtitle=f"{len(targets)} target · {p.get('archetype') or '—'}",
            badge="已构建" if built_any else "未构建",
            status="ok" if built_any else "idle",
            facts=[_fact("root", str(p.get("root") or "")),
                   _fact("manifest", str(p.get("yaml") or "")),
                   _fact("进入 target", entry_tid or "default")],
            children=kids,
            project={"name": name, "target": entry_tid},
        ))
    return out


def _pack_leaf(cfg: Config, name: str, scope: str) -> dict | None:
    rec = (cfg.packs or {}).get(name)
    if not rec:
        return None
    man = rec.get("manifest") or {}
    active = str((cfg.active_pack or {}).get("name") or "")
    is_overlay = man.get("overlay") is True
    badge = "当前启用" if name == active else ("overlay" if is_overlay else "已安装")
    return _node(
        f"{scope}:pack:{name}", name, "pack",
        subtitle=str(man.get("description") or ""),
        badge=badge,
        status="active" if name == active else ("overlay" if is_overlay else "ok"),
        facts=[_fact("版本", str(man.get("version") or "")),
               _fact("状态", str(man.get("status") or "")),
               _fact("路径", str(rec.get("dir") or ""))],
    )


def _packs_group_for(records: list[dict], cfg: Config, scope: str) -> dict:
    names = sorted({str(r.get("pack") or "") for r in records if r.get("pack")})
    leaves = [x for x in (_pack_leaf(cfg, n, scope) for n in names) if x]
    return _node(
        f"{scope}:packs", "适配包", "group",
        subtitle="这颗芯片由哪些适配包装配",
        badge=f"{len(leaves)} 包",
        children=leaves,
    )


def _board_meta_node(rec: dict, scope: str) -> dict:
    b = rec.get("board_meta") or {}
    dts = b.get("dts") or {}
    source = str(b.get("source") or "")
    badge = "自研板" if source == "kharon" else ("上游板" if source else "芯片描述")
    facts = [
        _fact("target", rec["target"]),
        _fact("core", rec["core"] or "—"),
        _fact("console", str(dts.get("console") or "—")),
        _fact("aliases", " · ".join((dts.get("aliases") or [])[:4])),
        _fact("板级文件", f"{len(b.get('files') or [])} 个" if b else "—"),
        _fact("board.yml", str(b.get("board_yml") or "—")),
    ]
    return _node(
        f"{scope}:board:{rec['board']}", rec["board"], "board",
        subtitle=f"{b.get('vendor') or rec['vendor_label']} · {rec['target']}",
        badge=badge,
        status="ok",
        facts=facts,
    )


def _chip_environment_node(recs: list[dict], cfg: Config, modules: list[dict],
                           env: dict, zver: str, zrev: str, scope: str) -> dict:
    first = recs[0]
    wanted = _hal_modules_for(first["part"], first["core"])
    by_name = {str(m.get("name") or ""): m for m in modules}
    hal_kids = []
    for name in wanted:
        m = by_name.get(name)
        if m:
            hal_kids.append(_module_leaf(m, f"{scope}:env:hal"))
        else:
            hal_kids.append(_node(
                f"{scope}:env:hal:{name}", name, "module",
                subtitle="west 清单中未找到", badge="缺失", status="missing",
            ))
    missing_hal = [str(k["label"]) for k in hal_kids if k["status"] == "missing"]
    hal_group = _node(
        f"{scope}:env:hal", "厂商 HAL / CMSIS", "group",
        subtitle=f"{first['part']} 实际需要的上游模块",
        badge=(f"就位 {len(hal_kids) - len(missing_hal)} · 缺 {len(missing_hal)}"
               if hal_kids else "无上游 HAL 依赖"),
        facts=([_fact("可补齐", "点节点上的「拉取」：只取这一个模块的钉定 commit")]
               if missing_hal else None),
        children=hal_kids,
        actions={"pull": missing_hal} if missing_hal else None,
    )
    board_kids = [_board_meta_node(r, f"{scope}:env") for r in recs]
    board_group = _node(
        f"{scope}:env:boards", "板级支持", "group",
        subtitle="同一芯片型号下的实际板卡",
        badge=f"{len(board_kids)} 板",
        children=board_kids,
    )
    zephyr = _node(
        f"{scope}:env:zephyr", "Zephyr 内核", "core",
        subtitle=f"v{zver} · {zrev[:12] if zrev else '—'}",
        badge=f"v{zver}" if zver else "版本未知",
        status="ok",
        facts=[_fact("版本", zver or "—"),
               _fact("revision", zrev[:12] if zrev else "—"),
               _fact("路径", to_fwd(Path(cfg.workspace_root) / "zephyr"))],
    )
    host = _node(
        f"{scope}:env:host", "主机环境", "tool",
        subtitle=f"{str(cfg.host.get('host', {}).get('os') or '—')} · profile {cfg.host_selection.get('profile') or '—'}",
        badge="就绪",
        facts=[_fact("OS", str(cfg.host.get("host", {}).get("os") or "—")),
               _fact("host profile", to_fwd(cfg.host_path)),
               _fact("west python", str(env.get("west_python") or "")),
               _fact("ccache", env.get("ccache") or "—")],
    )
    return _node(
        f"{scope}:env", "环境依赖", "env",
        subtitle="Zephyr 内核 + 厂商 HAL + 板级支持 + 主机环境",
        badge=f"{len(wanted)} 个 HAL",
        children=[zephyr, hal_group, board_group, host],
    )


def _chip_toolchain_node(recs: list[dict], cfg: Config, env: dict, scope: str) -> dict:
    first = recs[0]
    arch = _arch_of(first["core"])
    tools = _tool_nodes_for_core(cfg, env, first["core"], first["vendor_slug"], prefix=scope)
    return _node(
        f"{scope}:toolchain", "工具链", "toolchain",
        subtitle=f"{arch} 编译 / 调试 / 烧录链，版本来自各工具 --version",
        badge=f"{len(tools)} 项",
        children=tools,
    )


def _chip_node(recs: list[dict], cfg: Config, topo: dict, cards: list[dict] | None,
               modules: list[dict], env: dict, zver: str, zrev: str,
               vendor_slug: str, family: str) -> dict:
    first = recs[0]
    scope = f"chip:{vendor_slug}:{_slug(first['part'])}"
    chip_ids = {r["id"] for r in recs}
    projects = _product_nodes_scoped(
        topo, cards, scope,
        lambda t: str(t.get("chip") or "") in chip_ids,
    )
    projects_group = _node(
        f"{scope}:projects", "项目", "projects",
        subtitle=f"target 指向 {first['part']} 的产品",
        badge=f"{len(projects)} 项目",
        children=projects,
    )
    env_node = _chip_environment_node(recs, cfg, modules, env, zver, zrev, scope)
    toolchain = _chip_toolchain_node(recs, cfg, env, scope)
    packs = _packs_group_for(recs, cfg, scope)
    cores = " / ".join(sorted({r["core"] for r in recs if r["core"]}))
    targets = " · ".join(sorted({r["target"] for r in recs if r["target"]}))
    board_names = " · ".join(sorted({r["board"] for r in recs if r["board"]}))
    return _node(
        scope, first["part_label"], "part",
        subtitle=f"{cores or '内核未声明'} · {len(recs)} 板 · {len(projects)} 项目",
        badge=f"{len(recs)} 板",
        status="ok",
        facts=[_fact("厂商", first["vendor_label"]),
               _fact("系列", family),
               _fact("内核", cores or "—"),
               _fact("target", targets or "—"),
               _fact("板卡", board_names or "—")],
        children=[projects_group, env_node, toolchain, packs],
    )


def _chip_hierarchy(cfg: Config, topo: dict, cards: list[dict] | None,
                    modules: list[dict], env: dict, zver: str, zrev: str) -> tuple[dict, int]:
    records = _chip_index(topo)
    groups: dict[str, list[dict]] = {}
    labels: dict[str, str] = {}
    for r in records:
        groups.setdefault(r["vendor_slug"], []).append(r)
        labels[r["vendor_slug"]] = r["vendor_label"]

    priority = {"espressif": 0, "st": 1, "nordic": 2}
    vendor_nodes = []
    part_count = 0
    for slug in sorted(groups, key=lambda s: (priority.get(s, 50), s)):
        recs = groups[slug]
        fam_map: dict[str, list[dict]] = {}
        for r in recs:
            fam_map.setdefault(r["family"], []).append(r)
        family_nodes = []
        for family in sorted(fam_map):
            part_map: dict[str, list[dict]] = {}
            for r in fam_map[family]:
                part_map.setdefault(r["part"], []).append(r)
            part_nodes = [
                _chip_node(part_recs, cfg, topo, cards, modules, env, zver, zrev, slug, family)
                for _part, part_recs in sorted(part_map.items(), key=lambda kv: _part_label(kv[0]))
            ]
            part_count += len(part_nodes)
            cores = sorted({r["core"] for r in fam_map[family] if r["core"]})
            family_nodes.append(_node(
                f"family:{slug}:{_slug(family)}", family, "family",
                subtitle=f"{' / '.join(cores) or '内核未声明'} · {len(part_nodes)} 个芯片型号",
                badge=f"{len(part_nodes)} 型号",
                facts=[_fact("厂商", labels[slug]),
                       _fact("系列", family),
                       _fact("内核", " / ".join(cores) or "—"),
                       _fact("芯片描述", f"{len(fam_map[family])} 个")],
                children=part_nodes,
            ))
        vendor_nodes.append(_node(
            f"vendor:{slug}", labels[slug], "vendor",
            subtitle=f"{len(family_nodes)} 个系列 · {len(recs)} 个芯片描述",
            badge=f"{len(recs)} 芯片",
            facts=[_fact("厂商", labels[slug]),
                   _fact("系列", f"{len(family_nodes)} 个"),
                   _fact("芯片描述", f"{len(recs)} 个"),
                   _fact("板卡", f"{len({r['board'] for r in recs})} 块")],
            children=family_nodes,
        ))

    assigned = {r["id"] for r in records}
    unassigned = _product_nodes_scoped(
        topo, cards, "vendor:unassigned",
        lambda t: str(t.get("chip") or "") not in assigned,
        include_no_targets=True,
    )
    if unassigned:
        vendor_nodes.append(_node(
            "vendor:unassigned", "未归属芯片", "vendor",
            subtitle="target 的芯片不在已安装适配包里",
            badge=f"{len(unassigned)} 项目",
            facts=[_fact("说明", "没有芯片描述 / 适配包，暂不推断厂商")],
            children=[
                _node("vendor:unassigned:projects", "项目", "projects",
                      subtitle="待补芯片描述或适配包", badge=f"{len(unassigned)} 项目",
                      children=unassigned),
            ],
        ))

    real_vendors = len([n for n in vendor_nodes if n["id"] != "vendor:unassigned"])
    return _node(
        "vendors", "芯片厂商", "group",
        subtitle="厂商 → 系列 → 芯片型号 → 项目 / 环境依赖 / 工具链 / 适配包",
        badge=f"{real_vendors} 厂商 · {part_count} 型号",
        children=vendor_nodes,
    ), part_count


def _project_cards(cfg: Config, cards: list[dict] | None,
                   cards_fn=None) -> list[dict]:
    """工程卡片：优先用调用方给的，其次用调用方注入的取数函数。

    “项目卡片”的实现在 cockpit（工具层），服务层**不许**反向 import（架构测试
    ``test_business_layer_does_not_import_tool_layer`` 守这条）。所以这里只留一个
    注入点：驾驶舱传 ``cards_fn=project_cards``，服务层自己永远不 import cockpit。
    两者都没给就退化为空列表 —— 树里只有清单事实，没有构建状态。
    """
    if cards is not None:
        return cards
    if cards_fn is None:
        return []
    return (cards_fn(cfg) or {}).get("projects") or []


def _build_unccached(cfg: Config, cards: list[dict] | None,
                     cards_fn=None) -> dict:
    root = Path(cfg.workspace_root)
    # 四块事实互不依赖：拓扑 / 项目卡片 / west 依赖 / 工具版本并行取，
    # 把首屏从 ~9s 压到最慢的 west list（~5s）。
    with ThreadPoolExecutor(max_workers=4) as ex:
        f_topo = ex.submit(topology, cfg)
        f_cards = ex.submit(_project_cards, cfg, cards, cards_fn)
        f_modules = ex.submit(_workspace_deps, cfg, root)
        f_env = ex.submit(_environment, cfg)
        topo = f_topo.result()
        card_list = f_cards.result()
        modules = f_modules.result()
        env = f_env.result()
    chips = topo.get("chips") or []
    zver = _zephyr_version(root)
    zrev = next((str(m.get("revision") or "") for m in modules if m.get("name") == "zephyr"), "")

    pack_nodes = _pack_nodes(cfg, chips)
    module_nodes = _module_nodes(modules)
    tool_nodes = _tool_nodes(cfg, env)
    vendors, part_count = _chip_hierarchy(
        cfg, topo, card_list, modules, env, zver, zrev,
    )

    core = _node(
        "shared:core", "Zephyr 内核", "core",
        subtitle=to_fwd(root / "zephyr"),
        badge=f"v{zver}" if zver else "版本未知",
        status="ok",
        facts=[_fact("版本", zver or "—"),
               _fact("revision", zrev[:12] if zrev else "—"),
               _fact("ZEPHYR_BASE", to_fwd(root / "zephyr")),
               _fact("west 工作区", to_fwd(root))],
    )
    present_modules = sum(1 for m in modules if m.get("present"))
    modules_group = _node(
        "shared:modules", "全部 west 依赖", "group",
        subtitle="west list 的实际项目；**缺的不是故障**——上游 71 个项目里只有这颗芯片要用的才拉",
        badge=f"就位 {present_modules} · 缺 {len(modules) - present_modules}（按需拉取）",
        children=module_nodes,
    )
    tools_group = _node(
        "shared:tools", "全量工具链", "group",
        subtitle="版本来自各工具自身 --version；路径来自 host 配置",
        badge=f"{len(tool_nodes)} 项",
        facts=[
            _fact("Zephyr SDK", env["sdk_version"] or "—"),
            _fact("west", _compact_version(env["west"]) or "—"),
            _fact("CMake", _compact_version(env["cmake"]) or "—"),
            _fact("Ninja", _compact_version(env["ninja"]) or "—"),
            _fact("Python", _compact_version(env["python"]) or "—"),
        ],
        children=tool_nodes,
    )
    packs_group = _node(
        "shared:packs", "芯片适配包总览", "group",
        subtitle="active + overlay；单芯片视图里会再次挂到对应型号下",
        badge=f"{len(pack_nodes)} 包",
        children=pack_nodes,
    )
    workspace_group = _node(
        "shared:config", "工作区配置", "group",
        subtitle="事实源与当前启用状态",
        facts=[_fact("ELAB_HOST", str(cfg.host_selection.get("profile") or "—")),
               _fact("IDE_ROOT", to_fwd(cfg.root)),
               _fact("WORKSPACE_ROOT", to_fwd(root)),
               _fact("active pack", str((cfg.active_pack or {}).get("name") or "—")),
               _fact("host profile", to_fwd(cfg.host_path))],
        status="ok",
    )
    shared = _node(
        "shared", "共享工作区", "group",
        subtitle="内核 / 全部 west 依赖 / 全量工具链 / 适配包总览 / 工作区配置",
        badge="公共事实源",
        children=[core, modules_group, tools_group, packs_group, workspace_group],
    )

    vendor_count = sum(1 for n in vendors["children"] if n["id"] != "vendor:unassigned")
    return {
        "root": {
            "label": root.name or "zephyr-workspace",
            "path": to_fwd(root),
            "ide_root": to_fwd(cfg.root),
            "version": zver,
            "revision": zrev,
        },
        "stats": {
            "vendors": vendor_count,
            "parts": part_count,
            "boards": len(topo.get("boards") or []),
            "products": len(topo.get("products") or []),
            "chips": len(chips),
            "modules": len(modules),
            "packs": len(pack_nodes),
            "tools": len(tool_nodes),
        },
        "environment": env,
        "tree": [vendors, shared],
    }


def workspace_tree(cfg: Config, cards: list[dict] | None = None,
                   refresh: bool = False, cards_fn=None) -> dict:
    """工作区树（5 分钟缓存；``refresh=True`` 强制重建，不轮询）。

    服务端启动时会预热点一次，浏览器首屏通常直接命中；项目/芯片变化后
    前端「刷新」按钮带 ``refresh=1`` 绕过缓存。

    ``cards_fn``：工程卡片的取数函数（由驾驶舱注入 ``project_cards``），
    服务层自己不 import 工具层。
    """
    key = str(cfg.root)
    if not refresh:
        hit = _CACHE.get(key)
        if hit and time.time() - hit[0] < _CACHE_TTL_S:
            return hit[1]
    # 预热点和首屏请求可能同时到；用锁保证只重建一次，后到者拿缓存。
    with _BUILD_LOCK:
        if not refresh:
            hit = _CACHE.get(key)
            if hit and time.time() - hit[0] < _CACHE_TTL_S:
                return hit[1]
        data = _build_unccached(cfg, cards, cards_fn)
        _CACHE[key] = (time.time(), data)
        return data


def invalidate() -> None:
    """丢弃工作区树缓存（``west update`` 拉完模块后调用）。"""
    _CACHE.clear()
