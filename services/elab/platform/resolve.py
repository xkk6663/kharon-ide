"""elab.platform.resolve —— 把**芯片料号**解析成 Zephyr 的 board 候选（只读）。

为什么需要这一层
----------------
用户手里是**料号**（``STM32F401RET6`` / ``nRF52840`` / ``ESP32-S3``），而 Zephyr 的
唯一事实源是 **board 名**（``nucleo_f401re``）。``ensure.probe_board()`` 只按 board
名建索引，喂料号 100% 报「工作区里没有 board 'STM32F401RET6'」。

链路（全部确定性，不经 agent、不猜物理探针）：

    料号 --归一--> SoC --反查 board.yml 的 soc 事实--> board 候选 --打分--> top1

设计口径
--------
- **规则是数据**：厂商料号正则、官方板前缀优先级都在 ``config/chip_aliases.yaml``。
  内核不写 ``if vendor == "stm32"``；未声明的厂商自动退回通用归一化。
- **只读**：只读 ``board.yml`` / ``<board>.yaml`` / ``board.cmake`` / 适配包清单，
  不写盘、不跑 west。
- **可解释**：每个候选都带 ``reasons``，界面点开就知道"为什么推荐它"，
  而不是黑盒给出一个名字。

对外入口
--------
    resolve(cfg, model, limit=8) -> dict
"""

from __future__ import annotations

import re
from pathlib import Path

from elab.core import _yaml
from elab.core.config import Config, ElabError, to_fwd
from elab.platform import ensure

#: services/elab/platform/resolve.py → parents[3] = IDE 根（kharon-ide）
_IDE_ROOT = Path(__file__).resolve().parents[3]
#: 规则数据的默认位置（数据可被 ``cfg.root`` 下的同名文件覆盖）
_ALIASES_REL = Path("config") / "chip_aliases.yaml"

#: 已适配板级包 / 适配包芯片的加分：远大于任何命名规则分，
#: 这是"我们真的验证过这块板"的确定性事实，不是偏好。
_ADAPTED_SCORE = 1000

_ALIAS_CACHE: dict[str, tuple[float, dict]] = {}


# ── 规则数据 ──────────────────────────────────────────────────────
def aliases_path(cfg: Config) -> Path:
    return Path(cfg.root) / _ALIASES_REL


def load_aliases(cfg: Config) -> dict:
    """读规则数据；缺文件时报明确错误（宁可停下，也不静默退化）。"""
    path = aliases_path(cfg)
    try:
        mtime = path.stat().st_mtime
    except OSError:
        raise ElabError(
            f"缺少芯片别名数据：{to_fwd(path)}（型号→SoC 的规则是数据，不在内核里）")
    hit = _ALIAS_CACHE.get(str(path))
    if hit and hit[0] == mtime:
        return hit[1]
    data = _yaml.load_file(path) or {}
    if not isinstance(data, dict):
        raise ElabError(f"芯片别名数据格式不对（应为映射）：{to_fwd(path)}")
    _ALIAS_CACHE[str(path)] = (mtime, data)
    return data


def _strip_chars(data: dict) -> str:
    norm = data.get("normalize") or {}
    chars = norm.get("strip_chars") if isinstance(norm, dict) else ""
    return str(chars if chars is not None else " -_/.()+")


def normalize(model: str, data: dict | None = None) -> str:
    """料号归一：去掉分隔符 + 转小写。``ESP32-S3`` → ``esp32s3``。"""
    chars = _strip_chars(data or {})
    out = str(model or "")
    for ch in chars:
        out = out.replace(ch, "")
    return out.strip().lower()


# ── 事实索引 ──────────────────────────────────────────────────────
def _soc_index(idx: dict[str, list[dict]]) -> dict[str, list[str]]:
    """board 索引 → ``{soc: [board, ...]}``（soc 取 board.yml 的第一项）。"""
    out: dict[str, list[str]] = {}
    for name, cands in idx.items():
        for cand in cands:
            socs = (cand.get("manifest") or {}).get("socs") or []
            if socs and isinstance(socs[0], dict):
                soc = str(socs[0].get("name") or "").strip()
                if soc:
                    out.setdefault(soc, [])
                    if name not in out[soc]:
                        out[soc].append(name)
    return out


def _adapted_boards(cfg: Config) -> set[str]:
    """我们真的适配过的板：工作区 ``kharon-boards/boards`` + 已装适配包的 chips。"""
    out: set[str] = set()
    base = Path(cfg.workspace_root) / "kharon-boards" / "boards"
    if base.is_dir():
        for d in base.glob("*/*"):
            if d.is_dir():
                out.add(d.name)
    try:
        for key, chip in (cfg.all_chips or {}).items():
            if "/" in str(key) and isinstance(chip, dict) and chip.get("id"):
                out.add(str(chip["id"]))
    except Exception:                                  # noqa: BLE001
        pass
    return out


def _board_yaml_facts(cand: dict, board: str) -> dict:
    """读 ``<board>/<board>.yaml`` 的 flash/ram/vendor/arch（缺文件不报错）。"""
    d: Path = cand["dir"]
    yml = d / f"{board}.yaml"
    if not yml.is_file():
        found = sorted(d.glob("*.yaml"))
        yml = found[0] if found else None
    if not yml:
        return {}
    try:
        facts = _yaml.load_file(yml) or {}
    except Exception:                                  # noqa: BLE001
        return {}
    return facts if isinstance(facts, dict) else {}


def _guess_arch(soc: str, board: str) -> str:
    low = f"{soc} {board}".lower()
    if "riscv" in low or "esp32c" in low:
        return "riscv"
    if "esp32s3" in low or "esp32s2" in low or "xtensa" in low:
        return "xtensa"
    return "arm"


def _candidate(cfg: Config, board: str, cand: dict, adapted: set[str],
               data: dict, norm: str = "") -> dict:
    man = cand.get("manifest") or {}
    socs = man.get("socs") or []
    soc = str((socs[0] or {}).get("name") or "") if socs and isinstance(socs[0], dict) else ""
    facts = _board_yaml_facts(cand, board)
    try:
        target, variants = ensure._variant_target(board, man, board)
    except Exception:                                  # noqa: BLE001
        target, variants = board, [board]
    runners: list[str] = []
    cmake = Path(cand["dir"]) / "board.cmake"
    if cmake.is_file():
        runners = ensure._board_cmake_runners(ensure._read(cmake))
    arch = str(facts.get("arch") or "") or _guess_arch(soc, board)
    item = {
        "board": board,
        "target": target,
        "variants": variants,
        "soc": soc,
        "vendor": str(man.get("vendor") or facts.get("vendor") or ""),
        "arch": arch,
        "flash_kb": int(facts.get("flash") or 0),
        "ram_kb": int(facts.get("ram") or 0),
        "runner": ensure._pick_runner(runners),
        "source": str(cand.get("source") or ""),
        "adapted": board in adapted,
        "score": 0,
        "reasons": [],
    }

    def add(score: int, why: str) -> None:
        item["score"] += score
        item["reasons"].append(why)

    # ★ 板名里直接带型号（stm32f103c8t6_bluepill ⊃ stm32f103c8t6）是最强证据：
    #   它就是这颗料号对应的板，优先级高于任何"命名风格"偏好。
    if norm and norm in board.replace("_", "").replace("-", ""):
        add(2000, f"板名直接包含型号 {norm}")

    if item["adapted"]:
        add(_ADAPTED_SCORE, "kharon 已适配该板（板级包/适配包里有它的芯片描述）")

    rank = data.get("board_rank") or {}
    for key in ("prefixes", "penalties"):
        rules = rank.get(key) or []
        if not isinstance(rules, list):
            continue
        for rule in rules:
            if not isinstance(rule, dict):
                continue
            m = str(rule.get("match") or "")
            kind = str(rule.get("kind") or "contains")
            score = int(rule.get("score") or 0)
            if not m:
                continue
            hit = (board.startswith(m) if kind == "prefix"
                   else board.endswith(m) if kind == "suffix"
                   else m in board)
            if hit:
                add(score, f"命名规则 {kind}:{m} ({score:+d})")
                break                       # 一类规则只取第一条命中，避免叠加虚高

    res = rank.get("resources") or {}
    if isinstance(res, dict):
        step = int(res.get("flash_step_kb") or 0)
        if step > 0 and item["flash_kb"] > 0:
            add(min(int(res.get("flash_score_max") or 0),
                    (item["flash_kb"] // step) * int(res.get("flash_score_per_step") or 0)),
                f"flash {item['flash_kb']}KB")
        step = int(res.get("ram_step_kb") or 0)
        if step > 0 and item["ram_kb"] > 0:
            add(min(int(res.get("ram_score_max") or 0),
                    (item["ram_kb"] // step) * int(res.get("ram_score_per_step") or 0)),
                f"ram {item['ram_kb']}KB")
    return item


# ── SoC 候选 ──────────────────────────────────────────────────────
def _soc_candidates(norm: str, soc_index: dict[str, list[str]],
                    data: dict) -> tuple[list[str], str, list[str]]:
    """返回 ``(soc 候选, 命中的厂商 id, 备注)``。"""
    notes: list[str] = []
    socs: list[str] = []
    vendor_id = ""
    vendors = data.get("vendors") or []
    for rule in vendors if isinstance(vendors, list) else []:
        if not isinstance(rule, dict):
            continue
        pattern = str(rule.get("match") or "")
        if not pattern:
            continue
        m = re.match(pattern, norm)
        if not m:
            continue
        vendor_id = str(rule.get("id") or rule.get("vendor") or "")
        prefix = str(rule.get("soc_prefix") or "{0}").format(*m.groups())
        suffixes = rule.get("soc_suffix") or []
        exact = [prefix + str(s) for s in suffixes
                 if isinstance(suffixes, list) and prefix + str(s) in soc_index]
        if exact:
            socs = exact
            notes.append(f"按 {vendor_id} 料号规则归一为 {prefix}，命中 {', '.join(exact)}")
        else:
            fam = sorted(s for s in soc_index if s.startswith(prefix))
            socs = fam
            notes.append(f"按 {vendor_id} 料号规则归一为 {prefix}，"
                         f"取同族 SoC {len(fam)} 个")
        break

    if not socs:
        # 通用归一化：精确 → 料号以 SoC 名开头 → SoC 名以料号开头
        if norm in soc_index:
            socs = [norm]
            notes.append("归一化后与 SoC 名精确匹配")
        else:
            head = sorted((s for s in soc_index if norm.startswith(s)),
                          key=lambda s: (-len(s), s))
            if head:
                socs = head[:1]
                notes.append(f"料号以 SoC {head[0]} 开头")
            else:
                tail = sorted((s for s in soc_index if s.startswith(norm)),
                              key=lambda s: (len(s), s))
                if tail:
                    socs = tail[:8]
                    notes.append(f"SoC 名以料号开头：{', '.join(tail[:3])}"
                                 + ("…" if len(tail) > 3 else ""))
    if not socs and vendor_id:
        notes.append(f"{vendor_id} 规则命中，但工作区里没有对应 SoC（模块可能没拉取）")
    return socs, vendor_id, notes


# ── 对外入口 ──────────────────────────────────────────────────────
def resolve(cfg: Config, model: str, *, limit: int = 8) -> dict:
    """料号 → board 候选（只读）。解析不了时 ``known=False`` + 明确建议。"""
    raw = str(model or "").strip()
    if not raw:
        raise ElabError("缺少芯片型号（如 STM32F401RET6 / nRF52840 / ESP32-S3）")
    data = load_aliases(cfg)
    norm = normalize(raw, data)
    idx = ensure._board_index(cfg)
    soc_index = _soc_index(idx)
    notes: list[str] = []
    socs: list[str] = []
    vendor_id = ""

    # ① 用户直接给了 board 名 / target（两种输入都接受，避免"同一个东西两种写法"）
    direct = [b for b in idx if normalize(b, data) == norm]
    if direct:
        notes.append("输入本身就是 board 名")
        found: set[str] = set()
        for b in direct:
            socs0 = (idx[b][0].get("manifest") or {}).get("socs") or []
            if socs0 and isinstance(socs0[0], dict):
                found.add(str(socs0[0].get("name") or ""))
        socs = sorted(found - {""})
    else:
        socs, vendor_id, _notes = _soc_candidates(norm, soc_index, data)
        notes.extend(_notes)

    boards: list[str] = []
    for b in direct:
        if b not in boards:
            boards.append(b)
    for soc in socs:
        for b in soc_index.get(soc, []):
            if b not in boards:
                boards.append(b)

    adapted = _adapted_boards(cfg)
    cands = [_candidate(cfg, b, idx[b][0], adapted, data, norm) for b in boards]
    cands.sort(key=lambda c: (-c["score"], len(c["board"]), c["board"]))
    top = cands[:max(1, int(limit))]

    out = {
        "model": raw,
        "normalized": norm,
        "vendor": vendor_id,
        "soc": (top[0]["soc"] if top else (socs[0] if socs else "")),
        "soc_candidates": socs,
        "boards": top,
        "board_count": len(cands),
        "best": top[0] if top else None,
        "known": bool(top),
        "notes": notes,
    }
    if not top:
        out["suggestion"] = (
            "换用厂商料号（STM32F407VGT6 / nRF52840 / ESP32-S3 / RP2040），"
            "或直接给 board 名（nucleo_f401re）；也可以先 `kharon chip scan` 看工作区里有哪些板。")
    return out


def to_board(cfg: Config, model: str, *, board: str = "") -> tuple[str, dict]:
    """解析并选出要用的 board；``board`` 显式给出时先校验它真的在工作区里。"""
    rv = resolve(cfg, model)
    base = str(board or "").strip().split("/")[0]
    if base:
        ensure.probe_board(cfg, base)          # 不存在 → ElabError 直出（不猜）
        item = next((c for c in rv["boards"] if c["board"] == base), None)
        return base, {"resolve": rv, "candidate": item}
    if rv.get("best") is None:
        raise ElabError(
            f"无法从 {model!r} 解析出 Zephyr board。{rv.get('suggestion') or ''}")
    return str(rv["best"]["board"]), {"resolve": rv, "candidate": rv["best"]}
