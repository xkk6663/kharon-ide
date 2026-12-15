"""test_workspace_contract —— 工作区契约的纯度、围栏、降级与适配器映射。

运行：``python -m unittest tests.test_workspace_contract``

覆盖（对应 ``docs/design/技术方案_工作区分层解耦.md`` §3 / §6-P1）：

1. **纯度门禁**：``services/elab/contracts/**`` 不得出现生态词汇（本文件是词表的
   唯一持有者 —— 词表放在被禁目录里就等于没禁）；
2. 值对象可 JSON 序列化（这是进程外 provider 的线格式前提）；
3. 路径围栏 ``contained`` 的三个坑：越界、前缀骗过、空值；
4. 注册表的降级：provider 抛异常不许冒到调用方，只进 ``errors``；
5. 注册表的路由与去重：两个 provider 报同一个 id 时只留一条；
6. 适配器把工作区事实翻成统一模型的三种形态（正常 / 降级 / 不认领）。

全部离线：不读真工作区、不跑 west、不需要 host.local.yaml。
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "services"))

from elab.contracts import workspace as wsc                    # noqa: E402
from elab.workspaces.providers import zephyr as zprov           # noqa: E402
from elab.workspaces.registry import WorkspaceRegistry          # noqa: E402

#: 纯度门禁的词表（放这里而不是 contracts/，否则被禁目录自己持有了黑名单）。
ECOLOGY_WORDS = ("zephyr", "west")
CONTRACTS_DIR = ROOT / "services" / "elab" / "contracts"


def _facts(**kw) -> SimpleNamespace:
    base = dict(present=False, topdir="", zephyr_base="", cmake_usable=False,
                app_dir="", topology="none", app_role="standalone")
    base.update(kw)
    return SimpleNamespace(**base)


class _FakeProvider:
    """最小 provider：可控地返回/抛异常，并数调用次数。"""

    def __init__(self, pid, *, ws=None, rows=None, views=None, fail=()):
        self.info = wsc.ProviderInfo(
            id=pid, version="test", api=1,
            capabilities=frozenset({wsc.CAP_TARGETS, wsc.CAP_VIEWS}))
        self._ws = ws
        self._rows = rows or []
        self._views = views or []
        self._fail = set(fail)
        self.calls = {"discover": 0, "list": 0, "targets": 0, "views": 0, "view": 0}

    def _tick(self, op):
        self.calls[op] += 1
        if op in self._fail:
            raise RuntimeError(f"{op} 故意失败")

    def discover(self, start=""):
        self._tick("discover")
        return self._ws

    def list_workspaces(self):
        self._tick("list")
        return [self._ws] if self._ws is not None else []

    def targets(self, workspace, *, refresh=False):
        self._tick("targets")
        return list(self._rows)

    def views(self, workspace):
        self._tick("views")
        return list(self._views)

    def view(self, workspace, view_id, target=""):
        self._tick("view")
        return {"view": view_id, "target": target}


class ContractPurityTest(unittest.TestCase):
    """契约目录不许出现生态词汇。"""

    def test_contract_purity(self):
        bad: list[str] = []
        for path in sorted(CONTRACTS_DIR.rglob("*.py")):
            text = path.read_text(encoding="utf-8", errors="replace").lower()
            for word in ECOLOGY_WORDS:
                if word in text:
                    bad.append(f"{path.relative_to(ROOT).as_posix()} 含 {word!r}")
        self.assertEqual(bad, [], "契约层混入生态词汇：\n  " + "\n  ".join(bad))


class ValueObjectTest(unittest.TestCase):
    def test_workspace_to_dict_is_json(self):
        ws = wsc.Workspace(id="p:x#1", root="/tmp/x", provider="p",
                           label="x", capabilities=frozenset({"build", "views"}))
        blob = json.dumps(ws.to_dict(), ensure_ascii=False)
        self.assertIn('"capabilities": ["build", "views"]', blob)
        self.assertTrue(ws.supports("views"))
        self.assertFalse(ws.supports("flash"))
        self.assertFalse(ws.supports("不存在的能力"))     # 未知能力不抛

    def test_target_defaults_and_serialization(self):
        t = wsc.Target(id="app", label="app", board="vendor/board")
        d = t.to_dict()
        self.assertEqual(d["artifacts"], {})
        json.dumps(d, ensure_ascii=False)

    def test_view_decl_defaults(self):
        v = wsc.ViewDecl(id="kconfig")
        self.assertEqual((v.scope, v.kind), ("target", "json"))


class PathFenceTest(unittest.TestCase):
    def test_inside_and_outside(self):
        root = str(Path(__file__).resolve().parent)
        self.assertTrue(wsc.contained(root, str(Path(root) / "a" / "b")))
        self.assertTrue(wsc.contained(root, root))                  # 根本身算在内
        self.assertFalse(wsc.contained(root, str(Path(root).parent / "other")))

    def test_prefix_does_not_fool_fence(self):
        """字符串前缀相同、目录不同时不能判"在内"（必须 resolve 后比）。"""
        root = str(ROOT / "services" / "elab" / "contracts")
        self.assertFalse(wsc.contained(root, root + "_bak"))

    def test_empty_inputs_are_rejected(self):
        self.assertFalse(wsc.contained("", "/tmp/x"))
        self.assertFalse(wsc.contained("/tmp/x", ""))


class RegistryTest(unittest.TestCase):
    def _ws(self, pid="p", wid="ws#1", root="/tmp/ws"):
        return wsc.Workspace(id=wid, root=root, provider=pid,
                             capabilities=frozenset({wsc.CAP_TARGETS}))

    def test_list_degrades_on_provider_error(self):
        reg = WorkspaceRegistry(None, providers=[_FakeProvider("p", fail={"list"})])
        self.assertEqual(reg.list(), [])                  # 不抛
        self.assertEqual(len(reg.errors), 1)
        self.assertEqual(reg.errors[0]["op"], "list")

    def test_targets_degrades_on_provider_error(self):
        reg = WorkspaceRegistry(None, providers=[
            _FakeProvider("p", ws=self._ws(), fail={"targets"})])
        self.assertEqual(reg.targets("ws#1"), [])
        self.assertTrue(any(e["op"] == "targets" for e in reg.errors))

    def test_list_dedup_and_route(self):
        a = _FakeProvider("p", ws=self._ws("p", "ws#1"), rows=[wsc.Target(id="t1")])
        b = _FakeProvider("q", ws=self._ws("q", "ws#1"), rows=[wsc.Target(id="t2")])
        reg = WorkspaceRegistry(None, providers=[a, b])
        self.assertEqual([w.id for w in reg.list()], ["ws#1"])   # 同名只留先到者
        self.assertEqual([t.id for t in reg.targets("ws#1")], ["t1"])
        self.assertEqual(b.calls["targets"], 0)                  # 不越权路由

    def test_list_is_cached(self):
        p = _FakeProvider("p", ws=self._ws())
        reg = WorkspaceRegistry(None, providers=[p], ttl=60)
        reg.list()
        reg.list()
        self.assertEqual(p.calls["list"], 1)
        reg.list(refresh=True)
        self.assertEqual(p.calls["list"], 2)

    def test_unknown_workspace_view_raises(self):
        reg = WorkspaceRegistry(None, providers=[_FakeProvider("p", ws=self._ws())])
        with self.assertRaises(wsc.WorkspaceError):
            reg.view("不存在", "kconfig")

    def test_views_absent_provider_returns_empty(self):
        reg = WorkspaceRegistry(None, providers=[_FakeProvider("p", ws=self._ws())])
        reg.list()
        self.assertEqual(reg.views("ws#1"), [])

    def test_describe_exposes_provider_self_description(self):
        reg = WorkspaceRegistry(None, providers=[_FakeProvider("p")])
        info = reg.describe()["providers"][0]
        self.assertEqual(info["id"], "p")
        self.assertEqual(info["transport"], "builtin")


class ZephyrAdapterTest(unittest.TestCase):
    """适配器只做翻译：三种形态 + 视图声明。全部用手造 facts，不碰磁盘。"""

    def setUp(self):
        self.prov = zprov.ZephyrWorkspaces(cfg=None)

    def test_present_workspace_is_ok(self):
        ws = self.prov._to_workspace(_facts(
            present=True, topdir=str(ROOT), zephyr_base=str(ROOT / "services")))
        self.assertIsNotNone(ws)
        assert ws is not None
        self.assertEqual(ws.health, wsc.HEALTH_OK)
        self.assertTrue(ws.supports(wsc.CAP_VIEWS))
        self.assertEqual(ws.provider, zprov.PROVIDER_ID)
        self.assertEqual(ws.label, ROOT.name)

    def test_workspace_without_core_root_is_degraded(self):
        ws = self.prov._to_workspace(_facts(present=True, topdir=str(ROOT)))
        assert ws is not None
        self.assertEqual(ws.health, wsc.HEALTH_DEGRADED)
        self.assertTrue(ws.hint)                     # 必须给一句修复建议
        self.assertTrue(ws.supports(wsc.CAP_BUILD))

    def test_base_only_project_is_claimed_but_has_no_views(self):
        ws = self.prov._to_workspace(_facts(
            cmake_usable=True, app_dir=str(ROOT), zephyr_base=str(ROOT)))
        assert ws is not None
        self.assertEqual(ws.health, wsc.HEALTH_DEGRADED)
        self.assertFalse(ws.supports(wsc.CAP_VIEWS))
        self.assertEqual(self.prov.views(ws), [])

    def test_unclaimed_directory_returns_none(self):
        self.assertIsNone(self.prov._to_workspace(_facts()))

    def test_workspace_id_is_stable(self):
        f = _facts(present=True, topdir=str(ROOT), zephyr_base=str(ROOT))
        self.assertEqual(self.prov._to_workspace(f).id,
                         self.prov._to_workspace(f).id)

    def test_views_are_declared_by_provider_not_core(self):
        self.assertEqual({v.id for v in zprov.VIEWS},
                         {"deps", "runners", "kconfig", "devicetree", "footprint"})
        for v in zprov.VIEWS:
            self.assertEqual(v.kind, "json")

    def test_unknown_view_is_rejected(self):
        ws = self.prov._to_workspace(_facts(
            present=True, topdir=str(ROOT), zephyr_base=str(ROOT)))
        assert ws is not None
        with self.assertRaises(wsc.WorkspaceError):
            self.prov.view(ws, "不存在的视图", target="t")


if __name__ == "__main__":
    unittest.main()
