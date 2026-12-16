"""`kharon bootstrap` 环境包链路的**离线**测试（本地 http 服务，不联网）。

覆盖的是下载链路本身：下载 → sha256 → 解压 → 探测 → 写 host，
外加四条边界：sha256 不匹配、TOFU 空 sha256、`--dry-run` 零请求、下载中断后的
半成品清理。工具一律是临时目录里的假归档，`KHARON_ENV_ROOT` 指向 tmp。
"""

from __future__ import annotations

import hashlib
import http.server
import io
import json
import os
import threading
import zipfile
from pathlib import Path

import pytest

from kharon import bootstrap

#: Windows 上 subprocess 能直接跑 .cmd；POSIX 的 .sh 在 zip 里没有可执行位，探测会失败
IS_WIN = os.name == "nt"
PROBE_REL = "bin/fake-tool.cmd" if IS_WIN else "bin/fake-tool.sh"
PROBE_BODY = ("@echo off\r\necho fake-tool 1.0.0\r\n" if IS_WIN
              else "#!/bin/sh\necho fake-tool 1.0.0\n")


class _Handler(http.server.BaseHTTPRequestHandler):
    """按路径返回预置 body；``hits`` 用来断言 --dry-run 真的一个请求都没发。"""

    routes: dict[str, tuple[bytes, int | None]] = {}
    hits = 0

    def do_GET(self):                                   # noqa: N802
        type(self).hits += 1
        item = type(self).routes.get(self.path)
        if item is None:
            self.send_error(404)
            return
        body, declared = item
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length",
                         str(declared if declared is not None else len(body)))
        self.end_headers()
        self.wfile.write(body)
        if declared is not None and declared > len(body):
            # 声明长度 > 实发长度：客户端下一次 read 会抛 IncompleteRead，
            # 走的就是"下载中断 → 删半成品"这条路径。
            self.close_connection = True

    def log_message(self, *args):                       # 静音
        pass


@pytest.fixture()
def fake_site():
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    _Handler.routes = {}
    _Handler.hits = 0
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}"
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5)


@pytest.fixture()
def sandbox(tmp_path: Path, monkeypatch) -> Path:
    monkeypatch.setenv("KHARON_ENV_ROOT", str(tmp_path / "envroot"))
    monkeypatch.setattr(bootstrap, "ENVPACKS", tmp_path / "envpacks.json")
    monkeypatch.setattr(bootstrap, "HOST_OVERLAY", tmp_path / "kharon.local.yaml")
    return tmp_path


def _zip_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        # 唯一顶层目录 + bin/：正好覆盖"下探顶层目录"与 probe 相对路径两条规则
        zf.writestr(f"fake-dist/{PROBE_REL}", PROBE_BODY)
        zf.writestr("fake-dist/README.txt", "fake toolchain\n")
    return buf.getvalue()


def _manifest(url: str, sha: str) -> dict:
    return {"schema": 1, "packs": [{
        "id": bootstrap._platform_key(),
        "label": "test-pack",
        "platform": {"os": "win32", "arch": "x64"},
        "tools": [{
            "id": "cmake",
            "label": "Fake CMake",
            "version": "3.28.1",
            "url": url,
            "sha256": sha,
            "sizeHintMB": 1,
            "env": {"ELAB_CMAKE": "${root}/" + PROBE_REL},
            "path": ["bin"],
            "probe": [PROBE_REL, "--version"],
        }],
    }]}


def _use(sandbox: Path, manifest: dict) -> Path:
    path = sandbox / "envpacks.json"
    path.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    return path


def _env_state() -> dict:
    root = Path(os.environ["KHARON_ENV_ROOT"]) / bootstrap._platform_key()
    return json.loads((root / "env-state.json").read_text(encoding="utf-8"))


def test_download_extract_probe_and_host(fake_site, sandbox, capsys) -> None:
    body = _zip_bytes()
    _Handler.routes["/fake.zip"] = (body, None)
    digest = hashlib.sha256(body).hexdigest()
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", digest))

    result = bootstrap.install_env()

    assert result["ok"] is True
    row = result["rows"][0]
    assert row["status"] == "新装"
    assert Path(row["root"]).is_dir()
    assert (Path(row["root"]) / PROBE_REL).is_file()

    state = _env_state()
    assert state["tools"]["cmake"]["verified"] is True
    assert state["tools"]["cmake"]["sha256"] == digest
    if IS_WIN:                                          # POSIX 上 .sh 无可执行位
        assert "fake-tool 1.0.0" in state["tools"]["cmake"]["probeVersion"]
    assert _Handler.hits == 1

    # host 覆盖：ELAB_CMAKE → tools.cmake.path（按现有键名，不是自造键）
    host = (sandbox / "kharon.local.yaml").read_text(encoding="utf-8")
    assert "tools:" in host
    assert "path:" in host
    assert "fake-tool" in host

    # 归档与半成品都不留
    envroot = Path(os.environ["KHARON_ENV_ROOT"])
    assert not list(envroot.rglob("*.zip"))
    assert not list(envroot.rglob("*.part"))
    assert "cmake" in capsys.readouterr().out      # 末尾清单里有这一行


def test_sha256_mismatch_cleans_up(fake_site, sandbox, capsys) -> None:
    body = _zip_bytes()
    _Handler.routes["/fake.zip"] = (body, None)
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", "0" * 64))

    result = bootstrap.install_env()

    assert result["ok"] is False
    assert result["rows"][0]["status"] == "失败"
    err = capsys.readouterr().err
    assert "sha256 不匹配" in err
    # 未解压、无残留、状态里不留这一条（下次会重试）
    assert not Path(result["rows"][0]["dest"]).exists()
    envroot = Path(os.environ["KHARON_ENV_ROOT"])
    assert not list(envroot.rglob("*.zip"))
    assert not list(envroot.rglob("*.part"))
    assert "cmake" not in (_env_state().get("tools") or {})


def test_empty_sha256_is_tofu_recorded(fake_site, sandbox, capsys) -> None:
    body = _zip_bytes()
    _Handler.routes["/fake.zip"] = (body, None)
    digest = hashlib.sha256(body).hexdigest()
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", ""))

    result = bootstrap.install_env()

    assert result["ok"] is True
    assert result["rows"][0]["status"] == "新装"
    err = capsys.readouterr().err
    assert "TOFU" in err and digest in err
    rec = _env_state()["tools"]["cmake"]
    assert rec["verified"] is False
    assert rec["sha256"] == digest                      # 首次记录下来的真实摘要


def test_dry_run_makes_no_request(fake_site, sandbox) -> None:
    body = _zip_bytes()
    _Handler.routes["/fake.zip"] = (body, None)
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", hashlib.sha256(body).hexdigest()))

    result = bootstrap.install_env(dry_run=True)

    assert _Handler.hits == 0                           # 零网络请求
    assert [{r["id"], r["status"], r["needsDownload"]} for r in result["rows"]] == [
        {"cmake", "需下载", True}]
    assert not Path(os.environ["KHARON_ENV_ROOT"]).exists()   # 不写盘
    assert not (sandbox / "kharon.local.yaml").exists()


def test_cli_dry_run_stays_offline(fake_site, sandbox, capsys) -> None:
    body = _zip_bytes()
    _Handler.routes["/fake.zip"] = (body, None)
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", hashlib.sha256(body).hexdigest()))

    assert bootstrap.main(["--full", "--dry-run"]) == 0
    assert _Handler.hits == 0
    out = capsys.readouterr().out
    assert "已装=否" in out and "需下载=是" in out
    assert f"{fake_site}/fake.zip" in out               # URL 打出来了，但没请求
    assert not Path(os.environ["KHARON_ENV_ROOT"]).exists()


def test_truncated_download_removes_partial(fake_site, sandbox, capsys) -> None:
    body = _zip_bytes()
    # 声明长度比实发多 4KB：客户端读到一半 IncompleteRead
    _Handler.routes["/fake.zip"] = (body, len(body) + 4096)
    _use(sandbox, _manifest(f"{fake_site}/fake.zip", hashlib.sha256(body).hexdigest()))

    result = bootstrap.install_env()

    assert result["ok"] is False
    assert result["rows"][0]["status"] == "失败"
    err = capsys.readouterr().err
    assert "下载失败" in err
    assert "kharon bootstrap --env" in err              # 给的是可执行的重试提示
    assert _Handler.hits == 2                           # 失败重试一次
    pack_dir = Path(os.environ["KHARON_ENV_ROOT"]) / bootstrap._platform_key()
    assert not (pack_dir / "cmake").exists()
    assert not list(pack_dir.glob("*.part"))
    assert not list(pack_dir.glob("*.zip"))


def test_mirror_url_prefix_and_template(monkeypatch) -> None:
    url = "https://github.com/zephyrproject-rtos/sdk-ng/releases/download/v1/x.7z"
    monkeypatch.setenv(bootstrap.GITHUB_MIRROR_ENV, "https://ghproxy.net")
    assert bootstrap._mirror_url(url) == f"https://ghproxy.net/{url}"

    monkeypatch.setenv(bootstrap.GITHUB_MIRROR_ENV, "https://m.example/{url}")
    assert bootstrap._mirror_url(url) == f"https://m.example/{url}"

    assert bootstrap._mirror_url("https://cdn.khronos.org/x.zip") == ""
    monkeypatch.delenv(bootstrap.GITHUB_MIRROR_ENV)
    assert bootstrap._mirror_url(url) == ""


def test_download_falls_back_to_official(monkeypatch, tmp_path: Path) -> None:
    calls: list[str] = []

    def fake(url: str, dest: Path, timeout: int = 60):
        calls.append(url)
        if len(calls) == 1:
            raise OSError("mirror down")
        dest.write_bytes(b"ok")
        return True, "", "digest"

    monkeypatch.setattr(bootstrap, "_download_once", fake)
    monkeypatch.setenv(bootstrap.GITHUB_MIRROR_ENV, "https://ghproxy.net")
    ok, err, _sha = bootstrap._download(
        "https://github.com/a/b.zip", tmp_path / "b.zip")
    assert ok and err == ""
    assert calls[0].startswith("https://ghproxy.net/https://github.com/")
    assert calls[1] == "https://github.com/a/b.zip"


def test_envpacks_manifest_override(monkeypatch, tmp_path: Path) -> None:
    path = tmp_path / "envpacks.json"
    path.write_text('{"schema": 1, "packs": []}', encoding="utf-8")
    monkeypatch.setenv(bootstrap.ENVPACKS_ENV, str(path))
    assert bootstrap.load_envpacks()["schema"] == 1


def test_local_archive_skips_network(sandbox: Path, capsys) -> None:
    """手动下载的归档（文件名 <toolId>.zip）应直接复用，不发请求。"""
    body = _zip_bytes()
    pack_dir = Path(os.environ["KHARON_ENV_ROOT"]) / bootstrap._platform_key()
    pack_dir.mkdir(parents=True, exist_ok=True)
    (pack_dir / "cmake.zip").write_bytes(body)
    _use(sandbox, _manifest("http://127.0.0.1:9/nope.zip",
                            hashlib.sha256(body).hexdigest()))

    result = bootstrap.install_env("all", show_table=False)
    assert result["ok"] is True
    assert "复用本地归档" in capsys.readouterr().out
    assert _env_state()["tools"]["cmake"]["status"] == "新装"
