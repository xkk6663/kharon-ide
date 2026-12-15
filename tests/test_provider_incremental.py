"""增量构建：有缓存时改走 provider 声明的增量模板（内核不解析 argv 语法）。"""

from __future__ import annotations

from elab.platform.provider import StepDecl, _reuse_incremental


def _decl(work: str = "") -> StepDecl:
    """与 ``providers/official/zephyr/west/provider.yaml`` 同构的最小声明。

    增量命令是**数据**：provider 直接给出"缓存存在时的那条命令"，
    所以这里把 work_dir 写死，断言的就是最终 argv。
    """
    return StepDecl(
        step="build", kind="external", label="编译（west build）",
        cmd=(
            "python.exe", "-m", "west", "build", "-b", "blackpill_f411ce",
            "applications/stm32f4/f411_dac_adc", "-d", "C:/ws/build/app",
            "-DCMAKE_C_COMPILER_LAUNCHER=ccache", "--build-opt=-j8",
        ),
        incremental={
            "cache_file": "CMakeCache.txt",
            "cmd": ("python.exe", "-m", "west", "build", "-d", work,
                    "--build-opt=-j8"),
            "carry_prefixes": ["--build-opt="],
            "check_prefixes": ["-D"],
        },
    )


def test_reuse_when_cmake_cache_exists(tmp_path):
    work = tmp_path / "build"
    work.mkdir()
    (work / "CMakeCache.txt").write_text("BOARD:STRING=blackpill_f411ce\n",
                                         encoding="utf-8")
    got = _reuse_incremental({"build": {"work_dir": str(work)}}, _decl(str(work)))
    assert got.cmd == ("python.exe", "-m", "west", "build",
                       "-d", str(work), "--build-opt=-j8")
    assert got.label.endswith("增量")
    assert "-DCMAKE_C_COMPILER_LAUNCHER=ccache" not in got.cmd


def test_first_build_keeps_configure_args(tmp_path):
    work = tmp_path / "build"
    decl = _decl(str(work))
    got = _reuse_incremental({"build": {"work_dir": str(work)}}, decl)
    assert got.cmd == decl.cmd
    assert "增量" not in got.label


def test_non_incremental_step_untouched(tmp_path):
    work = tmp_path / "build"
    work.mkdir()
    (work / "CMakeCache.txt").write_text("x\n", encoding="utf-8")
    decl = StepDecl(step="flash", kind="external", label="烧录",
                    cmd=("openocd", "-f", "board.cfg"))
    assert _reuse_incremental({"build": {"work_dir": str(work)}}, decl) is decl
