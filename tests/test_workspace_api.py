"""工作区登记簿的 HTTP 面（`/api/workspaces*`）夹具。

不起真服务：直接调路由函数，断言「UI 能拿到的事实」与「写口的副作用」。
"""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from cockpit.api.routes import workspace as routes  # noqa: E402
from elab.core import wsregistry  # noqa: E402
from elab.core.config import Config  # noqa: E402


class FakeHandler:
    def __init__(self, root, body=None):
        self.cfg = Config(root)
        self._body_value = body
        self.response = None

    def _json(self, obj, code=200):
        self.response = (code, obj)
        return True

    def _err(self, code, message):
        self.response = (code, {"ok": False, "message": message})
        return True

    def _body(self):
        return self._body_value


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for key in ("WORKSPACE_ROOTS", "WORKSPACE_ROOT", "ZEPHYR_ROOT", "ELAB_ZEPHYR_ROOT"):
        monkeypatch.delenv(key, raising=False)


def _make_ws(root, name="my-ws"):
    ws = root / name
    app = ws / "applications" / "stm32f4" / "hello_f411"
    app.mkdir(parents=True)
    (app / "CMakeLists.txt").write_text("project(hello_f411)\n", encoding="utf-8")
    prod = ws / "kharon-manifest" / "products" / "kharon"
    prod.mkdir(parents=True)
    (prod / "hello_f411.yaml").write_text("name: hello_f411\n", encoding="utf-8")
    (ws / ".west").mkdir()
    (ws / ".west" / "config").write_text("[core]\n", encoding="utf-8")
    return ws


def test_list_and_check(tmp_path):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    ws = _make_ws(tmp_path)
    wsregistry.add(ide, ws, name="demo")

    h = FakeHandler(ide)
    assert routes.handle_get(h, "/api/workspaces", {}) is True
    code, body = h.response
    assert code == 200 and body["workspaces"][0]["name"] == "demo"
    assert body["workspaces"][0]["apps"] == 1

    h2 = FakeHandler(ide)
    routes.handle_get(h2, "/api/workspaces/check", {"path": [str(ws)]})
    assert h2.response[1]["exists"] is True and h2.response[1]["west"] is True


def test_add_and_use_then_remove(tmp_path):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    ws = _make_ws(tmp_path)

    h = FakeHandler(ide, {"path": str(ws), "name": "demo"})
    assert routes.handle_post(h, SimpleNamespace(path="/api/workspaces"), {}) is True
    assert h.response[0] == 200 and h.response[1]["restartRequired"] is True
    assert [e["name"] for e in wsregistry.entries(ide)] == ["demo"]

    h2 = FakeHandler(ide, {"target": "demo"})
    routes.handle_post(h2, SimpleNamespace(path="/api/workspaces/active"), {})
    assert h2.response[0] == 200
    assert wsregistry.active(ide) == ws.resolve()

    h3 = FakeHandler(ide, {"target": "demo"})
    routes.handle_post(h3, SimpleNamespace(path="/api/workspaces/remove"), {})
    assert h3.response[0] == 200
    assert wsregistry.entries(ide) == []


def test_add_rejects_relative_path(tmp_path):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    h = FakeHandler(ide, {"path": "relative/ws"})
    routes.handle_post(h, SimpleNamespace(path="/api/workspaces"), {})
    assert h.response[0] == 400
    assert "绝对路径" in h.response[1]["message"]


def test_use_unknown_target_is_404(tmp_path):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    h = FakeHandler(ide, {"target": "nope"})
    routes.handle_post(h, SimpleNamespace(path="/api/workspaces/active"), {})
    assert h.response[0] == 404


def test_init_writes_skeleton_and_registers(tmp_path, monkeypatch):
    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    monkeypatch.setenv(
        "KHARON_WORKSPACE_TEMPLATE",
        str(REPO / "packages" / "dsh-kharon-cockpit" / "zephyr-workspace-exp"),
    )
    dest = tmp_path / "fresh-ws"
    h = FakeHandler(ide, {"path": str(dest), "use": True})
    routes.handle_post(h, SimpleNamespace(path="/api/workspaces/init"), {})
    code, body = h.response
    assert code == 200, body
    assert body["created"] > 0
    assert (dest / "kharon-manifest" / "products" / "kharon" / "hello_f411.yaml").is_file()
    assert wsregistry.active(ide) == dest.resolve()


def test_discover_finds_workspaces_but_skips_build_and_depth(tmp_path):
    ide = tmp_path / "ide"
    ide.mkdir()
    outer = tmp_path / "outer"
    ws1 = _make_ws(outer, "w1")                      # 深度 1：应被发现
    fake = outer / "build" / "fake"                   # 在 build/ 下：必须跳过
    (fake / ".west").mkdir(parents=True)
    (fake / ".west" / "config").write_text("[core]\n", encoding="utf-8")
    deep = outer / "a" / "b" / "w2"                   # 深度 3：depth=2 时不应被发现
    (deep / ".west").mkdir(parents=True)
    (deep / ".west" / "config").write_text("[core]\n", encoding="utf-8")

    h = FakeHandler(ide)
    routes.handle_get(h, "/api/workspaces/discover",
                      {"roots": [str(outer)], "depth": ["2"]})
    code, body = h.response
    assert code == 200
    paths = [c["path"] for c in body["candidates"]]
    assert any(p.lower().endswith("w1") for p in paths)
    assert not any("fake" in p for p in paths)
    assert not any(p.lower().endswith("w2") for p in paths)
    assert body["candidates"][0]["platform"]["want"] == ""     # 临时 IDE 没有骨架
    assert body["candidates"][0]["registered"] is False


def test_discover_defaults_and_hint(tmp_path):
    ide = tmp_path / "ide"
    ide.mkdir()
    h = FakeHandler(ide)
    routes.handle_get(h, "/api/workspaces/discover", {"roots": [str(tmp_path / "nope")]})
    code, body = h.response
    assert code == 200 and body["candidates"] == []
    assert "没发现" in body["hint"]


def test_discover_uses_env_search_roots(tmp_path, monkeypatch):
    ide = tmp_path / "ide"
    ide.mkdir()
    outer = tmp_path / "outer"
    _make_ws(outer, "w1")
    monkeypatch.setenv("WORKSPACE_SEARCH_ROOTS", str(outer))

    h = FakeHandler(ide)
    routes.handle_get(h, "/api/workspaces/discover", {})
    code, body = h.response
    assert code == 200
    assert body["rootsSource"] == "env:WORKSPACE_SEARCH_ROOTS"
    assert body["roots"] == [str(outer)]
    assert len(body["candidates"]) == 1


def test_pull_zip_registers(tmp_path):
    from kharon import wspack

    ide = tmp_path / "kharon-ide"
    ide.mkdir()
    ws = _make_ws(tmp_path)
    archive = tmp_path / "packed.zip"
    wspack.pack(ws, archive)

    dest = tmp_path / "incoming"
    h = FakeHandler(ide, {"src": str(archive), "to": str(dest), "use": True})
    routes.handle_post(h, SimpleNamespace(path="/api/workspaces/pull"), {})
    code, body = h.response
    assert code == 200, body
    assert body["created"] > 0
    assert (dest / "kharon-manifest" / "workspace.yaml").is_file()
    assert wsregistry.active(ide) == dest.resolve()
