"""`kharon platform` 的纯逻辑测试（不联网、不碰真实工作区）。"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from kharon import bootstrap, platform

BASE = "a" * 40
OLD_STM32 = "b" * 40
OLD_CMSIS = "c" * 40
NEW_STM32 = "d" * 40
NEW_CMSIS = "e" * 40
UNVERIFIED = "f" * 40

WEST_TEXT = f"""manifest:
  version: "0.13"
  self:
    path: kharon-manifest
  projects:
    - name: zephyr
      url: https://example.invalid/zephyr
      path: zephyr
      revision: {BASE}
      import: true
zephyr:
  name: zephyr
  remote: https://example.invalid/zephyr
  path: zephyr
  commit: {BASE}
  pinned_modules:
    - hal_stm32
    - cmsis_6
projects:
  - {{name: hal_stm32, path: modules/hal/stm32, revision: {OLD_STM32}}}
  - {{name: cmsis_6, path: modules/hal/cmsis_6, revision: {OLD_CMSIS}}}
"""

WS_TEXT = f"""schema_version: 1
name: demo-ws
entry:
  product: hello_f411
requires:
  west_revision: {BASE}
"""

CLOSURE = {
    "hal_stm32": {"path": "modules/hal/stm32", "revision": NEW_STM32},
    "cmsis_6": {"path": "modules/hal/cmsis_6", "revision": NEW_CMSIS},
}

LS_REMOTE = "\n".join([
    f"{'1' * 40}\trefs/tags/v4.5.0",
    f"{'2' * 40}\trefs/tags/v4.5.0-rc1",
    f"{'3' * 40}\trefs/tags/v4.5.0-rc2",
    f"{'4' * 40}\trefs/tags/v4.1.0",
]) + "\n"


@pytest.fixture()
def ws(tmp_path: Path, monkeypatch):
    root = tmp_path / "ws"
    manifest_dir = root / "kharon-manifest"
    manifest_dir.mkdir(parents=True)
    west = manifest_dir / "west.yml"
    west.write_text(WEST_TEXT, encoding="utf-8")
    work_yaml = manifest_dir / "workspace.yaml"
    work_yaml.write_text(WS_TEXT, encoding="utf-8")

    monkeypatch.setattr(bootstrap, "WEST", root)
    monkeypatch.setattr(bootstrap, "MANIFEST", west)
    monkeypatch.setattr(bootstrap, "STATE", root / ".kharon" / "bootstrap.json")
    monkeypatch.setattr(platform, "_zephyr_dir", lambda: root / "zephyr")
    monkeypatch.setenv("KHARON_PLATFORM_CACHE", str(tmp_path / "cache.json"))
    monkeypatch.setattr(platform, "read_closure", lambda sha, **kw: (CLOSURE, "local"))
    # 静态 verified 名单会盖过 manifest；单测里清空，基线取夹具的 revision
    monkeypatch.setattr(platform, "static_tags", lambda: {"lts": ["v4.1"], "verified": []})
    return SimpleNamespace(root=root, west=west, work_yaml=work_yaml,
                           lock=manifest_dir / "platform.lock.json")


def test_parse_tags_prefers_peeled_and_keeps_rc() -> None:
    tags = platform.parse_tags(
        f"{'1' * 40}\trefs/tags/v4.4.0\n"
        f"{'2' * 40}\trefs/tags/v4.4.0^{{}}\n"
        f"{'3' * 40}\trefs/tags/v4.5.0-rc1\n"
        f"{'4' * 40}\trefs/tags/not-a-version\n")
    assert [(t["tag"], t["sha"], t["rc"]) for t in tags] == [
        ("v4.4.0", "2" * 40, False),
        ("v4.5.0-rc1", "3" * 40, True),
    ]


def test_versions_marks_lts_and_folds_rc(ws) -> None:
    info = platform.versions(refresh=True, runner=lambda _url: (0, LS_REMOTE))
    order = [t["tag"] for t in info["tags"]]
    assert order.index("v4.5.0") < order.index("v4.5.0-rc1")  # 正式版排在 RC 前
    assert next(t for t in info["tags"] if t["tag"] == "v4.1.0")["lts"] is True
    assert info["verified"]["commit"] == BASE
    assert info["stale"] is False


def test_baseline_prefers_static_verified(ws, monkeypatch) -> None:
    monkeypatch.setattr(platform, "static_tags", lambda: {
        "lts": [],
        "verified": [{"label": "作者实测基线", "version": "4.5.99", "commit": "9" * 40}],
    })
    base = platform.baseline()
    assert base["commit"] == "9" * 40
    assert base["verified"] is True
    assert "4.5.99" in base["label"]


def test_versions_offline_uses_cache(ws) -> None:
    platform.versions(refresh=True, runner=lambda _url: (0, LS_REMOTE))
    info = platform.versions(refresh=True, runner=lambda _url: (1, "offline"))
    assert info["stale"] is True
    assert any(t["tag"] == "v4.5.0" for t in info["tags"])


def test_versions_offline_never_calls_network(ws) -> None:
    def boom(_url):
        raise AssertionError("--offline 不允许发 ls-remote")

    info = platform.versions(offline=True, runner=boom)
    assert info["tags"] == []
    assert info["stale"] is True
    assert info["hint"]                      # 空缓存时给网络/代理排查提示


def test_unresolved_tag_gets_proxy_hint(ws, monkeypatch) -> None:
    monkeypatch.setattr(platform.bootstrap, "proxy_hint", lambda: "NET-HINT")
    plan = platform._build_plan("v9.9.9", refresh=False, runner=None,
                                raw_reader=None, dry_run=True)
    assert "无法解析" in plan["error"]
    assert plan["hint"] == "NET-HINT"


def test_range_and_sdk_lookup(ws) -> None:
    assert platform.range_ok("4.5.99", ">=4.4 <4.6")
    assert not platform.range_ok("4.6.0", ">=4.4 <4.6")
    assert platform.sdk_for("4.5.0")["sdkVersion"] == "0.16.8"
    assert platform.sdk_for("5.0.0")["sdkVersion"] == ""


def test_text_editors_are_targeted() -> None:
    text = platform.set_manifest_revision(WEST_TEXT, "9" * 40)
    assert f"revision: {'9' * 40}" in text
    assert f"commit: {BASE}" in text                    # 只改 revision，不碰其它行

    text, dropped = platform.drop_snapshot_commit(text)
    assert dropped is True
    assert f"commit: {BASE}" not in text
    assert "由 manifest.projects[zephyr].revision 派生" in text

    text, changed = platform.update_snapshot_projects(
        text, {"hal_stm32": NEW_STM32, "cmsis_6": NEW_CMSIS})
    assert set(changed) == {"hal_stm32", "cmsis_6"}
    assert NEW_STM32 in text and OLD_STM32 not in text

    text, removed = platform.remove_pinned_module(text, "cmsis_6")
    assert removed is True
    text, removed = platform.remove_snapshot_project(text, "cmsis_6")
    assert removed is True
    assert "cmsis_6" not in text

    ws_text = platform.set_west_revision(WS_TEXT, "8" * 40)
    assert f"west_revision: {'8' * 40}" in ws_text


def test_dry_run_writes_nothing(ws, capsys) -> None:
    rc = platform.use(UNVERIFIED, dry_run=True, as_json=True)
    assert rc == 0
    plan = json.loads(capsys.readouterr().out)
    assert plan["needAccept"] is True
    assert plan["sha"] == UNVERIFIED
    assert ws.west.read_text(encoding="utf-8") == WEST_TEXT
    assert not ws.lock.exists()


def test_unverified_requires_accept(ws) -> None:
    assert platform.use(UNVERIFIED) == 1
    assert ws.west.read_text(encoding="utf-8") == WEST_TEXT
    assert not ws.lock.exists()


def test_verified_use_writes_manifest_lock_and_workspace(ws) -> None:
    assert platform.use("baseline", pinned=True) == 0
    text = ws.west.read_text(encoding="utf-8")
    assert f"revision: {BASE}" in text
    assert f"commit: {BASE}" not in text                # 派生，不再手写
    assert NEW_STM32 in text and OLD_STM32 not in text
    assert NEW_CMSIS in text and OLD_CMSIS not in text

    lock = json.loads(ws.lock.read_text(encoding="utf-8"))
    assert lock["schema_version"] == 1
    assert lock["verified"] is True
    assert lock["zephyr"]["commit"] == BASE
    assert {m["name"] for m in lock["modules"]} == {"hal_stm32", "cmsis_6"}
    assert lock["closure"] == "local"

    assert f"west_revision: {BASE}" in ws.work_yaml.read_text(encoding="utf-8")


def test_default_use_is_full_mode(ws) -> None:
    assert platform.use("baseline") == 0
    lock = json.loads(ws.lock.read_text(encoding="utf-8"))
    assert lock["channel"] == "learning"
    assert lock["scope"] == "full"
    assert lock["modules"] == []
    # 默认全量不动 pinned 列表
    assert "- hal_stm32" in ws.west.read_text(encoding="utf-8")


def test_chip_scope_trims_pinned_and_keeps_other_dirs(ws, monkeypatch) -> None:
    monkeypatch.setattr(platform, "chip_modules",
                        lambda chips: (["hal_stm32", "cmsis_6"], "stm32", ""))
    assert platform.use("baseline", chips=["stm32f411"]) == 0
    text = ws.west.read_text(encoding="utf-8")
    assert "pinned_modules:\n    - hal_stm32\n    - cmsis_6" in text
    lock = json.loads(ws.lock.read_text(encoding="utf-8"))
    assert lock["scope"] == "chip"
    assert lock["chips"] == ["stm32f411"]
    assert {m["name"] for m in lock["modules"]} == {"hal_stm32", "cmsis_6"}


def test_chip_scope_rejects_unknown_family(ws, monkeypatch) -> None:
    monkeypatch.setattr(platform, "chip_modules",
                        lambda chips: ([], "", "无法判断 SoC family"))
    assert platform.use("baseline", chips=["mystery/board"]) == 1
    assert ws.west.read_text(encoding="utf-8") == WEST_TEXT
    assert not ws.lock.exists()


def test_pinned_modules_and_snapshot_upsert() -> None:
    text = platform.set_pinned_modules(WEST_TEXT, ["hal_stm32", "hal_nordic"])
    assert "pinned_modules:\n    - hal_stm32\n    - hal_nordic" in text
    assert "- cmsis_6\n" not in text.split("projects:")[0]

    text = platform.upsert_snapshot_project(text, "hal_nordic",
                                            "modules/hal/nordic", "9" * 40)
    assert (f"{{name: hal_nordic, path: modules/hal/nordic, revision: {'9' * 40}}}"
            in text)
    # 已存在则改值，不重复追加
    text = platform.upsert_snapshot_project(text, "hal_nordic",
                                            "modules/hal/nordic", "8" * 40)
    assert text.count("name: hal_nordic") == 1
    assert "8" * 40 in text


def test_checkout_failure_rolls_back(ws, monkeypatch) -> None:
    monkeypatch.setattr(platform, "checkout", lambda sha, log=print: (1, "boom"))
    assert platform.use(UNVERIFIED, accept_unverified=True) == 1
    assert ws.west.read_text(encoding="utf-8") == WEST_TEXT
    assert ws.work_yaml.read_text(encoding="utf-8") == WS_TEXT
    assert not ws.lock.exists()
    assert not list(ws.west.parent.glob("*.bak"))


def test_bootstrap_tag_refuses_readonly_check(ws, capsys) -> None:
    assert bootstrap.main(["--tag", "v9.9.9", "--check"]) == 2
    assert "只读" in capsys.readouterr().err
    assert ws.west.read_text(encoding="utf-8") == WEST_TEXT


def test_bootstrap_derives_commit_from_revision(ws, monkeypatch) -> None:
    manifest = platform.load_manifest()
    monkeypatch.setattr(bootstrap, "_locked_commit", lambda: "")
    assert bootstrap._zephyr_commit(manifest) == BASE
    assert "v" not in bootstrap._commit_conflict(manifest)

    text = WEST_TEXT.replace(f"  commit: {BASE}", f"  commit: {'9' * 40}")
    ws.west.write_text(text, encoding="utf-8")
    assert "以 revision 为准" in bootstrap._commit_conflict(platform.load_manifest())
