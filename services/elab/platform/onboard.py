"""elab.platform.onboard —— 一个芯片料号 → 可编译的最小工程（确定性主链路）。

主链路（人点一次，全程无 agent、无审批卡）：

    D0 解析   料号 → SoC → board 候选（``resolve``，只读）
    D1 建工程 ``applications/user/<工程名>``（``scaffold``，最小 4 文件）
    D2 登记   芯片描述 + ``products/user/<工程名>.yaml``（``ensure``）
    D3 拉环境 ``ensure --install-tools``（缺 west 模块 / 缺 SDK 时按需拉，不拉全量）
    D4 验收   doctor + build + **防作弊断言**（见 ``verify``）
    D5 交付   工程出现在工程下拉里，切「运行」页即可 build/flash

为什么断言不看 exit code
------------------------
"编译通过"可以是假象：删掉 main、把板子换成另一块、只留一个空壳，都能让
``cmake --build`` 返回 0。所以验收只认**产物事实**：

    ① ``zephyr.elf`` 真实存在且比 scaffold 新
    ② ``.config`` 里的 ``CONFIG_BOARD_TARGET`` 与所选 board 一致（没偷偷换板）
    ③ ELF 符号表里 ``main`` 是**已定义**符号（不是 UND），且 ``.text`` 非空
    ④ 生成的 product yaml 能被 ``Config`` 重新加载（写了但内核看不见 = 没写）
"""

from __future__ import annotations

import struct
import time
from pathlib import Path

from elab.core.config import Config, ElabError, to_fwd
from elab.platform import ensure
from elab.platform import resolve as resolve_mod
from elab.platform import scaffold
from elab.workflow import doctor as doctor_mod
from elab.workflow import run as run_mod
from elab.workflow.plan import plan_for


# ── ELF 事实（不依赖 nm/readelf：产物在盘上就该能自证）────────────────
def elf_has_symbol(path: Path, wanted: str) -> bool:
    """ELF 符号表里是否存在**已定义**（st_shndx != SHN_UNDEF）的 ``wanted``。"""
    try:
        data = path.read_bytes()
    except OSError:
        return False
    if len(data) < 64 or data[:4] != b"\x7fELF":
        return False
    is64 = data[4] == 2
    end = "<" if data[5] == 1 else ">"
    try:
        if is64:
            shoff = struct.unpack_from(end + "Q", data, 40)[0]
            shentsize = struct.unpack_from(end + "H", data, 58)[0]
            shnum = struct.unpack_from(end + "H", data, 60)[0]
        else:
            shoff = struct.unpack_from(end + "I", data, 32)[0]
            shentsize = struct.unpack_from(end + "H", data, 46)[0]
            shnum = struct.unpack_from(end + "H", data, 48)[0]
    except struct.error:
        return False
    if shoff == 0 or shentsize == 0 or shnum == 0:
        return False

    def section(i: int) -> dict:
        off = shoff + i * shentsize
        if is64:
            return {
                "type": struct.unpack_from(end + "I", data, off + 4)[0],
                "offset": struct.unpack_from(end + "Q", data, off + 24)[0],
                "size": struct.unpack_from(end + "Q", data, off + 32)[0],
                "link": struct.unpack_from(end + "I", data, off + 40)[0],
                "entsize": struct.unpack_from(end + "Q", data, off + 56)[0],
            }
        return {
            "type": struct.unpack_from(end + "I", data, off + 4)[0],
            "offset": struct.unpack_from(end + "I", data, off + 16)[0],
            "size": struct.unpack_from(end + "I", data, off + 20)[0],
            "link": struct.unpack_from(end + "I", data, off + 24)[0],
            "entsize": struct.unpack_from(end + "I", data, off + 36)[0],
        }

    try:
        sections = [section(i) for i in range(shnum)]
    except struct.error:
        return False
    for sec in sections:
        if sec["type"] != 2:                       # SHT_SYMTAB
            continue
        if not (0 <= sec["link"] < len(sections)):
            continue
        strtab = sections[sec["link"]]
        stride = sec["entsize"] or (24 if is64 else 16)
        count = sec["size"] // stride if stride else 0
        base, sbase = sec["offset"], strtab["offset"]
        for k in range(count):
            off = base + k * stride
            try:
                name_off = struct.unpack_from(end + "I", data, off)[0]
                shndx = struct.unpack_from(end + "H", data, off + (6 if is64 else 14))[0]
            except struct.error:
                break
            if shndx == 0:                         # SHN_UNDEF：只有引用，没有定义
                continue
            start = sbase + name_off
            end_at = data.find(b"\x00", start)
            if end_at < 0:
                continue
            if data[start:end_at].decode("utf-8", "replace") == wanted:
                return True
    return False


def _text_size(path: Path) -> int:
    """代码段字节数（0 = 没有代码，防"空壳通过编译"）。

    ★ 不能只认 ``.text``：Zephyr 的链接脚本把段名改成了 ``text`` / ``initlevel`` /
      ``device_area``（没有前导点，``size`` 也把它们算作 text）。所以这里按"去掉
      前导点后叫 text 或 text.*"来累计 —— ``.text`` / ``text`` / ``.text.main``
      都算，等于 ``arm-zephyr-eabi-size`` 的 text 口径。
    """
    try:
        data = path.read_bytes()
    except OSError:
        return 0
    if len(data) < 64 or data[:4] != b"\x7fELF":
        return 0
    is64 = data[4] == 2
    end = "<" if data[5] == 1 else ">"
    try:
        if is64:
            shoff = struct.unpack_from(end + "Q", data, 40)[0]
            shentsize = struct.unpack_from(end + "H", data, 58)[0]
            shnum = struct.unpack_from(end + "H", data, 60)[0]
            shstrndx = struct.unpack_from(end + "H", data, 62)[0]
            name_at, size_at = 0, 32
        else:
            shoff = struct.unpack_from(end + "I", data, 32)[0]
            shentsize = struct.unpack_from(end + "H", data, 46)[0]
            shnum = struct.unpack_from(end + "H", data, 48)[0]
            shstrndx = struct.unpack_from(end + "H", data, 50)[0]
            name_at, size_at = 0, 20
    except struct.error:
        return 0
    if not shoff or not shentsize or shstrndx >= shnum:
        return 0
    off = shoff + shstrndx * shentsize
    try:
        str_off = struct.unpack_from(end + ("Q" if is64 else "I"), data,
                                     off + (24 if is64 else 16))[0]
        total = 0
        for i in range(shnum):
            soff = shoff + i * shentsize
            name_off = struct.unpack_from(end + "I", data, soff + name_at)[0]
            size = struct.unpack_from(
                end + ("Q" if is64 else "I"), data, soff + size_at)[0]
            start = str_off + name_off
            stop = data.find(b"\x00", start)
            if stop < 0:
                continue
            name = data[start:stop]
            bare = name[1:] if name.startswith(b".") else name
            if bare == b"text" or bare.startswith(b"text."):
                total += int(size)
        return total
    except struct.error:
        return 0


# ── 验收 ──────────────────────────────────────────────────────────
def _board_target(work_dir: Path) -> str:
    """从 ``.config`` 读 ``CONFIG_BOARD_TARGET``（Zephyr 落盘的板名事实）。"""
    for name in ("zephyr/.config", ".config"):
        p = work_dir / name
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for raw in text.splitlines():
            if raw.startswith("CONFIG_BOARD_TARGET="):
                return raw.split("=", 1)[1].strip().strip('"')
    return ""


def verify(cfg: Config, project: str, board: str, *, built_at: float = 0.0,
           log=print, stage=None) -> dict:
    """build + 四类防作弊断言；返回 ``{ok, checks, build, doctor}``。"""
    def st(text: str) -> None:
        if stage is not None:
            stage(text)
        log(f"[onboard] ── {text}")

    st(f"体检（{project}）")
    rep = doctor_mod.run(cfg, only=project, deep=False)
    doctor = {"ok": rep.passed, "errors": [f"{c}: {m}" for _l, c, m in rep.errors],
              "warns": [f"{c}: {m}" for _l, c, m in rep.warns]}

    st(f"构建（{project}）")
    # ★ 必须走 ``run.run(steps=["build"])`` 而不是 ``builder.build_project``：
    #   绑了 provider 的 Zephyr 工程的构建命令由 provider 声明（``west build -b``），
    #   plan 的 ``configure_cmd()`` 只是纯 cmake —— 少了 ``-DBOARD`` 必然
    #   "BOARD is not being defined"。CLI 的 ``_provider_build`` 就是同一条分叉。
    plan = plan_for(cfg, project)
    work_dir = Path(plan.work_dir)
    # 构建目录里没有生成器文件 = 空目录或上一次 configure 半途而废：
    # 这两种情况都必须 pristine，否则 west 会拿旧缓存报 "refusing to proceed"。
    fresh_dir = not any((work_dir / n).is_file() for n in ("build.ninja", "Makefile"))
    run_res = run_mod.run(cfg, project, steps=["build"], clean=fresh_dir,
                          echo=False, actor="human")
    for step in run_res.get("steps") or []:
        log(f"[build] {step.get('step')} ok={step.get('ok')} {step.get('detail') or ''}")

    elf = Path(plan.elf)
    checks: list[dict] = []

    def check(name: str, ok: bool, detail: str) -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    exists = elf.is_file()
    fresh = exists and (built_at <= 0 or elf.stat().st_mtime >= built_at - 1)
    check("elf_exists", exists, to_fwd(elf) if exists else f"缺少 {to_fwd(elf)}")
    if built_at <= 0:
        # 幂等命中（工程早已存在）：本次没有新 scaffold，也就没有"旧文件"可防，
        # 只要求产物在盘上；否则重跑一次就必然报"产物比 scaffold 旧"，把
        # "已存在不动" 说成失败。
        fresh_detail = "工程已存在（本次未重建），接受现有产物"
    else:
        fresh_detail = ("产物新于本次 scaffold" if fresh
                        else "产物比本次 scaffold 还旧（可能是旧文件）")
    check("elf_fresh", bool(fresh), fresh_detail)
    build_ok = bool(run_res.get("ok"))
    first_fail = next((s for s in run_res.get("steps") or [] if not s.get("ok")), None)
    check("build_ok", build_ok,
          "build 步骤通过" if build_ok else str((first_fail or {}).get("detail") or "build 未通过"))

    target_cfg = _board_target(work_dir)
    board_base = str(board).split("/")[0]
    # Zephyr 4.x 的 CONFIG_BOARD_TARGET 形如 ``nucleo_f401re/stm32f401xe``
    # （带 SoC 段），所以只比第一段；这样既能防"偷偷换板"，也不会因为
    # 上游给 BOARD_TARGET 加了修饰段而误报。
    got = target_cfg.split("/")[0] if target_cfg else ""
    check("target_matches_board", got == board_base,
          f".config CONFIG_BOARD_TARGET={target_cfg or '(无)'} vs 期望 {board_base}")

    has_main = exists and elf_has_symbol(elf, "main")
    check("main_defined", has_main,
          "符号表里有已定义的 main" if has_main else "符号表里没有已定义的 main")
    tsize = _text_size(elf) if exists else 0
    check("text_nonempty", tsize >= 1024, f"代码段 text = {tsize} 字节（门槛 1024）")

    return {
        "ok": all(c["ok"] for c in checks),
        "checks": checks,
        "build": {"status": "ok" if build_ok else "failed",
                  "steps": run_res.get("steps") or [],
                  "runs_dir": run_res.get("runs_dir") or "",
                  "elf": to_fwd(elf) if exists else ""},
        "doctor": doctor,
        "elf": to_fwd(elf) if exists else "",
    }


# ── 主链路 ────────────────────────────────────────────────────────
def onboard(cfg: Config, model: str, *, name: str = "", board: str = "",
            install_tools: bool = True, build: bool = True, force: bool = False,
            log=print, stage=None) -> dict:
    """料号 → 最小工程（可选一路构建到 ELF）。失败抛 ``ElabError``（带可执行建议）。"""
    def st(text: str) -> None:
        if stage is not None:
            stage(text)
        log(f"[onboard] ── {text}")

    started = time.time()
    st(f"解析型号（{model}）")
    board_name, ctx = resolve_mod.to_board(cfg, model, board=board)
    project = (name or scaffold.default_name(model)).strip()
    log(f"[onboard] board={board_name}  工程={project}")

    st("生成最小工程")
    sc = scaffold.create(cfg, name=project, board=board_name, force=force, log=log)
    app_dir = Path(sc["dir"])

    st("登记芯片描述与产品（products/user）")
    applied = ensure.apply(
        cfg, board=board_name, app=str(app_dir), product=project,
        product_ns=scaffold.USER_PRODUCT_NS, install_tools=install_tools,
        force=force, log=log)
    if applied.get("write_blockers"):
        raise ElabError("；".join(applied["write_blockers"]))
    hard = [b for b in applied.get("blockers") or []
            if b.startswith(("west_update 失败", "sdk_install 失败"))]
    if hard:
        raise ElabError("；".join(hard))
    if not applied.get("executable"):
        # 环境没齐（缺 SDK / 缺 openocd）时不再往下走：说清楚缺什么，不假装成功。
        left = [p["kind"] for p in applied.get("pending") or []]
        raise ElabError(
            "环境未就绪，无法继续构建："
            + ("；".join(applied.get("blockers") or []))
            + (f"（待处理：{', '.join(left)}）" if left else ""))

    # 新产品的可见性：内核重新加载才看得到（写盘 ≠ 看得见）
    st("重载配置并核对工程可见性")
    cfg2 = Config(cfg.root)
    visible = project in cfg2.projects
    if not visible:
        raise ElabError(
            f"产品已写，但内核没发现工程 {project!r}：检查 "
            f"kharon-manifest/products/{scaffold.USER_PRODUCT_NS}/{project}.yaml")

    out: dict = {
        "ok": True,
        "model": model,
        "project": project,
        "board": board_name,
        "resolve": {"soc": ctx["resolve"].get("soc"),
                    "candidate": ctx.get("candidate"),
                    "notes": ctx["resolve"].get("notes") or []},
        "scaffold": sc,
        "apply": {"actions": applied.get("actions") or [],
                  "pending": applied.get("pending") or [],
                  "blockers": applied.get("blockers") or []},
        "product": f"kharon-manifest/products/{scaffold.USER_PRODUCT_NS}/{project}.yaml",
        "next": {"steps": ["doctor", "build", "flash"],
                 "project": project,
                 "run_command": f"kharon run -p {project} --steps doctor,build"},
    }
    if build:
        # 只有"这次真的写了新骨架"才卡产物新鲜度（见 verify 的 fresh 口径）。
        out["verify"] = verify(cfg2, project, board_name,
                               built_at=started if sc.get("created") else 0.0,
                               log=log, stage=stage)
        out["ok"] = bool(out["verify"]["ok"])
    return out
