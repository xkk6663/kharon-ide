import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorkspaceTreeNode, WorkspaceTreeResponse } from "../api/types";
import { api } from "../api/client";
import s from "./WorkspaceTree.module.css";

interface Props {
  onOpenProject: (name: string, target: string) => void;
  onRefresh?: () => void;
}

/** 首屏默认展开厂商层：根 → 厂商一屏可见，系列/芯片/项目按需展开。 */
const DEFAULT_OPEN = ["vendors"];

type ModuleMode = "all" | "present";
type PullState = { state: "pulling" | "ok" | "failed"; message?: string };

function countModules(nodes: WorkspaceTreeNode[]): { total: number; present: number } {
  const find = (list: WorkspaceTreeNode[]): WorkspaceTreeNode | undefined => {
    for (const n of list) {
      if (n.id === "shared:modules") return n;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  const target = find(nodes);
  if (!target) return { total: 0, present: 0 };
  let total = 0;
  let present = 0;
  const walk = (n: WorkspaceTreeNode) => {
    if (n.kind === "module") {
      total += 1;
      if (n.status === "ok") present += 1;
    }
    n.children.forEach(walk);
  };
  target.children.forEach(walk);
  return { total, present };
}

/** 只过滤共享工作区的 west 模块清单；芯片环境里的 HAL 警告保持原样。 */
function applyModuleMode(nodes: WorkspaceTreeNode[], mode: ModuleMode): WorkspaceTreeNode[] {
  if (mode === "all") return nodes;
  return nodes.map((n) => {
    if (n.id === "shared:modules") {
      const children = n.children
        .map((g) => ({ ...g, children: g.children.filter((c) => c.status === "ok") }))
        .filter((g) => g.children.length > 0);
      return {
        ...n,
        subtitle: "仅显示本地已拉取；切到「全部模块」可看 west 清单里的未拉取项",
        children,
      };
    }
    if (n.children.length === 0) return n;
    return { ...n, children: applyModuleMode(n.children, mode) };
  });
}

function errmsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function KindGlyph({ kind }: { kind: WorkspaceTreeNode["kind"] }) {
  const text = kind === "core" ? "K" : kind === "board" ? "B" : kind === "chip" ? "C"
    : kind === "part" ? "C" : kind === "vendor" ? "V" : kind === "family" ? "F"
      : kind === "env" ? "E" : kind === "toolchain" ? "T" : kind === "projects" ? "P"
        : kind === "product" ? "P" : kind === "target" ? "T" : kind === "module" ? "M"
          : kind === "tool" ? "V" : kind === "pack" ? "K" : kind === "group" ? "G" : "·";
  return <span className={s.glyph} data-kind={kind}>{text}</span>;
}

function NodeCard({
  node,
  open,
  onToggle,
  onOpenProject,
  onPullModule,
  pullState,
  pulling,
}: {
  node: WorkspaceTreeNode;
  open: boolean;
  onToggle: () => void;
  onOpenProject: (name: string, target: string) => void;
  onPullModule?: (name: string) => void;
  pullState?: PullState;
  pulling: boolean;
}) {
  const hasChildren = node.children.length > 0;
  const isProject = Boolean(node.project);
  const missingModule = node.kind === "module" && node.status === "missing";
  // 产品和 target 的长路径不铺在树里，避免 23 个项目把分支撑成两面墙；悬停标题看全量事实。
  const showFacts = node.facts.length > 0 && node.kind !== "product" && node.kind !== "target";
  const title = node.facts.length
    ? `${node.label}\n${node.facts.map((f) => `${f.label}: ${f.value}`).join("\n")}`
    : node.label;
  const click = () => {
    if (node.project) {
      onOpenProject(node.project.name, node.project.target);
      return;
    }
    if (hasChildren) onToggle();
  };
  const pullLabel = pullState?.state === "pulling" ? "拉取中…"
    : pullState?.state === "failed" ? "重试" : "拉取";
  return (
    <div className={s.node} data-kind={node.kind} data-status={node.status}
      data-open={open ? "1" : "0"} data-project={isProject ? "1" : "0"}>
      <div className={s.nodeHead}>
        {hasChildren ? (
          <button
            type="button"
            className={s.chevBtn}
            onClick={onToggle}
            aria-label={open ? "折叠" : "展开"}
            title={open ? "折叠" : "展开"}
          >
            <span className={s.chev} data-open={open ? "1" : "0"} />
          </button>
        ) : (
          <span className={s.chevPlace} />
        )}
        <button type="button" className={s.nodeMain} onClick={click} title={title}>
          <KindGlyph kind={node.kind} />
          <span className={s.nodeText}>
            <span className={s.titleRow}>
              <span className={s.label}>{node.label}</span>
              {node.badge ? <span className={s.badge}>{node.badge}</span> : null}
            </span>
            {node.subtitle ? <span className={s.subtitle}>{node.subtitle}</span> : null}
          </span>
        </button>
        {hasChildren ? <span className={s.kids}>{node.children.length}</span> : null}
        {missingModule && onPullModule ? (
          <button
            type="button"
            className={s.pullBtn}
            data-state={pullState?.state || "idle"}
            disabled={pulling}
            title={pullState?.message || `执行 west update ${node.label}`}
            onClick={() => onPullModule(node.label)}
          >
            {pullLabel}
          </button>
        ) : null}
        {isProject ? (
          <button
            type="button"
            className={s.enterMini}
            onClick={() => onOpenProject(node.project!.name, node.project!.target)}
            title="进入项目驾驶舱"
          >
            进入 <span className={s.enterArrow}>→</span>
          </button>
        ) : null}
      </div>
      {pullState && missingModule && pullState.state !== "pulling" ? (
        <div className={s.pullMsg} data-tone={pullState.state === "ok" ? "ok" : "fail"}>
          {pullState.state === "ok" ? "已拉取，正在刷新树…" : `拉取失败：${pullState.message || "未知错误"}`}
        </div>
      ) : null}
      {showFacts ? (
        <div className={s.facts}>
          {node.facts.map((f) => (
            <div className={s.fact} key={f.label}>
              <span className={s.factLabel}>{f.label}</span>
              <span className={s.factValue} title={f.value}>{f.value}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TreeBranch({
  node,
  openSet,
  toggle,
  onOpenProject,
  onPullModule,
  pullStates,
  pulling,
}: {
  node: WorkspaceTreeNode;
  openSet: Set<string>;
  toggle: (id: string) => void;
  onOpenProject: (name: string, target: string) => void;
  onPullModule: (name: string) => void;
  pullStates: Record<string, PullState>;
  pulling: string;
}) {
  const open = openSet.has(node.id);
  return (
    <div className={s.branch} data-kind={node.kind}>
      <NodeCard
        node={node}
        open={open}
        onToggle={() => toggle(node.id)}
        onOpenProject={onOpenProject}
        onPullModule={onPullModule}
        pullState={pullStates[node.label]}
        pulling={Boolean(pulling)}
      />
      {open && node.children.length > 0 ? (
        <div className={s.children}>
          {node.children.map((child) => (
            <TreeBranch
              key={child.id}
              node={child}
              openSet={openSet}
              toggle={toggle}
              onOpenProject={onOpenProject}
              onPullModule={onPullModule}
              pullStates={pullStates}
              pulling={pulling}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function WorkspaceTree({ onOpenProject, onRefresh }: Props) {
  const [data, setData] = useState<WorkspaceTreeResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [openSet, setOpenSet] = useState<Set<string>>(new Set(DEFAULT_OPEN));
  const [query, setQuery] = useState("");
  const [moduleMode, setModuleMode] = useState<ModuleMode>("all");
  const [pullStates, setPullStates] = useState<Record<string, PullState>>({});
  const [pulling, setPulling] = useState("");

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      setData(await api.workspaceTree(refresh));
    } catch (e) {
      setError(errmsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(false); }, [load]);

  const moduleStats = useMemo(() => countModules(data?.tree ?? []), [data]);

  const pullModule = useCallback(async (name: string) => {
    if (pulling) return;
    setPulling(name);
    setPullStates((prev) => ({ ...prev, [name]: { state: "pulling" } }));
    try {
      const res = await api.pullWorkspaceModule(name);
      if (!res.ok) {
        setPullStates((prev) => ({
          ...prev,
          [name]: {
            state: "failed",
            message: res.error || res.output || `west update rc=${res.rc}`,
          },
        }));
        return;
      }
      setPullStates((prev) => ({ ...prev, [name]: { state: "ok" } }));
      await load(true);
    } catch (e) {
      setPullStates((prev) => ({ ...prev, [name]: { state: "failed", message: errmsg(e) } }));
    } finally {
      setPulling("");
    }
  }, [load, pulling]);

  const toggle = (id: string) => {
    setOpenSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    if (!data) return;
    const ids: string[] = [];
    const walk = (n: WorkspaceTreeNode) => {
      if (n.children.length) ids.push(n.id);
      n.children.forEach(walk);
    };
    data.tree.forEach(walk);
    setOpenSet(new Set(ids));
  };

  const collapseAll = () => setOpenSet(new Set());

  const filtered = useMemo(() => {
    if (!data) return [];
    const base = applyModuleMode(data.tree, moduleMode);
    if (!query.trim()) return base;
    const kw = query.trim().toLowerCase();
    const hit = (n: WorkspaceTreeNode): WorkspaceTreeNode | null => {
      const self = `${n.label} ${n.subtitle} ${n.badge} ${n.facts.map((f) => f.value).join(" ")}`
        .toLowerCase()
        .includes(kw);
      const kids = n.children.map(hit).filter((x): x is WorkspaceTreeNode => Boolean(x));
      if (!self && kids.length === 0) return null;
      return { ...n, children: kids };
    };
    return base.map(hit).filter((x): x is WorkspaceTreeNode => Boolean(x));
  }, [data, query, moduleMode]);

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.brand}>
          <div className={s.brandMark}>K</div>
          <div>
            <div className={s.eyebrow}>KHARON · WORKSPACE TREE</div>
            <h1 className={s.title}>工作区树</h1>
          </div>
        </div>
        <div className={s.headerRight}>
          <div className={s.modeSwitch} role="group" aria-label="模块预览">
            <span className={s.modeLabel}>模块</span>
            <button
              type="button"
              className={`${s.modeBtn} ${moduleMode === "all" ? s.modeBtnOn : ""}`}
              onClick={() => setModuleMode("all")}
              title="显示 west 清单的全部模块，含未拉取；未拉取项可手动下载"
            >
              全部 {moduleStats.total || ""}
            </button>
            <button
              type="button"
              className={`${s.modeBtn} ${moduleMode === "present" ? s.modeBtnOn : ""}`}
              onClick={() => setModuleMode("present")}
              title="只显示本地已有的模块"
            >
              已拉取 {moduleStats.present || ""}
            </button>
          </div>
          <label className={s.search}>
            <span className={s.searchIcon} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="过滤厂商 / 芯片 / 项目 / 工具版本"
              spellCheck={false}
            />
          </label>
          <button type="button" className={s.toolBtn} onClick={expandAll}>展开全部</button>
          <button type="button" className={s.toolBtn} onClick={collapseAll}>折叠到一级</button>
          <button
            type="button"
            className={s.toolBtn}
            onClick={() => { void load(true); onRefresh?.(); }}
            disabled={loading}
          >
            {loading ? "载入中…" : "刷新"}
          </button>
        </div>
      </header>

      <main className={s.viewport}>
        {error ? (
          <div className={s.state}>
            <div className={s.stateTitle}>工作区树读取失败</div>
            <div className={s.stateBody}>{error}</div>
            <button type="button" className={s.toolBtn} onClick={() => void load(true)}>重试</button>
          </div>
        ) : loading && !data ? (
          <div className={s.state}>
            <div className={s.stateTitle}>正在扫描工作区…</div>
            <div className={s.stateBody}>内核版本、板级、产品 target、west 依赖与工具链版本</div>
          </div>
        ) : (
          <div className={s.canvas}>
            <div className={s.rootNode}>
              <div className={s.rootMain}>
                <div className={s.rootIcon}>K</div>
                <div className={s.rootText}>
                  <div className={s.rootKicker}>WORKSPACE ROOT · 厂商 → 系列 → 型号</div>
                  <div className={s.rootTitle}>{data?.root.label}</div>
                  <div className={s.rootPath} title={data?.root.path}>{data?.root.path}</div>
                </div>
                <div className={s.rootVersion}>
                  <b>Zephyr {data?.root.version}</b>
                  <span>rev {data?.root.revision.slice(0, 12)}</span>
                </div>
              </div>
              <div className={s.rootStats}>
                <span><b>{data?.stats.vendors ?? "—"}</b> 厂商</span>
                <span><b>{data?.stats.parts ?? "—"}</b> 型号</span>
                <span><b>{data?.stats.chips ?? "—"}</b> 芯片</span>
                <span><b>{data?.stats.products ?? "—"}</b> 项目</span>
                <span><b>{data?.stats.modules ?? "—"}</b> 依赖</span>
                <span><b>{data?.stats.tools ?? "—"}</b> 工具</span>
                <span className={s.rootIde}>IDE {data?.root.ide_root}</span>
              </div>
            </div>
            <div className={s.rootChildren}>
              {filtered.length === 0 ? (
                <div className={s.noHit}>没有匹配 “{query}” 的节点</div>
              ) : (
                filtered.map((node) => (
                  <TreeBranch
                    key={node.id}
                    node={node}
                    openSet={query ? new Set(collectIds(filtered)) : openSet}
                    toggle={toggle}
                    onOpenProject={onOpenProject}
                    onPullModule={(name) => { void pullModule(name); }}
                    pullStates={pullStates}
                    pulling={pulling}
                  />
                ))
              )}
            </div>
          </div>
        )}
      </main>

      <footer className={s.footer}>
        <span>纵向树 · 厂商 → 系列 → 芯片型号 → 项目 / 环境 / 工具链 / 适配包</span>
        <span className={s.footerDim}>点芯片看该芯片的事实，点项目行进入原驾驶舱 · 数据 /api/workspace/tree</span>
      </footer>
    </div>
  );
}

function collectIds(nodes: WorkspaceTreeNode[]): string[] {
  const out: string[] = [];
  const walk = (n: WorkspaceTreeNode) => {
    if (n.children.length) out.push(n.id);
    n.children.forEach(walk);
  };
  nodes.forEach(walk);
  return out;
}
