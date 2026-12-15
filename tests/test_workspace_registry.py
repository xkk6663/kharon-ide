"""``kharon workspace`` 与登记簿的夹具。

守三条：① 指针能真正改掉 ``Config.workspace_roots``；
② 环境变量永远压过指针；③ 指针指向的目录被删掉时安静回落，不留坏状态。
"""
from __future__ import annotations

import os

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
