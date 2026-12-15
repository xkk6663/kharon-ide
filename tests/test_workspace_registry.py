"""``kharon workspace`` 与登记簿的夹具。

守三条：① 指针能真正改掉 ``Config.workspace_roots``；
② 环境变量永远压过指针；③ 指针指向的目录被删掉时安静回落，不留坏状态。
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from elab.core import wsregistry
from elab.core.config import Config
from kharon import workspace as ws_cli

ENV_KEYS = ("WORKSPACE_ROOTS", "WORKSPACE_ROOT", "ZEPHYR_ROOT", "ELAB_ZEPHYR_ROOT")


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


def _make_ws(root, name="my-ws"):
    ws = root / name
    (ws / ".west").mkdir(parents=True)
    (ws / ".west" / "config").write_text("[core]\nrepository = .\n", encoding="utf-8")
    app = ws / "applications" / "stm32f4" / "hello_f411"
    app.mkdir(parents=True)
    (app / "CMakeLists.txt").write_text("project(hello_f411)\n", encoding="utf-8")
    prod = ws / "kharon-manifest" / "products" / "kharon"
    prod.mkdir(parents=True)
    (prod / "hello_f411.yaml").write_text("name: hello_f411\nchip: blackpill_f411ce\n",
                                          encoding="utf-8")
    return ws


def test_registry_roundtrip_and_pointer(tmp_path):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    entry = wsregistry.add(ide, ws)
    assert entry["name"] == "my-ws"
    assert [e["name"] for e in wsregistry.entries(ide)] == ["my-ws"]

    wsregistry.set_active(ide, ws)
    assert wsregistry.active(ide) == ws.resolve()
    assert wsregistry.pointer_path(ide).read_text(encoding="utf-8") == str(ws.resolve()).replace("\\", "/")


def test_config_uses_pointer_when_env_is_silent(tmp_path):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    wsregistry.add(ide, ws)
    wsregistry.set_active(ide, ws)

    cfg = Config(ide)
    assert cfg.workspace_root == ws.resolve()
    assert cfg.root_ctx()["ZEPHYR_ROOT"] == str(ws.resolve()).replace("\\", "/")


def test_env_beats_pointer(tmp_path, monkeypatch):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    other = tmp_path / "other-ws"
    other.mkdir()
    wsregistry.add(ide, ws)
    wsregistry.set_active(ide, ws)

    monkeypatch.setenv("WORKSPACE_ROOT", str(other))
    assert Config(ide).workspace_root == other.resolve()

    monkeypatch.delenv("WORKSPACE_ROOT")
    monkeypatch.setenv("WORKSPACE_ROOTS", os.pathsep.join([str(other), str(ws)]))
    assert Config(ide).workspace_root == other.resolve()


def test_deleted_target_falls_back_quietly(tmp_path):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    wsregistry.add(ide, ws)
    wsregistry.set_active(ide, ws)

    import shutil

    shutil.rmtree(ws)
    assert wsregistry.active(ide) is None
    cfg = Config(ide)
    assert cfg.workspace_root == (ide / "west").resolve()


def test_cli_add_use_current_remove(tmp_path, capsys, monkeypatch):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    ide.mkdir()
    monkeypatch.setenv("IDE_ROOT", str(ide))

    assert ws_cli.main(["add", str(ws), "--name", "demo"]) == 0
    assert wsregistry.pointer_path(ide).is_file() is False      # 只登记，不切换
    assert ws_cli.main(["use", "demo"]) == 0
    assert wsregistry.active(ide) == ws.resolve()

    assert ws_cli.main(["list"]) == 0
    out = capsys.readouterr().out
    assert "demo" in out and "west" in out

    assert ws_cli.main(["current"]) == 0
    out = capsys.readouterr().out
    assert "registry:active-workspace" in out

    assert ws_cli.main(["remove", "demo"]) == 0
    assert wsregistry.entries(ide) == []
    assert wsregistry.active(ide) is None


def test_cli_use_unregistered_path_registers_it(tmp_path, monkeypatch):
    ide = tmp_path / "kharon-ide"
    ws = _make_ws(tmp_path)
    ide.mkdir()
    monkeypatch.setenv("IDE_ROOT", str(ide))

    assert ws_cli.main(["use", str(ws)]) == 0
    assert [e["name"] for e in wsregistry.entries(ide)] == ["my-ws"]
    assert wsregistry.active(ide) == ws.resolve()


def test_cli_add_missing_dir_fails(tmp_path, capsys, monkeypatch):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    monkeypatch.setenv("IDE_ROOT", str(ide))
    assert ws_cli.main(["add", str(tmp_path / "nope")]) == 1
    assert "不存在" in capsys.readouterr().err


def test_duplicate_names_are_rejected(tmp_path):
    ide = tmp_path / "kharon-ide"
    a = _make_ws(tmp_path, "a")
    b = _make_ws(tmp_path, "b")
    wsregistry.add(ide, a, name="same")
    with pytest.raises(ValueError):
        wsregistry.add(ide, b, name="same")


def test_describe_reads_workspace_manifest(tmp_path):
    ws = _make_ws(tmp_path)
    (ws / "kharon-manifest" / "workspace.yaml").write_text(
        "schema_version: 1\nname: f411-lab\ndescription: F411 呼吸灯\n", encoding="utf-8")
    info = wsregistry.describe(ws)
    assert info["name"] == "f411-lab"
    assert info["description"] == "F411 呼吸灯"
    assert info["west"] is True
    assert info["apps"] == 1 and info["products"] == 1


def test_describe_exposes_entry_and_requires(tmp_path):
    ws = _make_ws(tmp_path)
    (ws / "kharon-manifest" / "workspace.yaml").write_text(
        "schema_version: 1\nname: demo\ndescription: 演示\n"
        "entry:\n  product: hello_f411\n  steps: doctor,build\n"
        "requires:\n  west_revision: " + "a" * 40 + "\n", encoding="utf-8")

    info = wsregistry.describe(ws)
    assert info["manifest"] is True
    assert info["entry"] == {"product": "hello_f411", "steps": "doctor,build"}
    assert info["requires"] == {"westRevision": "a" * 40}
    assert info["schemaVersion"] == 1


def test_state_dir_falls_back_when_ide_root_is_read_only(tmp_path, monkeypatch):
    ide = tmp_path / "ide"
    ide.mkdir()
    fallback = tmp_path / "state"
    monkeypatch.setattr(wsregistry, "fallback_state_dir", lambda: fallback)
    # 模拟受管安装：IDE 根不可写，只有 fallback 可写
    monkeypatch.setattr(wsregistry, "_probe_writable", lambda d: Path(d) == fallback)

    ws = tmp_path / "ws"
    ws.mkdir()
    entry = wsregistry.add(ide, ws, name="demo")

    assert entry["name"] == "demo"
    assert wsregistry.registry_path(ide).parent == fallback
    assert [e["name"] for e in wsregistry.entries(ide)] == ["demo"]
    assert not (ide / ".kharon").exists()


def test_state_dir_prefers_existing_primary(tmp_path):
    ide = tmp_path / "ide"
    (ide / ".kharon").mkdir(parents=True)
    (ide / ".kharon" / "workspaces.json").write_text(
        '{"version":1,"workspaces":[]}\n', encoding="utf-8")
    assert wsregistry.state_dir(ide) == ide / ".kharon"
