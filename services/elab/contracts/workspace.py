"""核心 ↔ workspace provider 的统一模型（唯一事实源）。

三层职责
--------
1. **本模块只描述形状**：frozen dataclass + 基本类型，不含任何生态词汇；
2. **provider 负责翻译**：把"当期格式"（某套清单、某套工程描述）翻成本模型；
3. **消费方只读值**：执行器 / HTTP / UI 拿到值之后，不回头读磁盘、不猜目录名。

三条纪律（破一条分层就失效）
----------------------------
* **禁止万能 attrs 胶囊**：新增字段必须先在两个以上 provider 上被证明需要，
  否则就是"核心理解不了、UI 也理解不了"的空键。
* **路径围栏**：provider 返回的每个路径都必须是绝对正斜杠，且落在
  ``workspace.root`` 之内；越界由核心用 :func:`contained` 判死，不信任 provider。
* **值必须可序列化**：每个模型都有 ``to_dict()``，只含 JSON 原生类型 ——
  这既是 HTTP 返回体，也是将来进程外 provider 的线格式。

"四类问题"与模型的对应
----------------------
===========  ==========================================  ==================
问题         入口                                       返回
===========  ==========================================  ==================
Q1 这是哪个   ``WorkspaceProvider.discover``              :class:`Workspace`
   工作区
Q2 有哪些    ``WorkspaceProvider.targets``               :class:`Target`
   目标
Q3 怎么编    ``elab.platform.provider.resolve`` →         ``ResolvedToolchain``
   /烧/校验   （既有契约，本包不重复定义）
Q4 有什么    ``WorkspaceProvider.views`` / ``view``      :class:`ViewDecl` / dict
   可展示
===========  ==========================================  ==================
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping, Protocol

from elab.core.config import ElabError, to_fwd

#: Q1 的健康度取值（只有三档，别再加"部分可用"这类模糊态）。
HEALTH_OK = "ok"                 # 目标格式与依赖都在
HEALTH_DEGRADED = "degraded"     # 能干活，但走了降级链（如直编）
HEALTH_UNAVAILABLE = "unavailable"   # provider 挂了或缺依赖；核心只渲染提示

#: 能力名（provider 声明 + :meth:`Workspace.supports` 判据）。
CAP_TARGETS = "targets"
CAP_BUILD = "build"
CAP_FLASH = "flash"
CAP_DEBUG = "debug"
CAP_VIEWS = "views"


class WorkspaceError(ElabError):
    """契约层的可预期错误（provider 拒绝 / 越界路径 / 未知视图）。

    继承 ``ElabError`` 的原因：驾驶舱与 CLI 已经按它统一回 400 / 一条提示，
    不值得为契约层再开一套异常通道。
    """


# ── 路径围栏 ────────────────────────────────────────────────────
def contained(root: str, path: str) -> bool:
    """``path`` 是否落在 ``root`` 之内（**resolve 后**比较，防 junction/symlink）。

    provider 是外部输入，它给的路径一律不可信 —— 这是核心必须替 provider 做的
    唯一安全检查（进程外化之后更是如此）。
    """
    if not str(root or "").strip() or not str(path or "").strip():
        return False
    try:
        r = Path(to_fwd(root)).resolve()
        p = Path(to_fwd(path)).resolve()
    except OSError:
        return False
    return p == r or r in p.parents


# ── Q1：工作区 ──────────────────────────────────────────────────
@dataclass(frozen=True)
class Workspace:
    """一个被 provider 认领的工作区（一个根 + 一组目标 + 一组视图）。"""

    id: str                       # provider 生成，稳定且唯一；核心不解释其结构
    root: str                     # 绝对正斜杠；所有其他路径必须落在它之内
    provider: str                 # provider id（核心只用它做路由与展示）
    label: str = ""               # 给人看的名字（缺省用 root 的末段目录名）
    capabilities: frozenset[str] = frozenset()
    health: str = HEALTH_OK
    hint: str = ""                # health != ok 时的一句话修复建议

    def supports(self, capability: str) -> bool:
        """该工作区是否提供某项能力（未知能力名返回 False，不抛）。"""
        return capability in self.capabilities

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "root": self.root,
            "provider": self.provider,
            "label": self.label,
            "capabilities": sorted(self.capabilities),
            "health": self.health,
            "hint": self.hint,
        }


# ── Q2：目标 ────────────────────────────────────────────────────
@dataclass(frozen=True)
class Target:
    """工作区里一个可编译/可烧录的单元（一个工程卡片背后的那一份事实）。

    ``artifacts`` 的键是**消费者约定的角色名**（``firmware`` / ``elf`` / ``hex``…），
    与 ``StepDecl`` 的产物口径同源，不再另造一套。
    """

    id: str                       # 在所属 workspace 内唯一
    label: str = ""
    board: str = ""               # 板级标识（``<vendor>/<board>`` 或等价写法）
    root: str = ""                # 工程根（构建入口所在目录）
    build_dir: str = ""           # 构建产物目录
    artifacts: Mapping[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "label": self.label,
            "board": self.board,
            "root": self.root,
            "build_dir": self.build_dir,
            "artifacts": {str(k): str(v) for k, v in self.artifacts.items()},
        }


# ── Q4：视图 ────────────────────────────────────────────────────
@dataclass(frozen=True)
class ViewDecl:
    """一条**声明式**视图：核心只负责转发与缓存，不认识视图内容是什么。

    这是"IDE 不认识具体生态"的关键：Kconfig、设备树、用量报告这类面板
    由 provider 声明 id + 标签，核心按 ``/views/{id}`` 透传，UI 按 id 选渲染器。
    """

    id: str
    label: str = ""
    scope: str = "target"         # "target" | "workspace"
    kind: str = "json"            # 线格式；目前只有 json

    def to_dict(self) -> dict:
        return {"id": self.id, "label": self.label,
                "scope": self.scope, "kind": self.kind}


# ── provider 自描述 ─────────────────────────────────────────────
@dataclass(frozen=True)
class ProviderInfo:
    """provider 的自描述（发现阶段就能拿到，不需要调用它的任何业务方法）。"""

    id: str
    version: str = ""
    api: int = 1                  # 与 ``provider_api`` 同一套版本纪律
    capabilities: frozenset[str] = frozenset()
    transport: str = "builtin"     # builtin | rpc
    manifest: str = ""            # manifest 绝对路径（可审计；builtin 为空）

    def to_dict(self) -> dict:
        return {
            "id": self.id, "version": self.version, "api": self.api,
            "capabilities": sorted(self.capabilities),
            "transport": self.transport, "manifest": self.manifest,
        }


# ── provider 必需实现的 Protocol ────────────────────────────────
class WorkspaceProvider(Protocol):
    """工作区 provider 的最小接口。

    实现方可以是内置适配器（``transport="builtin"``），也可以是进程外服务
    （``transport="rpc"``）—— 核心只按本 Protocol 调用，不关心它在哪个进程。
    """

    info: ProviderInfo

    def discover(self, start: str) -> "Workspace | None":
        """``start`` 所在的工作区；认领不了返回 None（**不抛**）。"""
        ...

    def list_workspaces(self) -> list["Workspace"]:
        """该 provider 已知的全部工作区（无则空列表）。"""
        ...

    def targets(self, workspace: "Workspace", *, refresh: bool = False) -> list["Target"]:
        """工作区里的目标；``refresh`` 表示绕过缓存重新扫描。"""
        ...

    def views(self, workspace: "Workspace") -> list["ViewDecl"]:
        """声明的视图（不需要视图的 provider 返回空列表）。"""
        ...

    def view(self, workspace: "Workspace", view_id: str,
             target: str = "", **options) -> dict:
        """读一条视图的值；未知视图抛 :class:`WorkspaceError`。

        ``options`` 是**视图自己的参数**（例如渲染深度）。核心只负责把 HTTP
        查询串里出现的键原样搬过来，不认识它们的含义 —— 视图内容归 provider，
        参数自然也归 provider；核心一旦开始解释，新增一个参数就要改三处。
        """
        ...

    def action(self, workspace: "Workspace", action: str, **options) -> dict:
        """执行一条**动作**（写动作的门控由 provider 自己守，见实现方）。

        与视图的分工：视图是"读一份可展示的值"，动作是"让工作区做一件事"
        （含会改工作区文件的写动作）。动作名与选项都是 provider 的词汇，
        核心只认"哪个工作区 + 哪个动作 + 一袋选项"这条转发规则。
        不提供动作的 provider 抛 :class:`WorkspaceError` 即可（不是必选项）。
        """
        ...


__all__ = [
    "CAP_BUILD", "CAP_DEBUG", "CAP_FLASH", "CAP_TARGETS",
    "CAP_VIEWS", "HEALTH_DEGRADED", "HEALTH_OK", "HEALTH_UNAVAILABLE",
    "ProviderInfo", "Target", "ViewDecl", "Workspace", "WorkspaceError",
    "WorkspaceProvider", "contained",
]
