"""elab —— elab-Flow 命令行入口（L3）。

用法
----
    elab list                        列出主机 / 芯片 / 项目
    elab doctor [-p NAME] [--deep]   环境体检 + 两源漂移校验
    elab build  -p NAME [--clean]    YAML 驱动的 configure + build + 统一产物
    elab flash  -p NAME              openocd 烧录
    elab debug  -p NAME [--run]      生成/运行 openocd + gdb

所有参数都来自 YAML（L0/L1/L4），CLI 里没有任何硬编码路径。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from elab import __version__
from elab.core.config import Config, ElabError, Host
from elab.platform import adapt as adapt_mod
from elab.platform import ensure as ensure_mod
from elab.workflow import builder
from elab.workflow import ci as ci_mod
from elab.workflow import doctor as doctor_mod
from elab.workflow import flash as flash_mod
from elab.platform import market as market_mod
from elab.workflow import monitor as monitor_mod
from elab.platform import pkg as pkg_mod
from elab.platform import lock as lock_mod
from elab.platform import onboard as onboard_mod
from elab.platform import provider as provider_mod
from elab.platform import resolve as resolve_mod
from elab.workflow import run as run_mod
from elab.serial import serialconsole as serialconsole_mod
from elab.serial import serialport as serialport_mod
from elab.serial import serialterm as serialterm_mod
from elab.workflow import setup as setup_mod
from elab.platform import skillgen
from elab.workflow.plan import plan_for


def _add_common(p):
    # ★ default=SUPPRESS（盘点 #6）：子命令未显式给 --root 时**不写 namespace**，
    #   保留全局 `elab --root X list` 里解析到的值 —— 否则子命令参数的默认
    #   None 会把全局值覆盖掉。没给时属性不存在，`_cfg` 的 getattr 兜底为 None。
    p.add_argument("--root", default=argparse.SUPPRESS,
                   help="覆盖 ELAB_ROOT（默认本文件所在目录）；写在子命令前后均可")
    p.add_argument("--target", help="多 target 产品选择 target id（如 korvo1 / s3）")
    p.add_argument("--json", action="store_true", help="机器可读输出")


def silent(args):
    """``--json`` 时不向 stdout 打人类日志（避免污染 JSON）。"""
    return (lambda *a, **k: None) if getattr(args, "json", False) else print


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="kharon",
        description="Kharon：Zephyr 专属 IDE —— 一条命令，一份内核，四层事实源",
    )
    ap.add_argument("--version", action="version", version=f"kharon {__version__}")
    # ★ --root 提到全局（盘点 #6）：用户直觉是 `elab --root X list`，
    #   早先只挂在子命令级，这个写法会报
    #   "invalid choice: 'X'（choose from 'list', ...）" —— 完全对不上、纯误导。
    #   子命令级仍保留（SUPPRESS 默认），两种位置都合法，子命令显式给时优先。
    ap.add_argument("--root", help="覆盖 ELAB_ROOT（默认本文件所在目录）；写在子命令前后均可")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("list", help="列出主机 / 芯片 / 项目")
    _add_common(p)

    p = sub.add_parser("doctor", help="环境体检 + 两源漂移校验")
    _add_common(p)
    p.add_argument("-p", "--project", help="只检查某个项目")
    p.add_argument("--deep", action="store_true", help="真跑 configure 取实际编译命令作证据")
    p.add_argument("--workspace", action="store_true",
                   help="加查 Zephyr 工作区：拓扑 / 应用形态 / 模块缺口 / 树内残留板")
    p.add_argument("--strict-lock", action="store_true", dest="strict_lock",
                   help="elab.lock.yaml 版本漂移升级为失败（默认只 warn）")
    p.add_argument("--strict-host", action="store_true", dest="strict_host",
                   help="主机 profile 必须显式选择且 ${host:...} 键全部可解析（否则失败）")

    p = sub.add_parser("ws",
                       help="Zephyr 工作区事实：拓扑 / 应用形态 / 模块 / 板子（只读，不跑 west update）")
    _add_common(p)
    p.add_argument("-p", "--project", help="按某个工程的 root 探测")
    p.add_argument("--app", help="直接指定应用目录（默认当前目录）")
    p.add_argument("--modules", action="store_true",
                   help="同时列模块与板子三来源（会跑一次 west list / west boards）")
    p.add_argument("-q", "--query", help="按关键词过滤板子")
    p.add_argument("--refresh", action="store_true", help="跳过 30s 进程内缓存")

    p = sub.add_parser("setup",
                       help="装完芯片包后的环境自检：缺什么、下一步装什么（只读）")
    _add_common(p)
    p.add_argument("-p", "--project", help="同时检查该工程所需的串口 / 探针")
    p.add_argument("--pack", help="适配包名（默认当前启用的包）")

    p = sub.add_parser("build", help="构建项目")
    _add_common(p)
    p.add_argument("-p", "--project", help="项目名")
    p.add_argument("--all", action="store_true", help="构建全部项目")
    p.add_argument("--clean", action="store_true", help="先清空工作目录")
    p.add_argument("-j", "--jobs", type=int, help="并行任务数")
    p.add_argument("-v", "--verbose", action="store_true", help="透传子进程输出")
    p.add_argument("--dry-run", action="store_true", help="只打印计划，不执行")
    p.add_argument("--no-guard", action="store_true", help="跳过零改动快照比对")

    p = sub.add_parser("flash", help="openocd 烧录")
    _add_common(p)
    p.add_argument("-p", "--project", required=True, help="项目名")
    p.add_argument("--dry-run", action="store_true", help="只打印命令")
    p.add_argument("-v", "--verbose", action="store_true")
    p.add_argument("--reflash-boot", action="store_true",
                   help="★ C2/C3：忽略 boot 烧录台账，强制随本次烧录重烧 boot")

    p = sub.add_parser("debug", help="openocd + gdb 调试")
    _add_common(p)
    p.add_argument("-p", "--project", required=True, help="项目名")
    p.add_argument("--run", action="store_true", help="起 openocd + 交互式 gdb")
    p.add_argument("--verify", action="store_true",
                   help="非交互自检：断到 main 后打印证据并退出")

    p = sub.add_parser("loop", help="一键闭环：doctor → build → flash → debug → monitor")
    _add_common(p)
    p.add_argument("-p", "--project", required=True, help="项目名")
    p.add_argument("--clean", action="store_true", help="先清空工作目录")
    p.add_argument("--no-flash", action="store_true", help="跳过 flash 烧录（无探针环境）")
    p.add_argument("--no-debug", action="store_true", help="跳过 debug 自检")
    p.add_argument("--no-monitor", action="store_true", help="跳过串口闭环判据")
    p.add_argument("--dry-run", action="store_true",
                   help="只读预览本轮将执行的命令与效果（什么都不执行）。"
                        "想\"只跑 doctor+build 不烧录\"请用 --no-flash --no-debug --no-monitor")
    p.add_argument("-v", "--verbose", action="store_true")

    p = sub.add_parser("monitor",
                       help="串口闭环判据：读串口 → 判 ok / failed / inconclusive")
    _add_common(p)
    p.add_argument("-p", "--project", help="项目名（--caps 时可省略）")
    p.add_argument("--port", help="覆盖 serial.port（默认取 projects/*.yaml 的 auto）")
    p.add_argument("--line", help="覆盖线参数（如 8N1 / 7E1 / 5N1.5；默认取工程/宿主）")
    p.add_argument("--seconds", type=float, default=0.0,
                   help="观察窗口秒数（默认取 close_on.within_s）")
    p.add_argument("-q", "--quiet", action="store_true", help="不回显收到的每一行")
    p.add_argument("--reset-port", action="store_true",
                   help="先尝试软复位该 USB 设备（等价拔插一次 DAP-Link，通常需管理员权限）")
    p.add_argument("--caps", action="store_true", help="只打印串口后端能力并退出")

    p = sub.add_parser("serial",
                       help="手写通道：往串口写一条、收一小段回显（M3-b）")
    _add_common(p)
    p.add_argument("-p", "--project", required=True, help="项目名（决定默认端口/波特率）")
    p.add_argument("--data", required=True,
                   help="要发送的内容（默认按 UTF-8 文本发，见 --hex）")
    p.add_argument("--port", help="覆盖 serial.port（默认取 projects/*.yaml）")
    p.add_argument("--baud", type=int, help="覆盖 serial.baud")
    p.add_argument("--line", help="覆盖线参数（如 8N1 / 7E1 / 5N1.5；默认取工程/宿主）")
    p.add_argument("--read-ms", type=int, default=serialterm_mod.DEFAULT_READ_MS,
                   help=f"写完之后收多久回显（默认 {serialterm_mod.DEFAULT_READ_MS}ms）")
    p.add_argument("--no-newline", action="store_true",
                   help="不自动附加 CRLF（默认附加）")
    p.add_argument("--hex", action="store_true",
                   help="按十六进制解析 --data（如 '01 A0 FF'）；此时不附加 CRLF")

    p = sub.add_parser("ci", help="按 ci/matrix.yaml 跑 CI 矩阵")
    _add_common(p)
    p.add_argument("--onhw", action="store_true", help="连上板门禁一起跑（需探针）")
    p.add_argument("--job", help="只跑某个 job")
    p.add_argument("-p", "--project", help="只跑某个项目")
    p.add_argument("--clean", action="store_true", help="先清空工作目录")
    p.add_argument("-v", "--verbose", action="store_true")

    p = sub.add_parser("run",
                       help="事件驱动运行：跑一串步骤并可选地发射 cockpit 事件流")
    _add_common(p)
    p.add_argument("-p", "--project", required=True, help="项目名")
    p.add_argument("--steps", help=f"逗号分隔，默认 {','.join(run_mod.DEFAULT_STEPS)}"
                                   f"（可选：{','.join(run_mod.ALL_STEPS)}）")
    p.add_argument("--all-targets", action="store_true",
                   help="按顺序跑产品的全部 target（CI 用，失败即停）")
    p.add_argument("--emit-events", action="store_true",
                   help="把事件写成只追加 JSONL（驾驶舱跟读它；见 docs/ICD_cockpit_events.md）")
    p.add_argument("--events-dir", help="覆盖运行产物目录（默认 .work/.cockpit/runs）")
    p.add_argument("--run-id", help="指定 run id（默认自动分配 r-<8hex>）")
    p.add_argument("--actor", choices=["agent", "human"], default="agent",
                   help="这条时间线上是谁在操作（契约要求每条事件都在位）")
    p.add_argument("--clean", action="store_true", help="build 前清空工作目录")
    p.add_argument("-j", "--jobs", type=int, help="并行任务数")
    p.add_argument("-v", "--verbose", action="store_true", help="透传子进程输出")
    p.add_argument("-q", "--quiet", action="store_true", help="不回显逐行输出")
    p.add_argument("--keep-going", action="store_true",
                   help="失败也继续跑后续步骤（默认失败即停）")
    p.add_argument("--dry-run", action="store_true", dest="dry_run",
                   help="只读预览：打印每步将执行的命令/效果，**不执行任何东西**")
    p.add_argument("--strict", action="store_true",
                   help="配合 --dry-run：任一步骤有 blocker 时退出码 2（默认 0）")

    p = sub.add_parser("runs", help="运行产物管理（清理历史 run；盘点 #11）")
    _add_common(p)
    runs_sub = p.add_subparsers(dest="runs_cmd", required=True)
    rp = runs_sub.add_parser("prune", help="清理历史 run（keep + days 双闸，running 永不删）")
    rp.add_argument("--keep", type=int, default=50,
                    help="按时间倒序至少保留最近 N 条（默认 50）")
    rp.add_argument("--days", type=float, default=30.0,
                    help="删除 N 天前的（默认 30；0 = 关闭时间闸）")
    rp.add_argument("--dry-run", action="store_true",
                    help="只列出将删除的与可释放空间，不落手")

    p = sub.add_parser("skill", help="由 chips/*.yaml 生成平台级 AI skill（按平台聚合，芯片为条目）")
    _add_common(p)
    p.add_argument("-p", "--project", help="按项目推导芯片")
    p.add_argument("--chip", help="按 vendor/id 指定芯片")
    p.add_argument("--all", action="store_true", help="为所有芯片生成")
    p.add_argument("--adapt", action="store_true",
                   help="生成工程适配专用 skill（skills/elab-adapt/SKILL.md；与平台 skill 无关）")

    p = sub.add_parser("pkg",
                       help="芯片适配包：社区市场搜索 / 安装 / 卸载 / 校验（一切芯片差异皆包）")
    pkg_sub = p.add_subparsers(dest="pkg_cmd", required=True)

    def _pkg_sub(name, help_):
        sp = pkg_sub.add_parser(name, help=help_)
        _add_common(sp)
        return sp

    sp = _pkg_sub("search", "搜索市场索引（可叠加关键词）")
    sp.add_argument("query", nargs="?", default="", help="关键词（名称/厂商/平台/芯片）")

    sp = _pkg_sub("install", "安装适配包（市场名 / 本地目录 / git / 压缩包）")
    sp.add_argument("source", nargs="?",
                    help="包名（如 st/stm32），或本地目录 / git URL / 压缩包 URL")
    sp.add_argument("--from", dest="from_path", help="本地包目录")
    sp.add_argument("--git", help="git 仓库 URL")
    sp.add_argument("--ref", help="git 分支 / tag")
    sp.add_argument("--subdir", default="", help="git 仓库内的包子目录")
    sp.add_argument("--archive", help="zip / tar.gz 压缩包 URL")
    sp.add_argument("--sha256", help="期望的整包内容哈希（强校验）")
    sp.add_argument("--force", action="store_true", help="覆盖已安装的同名包")
    sp.add_argument("--no-skill", action="store_true", help="安装后不自动重生成平台 skill")
    sp.add_argument("--status", choices=["official", "community"],
                    help="安装状态标记（市场条目有值时以市场为准）")

    sp = _pkg_sub("bootstrap", "安装 packs/official 下的全部官方包（离线）")
    sp.add_argument("--from", dest="from_path", help="官方包源目录（默认 packs/official）")
    sp.add_argument("--force", action="store_true", help="覆盖已安装的同名包")
    sp.add_argument("--no-skill", action="store_true", help="安装后不自动重生成平台 skill")

    sp = _pkg_sub("list", "列出已安装适配包与芯片")
    sp = _pkg_sub("activate", "启用某套已装适配包（一次只启用一套，其余保留在本地）")
    sp.add_argument("name", help="包名（如 st/stm32）")
    sp.add_argument("--no-skill", action="store_true", help="启用后不自动重生成平台 skill")
    sp = _pkg_sub("remove", "卸载适配包（只删安装目录）")
    sp.add_argument("name", help="包名（如 st/stm32）")
    sp.add_argument("--force", action="store_true", help="跳过目录范围保护（谨慎）")

    sp = _pkg_sub("update", "按市场索引更新（缺省更新全部已装包）")
    sp.add_argument("name", nargs="?", help="包名；缺省 = 全部")
    sp.add_argument("--force", action="store_true", help="同版本也重装")
    sp.add_argument("--no-skill", action="store_true", help="更新后不自动重生成平台 skill")

    sp = _pkg_sub("verify", "校验已装包的结构/安全/内容哈希")
    sp.add_argument("name", nargs="?", help="包名；缺省 = 全部")

    sp = _pkg_sub("index", "生成或校验市场索引（官方包自吃狗粮 / 社区市场自动维护）")
    sp.add_argument("--from", dest="from_path",
                    help="包源目录（默认 packs/official）")
    sp.add_argument("--out", help="索引输出路径（默认 market/index.json）")
    sp.add_argument("--base", help="source 相对路径基准（默认索引文件所在目录）")
    sp.add_argument("--check", action="store_true", help="只校验索引与包内容是否漂移")
    sp.add_argument("--remote", action="store_true",
                    help="从 GitHub 自动发现社区包并生成索引（打 topic 即上架，无人工审核）")
    sp.add_argument("--token", help="GitHub token（默认读 GITHUB_TOKEN / GH_TOKEN）")
    sp.add_argument("--topic", default="elab-pack",
                    help="GitHub topic 标记（默认 elab-pack）")
    sp.add_argument("--limit", type=int, default=100,
                    help="每条查询最多取多少个仓库（默认 100）")
    sp.add_argument("--block", help="封禁清单 JSON（市场仓 blocklist.json，紧急下架用）")
    sp.add_argument("--report", help="把发现/拒绝报告写到该路径")

    p = sub.add_parser(
        "chip",
        help="从 Zephyr board 事实自动配齐芯片描述/产品/环境（chip ensure）")
    chip_sub = p.add_subparsers(dest="chip_cmd", required=True)

    def _chip_sub(name, help_):
        sp = chip_sub.add_parser(name, help=help_)
        _add_common(sp)
        return sp

    sp = _chip_sub("ensure", "一条命令查询 board、生成芯片描述、登记产品并预检环境")
    sp.add_argument("board", nargs="?",
                    help="board 名或完整 target（如 nucleo_g431rb / promicro_nrf52840/nrf52840/uf2）")
    sp.add_argument("--app", help="Zephyr 应用目录（给了才登记产品）")
    sp.add_argument("--product", help="产品名（默认 = board 名）")
    sp.add_argument("--probe", help="产品 debug.probe（默认 openocd 时 dap）")
    sp.add_argument("--plan", action="store_true", help="只读预览（默认）")
    sp.add_argument("--apply", action="store_true", help="写盘：overlay 包 / 芯片 / 产品")
    sp.add_argument("--install-tools", action="store_true", dest="install_tools",
                    help="配合 --apply：执行 west update / west sdk install")
    sp.add_argument("--all-boards", action="store_true", dest="all_boards",
                    help="扫描全部 board，分「已有描述 / 可自动生成 / 需人工」")
    sp.add_argument("--force", action="store_true",
                    help="覆盖没有生成标记的人工文件")
    sp.add_argument("--strict", action="store_true",
                    help="环境未就绪/有 blocker 时退出码 2")

    sp = _chip_sub("scan", "只读扫描全部 board 的三分类")

    sp = _chip_sub("resolve", "只读：芯片料号 → SoC → board 候选（带排序理由）")
    sp.add_argument("model",
                    help="芯片型号（STM32F401RET6 / nRF52840 / ESP32-S3）或 board 名")
    sp.add_argument("--limit", type=int, default=8, help="返回候选数（默认 8）")

    sp = _chip_sub("onboard", "一条命令：料号 → 最小工程 → 拉环境 → 构建 → 断言")
    sp.add_argument("model", help="芯片型号（如 STM32F401RET6）或 board 名")
    sp.add_argument("--name", help="工程名（默认由型号推导，写入 applications/user/<名字>）")
    sp.add_argument("--board", help="显式指定 board（默认取解析排序第一）")
    sp.add_argument("--install-tools", dest="install_tools", action="store_true",
                    default=True, help="缺 west 模块 / SDK 时现场拉取（默认开）")
    sp.add_argument("--no-install-tools", dest="install_tools", action="store_false",
                    help="只登记不拉环境（离线可重复执行）")
    sp.add_argument("--build", dest="build", action="store_true", default=True,
                    help="建档后立即构建并跑防作弊断言（默认开）")
    sp.add_argument("--no-build", dest="build", action="store_false",
                    help="只到「工程可见」为止，不编译")
    sp.add_argument("--force", action="store_true", help="覆盖已存在的同名工程/产品")
    sp.add_argument("--strict", action="store_true", help="断言未全过时退出码 2")

    p = sub.add_parser("provider",
                       help="工具链 provider：列表 / 搜索 / 安装 / 卸载（声明式数据包）")
    prov_sub = p.add_subparsers(dest="provider_cmd", required=True)

    def _prov_sub(name, help_):
        sp = prov_sub.add_parser(name, help=help_)
        _add_common(sp)
        return sp

    sp = _prov_sub("list", "列出已安装 provider 与发现根")
    sp = _prov_sub("search", "搜索市场中的 provider")
    sp.add_argument("query", nargs="?", default="", help="关键词")
    sp = _prov_sub("install", "安装 provider（市场名 / 本地目录 / git）")
    sp.add_argument("name", nargs="?", default="", help="provider 名（如 espressif/idf）")
    sp.add_argument("--from", dest="from_path", help="本地 provider 目录")
    sp.add_argument("--git", help="git 仓库 URL")
    sp.add_argument("--ref", help="git 分支 / tag")
    sp.add_argument("--sha256", help="期望的内容哈希（强校验）")
    sp.add_argument("--force", action="store_true", help="覆盖已安装的同名 provider")
    sp = _prov_sub("remove", "卸载 provider（只删安装目录）")
    sp.add_argument("name", help="provider 名")
    sp.add_argument("--force", action="store_true", help="跳过目录范围保护（谨慎）")

    p = sub.add_parser("lock", help="按当前安装回填 / 校验 elab.lock.yaml")
    _add_common(p)
    p.add_argument("--check", action="store_true", help="只校验漂移（不写文件）")
    p.add_argument("--strict", action="store_true", help="漂移时退出码 1")

    p = sub.add_parser("adapt",
                       help="一键适配图形配置器导出的工程（确定性探测 → 生成 projects/*.yaml）")
    _add_common(p)
    p.add_argument("path", nargs="?", default=".",
                   help="要适配的工程目录（须含 CMakeLists.txt）")
    p.add_argument("-n", "--name", help="项目名（默认由目录名推导）")
    p.add_argument("--chip", help="显式芯片 id（缺省按 boards/*.overlay 推断）")
    p.add_argument("--board", help="显式 board target（优先于 overlay 推断）")
    p.add_argument("--probe", action="store_true", help="只探测并打印结论（默认行为）")
    p.add_argument("--write", action="store_true", help="生成 projects/<name>.yaml")
    p.add_argument("--check", action="store_true",
                   help="幂等校验：已适配且与重新探测一致 → no-op（CI 守卫用）")
    p.add_argument("--verify", action="store_true",
                   help="适配后跑三绿灯：doctor --deep + build + guard.untouched")
    p.add_argument("--force", action="store_true",
                   help="存在未决项 / 人工改动时仍写入（覆盖前自动 .bak）")
    p.add_argument("--clean", action="store_true", help="--verify 时先清空工作目录")
    p.add_argument("--no-provider", action="store_true",
                   help="ESP-IDF 工程不写 provider 绑定，改生成内联 tools 兜底")
    p.add_argument("-v", "--verbose", action="store_true", help="--verify 时透传子进程输出")

    return ap


def _cfg(args) -> Config:
    return Config(getattr(args, "root", None))


def main(argv=None) -> int:
    args = _parser().parse_args(argv)
    try:
        return _dispatch(args)
    except ElabError as exc:
        print(f"[kharon] 错误：{exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        # Ctrl-C 不是故障：不吐栈、退出码 130（与 shell 惯例一致）
        print("[kharon] 已中断", file=sys.stderr)
        return 130
    except Exception as exc:                           # noqa: BLE001
        # ★ 兜底（盘点 #8）：绝大部分路径都已规规矩矩转成 ElabError（文案带原因
        #   和对策），但只要有一个 KeyError/OSError 漏出去，用户就会看到一整屏
        #   traceback —— 对"收尾阶段"的产品观感是灾难级的。这里接住并说人话；
        #   ELAB_TRACE=1 放行原始栈（反馈问题时让用户带上）。
        if os.environ.get("ELAB_TRACE"):
            raise
        print(f"[kharon] 内部错误：{type(exc).__name__}: {exc}", file=sys.stderr)
        print("[kharon] 这不该发生 —— 请反馈；设 ELAB_TRACE=1 重跑可看完整栈",
              file=sys.stderr)
        return 1


def _dispatch(args) -> int:
    cfg = _cfg(args)

    # 产品 target 选择：--target 一旦给出，本进程内该产品的 chip / work_dir /
    # serial 都按 target 解析；旧单 chip 产品行为不变。
    target = getattr(args, "target", None)
    project = getattr(args, "project", None)
    if target and project:
        cfg.select_target(project, target)

    if args.cmd == "list":
        return cmd_list(cfg, args)
    if args.cmd == "doctor":
        return cmd_doctor(cfg, args)
    if args.cmd == "setup":
        return cmd_setup(cfg, args)
    if args.cmd == "ws":
        return cmd_ws(cfg, args)
    if args.cmd == "build":
        return cmd_build(cfg, args)
    if args.cmd == "flash":
        return cmd_flash(cfg, args)
    if args.cmd == "debug":
        return cmd_debug(cfg, args)
    if args.cmd == "loop":
        return cmd_loop(cfg, args)
    if args.cmd == "ci":
        return cmd_ci(cfg, args)
    if args.cmd == "run":
        return cmd_run(cfg, args)
    if args.cmd == "pkg":
        return cmd_pkg(cfg, args)
    if args.cmd == "chip":
        return cmd_chip(cfg, args)
    if args.cmd == "provider":
        return cmd_provider(cfg, args)
    if args.cmd == "lock":
        return cmd_lock(cfg, args)
    if args.cmd == "skill":
        return cmd_skill(cfg, args)
    if args.cmd == "adapt":
        return cmd_adapt(cfg, args)
    if args.cmd == "monitor":
        return cmd_monitor(cfg, args)
    if args.cmd == "serial":
        return cmd_serial(cfg, args)
    if args.cmd == "runs":
        return cmd_runs(cfg, args)
    return 2


# ── list ──────────────────────────────────────────────────────────
def cmd_list(cfg: Config, args) -> int:
    host = Host(cfg)
    data = {
        "elab_root": str(cfg.root).replace("\\", "/"),
        "host_yaml": cfg.host_path.as_posix(),
        "os": host.os,
        "toolchains": [k for k in (cfg.host.get("toolchains") or {})],
        "arm_gcc_root": host.gcc_root,
        "arm_gcc_version": host.gcc.get("version"),
        "ninja": host.ninja,
        "openocd": host.openocd,
        "chips": [
            {"ref": f"{c.get('vendor')}/{c.get('id')}", "cpu": (c.get("core") or {}).get("cpu"),
             "fpu": (c.get("core") or {}).get("fpu"), "part": c.get("part")}
            for c in _uniq_chips(cfg)
        ],
        "projects": [
            {"name": p.get("name"),
             "chip": (p.get("chip") or ((p.get("targets") or [{}])[0] or {}).get("chip")),
             "targets": [
                 {"id": t.get("id"), "chip": t.get("chip")}
                 for t in (p.get("targets") or [])
             ],
             "archetype": p.get("archetype"),
             "root": p.get("root")}
            for p in cfg.projects.values()
        ],
        "pack_roots": [str(x).replace("\\", "/") for x in cfg.pack_roots],
        "packs": [
            {"name": r["name"], "version": (r.get("manifest") or {}).get("version"),
             "dir": r["dir"], "installed": r["installed"], "chips": r["chips"]}
            for r in cfg.packs.values()
        ],
    }
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0

    print(f"elab            {data['elab_root']}")
    print(f"host.yaml       {data['host_yaml']}  (os={host.os})")
    print(f"toolchain       {host.gcc_root}  {host.gcc.get('version')}")
    print(f"ninja           {host.ninja}")
    print(f"openocd         {host.openocd}")
    print()
    print("packs:")
    if data["packs"]:
        for p in data["packs"]:
            print(f"  {p['name']:<20} v{p['version']:<8} "
                  f"{'installed' if p['installed'] else 'source':<10} {p['dir']}")
    else:
        print("  （无 —— 通用骨架不内置任何芯片；用 `elab pkg bootstrap` 装官方包，"
              "或 `elab pkg search` 浏览社区市场）")
    print("chips:")
    for c in data["chips"]:
        cpu = str(c.get("cpu") or "-")
        fpu = str(c.get("fpu") or "-")
        print(f"  {c['ref']:<26} cpu={cpu:<12} fpu={fpu:<6} {c['part']}")
    print("projects:")
    for p in data["projects"]:
        tgt = ""
        if p.get("targets"):
            tgt = "  targets=" + ",".join(
                f"{t.get('id')}:{t.get('chip')}" for t in p["targets"])
        print(f"  {p['name']:<14} {p['archetype']}-class  chip={str(p['chip'] or '-'):<24} {p['root']}{tgt}")
    return 0


def _uniq_chips(cfg: Config):
    seen, out = set(), []
    for chip in cfg.chips.values():
        key = id(chip)
        if key in seen:
            continue
        seen.add(key)
        out.append(chip)
    return out


# ── doctor ────────────────────────────────────────────────────────
def cmd_doctor(cfg: Config, args) -> int:
    rep = doctor_mod.run(cfg, only=args.project, deep=args.deep,
                         strict_lock=getattr(args, "strict_lock", False),
                         workspace=getattr(args, "workspace", False),
                         strict_host=getattr(args, "strict_host", False))
    if args.json:
        print(json.dumps(
            {"passed": rep.passed,
             "items": [{"level": l, "code": c, "msg": m} for l, c, m in rep.items]},
            ensure_ascii=False, indent=2))
    else:
        print(f"[kharon] doctor @ {cfg.root}")
        print(rep.render())
        print()
        if rep.passed:
            extra = f"，{len(rep.warns)} 条告警" if rep.warns else ""
            print(f"[kharon] ✓ 体检通过{extra}")
        else:
            print(f"[kharon] ✗ {len(rep.errors)} 项失败, {len(rep.warns)} 项告警")
    return 0 if rep.passed else 1


# ── setup（装包后的环境自检）──────────────────────────────────────
def cmd_setup(cfg: Config, args) -> int:
    report = setup_mod.pack_report(cfg, pack=args.pack or "",
                                   project=args.project or "")
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(setup_mod.render(report))
    return 0 if report["ok"] else 1


# ── ws（Zephyr 工作区事实）──────────────────────────────────────
#: 三种应用类型 → 官方名称（探测结果直接说人话，agent 也只认这三个词）
_ROLE_LABEL = {
    "repo": "仓库应用 repository application",
    "workspace": "工作区应用 workspace application",
    "standalone": "独立应用 standalone application",
}


def cmd_ws(cfg: Config, args) -> int:
    """打印工作区事实（**只读**：不跑 ``west update``、不写任何文件）。

    这是「三形态 + 双拓扑」的对外入口：agent 只调一次就能回答
    "这是什么布局 / 构建命令怎么写 / 缺什么"，不用自己拼 ``west`` 命令。
    """
    from elab.platform import westws
    from elab.platform import wszephyr

    app = str(getattr(args, "app", "") or "")
    proj_name = str(getattr(args, "project", "") or "")
    if not app and proj_name:
        proj = cfg.resolved_project(proj_name)
        app = str(proj.get("root") or "")
    facts = wszephyr.discover(cfg, app, refresh=bool(getattr(args, "refresh", False)))

    data = facts.to_dict()
    data["project"] = proj_name
    if getattr(args, "modules", False):
        snap = westws.snapshot(cfg, q=str(getattr(args, "query", "") or ""),
                               refresh=bool(getattr(args, "refresh", False)),
                               app_dir=app)
        data["modules"] = snap.get("modules") or []
        data["module_total"] = snap.get("module_total", 0)
        data["module_present"] = snap.get("module_present", 0)
        data["boards_by_source"] = snap.get("boards_by_source") or {}

    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0 if (facts.west_usable or facts.cmake_usable) else 1

    src = {"env": "ELAB_WORKSPACE", "detect": "从 app 向上找 .west",
           "host": "kharon.host.yaml", "none": "无"}.get(facts.source, facts.source)
    print(f"[kharon] 工作区事实 @ {cfg.root}")
    print(f"  工作区      {facts.topdir or '（无 west 工作区）':<52} 来源={src}")
    if facts.present:
        print(f"  拓扑        {facts.topology}"
              + ("（清单在内核仓）" if facts.topology == "t1" else "（清单仓独立）")
              + f"   清单仓={facts.manifest_repo}")
        print(f"  清单        {facts.manifest_path}")
    print(f"  内核        {facts.zephyr_base or '（未找到 ZEPHYR_BASE）':<52} "
          f"{facts.zephyr_version}")
    print(f"  工程        {facts.app_dir or '（无）'}")
    print(f"  应用形态    {facts.app_role} —— {_ROLE_LABEL.get(facts.app_role, '')}")
    print(f"  构建位置参  {facts.app_arg}")
    print(f"  构建 cwd    {facts.cwd}")
    print(f"  默认 build  {facts.build_dir}")
    if facts.west_usable:
        print("  可用链      west build（三形态任一）")
    elif facts.cmake_usable:
        print("  可用链      cmake 直编（无工作区但有 ZEPHYR_BASE → 降级）")
    else:
        print("  可用链      无 —— 先 kharon bootstrap，或声明 ZEPHYR_BASE")

    if getattr(args, "modules", False):
        print(f"  模块        {data['module_present']} / {data['module_total']} 已拉取")
        src_map = data.get("boards_by_source") or {}
        for key, label in (("pack", "芯片包"), ("west", "west boards"),
                           ("repo", "仓库 module")):
            items = src_map.get(key) or []
            print(f"  板子({label}) {len(items)} 条"
                  + (": " + ", ".join(items[:6]) + (" …" if len(items) > 6 else "")
                     if items else ""))
    return 0 if (facts.west_usable or facts.cmake_usable) else 1


# ── build ─────────────────────────────────────────────────────────
def _provider_build(cfg: Config, name: str, args) -> dict | None:
    """工程绑定了 provider 且它声明了 ``build`` 步骤 → 用 provider 链路构建。

    ★ 为什么必须在这里分叉：项目 yaml 的 ``build.kind`` 只是**描述**（f411_breath 写的是
      ``cmake``），真正跑什么由 **provider** 决定。旧版 cmd_build 一律走 ``plan.py``，
      于是同一个工程出现两条相反的构建口径 —— ``elab build`` 出 cmake 直编（还带着空的
      ``-DELAB_ARM_GCC_ROOT=`` / ``-DELAB_CPU=``），``elab run --steps build`` 出 ``west build``。
      agent 挑哪个都"看起来对"，这是本仓最容易误伤人的一处。

    返回 ``None`` = 没有 provider / 原生链（A-class、B-class 工程），调用方回落旧路径。
    """
    try:
        from elab.platform import provider as provider_mod
        tc = provider_mod.resolve(cfg, name)
    except ElabError:
        return None                      # provider 不可用 → 旧路径会把原因说清楚
    if tc.provider.source == "builtin":
        return None
    if "build" not in tc.steps:
        return None

    if args.dry_run:
        pv = run_mod.preview(cfg, name, steps=["build"],
                             clean=args.clean, jobs=args.jobs)
        if not args.json:
            print(run_mod.render_preview(pv))
        return {"project": name, "via": "provider",
                "build_tool": tc.provider.name, "status": "dry-run",
                "executable": pv.get("executable", True),
                "blockers": pv.get("blockers") or [],
                "plan": pv.get("plan") or []}

    res = run_mod.run(cfg, name, steps=["build"], clean=args.clean,
                      jobs=args.jobs, verbose=args.verbose,
                      echo=not args.json)
    return {"project": name, "via": "provider",
            "build_tool": tc.provider.name,
            "status": "ok" if res.get("ok") else "failed",
            "steps": res.get("steps")}


def cmd_build(cfg: Config, args) -> int:
    def _fixture(name: str) -> bool:
        root = str((cfg.projects.get(name) or {}).get("root") or "").replace("\\", "/")
        return "/fixtures/" in f"/{root.lstrip('/')}/" or root.startswith("fixtures/")

    if args.all:
        names = [n for n in cfg.projects if not _fixture(n)]
    elif args.project:
        names = [args.project]
    else:
        known = ", ".join(sorted(cfg.projects)) or "(无)"
        print(f"[kharon] 用法：elab build -p NAME 或 --all\n       可选项目：{known}", file=sys.stderr)
        return 2

    # --all 对多 target 产品自动展开；显式 --target 时只构建该 target。
    jobs: list[tuple[str, str]] = []
    explicit_tgt = getattr(args, "target", None) or ""
    for name in names:
        if explicit_tgt:
            jobs.append((name, explicit_tgt))
            continue
        try:
            raw = cfg.projects[name]
            tids = [str(t.get("id") or "") for t in cfg.targets_of(raw)
                    if str(t.get("id") or "").strip()]
        except ElabError:
            tids = []
        if args.all and len(tids) > 1:
            jobs.extend((name, tid) for tid in tids)
        else:
            jobs.append((name, ""))

    results = []
    silent = (lambda *a, **k: None) if args.json else print
    seen: set = set()          # ★ C1：同批去重（--all 时 boot 只构建一次）
    for name, tgt in jobs:
        # ★ 多 target 产品必须在**所有** plan/provider 解析之前选定 target：
        #   provider 的 `${chip.target}` 与 target 级 `build.work_dir` 都依赖它。
        #   之前 `build --target` 只进了 argparse、没进 Config，导致：
        #     - work_dir 字面量 `${target}` 落进磁盘路径
        #     - `${chip.target}` 解析为空，west 命令里连 `-b` 都没有
        #   这是 2026-11-20 跑 f411_dac_adc 实测踩到的。
        if tgt:
            cfg.select_target(name, tgt)
        try:
            # ★ 先问 provider：绑了 provider 的工程，build 的归属就是它，不再由 plan.py 猜
            prov = _provider_build(cfg, name, args)
            if prov is not None:
                if tgt:
                    prov.setdefault("target", tgt)
                results.append(prov)
                continue

            plan = plan_for(cfg, name)
            res, boot_res = builder.build_with_boot(
                plan,
                seen=seen,
                clean=args.clean,
                jobs=args.jobs,
                verbose=args.verbose,
                dry_run=args.dry_run,
                skip_guard=args.no_guard,
                log=silent,
            )
            results.append(res)
            if tgt:
                res.setdefault("target", tgt)
            if boot_res is not None:
                results.append(boot_res)     # boot 结果独立进报告（CI 收集产物）
            if not args.json:
                if args.dry_run:
                    print(f"[kharon] 计划 {name}:")
                    print("  " + plan.shell_preview())
                else:
                    print(builder.render_summary(res))
                    if boot_res is not None:
                        print("[kharon] ── C1 级联 boot ──")
                        print(builder.render_summary(boot_res))
        except ElabError as exc:
            # ★ --all 是“尽量构建全部真实工程”：单个测试夹具 / 未装芯片包
            #   不能把整批中止。显式 -p 仍然原样报错。
            if not args.all:
                print(f"[kharon] 错误：{exc}", file=sys.stderr)
                return 1
            results.append({"project": name, "status": "skipped", "error": str(exc)})
            if not args.json:
                print(f"[kharon] — 跳过 {name}：{exc}")

    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
    bad = [r for r in results if r.get("status") == "failed"]
    return 1 if bad else 0


# ── flash / debug ─────────────────────────────────────────────────
def cmd_flash(cfg: Config, args) -> int:
    plan = plan_for(cfg, args.project)
    silent = (lambda *a, **k: None) if args.json else print
    res = flash_mod.flash(plan, dry_run=args.dry_run, verbose=args.verbose,
                          log=silent,
                          reflash_boot=getattr(args, "reflash_boot", False))
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.dry_run:
        print("[kharon] openocd 命令：")
        print("  " + " ".join(f'"{a}"' if " " in a else a for a in res["argv"]))
    return 0 if res["status"] in ("ok", "dry-run") else 1


def cmd_debug(cfg: Config, args) -> int:
    plan = plan_for(cfg, args.project)
    mode = "verify" if args.verify else ("run" if args.run else "print")
    silent = (lambda *a, **k: None) if args.json else print
    res = flash_mod.debug(plan, mode=mode, log=silent)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif mode == "print":
        print("[kharon] ① 启动 openocd 服务：")
        print("  " + " ".join(f'"{a}"' if " " in a else a for a in res["openocd"]))
        print("[kharon] ② 连接 gdb：")
        print("  " + " ".join(f'"{a}"' if " " in a else a for a in res["gdb"]))
    return 0 if res["status"] in ("ok", "printed") else 1


# ── monitor：串口闭环判据 ─────────────────────────────────────────
def cmd_monitor(cfg: Config, args) -> int:
    """退出码：0=ok，1=failed，2=inconclusive（★ 三态各有码，才能区分"没证据"与"失败"）。"""
    if args.caps:
        caps = serialport_mod.capabilities()
        ports, backend = serialport_mod.list_ports()
        data = {"capabilities": caps, "backend": backend,
                "ports": [{"name": p.name, "kind": p.kind, "device": p.device,
                           "desc": p.desc} for p in ports]}
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
            return 0 if caps["available"] else 2
        print(f"[monitor] 串口后端 layer={caps['layer']}  "
              f"pyserial={caps['pyserial']}  win32={caps['win32_ctypes']}  "
              f"可用={caps['available']}")
        if caps.get("hint"):
            print(f"          {caps['hint']}")
        print(f"[monitor] 枚举（backend={backend}，已去重）：")
        for p in ports:
            print(f"          {p}")
        chosen, why, _ = serialport_mod.select_port("auto", ports)
        print(f"[monitor] auto → {chosen or '(无)'}：{why}")
        return 0 if caps["available"] else 2

    if not args.project:
        print("[kharon] 错误：monitor 需要 -p/--project（--caps 除外）", file=sys.stderr)
        return 2

    silent = (lambda *a, **k: None) if args.json else print
    v = monitor_mod.run(cfg, args.project, port=args.port or "",
                        seconds=args.seconds, echo=not args.quiet,
                        reset_port=args.reset_port, line=args.line, log=silent)
    if args.json:
        print(json.dumps(v.to_dict(), ensure_ascii=False, indent=2))
    else:
        print(monitor_mod.render(v))
    return monitor_mod.exit_code(v)


def cmd_serial(cfg: Config, args) -> int:
    """手写通道（M3-b）。退出码：0=写成功（**不代表**设备一定回应），1=写失败。

    ★ 与驾驶舱的 `POST /api/serial` 共用 `serialterm.roundtrip()` —— 只有一份实现，
      所以"CLI 能发、界面发不出"这类不一致在结构上就不可能出现。
    ★ 也共用同一份 console 日志：CLI 手敲的命令会出现在驾驶舱的串口历史里
      （反过来也成立）—— "这块板子上发生过什么"应当只有一处记录。
    """
    res = serialterm_mod.roundtrip(
        cfg, args.project, data=args.data, port=args.port or "",
        baud=args.baud or 0, read_ms=args.read_ms, line=args.line,
        newline=not args.no_newline, hex_=args.hex,
        journal=serialconsole_mod.journal_for(cfg, project=args.project),
        log=(lambda *a, **k: None) if args.json else print)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(serialterm_mod.render(res))
    return 0 if res["ok"] else 1


# ── runs：运行产物管理 ────────────────────────────────────────────
def cmd_runs(cfg: Config, args) -> int:
    """清理历史 run（盘点 #11）。

    ★ 默认带 ``--dry-run`` 语义吗？**不**：清理是显式指令，但为了防手滑，
      删除清单逐条打印；想先看不动手用 ``--dry-run``（产出与实删完全一致）。
    """
    from elab.core.kernel import events as ev_mod

    res = ev_mod.prune_runs(run_mod.runs_dir_for(cfg),
                            keep=args.keep, days=args.days,
                            dry_run=args.dry_run)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    tag = "（dry-run，未删除）" if res["dry_run"] else ""
    for r in res["removed"]:
        print(f"[kharon] - {r['run']}  {r['bytes']/1024:.1f} KB  {len(r['files'])} 个文件")
    print(f"[kharon] 清理 {len(res['removed'])} 条、保留 {res['kept']} 条、"
          f"释放 {res['freed_bytes']/1024/1024:.1f} MB{tag}")
    return 0


# ── loop：一键闭环 ────────────────────────────────────────────────
def cmd_loop(cfg: Config, args) -> int:
    """doctor → build → flash → debug → monitor，一条命令走完闭环。

    ★ 阶段顺序不是随意的：monitor 必须在 flash/debug **之后** ——
      DAP-Link 是复合 USB 设备，openocd 占着 SWD 时它的虚拟串口打不开（约束 N5）。
    """
    name = args.project

    # ★ `--dry-run` 在本仓库**只有一个意思**：只读预览，什么都不执行。
    #   历史包袱：本命令早先把它实现成"跑到 build 就停"（真编译、不烧录），
    #   而同族的 `elab build/flash --dry-run` 是"只打印命令"。同一个 flag
    #   在两条子命令上意思相反，是最容易误伤的那类陷阱 ——
    #   用户以为"预览一下"，结果真编译了（还有 `--clean` 时甚至会删掉工作目录）。
    #   故统一到"只读预览"；原来那个能力**并未丢失**，用现成的
    #   `--no-flash --no-debug --no-monitor` 即可（或直接 `elab build`）。
    if args.dry_run:
        # 预览的步骤序列必须**与下面真正要跑的一致**（含 --no-* 开关的影响），
        # 否则预览又变成"说的和做的不一样"。
        pv_steps = ["doctor", "build"]
        if not args.no_flash:
            pv_steps.append("flash")
        if not args.no_debug:
            pv_steps.append("debug_verify")
        if not args.no_monitor:
            pv_steps.append("monitor")
        return cmd_run(cfg, argparse.Namespace(
            project=name, steps=",".join(pv_steps), clean=args.clean, jobs=None,
            verbose=args.verbose, actor="agent", emit_events=False,
            run_id=None, quiet=False, events_dir=None, keep_going=False,
            json=getattr(args, "json", False), dry_run=True))

    # ★ Provider 工程：闭环走统一执行器（run.py），与 `--dry-run` 预览同源。
    #   否则会落到原生 ARM builder —— 预览说 IDF、实跑却拼 cmake（违反 R2）。
    try:
        _tc = provider_mod.resolve(cfg, name)
    except ElabError:
        _tc = None
    if _tc and any((_tc.steps.get(s) and _tc.steps[s].kind == "external")
                   for s in ("build", "flash", "debug_verify")):
        st = ["doctor", "build"]
        if not args.no_flash:
            st.append("flash")
        if not args.no_debug:
            st.append("debug_verify")
        if not args.no_monitor:
            st.append("monitor")
        return cmd_run(cfg, argparse.Namespace(
            project=name, steps=",".join(st), clean=args.clean, jobs=None,
            verbose=args.verbose, actor="agent", emit_events=False,
            run_id=None, quiet=False, events_dir=None, keep_going=False,
            json=getattr(args, "json", False), dry_run=False))

    steps = []
    # 步骤总数随 --no-* 开关变化；**别再手写编号**（旧版写死 [3/5]/[4/5]，
    # 加了 --no-flash 之后编号就会自相矛盾）。
    n_steps = 2 + (0 if args.no_flash else 1) + \
        (0 if args.no_debug else 1) + (0 if args.no_monitor else 1)
    _no = [0]

    def step(_unused, title):
        _no[0] += 1
        print(f"\n{'=' * 62}\n[{_no[0]}/{n_steps}] {title}\n{'=' * 62}")

    # ① doctor
    step(1, f"doctor —— 环境体检 + 漂移校验（{name}）")
    rep = doctor_mod.run(cfg, only=name, deep=False)
    print(rep.render())
    steps.append(("doctor", rep.passed))
    if not rep.passed:
        print("\n[kharon] ✗ 体检未通过，闭环中止")
        return 1

    # ② build
    step(2, "build —— YAML 驱动构建 + 统一产物")
    plan = plan_for(cfg, name)
    res, boot_res = builder.build_with_boot(plan, clean=args.clean,
                                            verbose=args.verbose)
    print(builder.render_summary(res))
    if boot_res is not None:
        print("[kharon] ── C1 级联 boot ──")
        print(builder.render_summary(boot_res))
    steps.append(("build", res["status"] == "ok"
                  and (boot_res is None or boot_res["status"] == "ok")))
    if res["status"] != "ok" or (boot_res is not None
                                 and boot_res["status"] != "ok"):
        print("\n[kharon] ✗ 构建失败，闭环中止")
        return 1

    # ③ flash
    if not args.no_flash:
        step(3, "flash —— openocd 烧录 + verify")
        f = flash_mod.flash(plan, verbose=args.verbose)
        steps.append(("flash", f["status"] == "ok"))
        if f["status"] != "ok":
            print("\n[kharon] ✗ 烧录失败，闭环中止")
            return 1
    else:
        # 无探针环境（CI/笔记本上没插板）：doctor+build 仍然可跑，这正是
        # `--no-flash --no-debug --no-monitor` 的用途 —— 它替换掉了旧版
        # `--dry-run` 那个"跑到 build 就停"的语义（见 cmd_loop 顶部注释）。
        steps.append(("flash", None))

    # ④ debug verify
    if not args.no_debug:
        step(4, "debug —— 断到 main 自检")
        d = flash_mod.debug(plan, mode="verify")
        steps.append(("debug", d["status"] == "ok"))
        if d["status"] != "ok":
            print("\n[kharon] ✗ 调试自检失败")
            return 1
    else:
        steps.append(("debug", None))

    # ⑤ monitor：串口闭环判据（必须排在 openocd 之后，见约束 N5）
    mon_status = None
    if not args.no_monitor:
        step(5, "monitor —— 串口闭环判据（close_on / fail_on）")
        v = monitor_mod.run(cfg, name, echo=not args.json)
        print(monitor_mod.render(v))
        if v.status == "failed":
            mon_status = False
        elif v.status == "ok":
            mon_status = True
        else:
            mon_status = "inconcl"      # ★ 无证据 ≠ 失败，不中断闭环
        steps.append(("monitor", mon_status))

    print(f"\n{'=' * 62}")
    failed = False
    inconcl = False
    for s, ok in steps:
        mark = {True: "✓", False: "✗", None: "—", "inconcl": "?"}.get(ok, "?")
        extra = "  (无结论：未见约定关键字)" if ok == "inconcl" else ""
        print(f"  [{mark}] {s}{extra}")
        if ok is False:
            failed = True
        if ok == "inconcl":
            inconcl = True
    print(f"{'=' * 62}")
    if failed:
        print(f"[kharon] ✗ 闭环未通过：{name}")
        return 1
    if inconcl:
        # ★ 不再打印 "✓✓ 闭环完成"（2026-11-03）：没接串口/没收到关键字时，
        #   闭环只是"跑完了"，不是"验证通过"。退出码 2 与 `elab monitor` 一致。
        print(f"[kharon] ? 闭环已执行，但串口未验证（inconclusive）：{name}")
        return 2
    print(f"[kharon] ✓✓ 闭环完成：{name}")
    return 0


# ── ci：CI 矩阵 ───────────────────────────────────────────────────
def cmd_ci(cfg: Config, args) -> int:
    silent = (lambda *a, **k: None) if args.json else print
    res = ci_mod.run(cfg, onhw=args.onhw, only_job=args.job,
                     only_project=args.project, clean=args.clean,
                     verbose=args.verbose, log=silent)
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print()
        for j in res["jobs"]:
            mark = {"ok": "✓", "failed": "✗", "skipped": "—"}.get(j["status"], "?")
            extra = f"  ({j.get('reason')})" if j.get("reason") else ""
            print(f"  [{mark}] {j['job']}{extra}")
        print()
        print("[kharon] ✓ CI 通过" if res["passed"] else "[kharon] ✗ CI 失败")
    return 0 if res["passed"] else 1


# ── run：事件驱动运行 ─────────────────────────────────────────────
def cmd_run(cfg: Config, args) -> int:
    """跑一串步骤，可选地把每一步写成事件。

    退出码：0 = 全部步骤通过；1 = 有步骤失败；2 = 无失败但有步骤未验证
    （inconclusive，例如串口没收到约定关键字）。三态各有码 —— 脚本不能把
    "没验证"当成"通过"。
    """
    # ★ `--all-targets`：同一产品按 target 顺序跑，失败即停。CI 用它，
    #   本地仍只跑单个 target（不全量编译）。
    if getattr(args, "all_targets", False):
        if getattr(args, "target", None):
            raise ElabError("--all-targets 与 --target 不能同时使用")
        targets = cfg.targets_of(cfg.projects[args.project])
        if not targets:
            raise ElabError(f"产品 {args.project} 没有 targets，不能用 --all-targets")
        out: list[dict] = []
        codes: list[int] = []
        for t in targets:
            tid = str(t["id"])
            cfg.select_target(args.project, tid)
            if getattr(args, "dry_run", False):
                pv = run_mod.preview(cfg, args.project, steps=args.steps,
                                     clean=args.clean, jobs=args.jobs)
                pv["target"] = tid
                out.append(pv)
                codes.append(2 if (args.strict and not pv.get("executable", True)) else 0)
                if not args.json:
                    print()
                    print(run_mod.render_preview(pv))
                continue
            res = run_mod.run(
                cfg, args.project,
                steps=args.steps, clean=args.clean, jobs=args.jobs,
                verbose=args.verbose, actor=args.actor,
                emit_events=args.emit_events, run_id=args.run_id,
                echo=not args.quiet, runs_dir=args.events_dir,
                keep_going=args.keep_going,
            )
            res["target"] = tid
            out.append(res)
            codes.append({"ok": 0, "failed": 1, "inconclusive": 2}.get(
                res.get("verdict") or ("ok" if res["ok"] else "failed"), 1))
        if args.json:
            print(json.dumps(out, ensure_ascii=False, indent=2))
        elif not getattr(args, "dry_run", False):
            for res in out:
                print()
                print(run_mod.render(res))
        return max(codes) if codes else 0

    # ★ `--dry-run` 走**另一条路**：预览是只读的，绝不发射事件、绝不写工作目录。
    #   退出码恒为 0（"能不能预览出来"不是"预览出来的东西能不能跑通"）。
    if getattr(args, "dry_run", False):
        pv = run_mod.preview(cfg, args.project, steps=args.steps,
                             clean=args.clean, jobs=args.jobs)
        if args.json:
            print(json.dumps(pv, ensure_ascii=False, indent=2))
        else:
            print()
            print(run_mod.render_preview(pv))
        return 2 if (args.strict and not pv.get("executable", True)) else 0

    res = run_mod.run(
        cfg, args.project,
        steps=args.steps, clean=args.clean, jobs=args.jobs,
        verbose=args.verbose, actor=args.actor,
        emit_events=args.emit_events, run_id=args.run_id,
        echo=not args.quiet, runs_dir=args.events_dir,
        keep_going=args.keep_going,
    )
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print()
        print(run_mod.render(res))
        if args.emit_events:
            print(f"[kharon] 事件 → {res['events']['state']}")
            print(f"       跟读 → {res['events']['proc']}")
    return {"ok": 0, "failed": 1, "inconclusive": 2}.get(
        res.get("verdict") or ("ok" if res["ok"] else "failed"), 1)


# ── pkg：适配包 / 社区市场 ─────────────────────────────────────────
def _regen_skills(cfg: Config, chip_refs, log) -> list[dict]:
    """安装/更新后重生成平台 skill（失败只提示，不回滚安装）。"""
    return pkg_mod.regenerate_skills(cfg, chip_refs, log)


def _install_kwargs(cfg: Config, args) -> tuple[dict, dict | None]:
    """把 CLI 参数解析成 ``pkg.install`` 的关键字参数。"""
    if args.from_path:
        return {"local": args.from_path}, None
    if args.git:
        return {"git": args.git, "ref": args.ref, "subdir": args.subdir or ""}, None
    if args.archive:
        return {"archive": args.archive}, None
    if not args.source:
        raise ElabError("请给出来源：市场名，或 --from / --git / --archive")
    entry = pkg_mod.market_entry(cfg, args.source)
    if entry:
        info = pkg_mod.entry_source(entry, entry.get("_base", ""))
        return info, entry
    return {"source": args.source}, None


def _prune_skills(cfg: Config, platforms, log) -> list[dict]:
    """卸载包后清理不再被任何已装芯片使用的平台 skill（含 DSH 镜像）。"""
    return pkg_mod.prune_skills(cfg, platforms, log)


def cmd_pkg(cfg: Config, args) -> int:
    cmd = args.pkg_cmd
    log = (lambda *a, **k: None) if args.json else print

    if cmd == "search":
        hits = pkg_mod.search(cfg, args.query)
        market = pkg_mod.load_market(cfg)
        if args.json:
            print(json.dumps({"path": market.get("path"),
                              "error": market.get("error"),
                              "packs": [{k: v for k, v in e.items() if k != "_base"}
                                        for e in hits]},
                             ensure_ascii=False, indent=2))
        else:
            print(f"[kharon] 市场索引：{market.get('path') or '(未配置)'}")
            if market.get("error"):
                print(f"[kharon] ! {market['error']}")
            if not hits:
                print("  （没有匹配的适配包）")
            for e in hits:
                mark = "已装" if e.get("installed") else "　　"
                chips = "、".join(e.get("chips") or []) or "-"
                print(f"  {mark} {e.get('name'):<18} v{e.get('version'):<7} "
                      f"[{e.get('status')}] {chips}")
                if e.get("description"):
                    print(f"       {e['description']}")
        return 0 if hits or not market.get("error") else 1

    if cmd == "install":
        kwargs, entry = _install_kwargs(cfg, args)
        sha = args.sha256 or (entry or {}).get("sha256")
        status = args.status or (entry or {}).get("status")
        rec = pkg_mod.install(cfg, sha256=sha, force=args.force, status=status,
                              log=log, **kwargs)
        written = [] if args.no_skill else _regen_skills(cfg, rec.get("chips"), log)
        # 装完立刻做一遍环境自检：包是数据，工具链缺了要当场告诉用户
        report = setup_mod.pack_report(cfg, pack=rec.get("name") or "")
        if args.json:
            print(json.dumps({**rec, "skills": written, "setup": report},
                             ensure_ascii=False, indent=2))
        else:
            print(f"[kharon] 芯片：{', '.join(rec.get('chips') or []) or '(无)'}")
            print()
            print(setup_mod.render(report))
        return 0

    if cmd == "bootstrap":
        recs = pkg_mod.bootstrap(cfg, root=args.from_path or None,
                                 force=args.force, log=log)
        refs = [c for r in recs for c in r.get("chips") or []]
        written = [] if args.no_skill else _regen_skills(cfg, refs, log)
        reports = [setup_mod.pack_report(cfg, pack=r.get("name") or "")
                   for r in recs]
        if args.json:
            print(json.dumps({"installed": recs, "skills": written,
                              "setup": reports},
                             ensure_ascii=False, indent=2))
        else:
            print(f"[kharon] 官方包安装完成：{len(recs)} 个")
            for report in reports:
                print()
                print(setup_mod.render(report))
        return 0

    if cmd == "list":
        st = pkg_mod.status(cfg, include_market=False)
        if args.json:
            print(json.dumps(st, ensure_ascii=False, indent=2))
            return 0
        print(f"[kharon] 安装目录：{st['install_root']}")
        print(f"[kharon] 搜索根：{', '.join(st['roots'])}")
        if not st["installed"]:
            print("  （无已装适配包 —— 通用骨架不内置芯片。"
                  "`elab pkg bootstrap` 装官方包，`elab pkg search` 浏览社区市场）")
        for r in st["installed"]:
            mark = "已装" if r.get("installed") else "源"
            on = "启用" if r.get("active") else "　　"
            print(f"  {mark} {on} {r['name']:<18} v{r.get('version'):<7} "
                  f"[{r.get('status')}] {r.get('dir')}")
            print(f"       chips：{', '.join(r.get('chips') or []) or '(无)'}")
        return 0

    if cmd == "activate":
        rec = pkg_mod.set_active(cfg, args.name, log=log)
        written = [] if args.no_skill else _regen_skills(
            cfg, (pkg_mod.discover(cfg).get(args.name) or {}).get("chips") or [], log)
        report = setup_mod.pack_report(cfg, pack=args.name)
        if args.json:
            print(json.dumps({**rec, "skills": written, "setup": report},
                             ensure_ascii=False, indent=2))
        else:
            print(f"[kharon] 已启用：{args.name}（其余已装包保留在本地，随时切回）")
            print()
            print(setup_mod.render(report))
        return 0

    if cmd == "remove":
        rec_pack = pkg_mod.discover(cfg).get(args.name) or {}
        man = rec_pack.get("manifest") or {}
        # 平台 skill 的归属直接看清单（不能经 cfg.chips —— 它只含当前启用包）
        platforms = {(man.get("vendor"), man.get("platform"))} if man else set()
        rec = pkg_mod.remove(cfg, args.name, force=args.force, log=log)
        pruned = _prune_skills(cfg, platforms, log)
        if args.json:
            print(json.dumps({**rec, "skills_removed": pruned},
                             ensure_ascii=False, indent=2))
        return 0

    if cmd == "update":
        results = pkg_mod.update(cfg, args.name, force=args.force, log=log)
        refs = [c for r in results for c in r.get("chips") or []]
        written = [] if args.no_skill else _regen_skills(cfg, refs, log)
        reports = [setup_mod.pack_report(cfg, pack=r.get("name") or "")
                   for r in results]
        if args.json:
            print(json.dumps({"updated": results, "skills": written,
                              "setup": reports},
                             ensure_ascii=False, indent=2))
        else:
            for report in reports:
                print()
                print(setup_mod.render(report))
        return 0

    if cmd == "verify":
        results = pkg_mod.verify(cfg, args.name)
        if args.json:
            print(json.dumps(results, ensure_ascii=False, indent=2))
        else:
            for r in results:
                mark = "✓" if r["ok"] else "✗"
                print(f"  [{mark}] {r['name']}  {r.get('dir', '')}")
                for p in r.get("problems") or []:
                    print(f"       ! {p}")
        return 0 if all(r["ok"] for r in results) else 1

    if cmd == "index":
        root = Path(args.from_path) if args.from_path else pkg_mod.official_root(cfg)
        out = Path(args.out) if args.out else Path(cfg.root) / "market" / "index.json"
        # 仓库内索引的 source.path 相对仓库根（与 load_market 的 _base 约定一致）
        base = Path(args.base) if args.base else Path(cfg.root)
        if args.remote:
            if args.check:
                print("[kharon] ✗ --remote 与 --check 不能同时使用", file=sys.stderr)
                return 2
            token = (args.token or os.environ.get("GITHUB_TOKEN")
                     or os.environ.get("GH_TOKEN"))
            result = market_mod.build_remote_index(
                token=token, topic=args.topic, limit=args.limit, block=args.block)
            data, report = result["index"], result["report"]
            if args.report:
                market_mod.write_report(report, args.report)
            if args.json:
                print(json.dumps({"index": data, "report": report},
                                 ensure_ascii=False, indent=2))
            else:
                market_mod.write_index(data, out)
                print(market_mod.report_text(report))
                print(f"[kharon] ✓ 已生成市场索引：{out}（{len(data['packs'])} 个包）")
            return 0
        if args.check:
            probs = pkg_mod.index_problems(root, base, out)
            probs += provider_mod.index_problems(cfg, out)
            if args.json:
                print(json.dumps({"ok": not probs, "problems": probs},
                                 ensure_ascii=False, indent=2))
            else:
                for p in probs:
                    print(f"  ✗ {p}")
                print("[kharon] ✓ 市场索引与包内容一致" if not probs
                      else f"[kharon] ✗ 索引漂移 {len(probs)} 项")
            return 0 if not probs else 1
        keep = []
        keep_prov: list[dict] = []
        if out.exists():
            try:
                old = json.loads(out.read_text(encoding="utf-8"))
                keep = old.get("packs") or []
                # 外置（git）provider 条目不由本仓源码生成，索引里保留
                keep_prov = [e for e in (old.get("providers") or [])
                             if str((e.get("source") or {}).get("type") or "local") != "local"]
            except ValueError:
                keep = []
        data = pkg_mod.build_index(root, base, keep=keep)
        data["providers"] = provider_mod.index_entries(cfg) + keep_prov
        data["providers"].sort(key=lambda e: str(e.get("name")))
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                           encoding="utf-8")
            print(f"[kharon] ✓ 已生成市场索引：{out}"
                  f"（{len(data['packs'])} 个包 / {len(data['providers'])} 个 provider）")
        return 0

    return 2


# ── provider：列表 / 搜索 / 安装 / 卸载 ───────────────────────────
def cmd_chip(cfg: Config, args) -> int:
    log = silent(args)
    if args.chip_cmd == "resolve":
        data = resolve_mod.resolve(cfg, args.model, limit=max(1, int(args.limit)))
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            print(f"[chip] {data['model']} → {data['normalized']}"
                  f"  vendor={data['vendor'] or '-'}  soc={data['soc'] or '-'}"
                  f"  候选 {data['board_count']} 个")
            for n in data.get("notes") or []:
                print(f"  · {n}")
            for i, c in enumerate(data["boards"]):
                mark = "★" if i == 0 else " "
                print(f" {mark} {c['board']:<28} target={c['target']:<38} "
                      f"score={c['score']:<5} runner={c['runner'] or '-':<10} "
                      f"flash={c['flash_kb']}KB ram={c['ram_kb']}KB")
                for why in c["reasons"][:3]:
                    print(f"      └ {why}")
            if not data["known"]:
                print(f"[chip] ✗ 无法识别：{data.get('suggestion') or ''}")
        return 0 if data["known"] else 3

    if args.chip_cmd == "onboard":
        data = onboard_mod.onboard(
            cfg, args.model, name=args.name or "", board=args.board or "",
            install_tools=bool(args.install_tools), build=bool(args.build),
            force=bool(args.force), log=log)
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            b = data["resolve"].get("candidate") or {}
            print(f"\n[chip] 工程 {data['project']}  "
                  f"board={data['board']}  soc={data['resolve']['soc']}")
            print(f"[chip] 应用目录：{data['scaffold']['dir']}")
            print(f"[chip] 产品登记：{data['product']}")
            ver = data.get("verify")
            if ver:
                print(f"[chip] 体检：{'ok' if ver['doctor']['ok'] else '有告警/错误'}")
                print(f"[chip] 构建：{ver['build'].get('status')}")
                for c in ver["checks"]:
                    print(f"  [{'✓' if c['ok'] else '✗'}] {c['name']:<20} {c['detail']}")
                print(f"[chip] 交付：{ver['elf'] or '(无 ELF)'}")
            print(f"[chip] 下一步：{data['next']['run_command']}")
        return 0 if data.get("ok") else (2 if args.strict else 1)

    if args.chip_cmd == "scan":
        data = ensure_mod.scan(cfg)
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            c = data["counts"]
            print(f"[chip] 共 {c['total']} 个 board：已有描述 {c['existing']}，"
                  f"可自动生成 {c['generatable']}，需人工 {c['manual']}")
            print("\n可自动生成：")
            for it in data["generatable"][:40]:
                print(f"  {it['board']:<28} target={it['target']:<38} runner={it['runner']}")
            if len(data["generatable"]) > 40:
                print(f"  ... 还有 {len(data['generatable']) - 40} 个")
            print("\n需人工：")
            for it in data["manual"][:20]:
                print(f"  {it['board']:<28} {it['reason']}")
            if len(data["manual"]) > 20:
                print(f"  ... 还有 {len(data['manual']) - 20} 个")
        return 0

    if args.plan and args.apply:
        raise ElabError("--plan 与 --apply 只能选一个")
    do_apply = bool(args.apply)

    if args.all_boards:
        if do_apply and not args.force:
            raise ElabError(
                "批量写数百个 board 描述属于大范围变更：--all-boards --apply 需再加 --force")
        data = ensure_mod.scan(cfg)
        if not do_apply:
            if args.json:
                print(json.dumps(data, ensure_ascii=False, indent=2))
            else:
                c = data["counts"]
                print(f"[chip] 共 {c['total']} 个 board：已有描述 {c['existing']}，"
                      f"可自动生成 {c['generatable']}，需人工 {c['manual']}")
                print("  --apply 会为「可自动生成」的 board 逐个写 overlay 芯片描述"
                      "（未给 --app，不登记产品）")
            return 0
        done, failed = [], []
        for it in data["generatable"]:
            try:
                r = ensure_mod.apply(cfg, board=it["board"], force=args.force,
                                     install_tools=args.install_tools, log=log)
                (done if not r["blockers"] else failed).append(
                    {"board": it["board"], "blockers": r["blockers"],
                     "actions": r["actions"]})
            except Exception as exc:                   # noqa: BLE001
                failed.append({"board": it["board"], "error": str(exc)})
        out = {"applied": len(done), "failed": failed, "written": done}
        if args.json:
            print(json.dumps(out, ensure_ascii=False, indent=2))
        else:
            print(f"[chip] 批量生成完成：{len(done)} 个成功，{len(failed)} 个失败")
            for item in failed:
                print(f"  ✗ {item['board']}: {item.get('error') or '; '.join(item['blockers'])}")
        return 2 if (args.strict and failed) else 0

    if not args.board:
        raise ElabError("缺少 board；或用 --all-boards 扫描全部 board")
    fn = ensure_mod.apply if do_apply else ensure_mod.plan
    kwargs = dict(board=args.board, app=args.app or "", product=args.product or "",
                  probe=args.probe or "", force=bool(args.force))
    if do_apply:
        kwargs["install_tools"] = bool(args.install_tools)
    data = fn(cfg, log=log, **kwargs) if do_apply else fn(cfg, **kwargs)

    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        b = data["board"]
        print(f"[chip] board={b['name']}  target={b['target']}  arch={b['arch']}  "
              f"runner={b['runners']}")
        c = data["chip"]
        print(f"[chip] 芯片描述：{c['status']}  pack={c['pack']}  -> {c['path']}")
        p = data["product"]
        print(f"[chip] 产品：{p['status']}  {p['name']}  -> {p['path']}")
        e = data["environment"]
        print(f"[env] west={e['west_python'] or '(无)'}  "
              f"sdk={'ok' if e['sdk']['ok'] else 'missing'}  "
              f"openocd={'ok' if e['openocd']['ok'] else 'missing'}  "
              f"modules={e['modules']['total']}（缺 {len(e['modules']['missing'])}）")
        for a in data.get("actions") or []:
            print(f"  [{a.get('status')}] {a.get('kind')}  "
                  f"{a.get('path') or a.get('command') or ''} {a.get('reason') or ''}".rstrip())
        for p_ in data.get("pending") or []:
            print(f"  [pending] {p_['kind']}  {p_.get('command') or ''}")
        for bl in data.get("blockers") or []:
            print(f"  [blocker] {bl}")
        print(f"[chip] can_write={data['can_write']}  env_ready={data['env_ready']}  "
              f"executable={data['executable']}")
    if args.strict and not data["executable"]:
        return 2
    return 0


def cmd_provider(cfg: Config, args) -> int:
    cmd = args.provider_cmd
    if cmd == "list":
        st = provider_mod.status(cfg, include_market=False)
        if args.json:
            print(json.dumps(st, ensure_ascii=False, indent=2))
            return 0
        print(f"[kharon] provider 发现根：{', '.join(st['roots'])}")
        print("  [installed] = 已复制到 providers/installed；"
              " [source] = 仅存在于官方/源目录，仍可直接使用")
        if not st["installed"]:
            print("  (未安装任何 provider；用 elab provider search / install)")
        for p in st["installed"]:
            flag = "installed" if p["installed"] else "source"
            print(f"  {p['name']}@{p['version']}  [{flag}]  "
                  f"steps={','.join(p['steps'])}  {p['dir']}")
        return 0
    if cmd == "search":
        entries = provider_mod.status(cfg)["market"]
        if args.json:
            print(json.dumps(entries, ensure_ascii=False, indent=2))
            return 0
        if not entries:
            print("[kharon] 市场索引中没有 provider 条目")
            return 0
        for e in entries:
            mark = "✓" if e.get("installed") else " "
            print(f"  {mark} {e.get('name')}@{e.get('version')}  "
                  f"[{e.get('kind')}]  {e.get('description', '')}")
        return 0
    if cmd == "install":
        entry = provider_mod.market_entry(cfg, args.name) if args.name else None
        source = {}
        if args.from_path:
            source = {"local": args.from_path}
        elif args.git:
            source = {"git": args.git, "ref": args.ref}
        elif entry:
            source = provider_mod.entry_source(entry, entry.get("_base") or str(cfg.root))
        elif args.name and (provider_mod.official_root(cfg)
                            / provider_mod.split_ref(args.name)[0]
                            / provider_mod.PROVIDER_FILE).exists():
            # 官方源兜底：市场索引未发布/不可达时，从 providers/official 安装
            source = {"local": str(provider_mod.official_root(cfg)
                                   / provider_mod.split_ref(args.name)[0])}
        else:
            print(f"[kharon] ✗ 未知 provider：{args.name or '(空)'}；"
                  f"用 --from/--git 指定来源，或先 elab pkg index", file=sys.stderr)
            return 2
        want = args.sha256 or (entry or {}).get("sha256")
        res = provider_mod.install(cfg, args.name, sha256=want,
                                   force=args.force, log=silent(args),
                                   **source)
        if args.json:
            print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if cmd == "remove":
        try:
            res = provider_mod.remove(cfg, args.name, force=args.force,
                                      log=silent(args))
        except ElabError as exc:
            print(f"[kharon] ✗ {exc}", file=sys.stderr)
            return 1
        if args.json:
            print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    return 2


# ── lock：回填 / 漂移校验 ─────────────────────────────────────────
def cmd_lock(cfg: Config, args) -> int:
    items = lock_mod.drift(cfg)
    if args.check:
        bad = [i for i in items if not i.get("ok")]
        if args.json:
            print(json.dumps({"ok": not bad, "items": items},
                             ensure_ascii=False, indent=2))
        else:
            for it in bad:
                print(f"  ✗ {it.get('section', '')}.{it['key']}: "
                      f"lock={it['expected']} 实际={it['actual'] or '(未安装)'}")
            print("[kharon] ✓ elab.lock.yaml 与已安装版本一致" if not bad
                  else f"[kharon] ✗ lock 漂移 {len(bad)} 项")
        return 1 if (bad and args.strict) else 0
    res = lock_mod.write(cfg, log=silent(args))
    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


# ── skill：生成 per-chip AI skill ─────────────────────────────────
def cmd_skill(cfg: Config, args) -> int:
    silent = (lambda *a, **k: None) if args.json else print
    if getattr(args, "adapt", False):
        written = skillgen.generate_adapt(cfg, log=silent)
        if args.json:
            print(json.dumps(written, ensure_ascii=False, indent=2))
        else:
            print(f"[kharon] 已生成 {len(written)} 份工程适配 skill（内容源自 adapt 探测契约）")
        return 0
    written = skillgen.generate(cfg, project=args.project, chip_ref=args.chip,
                                all_chips=args.all, log=silent)
    if args.json:
        print(json.dumps(written, ensure_ascii=False, indent=2))
    else:
        print(f"[kharon] 已生成 {len(written)} 份 per-chip skill（内容源自 chips/*.yaml）")
    return 0


# ── adapt：一键适配 ───────────────────────────────────────────────
def cmd_adapt(cfg: Config, args) -> int:
    """探测 →（可选）写接入文件 →（可选）三绿灯自证。

    退出码约定（供 CI / agent 消费）：
      probe  : 0 = 可适配；1 = T3（无 CMakeLists.txt，需真改造）
      write  : 0 = written/identical；1 = 被拒（未决项）/ differs / hand-edited
      check  : 0 = identical；1 = drift/missing
      verify : 0 = 三绿灯全过
    """
    silent = (lambda *a, **k: None) if args.json else print

    if args.verify:
        rc = _adapt_verify(cfg, args, silent)
        return rc

    res = adapt_mod.run(cfg, path=args.path, name=args.name or "",
                        write_it=args.write, check=args.check,
                        force=args.force, use_provider=not args.no_provider,
                        chip=args.chip or "", board=args.board or "",
                        log=silent)

    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("tier") != "T3" else 1

    if res["tier"] == "T3":
        return 1
    if args.check:
        return 0 if (res.get("result") or {}).get("status") == "identical" else 1
    if args.write:
        st = (res.get("result") or {}).get("status")
        return 0 if st in ("written", "identical") else 1
    return 0


def _adapt_verify(cfg: Config, args, log) -> int:
    """适配 → 重载配置 → 三绿灯：doctor --deep + build + guard.untouched。

    这是「适配成功」的可证伪判据：不只看文件写没写出来，
    还要证明①接入声明与环境自洽、②真能编译出 elf、③业务工程一个字节没动。
    """
    probe = adapt_mod.probe_project(cfg, args.path,
                                    use_provider=not getattr(args, "no_provider", False))
    name = args.name or adapt_mod.default_name(probe)

    log(f"{'=' * 62}\n[adapt 1/5] 确定性探测\n{'=' * 62}")
    log(adapt_mod.render_probe(probe))
    if probe.tier == "T3":
        log("\n[adapt] ✗ T3：工程根目录没有 CMakeLists.txt，无法适配")
        return 1

    log(f"\n{'=' * 62}\n[adapt 2/5] 生成接入文件 projects/{name}.yaml\n{'=' * 62}")
    wr = adapt_mod.write(cfg, probe, name=name, force=args.force, log=log)
    if wr["status"] not in ("written", "identical"):
        log(f"[adapt] ✗ 接入文件未就绪（status={wr['status']}）")
        return 1

    # 新增了 projects/*.yaml → 必须重载 Config 才能让 doctor/plan 看到它
    cfg2 = Config(getattr(args, "root", None))
    if name not in cfg2.projects:
        log(f"[adapt] ✗ 重载后仍未发现项目 {name}（检查 {wr['path']} 的 name/root 字段）")
        return 1

    log(f"\n{'=' * 62}\n[adapt 3/5] doctor --deep —— 接入声明 vs 实际编译命令\n{'=' * 62}")
    rep = doctor_mod.run(cfg2, only=name, deep=True)
    log(rep.render())
    if not rep.passed:
        log(f"\n[adapt] ✗ 体检未通过（{len(rep.errors)} 项失败）")
        return 1
    log("[adapt] ✓ 体检通过")

    log(f"\n{'=' * 62}\n[adapt 4/5] build —— 真编译 + 统一产物\n{'=' * 62}")
    plan = plan_for(cfg2, name)
    res = builder.build_project(plan, clean=args.clean, verbose=args.verbose, log=log)
    log(builder.render_summary(res))
    if res["status"] != "ok":
        log(f"\n[adapt] ✗ 构建失败（{res['status']}）")
        return 1

    guard = res.get("guard") or {}
    untouched = guard.get("untouched")

    log(f"\n{'=' * 62}\n[adapt 5/5] 三绿灯判据\n{'=' * 62}")
    def g(ok):
        return "✓" if ok else "✗"
    log(f"  [{g(rep.passed)}] doctor --deep        接入声明与环境自洽")
    log(f"  [{g(res['status'] == 'ok')}] build               产出 {len(res.get('artifacts') or {})} 个产物")
    log(f"  [{g(untouched)}] guard.untouched     业务工程零改动"
        + ("" if untouched is None else
           f"  (+{len(guard.get('added') or [])} -{len(guard.get('removed') or [])}"
           f" ~{len(guard.get('changed') or [])})"))
    if untouched is False:
        log("\n[adapt] ✗ 业务工程被改动了 —— 违背「适配≠改造」，请检查构建是否写了源目录")
        return 1
    log(f"\n[adapt] ✓✓✓ 三绿灯达成：{name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
