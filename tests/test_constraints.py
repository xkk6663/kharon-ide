"""`scripts/constraints_check.py` 的可执行夹具。

门禁的价值在于**真的会红**：每个用例构造一种"文字约束被违反"的最小仓库，
断言对应规则报错；同时跑一次真实仓库，证明现行代码是干净的。
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "constraints_check.py"

WEST_OK = """\
manifest:
  version: "0.13"
  projects:
    - name: zephyr
      url: https://github.com/zephyrproject-rtos/zephyr
      path: zephyr
      revision: {commit}
zephyr:
  name: zephyr
  commit: {commit}
  pinned_modules:
    - hal_stm32
projects:
  - {{name: hal_stm32, path: modules/hal/stm32, revision: {commit}}}
"""

WORKSPACE_OK = """\
schema_version: 1
name: demo-ws
description: demo workspace
entry:
  product: {product}
  steps: doctor,build
requires:
  west_revision: {commit}
"""

APP_FILES = {
    "CMakeLists.txt": "find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})\nproject(demo)\n",
    "prj.conf": "CONFIG_PRINTK=y\n",
    "app.yaml": "name: demo\nkind: sample\n",
    "src/main.c": "#include <zephyr/kernel.h>\nint main(void) { return 0; }\n",
}

PRODUCT_OK = """\
name: {name}
root: ${{ZEPHYR_ROOT}}/applications/{family}/{name}
chip: demo_chip
build:
  kind: cmake
  source: ${{root}}/CMakeLists.txt
artifacts:
  elf: ${{work_dir}}/zephyr/zephyr.elf
serial:
  port: auto
  baud: 115200
monitor:
  close_on:
    - {{kind: regex, pattern: "t=[ ]*[0-9]+ s {name}"}}
"""


def _load_module():
    spec = importlib.util.spec_from_file_location("constraints_check", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def _write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


def _make_skeleton(root: Path, *, commit: str = "a" * 40,
                   family: str = "demo", app: str = "demo",
                   product: str | None = None) -> Path:
    skel = root / "packages" / "dsh-kharon-cockpit" / "zephyr-workspace-exp"
    # 骨架必备文件
    _write(skel / "README.md", "# skeleton\n")
    _write(skel / "gitignore", "build/\n")
    _write(skel / "kharon-manifest" / "west.yml", WEST_OK.format(commit=commit))
    _write(skel / "kharon-boards" / "zephyr" / "module.yml", "name: kharon-boards\n")
    _write(skel / "elab-app-common" / "zephyr" / "module.yml", "name: elab-app-common\n")
    for rel, text in APP_FILES.items():
        _write(skel / "applications" / "_template" / rel, text)
    app_dir = skel / "applications" / family / app
    for rel, text in APP_FILES.items():
        _write(app_dir / rel, text)
    _write(skel / "kharon-manifest" / "products" / "kharon" / f"{product or app}.yaml",
           PRODUCT_OK.format(name=product or app, family=family))
    _write(skel / "kharon-manifest" / "workspace.yaml",
           WORKSPACE_OK.format(product=product or app, commit=commit))
    return skel


def _rules(violations: list[dict]) -> set[str]:
    return {v["rule"] for v in violations}


def test_clean_fixture_passes():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        skel = _make_skeleton(root)
        violations: list[dict] = []
        violations += mod.check_skeleton_layout(skel)
        violations += mod.check_west(skel)
        for app in mod.iter_apps(skel):
            violations += mod.check_app(app, skel)
        violations += mod.check_products(skel)
        violations += mod.check_workspace_manifest(skel)
        assert violations == []


def test_workspace_manifest_must_point_at_real_entry():
    """自述清单写错 = 拉包的人与 agent 都被带偏，必须红。"""
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        skel = _make_skeleton(Path(td))
        assert mod.check_workspace_manifest(skel) == []

        # entry.product 指到一个不存在的产品
        _write(skel / "kharon-manifest" / "workspace.yaml",
               WORKSPACE_OK.format(product="nope", commit="a" * 40))
        assert "workspace.manifest" in _rules(mod.check_workspace_manifest(skel))

        # requires 是建议值：与 west.yml 不同值不再红（多工作区允许各钉各的）
        _write(skel / "kharon-manifest" / "workspace.yaml",
               WORKSPACE_OK.format(product="demo", commit="b" * 40))
        assert mod.check_workspace_manifest(skel) == []

        # 但格式仍然要校验：不是 40 位就是脏值
        _write(skel / "kharon-manifest" / "workspace.yaml",
               WORKSPACE_OK.format(product="demo", commit="abc"))
        assert "workspace.manifest" in _rules(mod.check_workspace_manifest(skel))

        # 文件根本不存在
        (skel / "kharon-manifest" / "workspace.yaml").unlink()
        assert "workspace.manifest" in _rules(mod.check_workspace_manifest(skel))


def test_tracked_artifacts_are_rejected():
    mod = _load_module()
    paths = [
        "build/app/zephyr.elf",
        "packages/dsh-kharon-cockpit/zephyr-workspace-exp/.west/config",
        "host.local.yaml",
        "docs/evidence/run.log",
        "services/elab/api/cli.py",
        "config/host.local.yaml.example",
    ]
    flagged = {v["path"] for v in mod.check_tracked_artifacts(Path("."), paths)}
    assert flagged == {
        "build/app/zephyr.elf",
        "packages/dsh-kharon-cockpit/zephyr-workspace-exp/.west/config",
        "host.local.yaml",
        "docs/evidence/run.log",
    }


def test_large_file_is_rejected():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        big = root / "blob.bin"
        big.write_bytes(b"\0" * (mod.MAX_TRACKED_BYTES + 1))
        rel = "blob.bin"
        assert _rules(mod.check_large_files(root, [rel])) == {"repo.large_file"}
        # 文档截图不算源码树里的大文件
        shot = root / "docs" / "tutorials" / "assets" / "shot.png"
        shot.parent.mkdir(parents=True)
        shot.write_bytes(b"\0" * (mod.MAX_TRACKED_BYTES + 1))
        assert mod.check_large_files(root, ["docs/tutorials/assets/shot.png"]) == []


def test_west_platform_truth_is_single_and_pinned():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        skel = _make_skeleton(root, commit="a" * 40)
        west = skel / "kharon-manifest" / "west.yml"

        # revision 漂成 main
        west.write_text(WEST_OK.format(commit="main"), encoding="utf-8")
        assert "west.single_platform" in _rules(mod.check_west(skel))

        # 两处不同值
        text = WEST_OK.format(commit="a" * 40).replace("commit: " + "a" * 40,
                                                       "commit: " + "b" * 40)
        west.write_text(text, encoding="utf-8")
        assert "west.single_platform" in _rules(mod.check_west(skel))

        # zephyr.commit 可选：删掉它（改为从 revision 派生）不算违规
        text = WEST_OK.format(commit="a" * 40).replace("  commit: " + "a" * 40 + "\n", "")
        west.write_text(text, encoding="utf-8")
        assert mod.check_west(skel) == []

        # pinned_modules 没在 projects 里钉定
        text = WEST_OK.format(commit="a" * 40).replace("  pinned_modules:\n    - hal_stm32\n",
                                                       "  pinned_modules:\n    - hal_nordic\n")
        west.write_text(text, encoding="utf-8")
        assert "west.pinned_module" in _rules(mod.check_west(skel))


def test_app_and_product_violations():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        skel = _make_skeleton(root)

        app_dir = skel / "applications" / "demo" / "demo"
        _write(app_dir / "CMakePresets.json", "{}\n")
        _write(app_dir / "src" / "main.c",
               "#include <zephyr/drivers/gpio.h>\n"
               "static const struct gpio_dt_spec led = GPIO_DT_SPEC_GET(DT_NODELABEL(led), gpios);\n")
        _write(app_dir / "boards" / "demo_board" / "board.yml", "board:\n  name: demo_board\n")

        product = skel / "kharon-manifest" / "products" / "kharon" / "demo.yaml"
        _write(product, PRODUCT_OK.format(name="demo", family="demo")
               .replace("baud: 115200", "baud: 9600")
               .replace('pattern: "t=[ ]*[0-9]+ s demo"', 'pattern: "^\\\\*\\\\*\\\\* Booting"'))

        violations: list[dict] = []
        violations += mod.check_app(app_dir, skel)
        violations += mod.check_products(skel)
        rules = _rules(violations)
        assert {"app.no_board_truth", "app.portable_source",
                "product.serial_baud", "product.close_on"} <= rules


def test_missing_product_and_mismatched_root():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        skel = _make_skeleton(root)
        # 第二个工程没有产品 yaml
        for rel, text in APP_FILES.items():
            _write(skel / "applications" / "demo" / "orphan" / rel, text)
        # 产品名与目录名不一致
        _write(skel / "kharon-manifest" / "products" / "kharon" / "demo.yaml",
               PRODUCT_OK.format(name="demo", family="other"))
        rules = _rules(mod.check_products(skel))
        assert "app.product_pairing" in rules


def test_kernel_device_literal_is_rejected():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        skel = _make_skeleton(root)
        _write(root / "packs" / "official" / "zephyr" / "framework" / "chips" / "demo_chip.yaml",
               "chip: demo_chip\n")
        names = mod.device_names(root, skel)
        assert "demo_chip" in names

        svc = _write(root / "services" / "elab" / "workflow" / "builder.py",
                     "def pick(chip):\n"
                     "    if chip == 'demo_chip':\n"
                     "        return 'fast'\n"
                     "    return 'slow'\n")
        violations = mod.check_kernel(root, names)
        assert _rules(violations) == {"kernel.device_literal"}
        assert violations[0]["path"].endswith("builder.py:2")

        # 帮助文本 / 注释里出现设备名不算开分支
        _write(svc, "# demo_chip 是一个例子\n"
                    "def pick(chip, help='demo_chip'):\n"
                    "    return chip\n")
        assert mod.check_kernel(root, names) == []


def test_docs_links_scope_and_resolution():
    mod = _load_module()
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        _write(root / "docs" / "tutorials" / "ok.md", "[a](sub/b.md)\n")
        _write(root / "docs" / "tutorials" / "sub" / "b.md", "[up](../ok.md#x)\n")
        assert mod.check_docs_links(root, ["docs/tutorials/ok.md", "docs/tutorials/sub/b.md"]) == []

        _write(root / "docs" / "tutorials" / "broken.md", "[gone](missing.md)\n")
        assert _rules(mod.check_docs_links(root, ["docs/tutorials/broken.md"])) == {"docs.relative_link"}

        # 历史文档不在范围内
        _write(root / "docs" / "design" / "old.md", "[gone](missing.md)\n")
        assert mod.check_docs_links(root, ["docs/design/old.md"]) == []


def test_cli_passes_on_repo():
    """CI 直接跑真实仓库：规则与现有代码不能相互矛盾。"""
    proc = subprocess.run(
        [sys.executable, str(SCRIPT), "--repo", str(REPO), "--json"],
        capture_output=True, text=True, encoding="utf-8",
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    payload = json.loads(proc.stdout)
    assert payload["violations"] == []
