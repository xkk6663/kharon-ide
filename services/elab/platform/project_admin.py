"""elab.project_admin —— `projects/*.yaml` 的生命周期管理（重命名 / 移除 / 切换探针）。

★ 只动**接入层文件**，业务工程一个字节都不碰（guard 文件树快照不受影响）。
★ 每次成功操作后由调用方重载 ``Config``（`/api/adapt` 写盘后同源）：
   不重载则左侧工程卡不会变化（C29 的同一教训）。
"""

from __future__ import annotations

import re
from pathlib import Path

from elab.core.config import Config, ElabError, Host, to_fwd
from elab.core import paths as core_paths

_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")


def _yaml_path(cfg: Config, name: str) -> Path:
    """工程 yaml 的真实路径：优先用装载时记录的 ``_path``。

    ★ 产品定义根是**递归发现**的（`products/kharon/*.yaml` 这类发行子目录
      也要被看见）；用 ``products_dir / name.yaml`` 会把嵌套发行目录里的工程
      指到根上，重命名/改探针/写命令覆盖都会报"工程不存在"。
    """
    proj = (cfg.projects or {}).get(name)
    if isinstance(proj, dict) and str(proj.get("_path") or "").strip():
        return Path(str(proj["_path"]))
    return core_paths.products_dir(cfg) / f"{name}.yaml"


def _boot_referrers(cfg: Config, name: str) -> list[str]:
    """哪些芯片把该工程声明成 ``ota_layout.boot_project``（改名/删除会断裂）。"""
    refs = []
    for chip_ref, chip in cfg.chips.items():
        if str((chip.get("ota_layout") or {}).get("boot_project") or "") == name:
            refs.append(chip_ref)
    return refs


def rename(cfg: Config, old: str, new: str) -> dict:
    """把 ``projects/<old>.yaml`` 改名为 ``<new>.yaml`` 并同步 ``name:`` 字段。

    - 只改**文件基名 + name 行 + 按工程名派生的 work_dir**；
      工程内的 ``project_name``（产物名）属于业务事实，**不动**。
    - ``projects/*.yaml`` 的键来自 ``name:`` 而不是文件名，故两处必须一起改。
    """
    old = (old or "").strip()
    new = (new or "").strip()
    if not old or not new:
        raise ElabError("重命名需要 name 与 new_name")
    if not _NAME_RE.match(new):
        raise ElabError(f"工程名只能含字母/数字/下划线/点/中划线：{new!r}")

    src = _yaml_path(cfg, old)
    dst = _yaml_path(cfg, new)
    if not src.is_file():
        raise ElabError(f"工程不存在：{old}（没有 projects/{old}.yaml）")
    if new == old:
        return {"status": "identical", "name": old, "path": to_fwd(src)}
    if dst.exists():
        raise ElabError(f"工程名已被占用：{new}（projects/{new}.yaml 已存在）")

    refs = _boot_referrers(cfg, old)
    if refs:
        raise ElabError(
            f"{old} 被芯片 {', '.join(refs)} 的 ota_layout.boot_project 引用 —— "
            "改名会断裂 boot 级联，请先改适配包 chips/*.yaml")

    text = src.read_text(encoding="utf-8")
    text2, n = re.subn(r"(?m)^name:\s*\S+[ \t]*$", f"name: {new}", text, count=1)
    if n == 0:
        raise ElabError(f"projects/{old}.yaml 缺少顶层 name 行，无法安全改名")
    # 生成器的首行注释也带工程名，一并改成新名（不按旧名匹配：历史文件可能已漂）。
    text2 = re.sub(r"(?m)^(#\s*projects/).*?(\.yaml)",
                   rf"\g<1>{new}\g<2>", text2, count=1)
    # work_dir 若按工程名派生（elab adapt 的默认写法），跟随改名；
    # 否则保持用户自定义路径不变。
    text2 = re.sub(
        rf"(?m)^(\s*work_dir:\s*\${{ELAB_ROOT}}/\.work/){re.escape(old)}([ \t]*)$",
        rf"\g<1>{new}\g<2>", text2)

    dst.write_text(text2, encoding="utf-8")
    src.unlink()
    return {"status": "renamed", "name": new, "old": old, "path": to_fwd(dst)}


def set_probe(cfg: Config, name: str, probe: str) -> dict:
    """切换 ``projects/<name>.yaml`` 的 ``debug.probe``（保留注释与其它字段）。

    ★ 只改 ``debug:`` 块里的 probe 行，**不重新生成** yaml（避免覆盖手工调整）。
    ★ 探针必须已在 ``elab.host.yaml`` 的 ``probes.list`` 中声明，且接口文件存在。
    """
    name = (name or "").strip()
    probe = (probe or "").strip()
    if not name or not probe:
        raise ElabError("切换探针需要 name 与 probe")

    src = _yaml_path(cfg, name)
    if not src.is_file():
        raise ElabError(f"工程不存在：{name}（没有 projects/{name}.yaml）")
    host = Host(cfg)
    if probe not in host.probes:
        opts = ", ".join(sorted(host.probes)) or "（空）"
        raise ElabError(f"未知探针：{probe}（elab.host.yaml 可选：{opts}）")

    icfg = str((host.probe(probe) or {}).get("interface_cfg") or "").strip()
    scripts = host.openocd_scripts
    if icfg and scripts and not (Path(scripts) / icfg).is_file():
        raise ElabError(
            f"探针 {probe} 的接口文件不存在：{icfg}（OpenOCD scripts：{scripts}）")

    text = src.read_text(encoding="utf-8")
    m = re.search(r"(?m)^debug:[ \t]*(?:#.*)?\r?\n", text)
    if m is None:
        if text and not text.endswith("\n"):
            text += "\n"
        text += f"debug:\n  probe: {probe}\n"
    else:
        start = m.end()
        nxt = re.search(r"(?m)^[A-Za-z_][A-Za-z0-9_-]*:", text[start:])
        end = start + nxt.start() if nxt else len(text)
        block = text[start:end]
        block2, n = re.subn(
            r"(?m)^([ \t]+probe:[ \t]*)(\S+)([ \t]*(?:#.*)?)$",
            rf"\g<1>{probe}\g<3>", block, count=1)
        if n == 0:
            block2 = f"  probe: {probe}\n" + block
        text = text[:start] + block2 + text[end:]

    src.write_text(text, encoding="utf-8")
    return {"status": "probe-set", "name": name, "probe": probe, "path": to_fwd(src)}


# ── 工程级命令覆盖（build args_append/jobs、flash runner/args_append）──
#: 与 provider.resolve 的 ``_OVERRIDE_*`` 同源（这里是写入侧白名单）。
_BUILD_KEYS = {"args_append", "jobs", "cmd", "cwd", "env", "timeout_s", "label"}
_FLASH_KEYS = {"runner", "args_append", "label"}


def _q(v) -> str:
    """YAML 双引号标量（``${...}`` 与 ``#`` 都原样保留）。"""
    s = str(v)
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _emit_steps(steps: dict) -> str:
    """把 steps 映射写成项目 YAML 块（数组必须单行，内核解析器不支持跨行）。"""
    out = ["steps:"]
    for step, spec in steps.items():
        if isinstance(spec, str):
            out.append(f"  {step}: {_q(spec)}")
            continue
        if not isinstance(spec, dict):
            raise ElabError(f"steps.{step} 必须是映射或 tool:<name>：{spec!r}")
        out.append(f"  {step}:")
        for k, v in spec.items():
            if isinstance(v, (list, tuple)):
                out.append(f"    {k}: [{', '.join(_q(a) for a in v)}]")
            elif isinstance(v, dict):
                out.append(f"    {k}:")
                for kk, vv in v.items():
                    out.append(f"      {kk}: {_q(vv)}")
            elif isinstance(v, bool):
                out.append(f"    {k}: {'true' if v else 'false'}")
            elif isinstance(v, int):
                out.append(f"    {k}: {v}")
            else:
                out.append(f"    {k}: {_q(v)}")
    return "\n".join(out) + "\n"


def _steps_span(text: str) -> tuple[int, int] | None:
    """``steps:`` 顶层块的行区间；没有返回 None。"""
    m = re.search(r"(?m)^steps:[ \t]*(?:#.*)?\r?\n", text)
    if not m:
        return None
    start = m.start()
    nxt = re.search(r"(?m)^[A-Za-z_][A-Za-z0-9_-]*:", text[m.end():])
    end = m.end() + nxt.start() if nxt else len(text)
    return start, end


def _clean_spec(raw, allowed: set[str], where: str) -> dict:
    """去掉空值（空 = 删除该键），并拒绝未知键。"""
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ElabError(f"{where} 必须是映射")
    unknown = set(raw) - allowed
    if unknown:
        raise ElabError(
            f"{where} 含未知键 {', '.join(sorted(unknown))}；可用："
            f"{'、'.join(sorted(allowed))}")
    out: dict = {}
    for k, v in raw.items():
        if v is None:
            continue
        if k == "args_append":
            if not isinstance(v, (list, tuple)):
                raise ElabError(f"{where}.args_append 必须是数组（一行内）")
            v = [str(a) for a in v if str(a).strip()]
        elif k == "jobs":
            try:
                v = int(v)
            except (TypeError, ValueError):
                raise ElabError(f"{where}.jobs 必须是正整数：{v!r}") from None
            if v <= 0 or v > 128:
                raise ElabError(f"{where}.jobs 超出范围 1..128：{v}")
        elif k in ("runner", "label", "cwd"):
            v = str(v).strip()
        if isinstance(v, (list, tuple)) and not v:
            continue
        if isinstance(v, str) and not v:
            continue
        out[k] = v
    return out


def set_steps(cfg: Config, name: str, *, build=None, flash=None) -> dict:
    """写入工程级命令覆盖（``projects/<name>.yaml`` 的 ``steps.build/flash``）。

    - 只复用现有 ``steps:`` 块里的**其它步骤**，重建该块的文本；块外注释不动。
    - 参数形状先校验，再落盘，落盘后立刻用 ``provider.resolve`` 复核；
      复核失败**回滚原文**（不让一个点不动的按钮把工程改坏）。
    - 空值 = 删除该键：``{"args_append": []}`` 清空追加参数，
      ``{"jobs": null}`` / ``{"runner": ""}`` 删除对应行。
    """
    name = (name or "").strip()
    if not name:
        raise ElabError("设置命令覆盖需要 name")
    src = _yaml_path(cfg, name)
    if not src.is_file():
        raise ElabError(f"工程不存在：{name}（没有 projects/{name}.yaml）")

    text = src.read_text(encoding="utf-8")
    from elab import _yaml as yaml_mod
    data = yaml_mod.load(text) or {}
    steps = data.get("steps") or {}
    if not isinstance(steps, dict):
        raise ElabError(f"projects/{name}.yaml 的 steps 必须是映射：{steps!r}")

    for step, raw, allowed in (("build", build, _BUILD_KEYS),
                               ("flash", flash, _FLASH_KEYS)):
        if raw is None:
            continue
        patch = _clean_spec(raw, allowed, f"steps.{step}")
        cur = steps.get(step)
        if isinstance(cur, str):
            if patch:
                raise ElabError(
                    f"steps.{step} 当前是 tool:<name> 委托（{cur}）；"
                    f"参数级覆盖与整步委托不能共存，请先改为 provider 默认")
            continue
        merged = dict(cur or {}) if isinstance(cur, dict) else {}
        for k, v in patch.items():
            merged[k] = v
        # 空值已在 _clean_spec 里丢掉；这里把"被显式清空"的旧键删掉
        for k in list(merged):
            if k not in allowed:
                merged.pop(k)
        if raw is not None:
            for k in allowed:
                if not patch.get(k) and (k in (raw or {})):
                    merged.pop(k, None)
        if merged:
            steps[step] = merged
        else:
            steps.pop(step, None)

    new_block = _emit_steps(steps) if steps else ""
    span = _steps_span(text)
    nl = "\r\n" if "\r\n" in text else "\n"
    if span:
        text2 = text[:span[0]] + new_block + text[span[1]:]
        if not new_block and span[1] >= len(text):
            # 清空最后一个块：别把文件尾留成两个空行（git diff 会一直脏）
            text2 = text2.rstrip("\r\n") + nl
    else:
        sep = "" if text.endswith("\n") else nl
        text2 = text + sep + (nl if text.strip() else "") + new_block

    src.write_text(text2, encoding="utf-8")
    try:
        cfg2 = Config(cfg.root)
        from elab.platform import provider as provider_mod
        probe_tc = provider_mod.resolve(cfg2, name)
        if probe_tc.steps.get("build", None) is not None and \
                probe_tc.steps["build"].kind == "unavailable":
            raise ElabError(probe_tc.steps["build"].reason)
    except Exception:
        src.write_text(text, encoding="utf-8")
        raise

    warn = ""
    if "generated-by:" in text:
        warn = ("该工程 yaml 由 `elab adapt` 生成；手工覆盖后请删掉文件头的 "
                "generated-by 行，否则下一次 adapt 会覆盖 steps 块")
    return {"status": "steps-set", "name": name, "steps": steps,
            "warning": warn, "path": to_fwd(src)}


def remove(cfg: Config, name: str) -> dict:
    """移除 ``projects/<name>.yaml``（先留一份 ``.bak`` 再删）。

    ``*.bak`` 不匹配 ``projects/*.yaml`` 的通配，所以不会再出现在工程轨里；
    需要恢复时把 ``.bak`` 改回 ``.yaml`` 即可。
    """
    name = (name or "").strip()
    if not name:
        raise ElabError("缺少 name")

    src = _yaml_path(cfg, name)
    if not src.is_file():
        raise ElabError(f"工程不存在：{name}（没有 projects/{name}.yaml）")

    refs = _boot_referrers(cfg, name)
    if refs:
        raise ElabError(
            f"{name} 被芯片 {', '.join(refs)} 的 ota_layout.boot_project 引用 —— "
            "移除会断裂 boot 级联，请先改适配包 chips/*.yaml")

    backup = Path(str(src) + ".bak")
    backup.write_text(src.read_text(encoding="utf-8"), encoding="utf-8")
    src.unlink()
    return {"status": "removed", "name": name, "backup": to_fwd(backup),
            "path": to_fwd(src)}
