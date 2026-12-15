"""chip ensure 的离线单元测试（不跑 west / 不写真实工作区）。

    python tests/test_chip_ensure.py
"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))

from elab.core.config import Config                     # noqa: E402
from elab.platform import ensure                        # noqa: E402


class BoardFactsTest(unittest.TestCase):
    def test_core_name_uses_stm32_family_not_substring_m3(self):
        self.assertEqual(ensure._core_name("arm", "stm32f411xe"), "Cortex-M4F")
        self.assertEqual(ensure._core_name("arm", "stm32g431xx"), "Cortex-M4F")
        self.assertEqual(ensure._core_name("arm", "stm32f103c8"), "Cortex-M3")
        self.assertEqual(ensure._core_name("arm", "nrf52840"), "Cortex-M4F")
        self.assertEqual(ensure._core_name("riscv", "esp32c3"), "RISC-V")

    def test_runner_and_openocd_target(self):
        runners = ["stm32cubeprogrammer", "openocd", "jlink"]
        self.assertEqual(ensure._pick_runner(runners), "openocd")
        self.assertEqual(ensure._openocd_target("stm32f411xe", "nucleo_f411re"),
                         "target/stm32f4x.cfg")
        self.assertEqual(ensure._openocd_target("stm32g431xx", "nucleo_g431rb"),
                         "target/stm32g4x.cfg")
        self.assertEqual(ensure._openocd_target("unknown", "x"), "")

    def test_board_yml_tolerates_compact_socs_indent(self):
        text = (
            "board:\n"
            "  name: esp32s3_devkitc\n"
            "  vendor: espressif\n"
            "  socs:\n"
            "  - name: esp32s3\n"
            "    variants:\n"
            "    - name: qemu\n"
        )
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "board.yml"
            path.write_text(text, encoding="utf-8")
            man = ensure._load_board_yml(path)
            self.assertEqual(man["board"]["name"], "esp32s3_devkitc")
            self.assertEqual(man["board"]["socs"][0]["name"], "esp32s3")
            self.assertEqual(man["board"]["socs"][0]["variants"][0]["name"], "qemu")

    def test_product_text_keeps_zephyr_pack_and_workdir_variable(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            cfg = Config(root)
            cfg._workspace_roots = [root / "ws"]
            f = ensure.BoardFacts(
                name="nucleo_f411re", target="nucleo_f411re", vendor="st",
                soc="stm32f411xe", arch="arm", board_dir="", board_yml="",
                board_yaml="", board_cmake="", runners=["openocd"])
            text = ensure._product_text(
                cfg, f, "nucleo_f411re", cfg.workspace_root / "zephyr/samples/hello_world",
                "dap", "zephyr/framework")
            self.assertIn("pack: zephyr/framework", text)
            self.assertIn("${work_dir}/zephyr/zephyr.elf", text)
            self.assertNotIn("{{work_dir}}", text)
            self.assertIn("chip: nucleo_f411re", text)


class ConfigOverlayTest(unittest.TestCase):
    def test_overlay_pack_is_always_loaded_with_active_pack(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            active = root / "packs/installed/zephyr/framework"
            overlay = root / "packs/installed/zephyr/local"
            for d in (active, overlay):
                (d / "chips").mkdir(parents=True)
            (active / "pack.yaml").write_text(
                "schema_version: 1\nname: zephyr/framework\nvendor: zephyr\n"
                "platform: framework\nversion: 0.1.0\nlicense: Apache-2.0\n",
                encoding="utf-8")
            (overlay / "pack.yaml").write_text(
                "schema_version: 1\nname: zephyr/local\nvendor: zephyr\n"
                "platform: local\nversion: 0.1.0\nlicense: Apache-2.0\n"
                "overlay: true\n", encoding="utf-8")
            (active / "chips/a.yaml").write_text(
                "id: a\nvendor: zephyr\nplatform: framework\n", encoding="utf-8")
            (overlay / "chips/b.yaml").write_text(
                "id: b\nvendor: zephyr\nplatform: local\n", encoding="utf-8")
            (root / "packs/installed/active.json").write_text(
                json.dumps({"name": "zephyr/framework"}), encoding="utf-8")
            cfg = Config(root)
            cfg._packs = {
                "zephyr/framework": {
                    "name": "zephyr/framework", "dir": str(active),
                    "manifest": {"name": "zephyr/framework"},
                    "installed": True, "chips": ["zephyr/a"],
                },
                "zephyr/local": {
                    "name": "zephyr/local", "dir": str(overlay),
                    "manifest": {"name": "zephyr/local", "overlay": True},
                    "installed": True, "chips": ["zephyr/b"],
                },
            }
            cfg._chips = None
            self.assertIn("zephyr/a", cfg.chips)
            self.assertIn("zephyr/b", cfg.chips)


class ApplyInstallToolsTest(unittest.TestCase):
    def test_apply_runs_pending_west_update_when_install_tools(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            cfg = Config(root)
            cfg._workspace_roots = [root / "ws"]
            cfg._workspace_roots[0].mkdir()
            cfg._host = {}
            f = ensure.BoardFacts(
                name="demo", target="demo", vendor="st", soc="stm32f411xe",
                arch="arm", board_dir="", board_yml="", board_yaml="",
                board_cmake="", runners=["openocd"])
            pv = {
                "board": f.to_dict(),
                "chip": {"id": "demo", "pack": "zephyr/local", "status": "generate",
                         "path": "", "target": "demo", "runner": "openocd",
                         "openocd_target": "target/stm32f4x.cfg",
                         "existing_pack": None},
                "product": {"name": "demo", "status": "identical", "path": "", "app": ""},
                "environment": {"west_python": "py", "sdk": {"ok": True, "path": ""},
                                "openocd": {"ok": True, "path": ""},
                                "modules": {"missing": ["hal_stm32"]},
                                "toolchain": "arm-zephyr-eabi"},
                "actions": [], "pending": [{
                    "kind": "west_update", "status": "planned",
                    "modules": ["hal_stm32"], "command": "py -m west update hal_stm32"}],
                "blockers": [], "can_write": True,
                "env_ready": False, "executable": False,
            }
            calls = []

            def fake_run(argv, **kwargs):
                calls.append(argv)
                return {"ok": True, "tail": ""}

            with patch.object(ensure, "plan", return_value=pv), \
                    patch.object(ensure, "_run", side_effect=fake_run):
                out = ensure.apply(cfg, board="demo", install_tools=True)
            self.assertEqual(calls[0][:4], ["py", "-m", "west", "update"])
            self.assertEqual(calls[0][4], "hal_stm32")
            self.assertTrue(out["applied"])
            self.assertEqual(out["actions"][-1]["status"], "done")


if __name__ == "__main__":
    unittest.main()
