"""`kharon workspace pack/pull/init` 的夹具。

三条判据：① 包里没有产物与本机配置；② 拉取默认只写不存在的文件（不覆盖用户改动）；
③ zip 条目不能跳出落点目录（zip slip）。
"""
from __future__ import annotations

import zipfile
from pathlib import Path

import pytest

from elab.core import wsregistry
from kharon import workspace as ws_cli
from kharon import wspack

REPO = Path(__file__).resolve().parents[1]


def _make_ws(root, name="my-ws", *, west_commit="a" * 40):
    ws = root / name
    app = ws / "applications" / "stm32f4" / "hello_f411"
    app.mkdir(parents=True)
    (app / "CMakeLists.txt").write_text("project(hello_f411)\n", encoding="utf-8")
    (app / "src").mkdir()
    (app / "src" / "main.c").write_text("int main(void){return 0;}\n", encoding="utf-8")
    # 不该进包的东西
    (app / "build").mkdir()
    (app / "build" / "zephyr.elf").write_bytes(b"\x7fELF")
    (app / "src" / "main.c.map").write_text("map\n", encoding="utf-8")
    (app / "__pycache__").mkdir()
    (app / "__pycache__" / "x.pyc").write_bytes(b"\0")
    (ws / "kharon.local.yaml").write_text("tools: {}\n", encoding="utf-8")
    (ws / ".west").mkdir()
    (ws / ".west" / "config").write_text("[core]\n", encoding="utf-8")
    prod = ws / "kharon-manifest" / "products" / "kharon"
    prod.mkdir(parents=True)
    (prod / "hello_f411.yaml").write_text("name: hello_f411\n", encoding="utf-8")
    (ws / "kharon-manifest" / "west.yml").write_text(
        "manifest:\n  projects:\n    - name: zephyr\n      revision: " + west_commit + "\n"
        "zephyr:\n  commit: " + west_commit + "\n", encoding="utf-8")
    (ws / "README.md").write_text("# my ws\n", encoding="utf-8")
    return ws


def test_pack_keeps_sources_only_and_adds_manifest(tmp_path):
    ws = _make_ws(tmp_path)
    out = tmp_path / "dist" / "my-ws.zip"
    info = wspack.pack(ws, out)

    assert info["ok"] is True and out.is_file()
    assert info["generatedManifest"] is True
    assert info["westRevision"] == "a" * 40

    names = set(zipfile.ZipFile(out).namelist())
    assert "kharon-manifest/workspace.yaml" in names
    assert "applications/stm32f4/hello_f411/CMakeLists.txt" in names
    assert "README.md" in names
    for bad in ("build/", "__pycache__", "kharon.local.yaml", ".west/", ".elf", ".map", ".pyc"):
        assert not any(bad in n for n in names), f"{bad} 不应进包：{sorted(names)}"

    manifest = zipfile.ZipFile(out).read("kharon-manifest/workspace.yaml").decode("utf-8")
    assert "name: my-ws" in manifest
    assert "product: hello_f411" in manifest


def test_pack_keeps_authored_manifest(tmp_path):
    ws = _make_ws(tmp_path)
    (ws / "kharon-manifest" / "workspace.yaml").write_text(
        "schema_version: 1\nname: lab\ndescription: 我的实验台\n", encoding="utf-8")
    info = wspack.pack(ws, tmp_path / "lab.zip")
    assert info["generatedManifest"] is False
    text = zipfile.ZipFile(tmp_path / "lab.zip").read("kharon-manifest/workspace.yaml").decode("utf-8")
    assert "name: lab" in text and "我的实验台" in text


def test_pull_only_writes_missing_files(tmp_path):
    ws = _make_ws(tmp_path)
    archive = tmp_path / "my-ws.zip"
    wspack.pack(ws, archive)

    dest = tmp_path / "pulled"
    keep = dest / "applications" / "stm32f4" / "hello_f411" / "src" / "main.c"
    keep.parent.mkdir(parents=True)
    keep.write_text("// 用户自己的改动\n", encoding="utf-8")

    info = wspack.pull(archive, dest)
    assert keep.read_text(encoding="utf-8") == "// 用户自己的改动\n"
    assert info["created"] > 0 and info["skipped"] >= 1
    assert info["name"] == "my-ws"
    assert (dest / "kharon-manifest" / "workspace.yaml").is_file()

    # overwrite=true 才会覆盖
    info2 = wspack.pull(archive, dest, overwrite=True)
    assert keep.read_text(encoding="utf-8") != "// 用户自己的改动\n"
    assert info2["skipped"] == 0


def test_pull_rejects_zip_slip(tmp_path):
    evil = tmp_path / "evil.zip"
    with zipfile.ZipFile(evil, "w") as zf:
        zf.writestr("../escaped.txt", "boom")
        zf.writestr("applications/x/CMakeLists.txt", "project(x)\n")
    dest = tmp_path / "safe" / "ws"
    wspack.pull(evil, dest)
    assert (dest / "applications" / "x" / "CMakeLists.txt").is_file()
    assert not (tmp_path / "safe" / "escaped.txt").exists()
    assert not (tmp_path / "escaped.txt").exists()


def test_pull_from_directory(tmp_path):
    src = _make_ws(tmp_path, "source-ws")
    dest = tmp_path / "copied"
    info = wspack.pull(src, dest)
    assert info["created"] > 0
    assert (dest / "applications" / "stm32f4" / "hello_f411" / "CMakeLists.txt").is_file()
    assert not (dest / "kharon.local.yaml").exists()


def test_cli_init_registers_workspace(tmp_path, monkeypatch, capsys):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    monkeypatch.setenv("IDE_ROOT", str(ide))
    # 插件形态会显式给骨架路径（插件装在 node_modules 时 IDE 根下没有它）
    monkeypatch.setenv(
        "KHARON_WORKSPACE_TEMPLATE",
        str(REPO / "packages" / "dsh-kharon-cockpit" / "zephyr-workspace-exp"))
    dest = tmp_path / "new-ws"

    assert ws_cli.main(["init", str(dest), "--use"]) == 0
    out = capsys.readouterr().out
    assert "已写入示例工作区" in out
    assert [e["name"] for e in wsregistry.entries(ide)] == ["new-ws"]
    assert wsregistry.active(ide) == dest.resolve()
    assert (dest / "kharon-manifest" / "products" / "kharon" / "hello_f411.yaml").is_file()


def test_cli_pack_then_pull(tmp_path, monkeypatch, capsys):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    monkeypatch.setenv("IDE_ROOT", str(ide))
    ws = _make_ws(tmp_path)
    archive = tmp_path / "out" / "my-ws.zip"

    assert ws_cli.main(["pack", "--root", str(ws), "--out", str(archive)]) == 0
    assert archive.is_file()

    dest = tmp_path / "incoming"
    assert ws_cli.main(["pull", str(archive), "--to", str(dest), "--use"]) == 0
    out = capsys.readouterr().out
    assert "已登记工作区" in out
    assert wsregistry.active(ide) == dest.resolve()
    assert (dest / "applications" / "stm32f4" / "hello_f411" / "src" / "main.c").is_file()


def test_pack_rejects_empty_directory(tmp_path):
    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(ValueError):
        wspack.pack(empty, tmp_path / "x.zip")
