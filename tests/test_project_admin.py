"""工程接入层的探针切换：只动 debug.probe，保留注释与其它字段。"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from elab import project_admin, provider as prov
from elab.config import Config, ElabError

HOST = """\
version: 1
probes:
  default: atlink
  list:
    atlink: { backend: cmsis-dap, interface_cfg: interface/atlink.cfg, speed: 5000 }
    stlink: { backend: stlink, interface_cfg: interface/stlink.cfg, speed: 4000 }
"""

PROJECT = """\
# projects/demo.yaml —— 由 elab adapt 确定性生成，请勿手改
name: demo
root: C:/work/demo
work_dir: ${ELAB_ROOT}/.work/demo
debug:
  probe: atlink
  gdb_script: ${ELAB_ROOT}/toolchains/gdb/break_main.gdb
guard:
  untouched: true
"""

NO_DEBUG = """\
# projects/demo.yaml —— 由 elab adapt 确定性生成，请勿手改
name: demo
root: C:/work/demo
"""


class ProjectAdminProbeTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "projects").mkdir()
        (self.root / "scripts" / "interface").mkdir(parents=True)
        (self.root / "scripts" / "interface" / "stlink.cfg").write_text("", encoding="utf-8")
        (self.root / "scripts" / "interface" / "atlink.cfg").write_text("", encoding="utf-8")
        (self.root / "elab.host.yaml").write_text(HOST, encoding="utf-8")
        self.write_project(PROJECT)

    def tearDown(self):
        self._tmp.cleanup()

    def write_project(self, text: str):
        (self.root / "projects" / "demo.yaml").write_text(text, encoding="utf-8")

    def cfg(self, *, scripts: bool = False) -> Config:
        if scripts:
            host = HOST + f"tools:\n  openocd:\n    scripts: {self.root.as_posix()}/scripts\n"
            (self.root / "elab.host.yaml").write_text(host, encoding="utf-8")
        return Config(self.root)

    def test_set_probe_keeps_comments_and_other_fields(self):
        res = project_admin.set_probe(self.cfg(), "demo", "stlink")
        text = (self.root / "projects" / "demo.yaml").read_text(encoding="utf-8")
        self.assertEqual(res["probe"], "stlink")
        self.assertIn("probe: stlink", text)
        self.assertNotIn("probe: atlink", text)
        self.assertIn("由 elab adapt 确定性生成", text)
        self.assertIn("gdb_script", text)
        self.assertIn("guard:", text)

    def test_unknown_probe_rejected(self):
        with self.assertRaises(ElabError) as cm:
            project_admin.set_probe(self.cfg(), "demo", "jlink")
        self.assertIn("未知探针", str(cm.exception))

    def test_insert_probe_when_debug_block_missing(self):
        self.write_project(NO_DEBUG)
        project_admin.set_probe(self.cfg(), "demo", "stlink")
        text = (self.root / "projects" / "demo.yaml").read_text(encoding="utf-8")
        self.assertIn("debug:\n  probe: stlink", text)

    def test_missing_interface_cfg_rejected(self):
        missing = self.root / "scripts" / "interface" / "stlink.cfg"
        missing.unlink()
        with self.assertRaises(ElabError) as cm:
            project_admin.set_probe(self.cfg(scripts=True), "demo", "stlink")
        self.assertIn("接口文件不存在", str(cm.exception))


PROVIDER = """\
schema_version: 1
provider_api: 1
name: demo/west
version: 1.0.0
license: MIT
requires:
  kernel_api: ">=1 <2"
steps:
  build:
    cmd: ["${env:PY}", "-m", "west", "build", "-b", "${chip.target}", "${root}", "-d", "${work_dir}", "--build-opt=-j8"]
  flash: { native: true }
"""

PROJECT_WITH_PROVIDER = """\
# projects/demo.yaml
name: demo
root: C:/work/demo
chip: demo/board
provider: demo/west@>=1 <2
build:
  work_dir: ${ELAB_ROOT}/.work/demo
debug:
  probe: atlink
"""


class ProjectAdminStepsTest(unittest.TestCase):
    """工程级命令覆盖写回：只改 steps 块，落盘后复核，失败回滚。"""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "projects").mkdir()
        (self.root / "providers" / "installed" / "demo" / "west").mkdir(parents=True)
        (self.root / "providers" / "installed" / "demo" / "west" / "provider.yaml") \
            .write_text(PROVIDER, encoding="utf-8")
        host = """\
version: 1
providers:
  roots:
    - ${ELAB_ROOT}/providers/installed
"""
        (self.root / "elab.host.yaml").write_text(host, encoding="utf-8")
        (self.root / "projects" / "demo.yaml").write_text(
            PROJECT_WITH_PROVIDER, encoding="utf-8")
        os.environ.setdefault("PY", sys.executable)

    def tearDown(self):
        self._tmp.cleanup()

    def cfg(self) -> Config:
        return Config(self.root)

    def text(self) -> str:
        return (self.root / "projects" / "demo.yaml").read_text(encoding="utf-8")

    def test_set_and_clear_build_override(self):
        res = project_admin.set_steps(
            self.cfg(), "demo",
            build={"args_append": ["-DCONFIG_ASSERT=y"], "jobs": 4})
        self.assertEqual(res["status"], "steps-set")
        text = self.text()
        self.assertIn("steps:", text)
        self.assertIn("-DCONFIG_ASSERT=y", text)
        tc = prov.resolve(self.cfg(), "demo")
        self.assertIn("-DCONFIG_ASSERT=y", tc.steps["build"].cmd)
        self.assertIn("--build-opt=-j4", tc.steps["build"].cmd)
        self.assertIn("debug:", text)          # 块外内容原样保留

        project_admin.set_steps(self.cfg(), "demo",
                                build={"args_append": [], "jobs": None})
        self.assertNotIn("steps:", self.text())
        self.assertFalse(self.text().endswith("\n\n"), "清空后文件尾不应留空行")

    def test_flash_runner_and_args_written(self):
        project_admin.set_steps(self.cfg(), "demo",
                                flash={"runner": "jlink", "args_append": ["--erase"]})
        text = self.text()
        self.assertIn('runner: "jlink"', text)
        self.assertIn("--erase", text)

    def test_conflict_rolls_back(self):
        before = self.text()
        with self.assertRaises(ElabError) as cm:
            project_admin.set_steps(
                self.cfg(), "demo",
                build={"cmd": ["echo"], "args_append": ["-x"]})
        self.assertIn("互斥", str(cm.exception))
        self.assertEqual(self.text(), before)

    def test_tool_delegation_not_clobbered(self):
        self.write_steps("steps:\n  build: tool:mine\n")
        before = self.text()
        with self.assertRaises(ElabError):
            project_admin.set_steps(self.cfg(), "demo", build={"args_append": ["-x"]})
        self.assertEqual(self.text(), before)

    def write_steps(self, block: str):
        text = self.text()
        (self.root / "projects" / "demo.yaml").write_text(text + block, encoding="utf-8")


    def test_nested_product_dir_uses_recorded_path(self):
        """products/kharon/*.yaml 这类发行子目录：写回必须落到真实文件。"""
        (self.root / "projects" / "kharon").mkdir()
        (self.root / "projects" / "kharon" / "demo.yaml").write_text(
            PROJECT_WITH_PROVIDER, encoding="utf-8")
        (self.root / "projects" / "demo.yaml").unlink()
        res = project_admin.set_steps(self.cfg(), "demo", build={"jobs": 4})
        self.assertIn("projects/kharon/demo.yaml", res["path"])
        self.assertIn("jobs: 4", (self.root / "projects" / "kharon" / "demo.yaml")
                      .read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
