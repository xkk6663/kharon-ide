"""Kharon MCP 工具的离线契约测试（不启 cockpit）。

    python tests/test_kharon_mcp.py
"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))

from kharon_mcp import server                                      # noqa: E402

ALL_TOOLS = [
    "kharon_status", "kharon_projects", "kharon_plan",
    "kharon_run", "kharon_run_status", "kharon_cancel",
    "kharon_ensure", "kharon_log", "kharon_serial",
    "kharon_debug", "kharon_matrix", "kharon_board",
    "kharon_workspace",
]


class FakeClient:
    def __init__(self):
        self.calls: list[tuple[str, str]] = []

    def get(self, path, **_kwargs):
        self.calls.append(("GET", path))
        if path.startswith("/api/capabilities"):
            return {"cockpit": {"version": "test", "dist_ready": True},
                    "root": "C:/x", "python": {"version": "3"},
                    "active_runs": [], "serial": {"available": True, "ports": []},
                    "packs": {"active": "zephyr/framework", "installed": []},
                    "steps": {"all": ["doctor", "build", "flash"],
                              "onhw": ["debug_verify", "flash", "monitor"]}}
        if path.startswith("/api/projects"):
            return {"projects": [{"name": "f411_breath", "chip": "blackpill_f411ce",
                                   "root": "C:/app", "archetype": "zephyr",
                                   "targets": [], "steps": {
                                       "build": {"ok": True, "reason": ""},
                                       "flash": {"ok": False, "reason": "缺少探针"}}}]}
        if path.startswith("/api/plan"):
            return {"project": "f411_breath", "steps": ["flash"],
                    "plan": [{"step": "flash", "blocked": True,
                              "note": "openocd cfg 不存在"}], "warnings": []}
        if path.startswith("/api/runs/active"):
            return {"active": []}
        if path.startswith("/api/runs"):
            return {"runs": []}
        if path.startswith("/api/run-events"):
            return {"events": [
                {"seq": 1, "topic": "run/start", "step": "", "steps": ["build"]},
                {"seq": 2, "topic": "proc/stdout", "step": "build", "line": "cc main.c"},
                {"seq": 3, "topic": "proc/stdout", "step": "flash", "line": "openocd"},
                {"seq": 4, "topic": "proc/stderr", "step": "debug_verify", "line": "gdb"},
                {"seq": 5, "topic": "serial/rx", "step": "", "line": "hi"},
                {"seq": 6, "topic": "proc/stdout", "step": "tool:west", "line": "west"},
                {"seq": 7, "topic": "run/step-exit", "step": "build", "ok": True},
            ]}
        if path.startswith("/api/workspace/tree"):
            return {
                "root": {"label": "zephyr-workspace", "path": "C:/ws"},
                "stats": {"vendors": 1, "modules": 2},
                "environment": {"west": "1.2.0"},
                "tree": [
                    {"id": "vendors", "label": "厂商", "kind": "group",
                     "children": [{"id": "vendor:st", "label": "ST", "kind": "group",
                                   "children": [{"id": "part:stm32f4", "label": "F4",
                                                 "kind": "part", "children": []}]}]},
                    {"id": "shared", "label": "共享", "kind": "group", "children": [
                        {"id": "shared:modules", "label": "全部 west 依赖", "kind": "group",
                         "children": [{"id": "mod:hal_stm32", "label": "hal_stm32",
                                       "kind": "module", "facts": [{"k": "present", "value": "1"}],
                                       "children": []}]},
                        {"id": "shared:tools", "label": "全量工具链", "kind": "group",
                         "children": []},
                    ]},
                ],
            }
        if path.startswith("/api/matrix"):
            return {"groups": [{"group": "m1", "projects": []}]}
        if path.startswith("/api/architecture"):
            return {"boards": [], "apps": [], "products": []}
        if path.startswith("/api/serial/"):
            return {"ok": True, "path": path}
        if path.startswith("/api/debug/"):
            return {"ok": True, "path": path}
        return {}

    def post(self, path, body, **_kwargs):
        self.calls.append(("POST", path))
        return {"run": "r-1", "ok": True, "body": body}

    def delete(self, path, body, **_kwargs):
        self.calls.append(("DELETE", path))
        return {"ok": True, "body": body}


class McpContractTest(unittest.TestCase):
    def setUp(self):
        self.client = FakeClient()

    def _tools(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        return reply["result"]["tools"]

    def _call(self, name, arguments, rid=2):
        return server.handle(self.client, {
            "jsonrpc": "2.0", "id": rid, "method": "tools/call",
            "params": {"name": name, "arguments": arguments}})

    # ── 清单与写级标记 ────────────────────────────────────────────
    def test_tools_list_has_twelve_intent_tools(self):
        self.assertEqual([t["name"] for t in self._tools()], ALL_TOOLS)
    def test_every_description_carries_a_write_level_marker(self):
        for tool in self._tools():
            marks = [m for m in server.LEVEL_MARK.values() if m in tool["description"]]
            self.assertEqual(len(marks), 1, f"{tool['name']} 缺写级标记：{tool['description']}")

    def test_base_level_covers_every_tool(self):
        self.assertEqual(sorted(server.BASE_LEVEL), sorted(ALL_TOOLS))

    # ── 已有 6 个工具的行为不回退 ─────────────────────────────────
    def test_initialize_is_stdio_mcp(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18"}})
        self.assertEqual(reply["result"]["serverInfo"]["name"], "kharon")
        self.assertIn("tools", reply["result"]["capabilities"])

    def test_projects_is_compact_and_keeps_blockers(self):
        data = self._call("kharon_projects", {"query": "f411"})["result"]["structuredContent"]
        self.assertEqual(data["count"], 1)
        self.assertIn("flash", data["projects"][0]["blocked_steps"])

    def test_plan_derives_blockers_for_old_cockpit_payload(self):
        data = self._call("kharon_plan", {"project": "f411_breath",
                                          "steps": "flash"})["result"]["structuredContent"]
        self.assertFalse(data["executable"])
        self.assertEqual(data["blockers"][0]["step"], "flash")

    def test_cancel_posts_only_run_id_and_reason(self):
        reply = self._call("kharon_cancel", {"run": "r-1", "reason": "test"})
        self.assertFalse(reply["result"]["isError"])
        self.assertIn(("POST", "/api/cancel"), self.client.calls)

    def test_run_normalizes_steps_to_array_and_rejects_unknown_project(self):
        reply = self._call("kharon_run", {"project": "f411_breath",
                                          "steps": "doctor,build"})
        self.assertFalse(reply["result"]["isError"])
        self.assertEqual(reply["result"]["structuredContent"]["body"]["steps"],
                         ["doctor", "build"])

        reply = self._call("kharon_run", {"project": "nope", "steps": "doctor"}, rid=6)
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("项目不存在", reply["result"]["content"][0]["text"])

    def test_ensure_posts_plan_without_apply(self):
        reply = self._call("kharon_ensure", {"board": "nucleo_f411re",
                                             "app": "zephyr/samples/hello_world"})
        self.assertFalse(reply["result"]["isError"])
        body = reply["result"]["structuredContent"]["body"]
        self.assertEqual(body["board"], "nucleo_f411re")
        self.assertFalse(body["apply"])
        self.assertIn(("POST", "/api/chip/ensure"), self.client.calls)

    def test_ensure_rejects_install_tools_without_apply(self):
        reply = self._call("kharon_ensure", {"board": "nucleo_f411re",
                                             "install_tools": True})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("apply=true", reply["result"]["content"][0]["text"])

    # ── 写级细化 ──────────────────────────────────────────────────
    def test_effective_level_rules(self):
        c = self.client
        self.assertEqual(server.effective_level("kharon_status", {}, c), "L0")
        self.assertEqual(server.effective_level("kharon_run", {"steps": "build"}, c), "L1")
        self.assertEqual(server.effective_level("kharon_run", {"steps": ["flash"]}, c), "L2")
        self.assertEqual(server.effective_level("kharon_run", {}, c), "L1")
        self.assertEqual(server.effective_level("kharon_ensure", {"board": "x"}, c), "L0")
        self.assertEqual(server.effective_level("kharon_ensure", {"board": "x", "apply": True}, c), "L3")
        self.assertEqual(server.effective_level("kharon_serial", {"action": "console"}, c), "L0")
        self.assertEqual(server.effective_level("kharon_serial", {"action": "write"}, c), "L2")
        self.assertEqual(server.effective_level("kharon_debug", {"action": "memory"}, c), "L0")
        self.assertEqual(server.effective_level("kharon_debug", {"action": "control"}, c), "L2")
        # 未知工具保守当 L2
        self.assertEqual(server.effective_level("kharon_nope", {}, c), "L2")

    # ── kharon_log ────────────────────────────────────────────────
    def test_log_filters_by_channel_and_keeps_unfiltered_last_seq(self):
        data = self._call("kharon_log", {"run": "r-1", "channel": "flash"})["result"]["structuredContent"]
        self.assertEqual(data["fetched"], 7)
        self.assertEqual(data["matched"], 1)
        self.assertEqual(data["last_seq"], 7)
        self.assertEqual(data["events"][0]["line"], "openocd")

    def test_log_debug_channel_is_separate_from_flash(self):
        data = self._call("kharon_log", {"run": "r-1", "channel": "debug"})["result"]["structuredContent"]
        self.assertEqual(data["matched"], 1)
        self.assertEqual(data["events"][0]["step"], "debug_verify")

    def test_log_serial_and_tools_channels(self):
        serial = self._call("kharon_log", {"run": "r-1", "channel": "serial"})["result"]["structuredContent"]
        self.assertEqual(serial["matched"], 1)
        tools = self._call("kharon_log", {"run": "r-1", "channel": "tools"})["result"]["structuredContent"]
        self.assertEqual(tools["matched"], 1)

    def test_log_all_keeps_every_event_but_trims_fields(self):
        data = self._call("kharon_log", {"run": "r-1"})["result"]["structuredContent"]
        self.assertEqual(data["event_count"], 7)
        self.assertNotIn("run", data["events"][0])
        self.assertEqual(data["events"][0]["seq"], 1)

    def test_log_rejects_unknown_channel(self):
        reply = self._call("kharon_log", {"run": "r-1", "channel": "nope"})
        self.assertTrue(reply["result"]["isError"])

    # ── kharon_board ──────────────────────────────────────────────
    def test_board_tree_is_depth_limited(self):
        # depth = 根节点之下保留几层子节点：depth=1 → 根 + 直接子节点。
        data = self._call("kharon_board", {"action": "tree", "depth": 1})["result"]["structuredContent"]
        self.assertEqual(data["depth"], 1)
        vendors = data["tree"][0]
        self.assertEqual(vendors["id"], "vendors")
        self.assertEqual([c["id"] for c in vendors["children"]], ["vendor:st"])
        self.assertEqual(vendors["children"][0]["children"], [])
        self.assertEqual(vendors["children"][0]["children_omitted"], 1)
        self.assertIn("environment", data)

    def test_board_modules_returns_shared_modules_subtree(self):
        data = self._call("kharon_board", {"action": "modules"})["result"]["structuredContent"]
        self.assertEqual(data["node"], "shared:modules")
        self.assertEqual(data["tree"][0]["id"], "shared:modules")
        self.assertEqual(data["tree"][0]["children"][0]["id"], "mod:hal_stm32")
        self.assertNotIn("environment", data)

    def test_board_unknown_node_is_404_style_error(self):
        reply = self._call("kharon_board", {"action": "tree", "node": "nope"})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("树里没有节点", reply["result"]["content"][0]["text"])

    def test_board_arch_goes_to_architecture(self):
        self._call("kharon_board", {"action": "arch"})
        self.assertIn(("GET", "/api/architecture"), self.client.calls)

    # ── kharon_matrix ─────────────────────────────────────────────
    def test_matrix_passes_group(self):
        self._call("kharon_matrix", {"group": "m1"})
        self.assertIn(("GET", "/api/matrix?group=m1"), self.client.calls)

    # ── kharon_serial / kharon_debug 门面 ─────────────────────────
    def test_serial_read_action_is_get(self):
        self._call("kharon_serial", {"action": "console", "params": {"limit": 10}})
        self.assertIn(("GET", "/api/serial/console?limit=10"), self.client.calls)

    def test_serial_write_requires_data_and_injects_actor(self):
        reply = self._call("kharon_serial", {"action": "write", "params": {}})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("params.data", reply["result"]["content"][0]["text"])

        reply = self._call("kharon_serial", {"action": "write", "params": {"data": "hi"}})
        body = reply["result"]["structuredContent"]["body"]
        self.assertEqual(body["actor"], "agent")
        self.assertIn(("POST", "/api/serial"), self.client.calls)

    def test_serial_unknown_action_lists_known(self):
        reply = self._call("kharon_serial", {"action": "nope"})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("未知 action", reply["result"]["content"][0]["text"])

    def test_debug_read_and_write_and_close(self):
        self._call("kharon_debug", {"action": "memory",
                                    "params": {"debug_session": "d1", "addr": "0x0"}})
        self.assertIn(("GET", "/api/debug/memory?debug_session=d1&addr=0x0"), self.client.calls)

        self._call("kharon_debug", {"action": "control",
                                    "params": {"debug_session": "d1", "action": "halt"}})
        self.assertIn(("POST", "/api/debug/control"), self.client.calls)

        self._call("kharon_debug", {"action": "close", "params": {"debug_session": "d1"}})
        self.assertIn(("DELETE", "/api/debug/session"), self.client.calls)

    def test_debug_write_requires_target(self):
        reply = self._call("kharon_debug", {"action": "write",
                                            "params": {"debug_session": "d1"}})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("params.target", reply["result"]["content"][0]["text"])

    # ── confirm 闸 ────────────────────────────────────────────────
    def test_confirm_gate_blocks_l2_without_confirm(self):
        os.environ["KHARON_MCP_REQUIRE_CONFIRM"] = "1"
        try:
            reply = self._call("kharon_serial", {"action": "write", "params": {"data": "hi"}})
            self.assertTrue(reply["result"]["isError"])
            self.assertIn("confirm=true", reply["result"]["content"][0]["text"])
            self.assertNotIn(("POST", "/api/serial"), self.client.calls)

            reply = self._call("kharon_serial", {"action": "write",
                                                 "params": {"data": "hi", "confirm": True}})
            self.assertFalse(reply["result"]["isError"])
        finally:
            os.environ.pop("KHARON_MCP_REQUIRE_CONFIRM", None)

    def test_confirm_gate_allows_read_actions(self):
        os.environ["KHARON_MCP_REQUIRE_CONFIRM"] = "1"
        try:
            reply = self._call("kharon_serial", {"action": "console"})
            self.assertFalse(reply["result"]["isError"])
        finally:
            os.environ.pop("KHARON_MCP_REQUIRE_CONFIRM", None)

    def test_confirm_gate_escalates_run_with_onhw_steps(self):
        os.environ["KHARON_MCP_REQUIRE_CONFIRM"] = "1"
        try:
            reply = self._call("kharon_run", {"project": "f411_breath", "steps": "flash"})
            self.assertTrue(reply["result"]["isError"])
            self.assertIn("L2", reply["result"]["content"][0]["text"])

            reply = self._call("kharon_run", {"project": "f411_breath", "steps": "build"})
            self.assertFalse(reply["result"]["isError"])
        finally:
            os.environ.pop("KHARON_MCP_REQUIRE_CONFIRM", None)


    # ── 工作区发现 / 切换（kharon_workspace） ──────────────────────
    def test_workspace_read_actions_hit_registry_endpoints(self):
        self._call("kharon_workspace", {"action": "list"})
        self.assertIn(("GET", "/api/workspaces"), self.client.calls)

        self._call("kharon_workspace", {"action": "inspect", "path": "D:/ws"})
        self.assertTrue(any(m == "GET" and p.startswith("/api/workspaces/check?path=")
                            for m, p in self.client.calls))

        self._call("kharon_workspace",
                   {"action": "discover", "roots": ["D:/a", "D:/b"], "depth": 2})
        call = [p for m, p in self.client.calls
                if m == "GET" and p.startswith("/api/workspaces/discover?")]
        self.assertTrue(call, self.client.calls)
        self.assertIn("depth=2", call[0])

    def test_workspace_write_actions_post_and_keep_use_flag(self):
        server.dispatch(self.client, "kharon_workspace",
                        {"action": "register", "path": "D:/ws", "name": "demo", "use": True})
        self.assertIn(("POST", "/api/workspaces"), self.client.calls)

        server.dispatch(self.client, "kharon_workspace",
                        {"action": "switch", "target": "demo"})
        self.assertIn(("POST", "/api/workspaces/active"), self.client.calls)

        server.dispatch(self.client, "kharon_workspace",
                        {"action": "launch", "target": "demo"})
        self.assertIn(("POST", "/api/workspaces/launch"), self.client.calls)

        self.client.calls.clear()
        self._call("kharon_workspace", {"action": "import", "path": "D:/new"})
        self.assertIn(("POST", "/api/workspaces/init"), self.client.calls)

        self.client.calls.clear()
        self._call("kharon_workspace",
                   {"action": "import", "src": "D:/pkg/my-ws.zip", "use": True})
        self.assertIn(("POST", "/api/workspaces/pull"), self.client.calls)

    def test_workspace_write_levels(self):
        def lvl(args):
            return server.effective_level("kharon_workspace", args, self.client)

        self.assertEqual(lvl({"action": "discover"}), "L0")
        self.assertEqual(lvl({"action": "list"}), "L0")
        self.assertEqual(lvl({"action": "inspect"}), "L0")
        self.assertEqual(lvl({"action": "register"}), "L2")
        self.assertEqual(lvl({"action": "switch"}), "L2")
        self.assertEqual(lvl({"action": "launch"}), "L2")
        self.assertEqual(lvl({"action": "import"}), "L3")

    def test_workspace_import_requires_confirm_when_gate_is_on(self):
        os.environ["KHARON_MCP_REQUIRE_CONFIRM"] = "1"
        try:
            reply = self._call("kharon_workspace", {"action": "import", "path": "D:/new"})
            self.assertTrue(reply["result"]["isError"])
            self.assertIn("confirm=true", reply["result"]["content"][0]["text"])
            self.assertFalse(any(p.startswith("/api/workspaces") for m, p in self.client.calls
                                 if m == "POST"))
        finally:
            os.environ.pop("KHARON_MCP_REQUIRE_CONFIRM", None)


if __name__ == "__main__":
    unittest.main()
