"""Kharon MCP 6 工具的离线契约测试（不启 cockpit）。

    python tests/test_kharon_mcp.py
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))

from kharon_mcp import server                                      # noqa: E402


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
                    "steps": {"all": ["build"]}}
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
        return {}

    def post(self, path, body, **_kwargs):
        self.calls.append(("POST", path))
        return {"run": "r-1", "ok": True, "body": body}


class McpContractTest(unittest.TestCase):
    def setUp(self):
        self.client = FakeClient()

    def test_tools_list_has_seven_intent_tools(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        names = [t["name"] for t in reply["result"]["tools"]]
        self.assertEqual(names, [
            "kharon_status", "kharon_projects", "kharon_plan",
            "kharon_run", "kharon_run_status", "kharon_cancel",
            "kharon_ensure"])

    def test_initialize_is_stdio_mcp(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18"}})
        self.assertEqual(reply["result"]["serverInfo"]["name"], "kharon")
        self.assertIn("tools", reply["result"]["capabilities"])

    def test_projects_is_compact_and_keeps_blockers(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": {"name": "kharon_projects", "arguments": {"query": "f411"}}})
        data = reply["result"]["structuredContent"]
        self.assertEqual(data["count"], 1)
        self.assertIn("flash", data["projects"][0]["blocked_steps"])

    def test_plan_derives_blockers_for_old_cockpit_payload(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": {"name": "kharon_plan",
                       "arguments": {"project": "f411_breath", "steps": "flash"}}})
        data = reply["result"]["structuredContent"]
        self.assertFalse(data["executable"])
        self.assertEqual(data["blockers"][0]["step"], "flash")

    def test_cancel_posts_only_run_id_and_reason(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 4, "method": "tools/call",
            "params": {"name": "kharon_cancel",
                       "arguments": {"run": "r-1", "reason": "test"}}})
        self.assertFalse(reply["result"]["isError"])
        self.assertIn(("POST", "/api/cancel"), self.client.calls)

    def test_run_normalizes_steps_to_array_and_rejects_unknown_project(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 5, "method": "tools/call",
            "params": {"name": "kharon_run",
                       "arguments": {"project": "f411_breath",
                                     "steps": "doctor,build"}}})
        self.assertFalse(reply["result"]["isError"])
        self.assertEqual(reply["result"]["structuredContent"]["body"]["steps"],
                         ["doctor", "build"])

        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 6, "method": "tools/call",
            "params": {"name": "kharon_run",
                       "arguments": {"project": "nope", "steps": "doctor"}}})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("项目不存在", reply["result"]["content"][0]["text"])

    def test_ensure_posts_plan_without_apply(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 7, "method": "tools/call",
            "params": {"name": "kharon_ensure",
                       "arguments": {"board": "nucleo_f411re",
                                     "app": "zephyr/samples/hello_world"}}})
        self.assertFalse(reply["result"]["isError"])
        body = reply["result"]["structuredContent"]["body"]
        self.assertEqual(body["board"], "nucleo_f411re")
        self.assertFalse(body["apply"])
        self.assertIn(("POST", "/api/chip/ensure"), self.client.calls)

    def test_ensure_rejects_install_tools_without_apply(self):
        reply = server.handle(self.client, {
            "jsonrpc": "2.0", "id": 8, "method": "tools/call",
            "params": {"name": "kharon_ensure",
                       "arguments": {"board": "nucleo_f411re",
                                     "install_tools": True}}})
        self.assertTrue(reply["result"]["isError"])
        self.assertIn("apply=true", reply["result"]["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()
