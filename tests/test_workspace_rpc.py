"""test_workspace_rpc —— 进程外 provider 的协议、校验与生命周期（P3）。

运行：``python -m pytest tests/test_workspace_rpc.py -q``

覆盖（对应 ``docs/design/技术方案_工作区分层解耦.md`` §4 / §5-P3）：

1. **初始化超时**：``initialize`` 不应答 → ``ProviderUnavailable``（不是裸
   ``subprocess.TimeoutExpired``），且**必须收尸**；
2. **进程崩溃**：子进程一启动就退出 → ``ProviderUnavailable``；
3. **坏 schema**：返回值不是契约模型 → ``ProviderDefect(code=bad-request)``；
4. **路径越界**：target 的路径越出工作区根 → ``ProviderDefect(code=path-escape)``；
5. 协议正常路径：discover / listWorkspaces / targets / views / view 往返；
6. **loader**：坏 manifest 被跳过并进 ``errors``（不抛）；懒拉起（第一次真正
   调用之前不许 spawn）。

全部离线：假 provider 是临时目录里的一个小脚本，不依赖真 manifest、真工作区、
``host.local.yaml``；``PYTHONPATH`` 由 loader 注入（本测试顺带验证这条）。
"""

from __future__ import annotations

import os
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "services"))

from elab.core.config import Config                                  # noqa: E402
from elab.workspaces import loader, rpc                              # noqa: E402

#: 假 provider：用真 ``serve()`` 撑起服务端，所以这个文件同时验证协议两半。
FAKE_PROVIDER = textwrap.dedent(
    '''
    """假 workspace provider（测试夹具，不参与产品）。"""
    import os
    import sys
    import time

    MODE = sys.argv[1] if len(sys.argv) > 1 else "ok"
    HERE = os.path.dirname(os.path.abspath(__file__))
    # provider id 可被宿主环境改写：注册表回落用例需要一个与内置实现**同 id** 的插件
    PID = os.environ.get("FAKE_PROVIDER_ID", "fake")

    if MODE == "timeout":
        time.sleep(60)          # initialize 永不回应
        raise SystemExit(0)

    if MODE == "crash":
        raise SystemExit(3)     # 一启动就死

    if MODE == "garbage":
        sys.stdout.write("这不是 JSON\\n")
        sys.stdout.flush()
        time.sleep(60)
        raise SystemExit(0)

    # PYTHONPATH 由 loader 注入（services 目录），所以这里能 import elab
    from elab.contracts.workspace import ProviderInfo, Target, ViewDecl, Workspace
    from elab.workspaces import rpc

    if MODE == "ok":
        # 懒拉起的探针：被 spawn 过就留个戳
        with open(os.path.join(HERE, "spawned.txt"), "w", encoding="utf-8") as fh:
            fh.write(str(os.getpid()))


    class _BadInfo:
        """initialize 返回坏 schema：id 不是字符串。"""

        def to_dict(self):
            return {"id": 123, "api": "x"}


    class FakeProvider:
        def __init__(self):
            self.info = (_BadInfo() if MODE == "badschema"
                         else ProviderInfo(id=PID, version="0.0.1", api=1,
                                           capabilities=frozenset({"targets", "views"})))

        def _ws(self):
            return Workspace(id=PID + ":ws#1", root=HERE, provider=PID, label="fake",
                             capabilities=frozenset({"targets", "views"}))

        def discover(self, start=""):
            return self._ws()

        def list_workspaces(self):
            return [self._ws()]

        def targets(self, workspace, refresh=False):
            if MODE == "escape":
                # 越界：父目录不是这个工作区的一部分
                return [Target(id="t1", root=os.path.dirname(HERE))]
            return [Target(id="t1", label="t1", root=HERE)]

        def views(self, workspace):
            return [ViewDecl(id="hello", label="hello")]

        def view(self, workspace, view_id, target=""):
            return {"hello": "world", "target": target}


    rpc.serve(lambda facts: FakeProvider())
    '''
).lstrip("\n")


def _manifest_text(py: str, script: str, mode: str, *, timeout_s: float = 5,
                   idle_stop_s: float = 1800, provider_api: int = 1) -> str:
    """写一份合法 manifest（路径用正斜杠：内核的 YAML 子集会吃反斜杠转义）。"""
    return textwrap.dedent(
        f"""\
        schema_version: 1
        provider_api: {provider_api}
        id: fake
        version: 0.1.0
        license: MIT
        description: 假 provider（测试用）
        capabilities: [targets, views]
        transport:
          kind: stdio
          command: ["{py}", "{script}", "{mode}"]
        env:
          inject: [WORKSPACE_ROOTS, PROVIDER_CACHE_DIR]
        health:
          timeout_s: {timeout_s}
          idle_stop_s: {idle_stop_s}
        """
    )


class RpcProviderTest(unittest.TestCase):
    """四类失败 + 一条正常路径；每个用例一个独立的发现根（也避开 loader 缓存）。"""

    _counter = 0

    def setUp(self):
        loader.reset()
        self._saved = os.environ.get(loader.ROOTS_ENV)
        self._tmp = tempfile.TemporaryDirectory(prefix="kharon_rpc_")
        self.addCleanup(self._cleanup)

    def tearDown(self):
        loader.reset()

    def _cleanup(self):
        if self._saved is None:
            os.environ.pop(loader.ROOTS_ENV, None)
        else:
            os.environ[loader.ROOTS_ENV] = self._saved
        self._tmp.cleanup()

    # ── 夹具 ───────────────────────────────────────────────────
    def _make(self, mode: str, **kw) -> Path:
        """临时发现根 + 一份指向假脚本的 manifest。"""
        RpcProviderTest._counter += 1
        root = Path(self._tmp.name) / f"root{RpcProviderTest._counter}"
        pkg = root / "fake"
        pkg.mkdir(parents=True, exist_ok=True)
        script = pkg / "fake_provider.py"
        script.write_text(FAKE_PROVIDER, encoding="utf-8")
        (pkg / loader.MANIFEST_NAME).write_text(
            _manifest_text(Path(sys.executable).as_posix(),
                           script.as_posix(), mode, **kw),
            encoding="utf-8")
        os.environ[loader.ROOTS_ENV] = str(root)
        return root

    def _load_one(self, root: Path):
        errors: list[dict] = []
        providers = loader.load(Config(root=root), errors)
        self.assertEqual(errors, [], f"manifest 不该有问题：{errors}")
        self.assertEqual(len(providers), 1)
        return providers[0], errors

    # ── ① 初始化超时 ───────────────────────────────────────────
    def test_initialize_timeout_is_provider_unavailable(self):
        root = self._make("timeout", timeout_s=0.3)
        prov, _ = self._load_one(root)
        started = time.time()
        with self.assertRaises(rpc.ProviderUnavailable) as ctx:
            prov.discover("")
        elapsed = time.time() - started
        self.assertIn("超时", str(ctx.exception))
        self.assertLess(elapsed, 20, "超时后必须立刻收尸，不能陪着子进程熬")
        self.assertFalse(prov.is_alive, "超时后子进程必须被收掉")

    # ── ② 进程崩溃 ─────────────────────────────────────────────
    def test_crashed_process_is_provider_unavailable(self):
        root = self._make("crash")
        prov, _ = self._load_one(root)
        with self.assertRaises(rpc.ProviderUnavailable) as ctx:
            prov.discover("")
        self.assertIn("退出", str(ctx.exception))

    # ── ③ 坏 schema ────────────────────────────────────────────
    def test_bad_schema_is_plugin_defect(self):
        root = self._make("badschema")
        prov, _ = self._load_one(root)
        with self.assertRaises(rpc.ProviderDefect) as ctx:
            prov.discover("")
        self.assertEqual(ctx.exception.code, rpc.CODE_BAD_REQUEST)
        self.assertIsInstance(ctx.exception, rpc.ProviderUnavailable)

    def test_illegal_json_is_provider_unavailable(self):
        root = self._make("garbage", timeout_s=5)
        prov, _ = self._load_one(root)
        with self.assertRaises(rpc.ProviderUnavailable) as ctx:
            prov.discover("")
        self.assertIn("非法 JSON", str(ctx.exception))

    # ── ④ 路径越界 ─────────────────────────────────────────────
    def test_path_escape_is_plugin_defect(self):
        root = self._make("escape")
        prov, _ = self._load_one(root)
        ws = prov.discover("")
        self.assertIsNotNone(ws)
        assert ws is not None
        with self.assertRaises(rpc.ProviderDefect) as ctx:
            prov.targets(ws)
        self.assertEqual(ctx.exception.code, rpc.CODE_PATH_ESCAPE)

    # ── 正常路径（协议两半都对得上）─────────────────────────────
    def test_roundtrip_discover_list_targets_views_view(self):
        root = self._make("ok")
        prov, _ = self._load_one(root)
        self.assertEqual(prov.info.id, "fake")
        self.assertEqual(prov.info.transport, "rpc")
        self.assertTrue(str(prov.info.manifest).endswith(loader.MANIFEST_NAME))

        ws = prov.discover("")
        assert ws is not None
        self.assertEqual(ws.provider, "fake")        # provider 由核心钉死
        self.assertEqual(ws.capabilities, frozenset({"targets", "views"}))
        self.assertEqual([w.id for w in prov.list_workspaces()], [ws.id])

        rows = prov.targets(ws)
        self.assertEqual([t.id for t in rows], ["t1"])
        self.assertEqual([v.id for v in prov.views(ws)], ["hello"])
        payload = prov.view(ws, "hello", target="t1")
        self.assertEqual(payload["hello"], "world")
        self.assertEqual(payload["target"], "t1")

    # ── 生命周期 ───────────────────────────────────────────────
    def test_lazy_spawn_only_on_first_call(self):
        root = self._make("ok")
        marker = root / "fake" / "spawned.txt"
        prov, _ = self._load_one(root)
        self.assertFalse(marker.exists(), "load() 只读 manifest，不许 spawn")
        prov.discover("")
        self.assertTrue(marker.exists(), "第一次真正调用才拉起")

    def test_idle_stop_reaps_process(self):
        root = self._make("ok", idle_stop_s=0.2)
        prov, _ = self._load_one(root)
        prov.discover("")
        self.assertTrue(prov.is_alive)
        time.sleep(0.4)
        self.assertEqual(loader.reap_idle(), 1)
        self.assertFalse(prov.is_alive)


class LoaderManifestTest(unittest.TestCase):
    """manifest 校验：坏的一律跳过并进 errors，绝不抛。"""

    def setUp(self):
        loader.reset()
        self._saved = os.environ.get(loader.ROOTS_ENV)
        self._tmp = tempfile.TemporaryDirectory(prefix="kharon_rpc_manifest_")
        self.addCleanup(self._cleanup)

    def _cleanup(self):
        if self._saved is None:
            os.environ.pop(loader.ROOTS_ENV, None)
        else:
            os.environ[loader.ROOTS_ENV] = self._saved
        loader.reset()
        self._tmp.cleanup()

    def _write(self, text: str) -> Path:
        pkg = Path(self._tmp.name) / "bad"
        pkg.mkdir(parents=True, exist_ok=True)
        (pkg / loader.MANIFEST_NAME).write_text(text, encoding="utf-8")
        os.environ[loader.ROOTS_ENV] = self._tmp.name
        return pkg

    def test_bad_manifest_is_skipped_and_recorded(self):
        self._write(_manifest_text("python", "x.py", "ok", provider_api=2))
        errors: list[dict] = []
        self.assertEqual(loader.load(Config(root=self._tmp.name), errors), [])
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0]["op"], "manifest")
        self.assertIn("provider_api", errors[0]["message"])

    def test_missing_transport_kind_is_skipped(self):
        self._write(textwrap.dedent(
            """\
            schema_version: 1
            provider_api: 1
            id: bad
            version: 0.1.0
            transport:
              kind: http
              command: [python, -m, x]
            """))
        errors: list[dict] = []
        self.assertEqual(loader.load(Config(root=self._tmp.name), errors), [])
        self.assertIn("stdio", errors[0]["message"])

    def test_empty_command_is_skipped(self):
        self._write(textwrap.dedent(
            """\
            schema_version: 1
            provider_api: 1
            id: bad
            version: 0.1.0
            transport:
              kind: stdio
              command: []
            """))
        errors: list[dict] = []
        self.assertEqual(loader.load(Config(root=self._tmp.name), errors), [])
        self.assertIn("transport.command", errors[0]["message"])

    def test_manifest_file_as_root_is_accepted(self):
        pkg = Path(self._tmp.name) / "direct"
        pkg.mkdir(parents=True, exist_ok=True)
        manifest = pkg / loader.MANIFEST_NAME
        manifest.write_text(_manifest_text("python", "x.py", "ok"), encoding="utf-8")
        os.environ[loader.ROOTS_ENV] = str(manifest)     # 发现根直接指向文件
        providers = loader.load(Config(root=self._tmp.name), [])
        self.assertEqual([p.info.id for p in providers], ["fake"])


class RegistryFallbackTest(unittest.TestCase):
    """RPC 不可用 → 进程内兜底（判据在注册表，不在 loader）。"""

    def setUp(self):
        loader.reset()
        self._saved = os.environ.get(loader.ROOTS_ENV)
        self._saved_pid = os.environ.get("FAKE_PROVIDER_ID")
        # 让假插件与内置实现**同 id**（zephyr）：回落判据就是按 id 配对的
        os.environ["FAKE_PROVIDER_ID"] = "zephyr"
        self._tmp = tempfile.TemporaryDirectory(prefix="kharon_rpc_fallback_")
        self.addCleanup(self._cleanup)

    def _cleanup(self):
        if self._saved is None:
            os.environ.pop(loader.ROOTS_ENV, None)
        else:
            os.environ[loader.ROOTS_ENV] = self._saved
        if self._saved_pid is None:
            os.environ.pop("FAKE_PROVIDER_ID", None)
        else:
            os.environ["FAKE_PROVIDER_ID"] = self._saved_pid
        loader.reset()
        self._tmp.cleanup()

    def _write_manifest(self, mode: str, *, pid: str = "zephyr") -> Path:
        pkg = Path(self._tmp.name) / "zephyr"
        pkg.mkdir(parents=True, exist_ok=True)
        script = pkg / "fake_provider.py"
        script.write_text(FAKE_PROVIDER, encoding="utf-8")
        text = _manifest_text(Path(sys.executable).as_posix(),
                              script.as_posix(), mode).replace("id: fake", f"id: {pid}")
        (pkg / loader.MANIFEST_NAME).write_text(text, encoding="utf-8")
        os.environ[loader.ROOTS_ENV] = self._tmp.name
        return pkg

    def test_crashed_rpc_provider_falls_back_to_builtin(self):
        from elab.workspaces.registry import WorkspaceRegistry

        self._write_manifest("crash")
        cfg = Config(root=self._tmp.name)
        reg = WorkspaceRegistry(cfg)
        self.assertEqual([p.id for p in reg.providers()], ["zephyr"])
        self.assertEqual(reg.providers()[0].transport, "rpc")
        # 第一次调用才暴露"插件挂了" → 就地回落，且不抛
        reg.list()
        self.assertTrue(any("回落" in e["message"] for e in reg.errors))
        self.assertEqual(reg.providers()[0].transport, "builtin")

    def test_no_manifest_falls_back_to_builtin(self):
        from elab.workspaces.registry import WorkspaceRegistry

        os.environ[loader.ROOTS_ENV] = str(Path(self._tmp.name) / "不存在")
        reg = WorkspaceRegistry(Config(root=self._tmp.name))
        self.assertEqual([p.id for p in reg.providers()], ["zephyr"])
        self.assertEqual(reg.providers()[0].transport, "builtin")
        self.assertEqual(reg.errors, [])


if __name__ == "__main__":
    unittest.main()
