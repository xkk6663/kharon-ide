"""elab.ensure —— 从 Zephyr board 事实自动配齐芯片描述、产品与环境。

设计口径
--------
- **board 是唯一事实源**：board.yml / <board>.yaml / board.cmake 决定 target、
  SoC、架构与可用 runner；这里只做确定性映射，不猜物理探针。
- **自动生成的芯片放 overlay 包**：``packs/installed/zephyr/local``（manifest
  标 ``overlay: true``）。它不参与 active.json 的“一次只启用一套”语义，却会被
  ``Config.chips`` 始终叠加进来 —— 既不污染官方 ``zephyr/framework`` 的内容
  哈希，又能被 GUI / adapt / 产品固定包直接使用。
- **plan / apply 分离**：``--plan`` 只读；``--apply`` 才写盘；``--install-tools``
  是独立开关，只有显式开启才跑 ``west update`` / ``west sdk install``。
- **不伪造工具链**：OpenOCD / SDK 缺失只报事实与安装命令，不凭空声称可用。

对外主要入口
------------
    plan(cfg, board=..., app=..., product=..., probe=..., force=False)
    apply(cfg, board=..., app=..., product=..., probe=..., force=False,
          install_tools=False, log=print)
    scan(cfg)                     # 所有 board 三分类
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from elab.core import _yaml
from elab.core.config import Config, ElabError, Host, to_fwd
from elab.platform import pkg
from elab.platform import westws

LOCAL_PACK = "zephyr/local"
LOCAL_PACK_VENDOR = "zephyr"
LOCAL_PACK_PLATFORM = "local"
GENERATED_MARK = "generated-by: kharon chip ensure"

#: board.cmake 里 runner 的优先级：能走 Kharon 自己的 openocd 链就优先走，
#: 其次是 west flash 原生支持的常见 runner。顺序只影响“默认选谁”，不改变
#: 用户显式 ``--probe`` / 产品里的 runner 覆盖。
_RUNNER_ORDER = (
    "openocd", "jlink", "pyocd", "uf2", "dfu-util",
    "stm32cubeprogrammer", "esp32", "nrfjprog", "mdb", "dediprog",
)

#: SoC 关键字 → OpenOCD target 脚本。只收“脚本名稳定且本机常见”的系列；
#: 未知系列不硬猜，交给人工（三分类里的 manual）。
_OPENOCD_TARGETS = (
    ("stm32g4", "target/stm32g4x.cfg"),
    ("stm32g0", "target/stm32g0x.cfg"),
    ("stm32f0", "target/stm32f0x.cfg"),
    ("stm32f1", "target/stm32f1x.cfg"),
    ("stm32f2", "target/stm32f2x.cfg"),
    ("stm32f3", "target/stm32f3x.cfg"),
    ("stm32f4", "target/stm32f4x.cfg"),
    ("stm32f7", "target/stm32f7x.cfg"),
    ("stm32l0", "target/stm32l0.cfg"),
    ("stm32l1", "target/stm32l1.cfg"),
    ("stm32l4", "target/stm32l4x.cfg"),
    ("stm32l5", "target/stm32l5x.cfg"),
    ("stm32h5", "target/stm32h5x.cfg"),
    ("stm32h7", "target/stm32h7x.cfg"),
    ("stm32u5", "target/stm32u5x.cfg"),
    ("stm32wb", "target/stm32wbx.cfg"),
    ("stm32wl", "target/stm32wlx.cfg"),
    ("nrf9160", "target/nrf9160.cfg"),
    ("nrf5340", "target/nrf5340.cfg"),
    ("nrf52", "target/nrf52.cfg"),
    ("nrf51", "target/nrf51.cfg"),
    ("rp2040", "target/rp2040.cfg"),
    ("esp32s3", "target/esp32s3.cfg"),
    ("esp32s2", "target/esp32s2.cfg"),
    ("esp32c3", "target/esp32c3.cfg"),
    ("esp32c6", "target/esp32c6.cfg"),
    ("esp32", "target/esp32.cfg"),
)

_CORE_BY_SOC = (
    ("m33", "Cortex-M33"),
    ("m55", "Cortex-M55"),
    ("m85", "Cortex-M85"),
    ("m7", "Cortex-M7"),
    ("m4", "Cortex-M4F"),
    ("m3", "Cortex-M3"),
    ("m23", "Cortex-M23"),
    ("m0", "Cortex-M0+"),
)

_DEBUG_KEYS = {
    "arm": ("gdb_zephyr_arm", "addr2line_zephyr_arm"),
    "riscv": ("gdb_zephyr_riscv", "addr2line_zephyr_riscv"),
    "xtensa": ("gdb_zephyr_xtensa", "addr2line_zephyr_xtensa"),
    "x86": ("gdb", "addr2line"),
    "arc": ("gdb", "addr2line"),
}


@dataclass
class BoardFacts:
    name: str
    target: str
    vendor: str
    soc: str
    arch: str
    board_dir: str
    board_yml: str
    board_yaml: str
    board_cmake: str
    runners: list[str] = field(default_factory=list)
    variants: list[str] = field(default_factory=list)
    ram_kb: int = 0
    flash_kb: int = 0
    source: str = ""

    def to_dict(self) -> dict:
        return dict(self.__dict__)


# ── 小工具 ────────────────────────────────────────────────────────
def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _load_board_yml(path: Path) -> dict:
    """读 board.yml；优先 ``_yaml``，失败时用专门的行解析兜底。

    Zephyr 里确实存在 ``socs:`` 下直接两空格 ``- name`` 的写法，而 IDE 的
    极简 YAML 解析器只支持更常见的缩进；这里不能让这种板子被静默漏掉。
    """
    try:
        data = _yaml.load_file(path)
        if isinstance(data, dict):
            return data
    except Exception:                                  # noqa: BLE001
        pass

    lines: list[tuple[int, str]] = []
    for raw in _read(path).splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        lines.append((len(raw) - len(raw.lstrip(" ")), raw.strip()))

    board: dict = {"socs": []}
    in_board = False
    socs_indent: int | None = None
    variant_indent: int | None = None
    cur_soc: dict | None = None
    for indent, body in lines:
        if body == "board:":
            in_board = True
            continue
        if not in_board:
            continue
        if body == "socs:":
            socs_indent = indent
            variant_indent = None
            continue
        if socs_indent is None:
            if body.startswith("name:") and "name" not in board:
                board["name"] = body.split(":", 1)[1].strip().strip("'\"")
            elif body.startswith("vendor:") and "vendor" not in board:
                board["vendor"] = body.split(":", 1)[1].strip().strip("'\"")
            continue
        if indent < socs_indent:
            break
        if body == "variants:":
            variant_indent = indent
            continue
        m = re.match(r"-\s*name:\s*(.+)$", body)
        if not m:
            if body.startswith("name:") and cur_soc is not None:
                # 兼容 `- name` 被拆成两行（少见）
                cur_soc.setdefault("name", body.split(":", 1)[1].strip().strip("'\""))
            continue
        name = m.group(1).strip().strip("'\"")
        if (cur_soc is None or variant_indent is None
                or indent < variant_indent):
            cur_soc = {"name": name, "variants": []}
            board["socs"].append(cur_soc)
            variant_indent = None
        else:
            cur_soc.setdefault("variants", []).append({"name": name})
    return {"board": board}


def _rel(ws: Path, p: Path) -> str:
    try:
        return to_fwd(p.relative_to(ws))
    except ValueError:
        return to_fwd(p)


def _expr(ws: Path, p: Path) -> str:
    try:
        return "${ZEPHYR_ROOT}/" + to_fwd(p.relative_to(ws))
    except ValueError:
        return to_fwd(p)


def _pack_dir(cfg: Config) -> Path:
    return Path(cfg.root) / "packs" / "installed" / "zephyr" / "local"


def _products_dir(cfg: Config, ns: str = "kharon") -> Path:
    """产品登记目录。

    ``kharon`` = 我们随仓分发的示例工程；``user`` = 用户自建工程。
    分区只体现在**目录**上：``Config.projects`` 是 ``rglob``，内核零改动就能发现
    两层（见 core/config.py 的工程发现），所以"用户工程"不需要第二套机制。
    """
    return cfg.workspace_root / "kharon-manifest" / "products" / (ns or "kharon")


def _workspace_projects(cfg: Config) -> list[Path]:
    """工作区里的项目根（zephyr + 已拉取的 west 模块 + 我们自己的板级模块）。

    ``kharon-boards`` 2026-12-03 起不再是 west project（并进根仓），west 的 module
    列表里查不到它；但它是**我们真的适配过**的板所在的模块（bluepill / korvo /
    esp32s31 …）。不扫它，``chip resolve`` 就只能看见上游板，遇到"只有我们做过
    适配的板"会直接报"工作区里没有该 board" —— 所以这里按目录把它补进来。
    """
    ws = cfg.workspace_root
    out: list[Path] = []
    base = ws / "zephyr"
    if base.is_dir():
        out.append(base)
    try:
        for mod in westws._modules(cfg, workspace=str(ws)):
            if not mod.get("present"):
                continue
            p = Path(mod.get("path") or "")
            full = p if p.is_absolute() else ws / p
            if full.is_dir() and full not in out:
                out.append(full)
    except Exception:                                  # noqa: BLE001
        pass
    own_boards = ws / "kharon-boards"
    if own_boards.is_dir() and own_boards not in out:
        out.append(own_boards)
    return out


def _board_index(cfg: Config) -> dict[str, list[dict]]:
    """扫描工作区内的 ``boards/**/board.yml``，建立 name → 候选列表。"""
    out: dict[str, list[dict]] = {}
    for project in _workspace_projects(cfg):
        boards = project / "boards"
        if not boards.is_dir():
            continue
        for yml in boards.glob("*/*/board.yml"):
            try:
                man = _load_board_yml(yml) or {}
            except Exception:                          # noqa: BLE001
                continue
            board = man.get("board") or {}
            if not isinstance(board, dict):
                continue
            name = str(board.get("name") or yml.parent.name).strip()
            if name:
                out.setdefault(name, []).append({
                    "dir": yml.parent,
                    "board_yml": yml,
                    "manifest": board,
                    "source": project.name,
                })
    return out


def _board_cmake_runners(text: str) -> list[str]:
    found: list[str] = []
    for m in re.finditer(r"include\s*\(\s*[^)]*?/([A-Za-z0-9_\-]+)\.board\.cmake", text):
        raw = m.group(1)
        runner = raw.split("-")[0]
        if runner not in found:
            found.append(runner)
    for m in re.finditer(r"board_runner_args\s*\(\s*([A-Za-z0-9_\-]+)", text):
        runner = m.group(1)
        if runner not in found:
            found.append(runner)
    return found


def _pick_runner(runners: list[str]) -> str:
    for want in _RUNNER_ORDER:
        if want in runners:
            return want
    return ""


def _openocd_target(soc: str, board: str) -> str:
    hay = f"{soc} {board}".lower()
    for key, cfg in _OPENOCD_TARGETS:
        if key in hay:
            return cfg
    return ""


def _core_name(arch: str, soc: str) -> str:
    a = (arch or "").lower()
    if a in ("riscv", "riscv32", "riscv64"):
        return "RISC-V"
    if a in ("xtensa",):
        return "Xtensa"
    s = (soc or "").lower()
    # STM32 的系列号比裸 "m3"/"m4" 子串可靠（`stm32` 本身含 "m3"，不能直接匹配）。
    if s.startswith("stm32"):
        if any(k in s for k in ("f0", "l0", "g0")):
            return "Cortex-M0+"
        if any(k in s for k in ("f1", "f2", "l1")):
            return "Cortex-M3"
        if any(k in s for k in ("f3", "f4", "l4", "g4", "wb", "wl")):
            return "Cortex-M4F"
        if any(k in s for k in ("f7", "h7")):
            return "Cortex-M7"
        if any(k in s for k in ("l5", "u5", "h5")):
            return "Cortex-M33"
    if "nrf91" in s or "nrf53" in s:
        return "Cortex-M33"
    if "nrf52" in s:
        return "Cortex-M4F"
    if "rp2040" in s:
        return "Cortex-M0+"
    for key, name in _CORE_BY_SOC:
        if key in s:
            return name
    return ""


def _normalize_board(board: str) -> str:
    return str(board or "").strip().strip("/")


def _variant_target(board: str, manifest: dict, requested: str) -> tuple[str, list[str]]:
    """返回 (target, 所有变体 target)。Zephyr 的变体写作 board/soc/variant。"""
    if requested.count("/") >= 2:
        return requested, [requested]
    variants: list[str] = []
    for soc in manifest.get("socs") or []:
        if not isinstance(soc, dict):
            continue
        sname = str(soc.get("name") or "").strip()
        for v in soc.get("variants") or []:
            if isinstance(v, dict) and v.get("name"):
                variants.append(f"{board}/{sname}/{v['name']}")
    if requested.count("/") == 1:
        # 用户给了 board/variant（两段）：补上 SoC
        _, tail = requested.split("/", 1)
        for v in variants:
            if v.endswith("/" + tail):
                return v, variants
    return (variants[0] if variants else board), variants


def probe_board(cfg: Config, board: str) -> BoardFacts:
    """按 board 名/完整 target 查工作区事实；找不到抛 ElabError。"""
    raw = _normalize_board(board)
    if not raw:
        raise ElabError("缺少 board（如 nucleo_g431rb 或 promicro_nrf52840/nrf52840/uf2）")
    base = raw.split("/", 1)[0]
    candidates = _board_index(cfg).get(base) or []
    if not candidates:
        raise ElabError(
            f"工作区里没有 board {base!r}：先确认 west 工作区已拉取该 board 所在模块"
            f"（kharon ws --modules），或检查板名拼写")
    # zephyr 主树优先；同为 zephyr 时取路径最短的（避免重复镜像）。
    candidates.sort(key=lambda c: (c["source"] != "zephyr", len(str(c["dir"]))))
    hit = candidates[0]
    d: Path = hit["dir"]
    man: dict = hit["manifest"]
    yml = d / f"{base}.yaml"
    if not yml.is_file():
        found = sorted(d.glob("*.yaml"))
        yml = found[0] if found else Path("")
    facts = {}
    if yml and yml.is_file():
        try:
            facts = _yaml.load_file(yml) or {}
        except Exception:                              # noqa: BLE001
            facts = {}
    cmake = d / "board.cmake"
    runners = _board_cmake_runners(_read(cmake))
    target, variants = _variant_target(base, man, raw)
    soc = ""
    socs = man.get("socs") or []
    if socs and isinstance(socs[0], dict):
        soc = str(socs[0].get("name") or "")
    arch = str(facts.get("arch") or "")
    if not arch:
        # board.yml 没有 arch；从 SoC 家族粗判，仅用于选择调试键。
        low = (soc or base).lower()
        if "riscv" in low or "esp32c" in low:
            arch = "riscv"
        elif "esp32s3" in low or "esp32s2" in low or "esp32" in low:
            arch = "xtensa"
        else:
            arch = "arm"
    return BoardFacts(
        name=base,
        target=target,
        vendor=str(man.get("vendor") or facts.get("vendor") or ""),
        soc=soc,
        arch=arch,
        board_dir=to_fwd(d),
        board_yml=to_fwd(hit["board_yml"]),
        board_yaml=to_fwd(yml) if yml else "",
        board_cmake=to_fwd(cmake) if cmake.is_file() else "",
        runners=runners,
        variants=variants,
        ram_kb=int(facts.get("ram") or 0),
        flash_kb=int(facts.get("flash") or 0),
        source=str(hit["source"]),
    )


def _existing_chip(cfg: Config, cid: str) -> dict | None:
    return cfg.all_chips.get(cid)


def _pack_text() -> str:
    return f"""# packs/installed/zephyr/local/pack.yaml
#
# 由 `kharon chip ensure` 自动维护的本地 overlay 包。
# 只放“从 Zephyr board 事实自动生成的芯片描述”，不复制官方包内容。
# overlay: true 表示它会被 Config.chips 始终叠加，但不参与 active.json 的
# “一次只启用一套”语义，也不会污染 zephyr/framework 的内容哈希。

schema_version: 1
name: zephyr/local
vendor: zephyr
platform: local
version: 0.1.0
license: Apache-2.0
status: community
overlay: true
description: Kharon 本地自动生成芯片描述（board-as-chip overlay）

requires:
  kernel_api: ">=1 <2"
  schema_version: 1
"""


def _chip_text(f: BoardFacts, runner: str, oc_target: str) -> str:
    core = _core_name(f.arch, f.soc)
    lines = [
        f"# packs/installed/zephyr/local/chips/{f.name}.yaml",
        f"# {GENERATED_MARK}",
        "# 事实来源：Zephyr board.yml / board yaml / board.cmake。",
        "",
        f"id: {f.name}",
        "vendor: zephyr",
        "platform: local",
        f"part: {f.soc or f.name}",
        f"target: {f.target}",
    ]
    if core:
        lines.append(f"core_name: {core}")
    lines += ["", "serial:", "  baud: 115200", ""]
    if runner == "openocd" and oc_target:
        gdb, addr = _DEBUG_KEYS.get(f.arch.lower(), _DEBUG_KEYS["arm"])
        oc_key = "openocd_esp32" if f.vendor.lower() in ("espressif", "esp") else "openocd"
        cfg_rel = f"kharon-boards/boards/{f.vendor or 'unknown'}/{f.name}/support/openocd.cfg"
        lines += ["debug:"]
        if f.vendor.lower() in ("espressif", "esp"):
            lines.append("  backend: esp-idf")
        lines += [
            f"  gdb_key: {gdb}",
            f"  addr2line_key: {addr}",
            f"  openocd_key: {oc_key}",
            f"  openocd_config: {cfg_rel}",
            f"  device: {f.soc or f.name}",
            "",
        ]
    lines += ["flash:", f"  runner: {runner}"]
    return "\n".join(lines) + "\n"


def _openocd_text(f: BoardFacts, oc_target: str) -> str:
    lines = [
        f"# kharon-boards/boards/{f.vendor or 'unknown'}/{f.name}/support/openocd.cfg",
        f"# {GENERATED_MARK}",
        "# CMSIS-DAP + SWD；target 脚本由 board SoC 家族推定。",
        "",
        "source [find interface/cmsis-dap.cfg]",
        "transport select swd",
        f"source [find {oc_target}]",
        "reset_config none",
    ]
    return "\n".join(lines) + "\n"


def _product_text(cfg: Config, f: BoardFacts, name: str, app: Path,
                  probe: str, chip_pack: str, ns: str = "kharon") -> str:
    root = _expr(cfg.workspace_root, app)
    work = "${ZEPHYR_ROOT}/build/" + name
    lines = [
        f"# products/{ns or 'kharon'}/{name}.yaml —— 由 `kharon chip ensure` 生成",
        f"# {GENERATED_MARK}",
        f"# board target: {f.target}；芯片描述: {chip_pack}/{f.name}.yaml",
        "",
        f"name: {name}",
        f"root: {root}",
        f"pack: {chip_pack}",
        f"chip: {f.name}",
        "archetype: zephyr",
        "provider: zephyr/west@>=1 <2",
        "",
        "build:",
        "  kind: cmake",
        "  source: ${root}/CMakeLists.txt",
        f"  work_dir: {work}",
        "",
        "artifacts:",
        f"  elf: ${{work_dir}}/zephyr/zephyr.elf",
        f"  bin: ${{work_dir}}/zephyr/zephyr.bin",
        f"  hex: ${{work_dir}}/zephyr/zephyr.hex",
        f"  map: ${{work_dir}}/zephyr/zephyr.map",
        "",
    ]
    if probe:
        lines += ["debug:", f"  probe: {probe}", ""]
    lines += [
        "serial:",
        "  port: auto",
        "  baud: 115200",
        "  reconnect: { enabled: true, min_ms: 200, max_ms: 5000, max_attempts: 0 }",
        "",
        "monitor:",
        "  # ★ 闭环判据：骨架 main.c 每秒打一行 `[tick] uptime=N ms`，认它才算主循环活着。",
        "  close_on:",
        '    - { kind: regex, pattern: "uptime=[0-9]+ ms" }',
        "  fail_on:",
        '    - { kind: regex, pattern: "FATAL ERROR|ASSERTION FAIL|Unhandled kernel exception" }',
        "  idle_timeout_s: 30",
    ]
    return "\n".join(lines) + "\n"


def _sdk_info(cfg: Config) -> dict:
    host = Host(cfg)
    raw = (cfg.host.get("tools") or {}).get("zephyr") or {}
    sdk_raw = raw.get("sdk") if isinstance(raw, dict) else ""
    sdk = ""
    if sdk_raw:
        try:
            sdk = cfg.resolve(str(sdk_raw), cfg.root_ctx())
        except Exception:                              # noqa: BLE001
            sdk = str(sdk_raw)
    gdb = host.tool("gdb_zephyr_arm") or host.tool("gdb_zephyr_riscv")
    return {
        "path": to_fwd(sdk) if sdk else "",
        "ok": bool((sdk and Path(sdk).is_dir()) or (gdb and Path(gdb).is_file())),
        "gdb": gdb,
    }


def _toolchain_for(arch: str, vendor: str) -> str:
    a = (arch or "").lower()
    v = (vendor or "").lower()
    if a.startswith("riscv"):
        return "riscv64-zephyr-elf"
    if a.startswith("xtensa") or v in ("espressif", "esp"):
        return "xtensa-espressif_esp32s3_zephyr-elf"
    if a.startswith("arc"):
        return "arc-zephyr-elf"
    if a.startswith("x86"):
        return "x86_64-zephyr-elf"
    return "arm-zephyr-eabi"


def _required_modules(f: BoardFacts) -> list[str]:
    """board 架构/厂商真正需要的 west 模块（不把可选模块算成阻断）。"""
    hay = f"{f.soc} {f.name} {f.vendor}".lower()
    out: list[str] = []
    if any(k in hay for k in ("stm32", " st ", "stm32")):
        out.append("hal_stm32")
    if "nrf" in hay:
        out.append("hal_nordic")
    if "esp32" in hay or f.vendor.lower() in ("espressif", "esp"):
        out.append("hal_espressif")
    if "rp2040" in hay or "rpi_pico" in hay:
        out.append("hal_rpi_pico")
    if "sam" in hay or "atmel" in hay:
        out.append("hal_atmel")
    if "nxp" in hay or "imx" in hay or "lpc" in hay:
        out.append("hal_nxp")
    if "renesas" in hay or "ra_" in hay:
        out.append("hal_renesas")
    if "gd32" in hay or "gigadevice" in hay:
        out.append("hal_gigadevice")
    if "silabs" in hay or "efr32" in hay:
        out.append("hal_silabs")
    if "ambiq" in hay or "apollo" in hay:
        out.append("hal_ambiq")
    if "infineon" in hay or "cy8" in hay:
        out.append("hal_infineon")
    if "microchip" in hay or "pic32" in hay:
        out.append("hal_microchip")
    if "wch" in hay or "ch32" in hay:
        out.append("hal_wch")
    if "ti_" in hay or "cc13" in hay or "cc26" in hay:
        out.append("hal_ti")
    if f.arch.lower().startswith("xtensa"):
        out.append("hal_xtensa")
    return out


def _modules_info(cfg: Config, f: BoardFacts) -> dict:
    mods = westws._modules(cfg, workspace=str(cfg.workspace_root))
    present = {m.get("name"): bool(m.get("present")) for m in mods}
    required = _required_modules(f)
    missing_required = [n for n in required if not present.get(n, False)]
    missing_optional = [m.get("name") for m in mods
                        if not m.get("present") and m.get("name") not in required]
    return {"total": len(mods), "required": required,
            "missing": missing_required,
            "missing_optional": missing_optional}


def _west_env(cfg: Config) -> dict:
    env = dict(os.environ)
    base = (cfg.host.get("tools") or {}).get("zephyr", {}).get("base")
    if base:
        try:
            env["ZEPHYR_BASE"] = cfg.resolve(str(base), cfg.root_ctx())
        except Exception:                              # noqa: BLE001
            pass
    return env


def _run(cmd: list[str], *, cwd: Path, env: dict, timeout: int,
         log=print) -> dict:
    log("[ensure] $ " + " ".join(str(c) for c in cmd))
    try:
        proc = subprocess.run(
            cmd, cwd=str(cwd), env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"ok": False, "returncode": -1, "error": str(exc), "tail": ""}
    tail = "\n".join((proc.stdout or "").splitlines()[-20:]
                     + (proc.stderr or "").splitlines()[-20:])
    return {"ok": proc.returncode == 0, "returncode": proc.returncode,
            "tail": tail}


#: west 拒绝"按项目名更新"时的原文标记。Zephyr 的厂商 HAL 全部来自 zephyr 自己
#: west.yml 的 ``import``，而 west 1.5 只允许对**清单里直接写出**的项目单拉：
#:   FATAL ERROR: refusing to update project: hal_gigadevice
#:   It or they were resolved via project imports. Only plain "west update" can…
#: 裸 ``west update`` 是全量（本机 71 个项目、约 1.1G），与"按需取用"背道而驰。
#: 对外公开：工作区树的「拉取」按钮也用这条判据（elab.workspace_modules）。
IMPORT_REFUSAL = "resolved via project imports"
#: 兼容旧名（内部调用点仍用 ``_IMPORT_REFUSAL``）
_IMPORT_REFUSAL = IMPORT_REFUSAL

#: ``west list`` 的输出分隔符（tab：路径里可能有空格，但不会有 tab）
_LIST_FMT = "{name}\t{url}\t{revision}\t{path}"


def _run_out(cmd: list[str], *, cwd, env: dict, timeout: int,
             log=print) -> tuple[int, str]:
    """跑一条命令并**保留完整输出**（``_run`` 只回最后 20 行，解析清单不够用）。"""
    log("[ensure] $ " + " ".join(str(c) for c in cmd))
    try:
        proc = subprocess.run(
            cmd, cwd=str(cwd), env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return -1, str(exc)
    return proc.returncode, (proc.stdout or "") + (proc.stderr or "")


def manifest_facts(cfg: Config, env: dict, west_py: str,
                   log=print) -> dict[str, dict]:
    """``west list`` → ``{name: {url, revision, path}}``，**含 import 进来的项目**。"""
    rc, text = _run_out([west_py, "-m", "west", "list", "-f", _LIST_FMT],
                        cwd=cfg.workspace_root, env=env, timeout=180, log=log)
    out: dict[str, dict] = {}
    if rc != 0:
        return out
    for line in text.splitlines():
        parts = line.rstrip("\r\n").split("\t")
        if len(parts) < 4 or not parts[0]:
            continue
        out[parts[0]] = {"url": parts[1].strip(), "revision": parts[2].strip(),
                         "path": parts[3].strip()}
    return out


def fetch_pinned_modules(cfg: Config, names: list[str], env: dict, west_py: str,
                         log=print) -> dict:
    """按清单里的**钉定 commit** 只取这几个模块（import 项目的按需通路）。

    等价于 west 对单个项目做的事：init → 加 remote → 取那个 commit → 检出，
    有子模块就一并初始化。不碰别的项目，也不写 manifest-rev（下一次 ``west
    update`` 会照常接管）。

    对外公开：工作区树的「拉取」按钮（``elab.workspace_modules.pull_module``）
    也要走同一条通路，否则对 import 模块必然被 west 拒绝。
    """
    facts = manifest_facts(cfg, env, west_py, log=log)
    if not facts:
        return {"ok": False, "returncode": -1,
                "tail": "读不到 west 清单（west list 失败）"}
    done: list[str] = []
    bad: list[str] = []
    tails: list[str] = []
    for name in names:
        info = facts.get(name)
        if not info or not info["url"]:
            bad.append(f"{name}（清单里没有 url）")
            continue
        dest = Path(cfg.workspace_root) / info["path"]
        rev = info["revision"]
        created_here = not dest.exists()
        dest.mkdir(parents=True, exist_ok=True)
        cmds: list[list[str]] = []
        if not (dest / ".git").exists():
            cmds += [["git", "init", "-q", "."],
                     ["git", "remote", "add", "origin", info["url"]]]
        # ① 先按 commit 浅取（大多数宿主允许直接取 SHA）
        cmds += [["git", "fetch", "--depth", "1", "origin", rev],
                 ["git", "checkout", "-q", "FETCH_HEAD"]]
        rc = 0
        for one in cmds:
            rc, text = _run_out(one, cwd=dest, env=env, timeout=3600, log=log)
            if rc != 0:
                break
        if rc != 0:
            # ② 宿主不允许按 SHA 取时退回"取全部分支 + 检出该 commit"
            for one in (["git", "fetch", "origin", rev],
                        ["git", "checkout", "-q", rev]):
                rc, text = _run_out(one, cwd=dest, env=env, timeout=3600, log=log)
                if rc != 0:
                    break
        if rc == 0 and (dest / ".gitmodules").is_file():
            rc, text = _run_out(["git", "submodule", "update", "--init",
                                 "--recursive"], cwd=dest, env=env,
                                timeout=3600, log=log)
        if rc == 0:
            done.append(f"{name}@{rev[:8]}")
        else:
            bad.append(f"{name}（{rev[:8]}）")
            tails.append(f"{name}: {text.strip()[-400:]}")
            # ★ 取失败就把自己刚建的空目录收掉：否则"目录存在"会被上层
            #   （westws._modules / 工作区树）读成"已拉取"，用户看到假绿。
            if created_here:
                try:
                    shutil.rmtree(dest, ignore_errors=True)
                except OSError:
                    pass
    return {"ok": not bad, "returncode": 0 if not bad else 1,
            "tail": "\n".join(tails)[-2000:] or ("已按钉定 commit 取：" + "、".join(done)),
            "fetched": done, "failed": bad}



def _write(path: Path, text: str, *, force: bool, marker: str) -> dict:
    existed = path.exists()
    if existed:
        cur = _read(path)
        if cur == text:
            return {"path": to_fwd(path), "status": "identical", "written": False}
        if marker not in cur and not force:
            return {"path": to_fwd(path), "status": "hand-edited", "written": False,
                    "reason": "文件没有生成标记（视为人工接管），用 --force 覆盖"}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return {"path": to_fwd(path), "status": "updated" if existed else "written",
            "written": True}


def _product_name(f: BoardFacts, product: str = "") -> str:
    return str(product or f.name).strip().replace("/", "_")


def plan(cfg: Config, *, board: str, app: str = "", product: str = "",
         probe: str = "", force: bool = False,
         product_ns: str = "kharon") -> dict:
    """只读预览：返回事实、将写的文件、缺的工具与 blocker。"""
    f = probe_board(cfg, board)
    runner = _pick_runner(f.runners)
    oc_target = _openocd_target(f.soc, f.name) if runner == "openocd" else ""
    if runner == "openocd" and not oc_target:
        # 没有可推定的 target 脚本就不选 openocd，回退到下一个可用 runner。
        for alt in f.runners:
            if alt != "openocd":
                runner = alt
                break
        else:
            runner = ""
    existing = _existing_chip(cfg, f.name)
    if (existing and str(existing.get("_pack") or "") == LOCAL_PACK
            and not runner):
        runner = str((existing.get("flash") or {}).get("runner") or "")
        if runner == "openocd":
            oc_target = _openocd_target(f.soc, f.name) or oc_target
    chip_text = _chip_text(f, runner, oc_target) if runner else ""
    chip_path = _pack_dir(cfg) / "chips" / f"{f.name}.yaml"
    chip_status = "present"
    if existing:
        if str(existing.get("_pack") or "") == LOCAL_PACK:
            chip_status = "local-present"
        else:
            chip_status = "exists"
    elif not runner:
        chip_status = "manual"
    else:
        chip_status = "generate"

    app_path = Path(app).expanduser() if app else None
    if app_path and not app_path.is_absolute():
        # 相对路径优先按 Zephyr 工作区解释（`zephyr/samples/hello_world`），
        # 其次才是当前目录；两者都不存在时保留 cwd 解释用于报错定位。
        cand = [cfg.workspace_root / app_path, Path.cwd() / app_path]
        app_path = next((p.resolve() for p in cand if p.is_dir()),
                        cand[1].resolve())
    pname = _product_name(f, product)
    prod_path = _products_dir(cfg, product_ns) / f"{pname}.yaml"
    product_status = "skipped"
    product_text = ""
    chip_pack = (str((existing or {}).get("_pack") or "") or LOCAL_PACK
                 if chip_status == "exists" else LOCAL_PACK)
    if app_path:
        if not app_path.is_dir():
            product_status = "missing-app"
        else:
            product_text = _product_text(
                cfg, f, pname, app_path,
                probe or ("dap" if runner == "openocd" else ""), chip_pack,
                product_ns)
            if prod_path.exists():
                product_status = ("identical" if _read(prod_path) == product_text
                                  else "conflict")
            else:
                product_status = "generate"

    sdk = _sdk_info(cfg)
    mods = _modules_info(cfg, f)
    host = Host(cfg)
    west_py = westws.west_python(cfg)
    openocd = host.tool("openocd") if runner == "openocd" else ""
    oc_ok = bool(openocd and Path(openocd).is_file())
    toolchain = _toolchain_for(f.arch, f.vendor)
    actions: list[dict] = []
    blockers: list[str] = []
    pending: list[dict] = []

    if chip_status == "manual":
        blockers.append(
            f"board {f.name} 没有可自动选择的 flash runner（board.cmake: "
            f"{', '.join(f.runners) or '无'}），需要人工写 chips/{f.name}.yaml")
    if chip_status == "exists":
        # 官方包已有同 id 描述：直接用，不覆盖。
        pass
    if chip_status in ("generate", "local-present"):
        actions.append({"kind": "write_chip", "status": "planned",
                        "path": to_fwd(chip_path)})
        if runner == "openocd":
            actions.append({"kind": "write_openocd", "status": "planned",
                            "path": to_fwd(cfg.workspace_root /
                                           f"kharon-boards/boards/{f.vendor or 'unknown'}/{f.name}/support/openocd.cfg")})
    if product_status == "generate":
        actions.append({"kind": "write_product", "status": "planned",
                        "path": to_fwd(prod_path)})
    if product_status == "conflict" and not force:
        blockers.append(f"产品 {pname} 已存在且内容不同（--force 覆盖）")
    if product_status == "missing-app":
        blockers.append(f"--app 目录不存在：{app_path}")

    if not west_py:
        blockers.append("没有可用的 west python（检查 .deps/venv 或 host tools.west_python）")
    if mods["total"] and mods["missing"]:
        pending.append({
            "kind": "west_update",
            "status": "planned",
            "modules": mods["missing"],
            "command": (f"{west_py or 'python'} -m west update "
                        + " ".join(mods["missing"])),
            "missing_modules": mods["missing"],
        })
    if not sdk["ok"]:
        pending.append({
            "kind": "sdk_install",
            "status": "planned",
            "command": f"{west_py or 'python'} -m west sdk install -t {toolchain} -d <sdk-dir>",
            "toolchain": toolchain,
        })
    if runner == "openocd" and not oc_ok:
        blockers.append(
            f"flash.runner=openocd，但 host.tools.openocd 不可用：{openocd or '(未配置)'}")
    if not runner and chip_status != "exists":
        blockers.append(f"board {f.name} 没有可识别的 flash runner")

    env_ready = bool(west_py and sdk["ok"] and (runner != "openocd" or oc_ok)
                     and not mods["missing"])
    write_blockers = [
        b for b in blockers
        if not b.startswith(("flash.runner=openocd", "没有可用的 west python"))
    ]
    return {
        "board": f.to_dict(),
        "chip": {
            "id": f.name,
            "pack": chip_pack,
            "status": chip_status,
            "path": (to_fwd(chip_path) if chip_status != "exists"
                     else str((existing or {}).get("_path") or to_fwd(chip_path))),
            "target": f.target,
            "runner": runner,
            "openocd_target": oc_target,
            "existing_pack": (existing or {}).get("_pack") if existing else None,
        },
        "product": {
            "name": pname,
            "status": product_status,
            "path": to_fwd(prod_path),
            "app": to_fwd(app_path) if app_path else "",
        },
        "environment": {
            "west_python": west_py,
            "sdk": sdk,
            "openocd": {"ok": oc_ok, "path": openocd},
            "modules": mods,
            "toolchain": toolchain,
        },
        "actions": actions,
        "pending": pending,
        "blockers": blockers,
        "write_blockers": write_blockers,
        "can_write": not write_blockers,
        "env_ready": env_ready,
        "executable": bool(not blockers and env_ready),
    }


def apply(cfg: Config, *, board: str, app: str = "", product: str = "",
          probe: str = "", force: bool = False, install_tools: bool = False,
          product_ns: str = "kharon", log=print) -> dict:
    """落实 plan：写 overlay 包 / 芯片 / openocd cfg / 产品；可选拉工具。"""
    pv = plan(cfg, board=board, app=app, product=product, probe=probe,
              force=force, product_ns=product_ns)
    result = dict(pv)
    result["applied"] = False
    result["actions"] = []
    if pv["chip"]["status"] == "manual":
        return result
    if pv.get("write_blockers", pv["blockers"]):
        # 写盘 blocker（产品冲突 / 缺 app / 无 runner）先停下；工具缺失由 pending 处理。
        return result

    f = BoardFacts(**{k: v for k, v in pv["board"].items()})
    pdir = _pack_dir(cfg)
    # 2) chip descriptor
    chip_status = pv["chip"]["status"]
    chip_pack = (str(pv["chip"].get("existing_pack") or "") or LOCAL_PACK
                 if chip_status == "exists" else LOCAL_PACK)
    if chip_status in ("generate", "local-present"):
        # 1) overlay pack manifest（只有真的需要本地描述时才建）
        res = _write(pdir / "pack.yaml", _pack_text(), force=force, marker="overlay: true")
        result["actions"].append({"kind": "write_pack", **res})
        runner = pv["chip"]["runner"]
        text = _chip_text(f, runner, pv["chip"]["openocd_target"])
        res = _write(pdir / "chips" / f"{f.name}.yaml", text,
                     force=force, marker=GENERATED_MARK)
        result["actions"].append({"kind": "write_chip", **res})
        if runner == "openocd":
            oc_rel = Path("kharon-boards") / "boards" / (f.vendor or "unknown") / f.name / "support" / "openocd.cfg"
            res = _write(cfg.workspace_root / oc_rel,
                         _openocd_text(f, pv["chip"]["openocd_target"]),
                         force=force, marker=GENERATED_MARK)
            result["actions"].append({"kind": "write_openocd", **res})

    # 3) product
    if pv["product"]["status"] == "generate":
        app_path = Path(pv["product"]["app"])
        text = _product_text(cfg, f, pv["product"]["name"], app_path,
                             probe or ("dap" if pv["chip"]["runner"] == "openocd" else ""),
                             chip_pack, product_ns)
        res = _write(Path(pv["product"]["path"]), text,
                     force=force, marker=GENERATED_MARK)
        result["actions"].append({"kind": "write_product", **res})

    # 4) local pack .installed.json（让 pkg status 认它是已安装包）
    try:
        pack_dir = pdir
        if pack_dir.is_dir():
            meta = {
                "name": LOCAL_PACK,
                "version": "0.1.0",
                "vendor": LOCAL_PACK_VENDOR,
                "platform": LOCAL_PACK_PLATFORM,
                "license": "Apache-2.0",
                "status": "community",
                "sha256": pkg.tree_hash(pack_dir),
                "source": {"type": "local", "path": to_fwd(pack_dir)},
                "installed_at": "",
            }
            import json
            (pack_dir / ".installed.json").write_text(
                json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8")
    except Exception as exc:                           # noqa: BLE001
        log(f"[ensure] ⚠ 写 .installed.json 失败：{exc}")

    # 5) 可选拉工具
    west_py = pv["environment"]["west_python"]
    env = _west_env(cfg)
    for item in pv["pending"]:
        kind = item["kind"]
        if not install_tools:
            result["actions"].append({"kind": kind, "status": "skipped",
                                      "reason": "需要 --install-tools"})
            continue
        if not west_py:
            result["actions"].append({"kind": kind, "status": "failed",
                                      "error": "没有可用的 west python"})
            result["blockers"].append(f"{kind} 失败：没有可用的 west python")
            continue
        if kind == "west_update":
            names = [str(n) for n in (item.get("modules") or []) if str(n)]
            run = _run([west_py, "-m", "west", "update", *names],
                       cwd=cfg.workspace_root, env=env, timeout=3600, log=log)
            if not run["ok"] and _IMPORT_REFUSAL in (run.get("tail") or ""):
                # ★ 走不到"单拉"不是参数错，而是 west 的硬限制：这些 HAL 是从 zephyr
                #   的 west.yml import 进来的，只有裸 `west update` 能动它们（=全量）。
                #   为了守住"用不到的就不拉"，改按清单钉定的 commit 直接取。
                log("[ensure] west 拒绝按名更新 import 项目 → 按钉定 commit 直接取缺的模块")
                run = fetch_pinned_modules(cfg, names, env, west_py, log=log)
        elif kind == "sdk_install":
            sdk_dir = pv["environment"]["sdk"].get("path") or ""
            if not sdk_dir:
                # 默认放 IDE 的 .deps/zephyr-sdk；不写 host 配置。
                sdk_dir = str(Path(cfg.root) / ".deps" / "zephyr-sdk")
            run = _run([west_py, "-m", "west", "sdk", "install",
                        "-t", item["toolchain"], "-d", sdk_dir],
                       cwd=cfg.workspace_root, env=env, timeout=3600, log=log)
        else:
            run = {"ok": False, "tail": "未知工具动作"}
        result["actions"].append({"kind": kind,
                                  "status": "done" if run["ok"] else "failed",
                                  **run})
        if not run["ok"]:
            result["blockers"].append(f"{kind} 失败：{run.get('tail') or run.get('error')}")

    result["applied"] = (any(a.get("written") for a in result["actions"])
                         or any(a.get("kind") in ("west_update", "sdk_install")
                                and a.get("ok") for a in result["actions"]))
    # 重新计算一次环境事实（install_tools 后可能有变化）
    if install_tools:
        try:
            after = plan(cfg, board=board, app=app, product=product,
                         probe=probe, force=force, product_ns=product_ns)
            result["environment"] = after["environment"]
            result["env_ready"] = after["env_ready"]
            result["executable"] = bool(not result["blockers"] and after["env_ready"])
        except Exception:                              # noqa: BLE001
            pass
    return result


def scan(cfg: Config) -> dict:
    """扫描工作区所有 board，分三类：已有描述 / 可自动生成 / 需人工。"""
    existing: list[dict] = []
    generatable: list[dict] = []
    manual: list[dict] = []
    chips = cfg.all_chips
    by_target: dict[str, str] = {}
    for cid, chip in chips.items():
        if "/" not in str(cid):
            continue
        base = str(chip.get("target") or "").split("/")[0]
        if base:
            by_target[base] = str(chip.get("id") or cid)
    seen: set[str] = set()
    for project in _workspace_projects(cfg):
        boards = project / "boards"
        if not boards.is_dir():
            continue
        for yml in boards.glob("*/*/board.yml"):
            try:
                man = _load_board_yml(yml) or {}
            except Exception:                          # noqa: BLE001
                continue
            b = man.get("board") or {}
            name = str(b.get("name") or yml.parent.name).strip()
            if not name or name in seen:
                continue
            seen.add(name)
            target, variants = _variant_target(name, b, name)
            runners = _board_cmake_runners(_read(yml.parent / "board.cmake"))
            runner = _pick_runner(runners)
            soc = ""
            if b.get("socs") and isinstance(b["socs"][0], dict):
                soc = str(b["socs"][0].get("name") or "")
            item = {
                "board": name,
                "target": target,
                "variants": variants,
                "soc": soc,
                "vendor": str(b.get("vendor") or ""),
                "runners": runners,
                "source": project.name,
            }
            if name in chips or name in by_target:
                cid = by_target.get(name, name)
                item["pack"] = (chips.get(cid) or chips.get(name) or {}).get("_pack")
                existing.append(item)
            elif runner and (runner != "openocd" or _openocd_target(soc, name)):
                item["runner"] = runner
                generatable.append(item)
            else:
                item["reason"] = ("没有可识别 runner" if not runner
                                  else "openocd 但无法推定 target 脚本")
                manual.append(item)
    return {
        "counts": {"existing": len(existing), "generatable": len(generatable),
                   "manual": len(manual), "total": len(seen)},
        "existing": existing,
        "generatable": generatable,
        "manual": manual,
    }
