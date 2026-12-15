import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { WorkspaceTreeNode, WorkspaceTreeResponse } from "../api/types";
import { api } from "../api/client";
import s from "./WorkspaceTree.module.css";

interface Props {
  onOpenProject: (name: string, target: string) => void;
  onRefresh?: () => void;
}

/**
 * 首屏默认展开两条主干（厂商 / 共享工作区），二级以下按需展开。
 *
 * 布局是**分支图**：根卡片 → 树干 → 等宽分支区（每个一级分支一块，行内等分、
 * 窄屏自动折行），区内的子节点是带竖干/横枝的紧凑行。一屏放不下时区内自己滚，
 * 不会把整页撑长。
 */
const DEFAULT_OPEN = ["vendors", "shared"];

type ModuleMode = "all" | "present";
type PullState = { state: "pulling" | "ok" | "failed"; message?: string };

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 1.6;
const ZOOM_STEP = 0.1;

function clampZoom(v: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(v * 100) / 100));
}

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

// ── 分支行（区内递归）────────────────────────────────────────────

function BranchRow({
  node,
  depth,
  openSet,
  toggle,
  onOpenProject,
  onPullModule,
  pullStates,
  pulling,
}: {
  node: WorkspaceTreeNode;
  depth: number;
  openSet: Set<string>;
  toggle: (id: string) => void;
  onOpenProject: (name: string, target: string) => void;
  onPullModule?: (name: string) => void;
  pullStates: Record<string, PullState>;
  pulling: string;
}) {
  const open = openSet.has(node.id);
  const hasChildren = node.children.length > 0;
  const isProject = Boolean(node.project);
  const missingModule = node.kind === "module" && node.status === "missing";
  // 厂商/系列/项目这些层的摘要已经写在 badge + subtitle 里，再铺 facts 会把
  // 分支行撑成两行、看着像重复节点；压缩成「悬停看全量事实」。
  const showFacts = node.facts.length > 0
    && node.kind !== "product" && node.kind !== "target" && node.kind !== "module"
    && node.kind !== "vendor" && node.kind !== "family" && node.kind !== "projects";
  // 叶子（工具/适配包/内核）没有可展开的子节点，facts 就是它的正文，常驻显示。
  const factsVisible = showFacts && (open || !hasChildren);
  const title = node.facts.length
    ? `${node.label}\n${node.facts.map((f) => `${f.label}: ${f.value}`).join("\n")}`
    : node.label;
  const click = () => {
    if (node.project) {
      onOpenProject(node.project.name, node.project.target);
      return;
    }
    if (hasChildren) toggle(node.id);
  };
  const pullLabel = pullStates[node.label]?.state === "pulling" ? "拉取中…"
    : pullStates[node.label]?.state === "failed" ? "重试" : "拉取";

  return (
    <div
      className={s.row}
      data-kind={node.kind}
      data-status={node.status}
      data-open={open ? "1" : "0"}
      data-project={isProject ? "1" : "0"}
      data-depth={depth}
    >
      <div className={s.rowHead}>
        {hasChildren ? (
          <button
            type="button"
            className={s.chevBtn}
            onClick={() => toggle(node.id)}
            aria-label={open ? "折叠" : "展开"}
            title={open ? "折叠" : "展开"}
          >
            <span className={s.chev} data-open={open ? "1" : "0"} />
          </button>
        ) : (
          <span className={s.chevPlace} />
        )}
        <button type="button" className={s.rowMain} onClick={click} title={title}>
          <KindGlyph kind={node.kind} />
          <span className={s.rowLabel} title={node.label}>{node.label}</span>
          {node.badge ? <span className={s.badge}>{node.badge}</span> : null}
          {node.subtitle ? <span className={s.subtitle} title={node.subtitle}>{node.subtitle}</span> : null}
        </button>
        {hasChildren ? <span className={s.kids}>{node.children.length}</span> : null}
        {missingModule && onPullModule ? (
          <button
            type="button"
            className={s.pullBtn}
            data-state={pullStates[node.label]?.state || "idle"}
            disabled={Boolean(pulling)}
            title={pullStates[node.label]?.message || `按需拉取 ${node.label}（不跑全量 west update）`}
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
      {pullStates[node.label] && missingModule && pullStates[node.label].state !== "pulling" ? (
        <div className={s.pullMsg} data-tone={pullStates[node.label].state === "ok" ? "ok" : "fail"}>
          {pullStates[node.label].state === "ok"
            ? "已拉取，正在刷新树…"
            : `拉取失败：${pullStates[node.label].message || "未知错误"}`}
        </div>
      ) : null}
      {factsVisible && !hasChildren ? (
        // 叶子（工具/适配包/内核）：facts 压成一行，超长省略，悬停看全量。
        <div className={s.factsInline} title={node.facts.map((f) => `${f.label}: ${f.value}`).join("\n")}>
          {node.facts.map((f) => `${f.label} ${f.value}`).join(" · ")}
        </div>
      ) : null}
      {factsVisible && hasChildren ? (
        <div className={s.facts}>
          {node.facts.map((f) => (
            <div className={s.fact} key={f.label}>
              <span className={s.factLabel}>{f.label}</span>
              <span className={s.factValue} title={f.value}>{f.value}</span>
            </div>
          ))}
        </div>
      ) : null}
      {open && hasChildren ? (
        <div className={s.kidRows}>
          {node.children.map((child) => (
            <BranchRow
              key={child.id}
              node={child}
              depth={depth + 1}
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

// ── 分支区（一级分支 = 一个等宽区域）──────────────────────────────

function Lane({
  node,
  open,
  onToggle,
  children,
}: {
  node: WorkspaceTreeNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className={s.lane} data-kind={node.kind} data-open={open ? "1" : "0"}>
      <header
        className={s.laneHead}
        onClick={onToggle}
        title={open ? "折叠这条分支" : "展开这条分支"}
        role="button"
        aria-expanded={open}
      >
        <span className={s.laneMark} data-status={node.status} />
        <span className={s.laneLabel}>{node.label}</span>
        {node.badge ? <span className={s.laneBadge}>{node.badge}</span> : null}
        <span className={s.laneSpacer} />
        <span className={s.laneCount}>{node.children.length} 支</span>
        <span className={s.laneChev} data-open={open ? "1" : "0"} />
      </header>
      {node.subtitle ? <div className={s.laneSub} title={node.subtitle}>{node.subtitle}</div> : null}
      {open ? <div className={s.laneBody}>{children}</div> : null}
    </section>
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
  const [zoom, setZoom] = useState(1);
  const viewportRef = useRef<HTMLElement | null>(null);
  const seeded = useRef(false);

  // 首次拿到数据时把分支区下的第一层也展开：一屏就能看到「厂商 → 系列」与
  // 「共享工作区 → 内核/依赖/工具链/适配包」这些支线，而不是只有两个光杆标题。
  useEffect(() => {
    if (!data || seeded.current) return;
    seeded.current = true;
    const ids = new Set(DEFAULT_OPEN);
    data.tree.forEach((n) => n.children.forEach((c) => {
      if (c.children.length) ids.add(c.id);
    }));
    setOpenSet(ids);
  }, [data]);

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

  // 「折叠到一级」= 只留两条主干（分支区本身）展开，二级以下全收。
  const collapseAll = () => setOpenSet(new Set(DEFAULT_OPEN));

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

  /** 适应一屏：按视口与内容的实际尺寸算缩放，不猜固定比例。 */
  const fit = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    setZoom(1);
    requestAnimationFrame(() => {
      const needW = Math.max(1, vp.scrollWidth);
      const needH = Math.max(1, vp.scrollHeight);
      const z = Math.min(vp.clientWidth / needW, vp.clientHeight / needH);
      setZoom(clampZoom(z));
    });
  }, []);

  // Ctrl + 滚轮缩放（不拦截普通滚轮：区内滚动还要用）。
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const effectiveOpen = query ? new Set(collectIds(filtered)) : openSet;

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.brand}>
          <div className={s.brandMark}>K</div>
          <div>
            <div className={s.eyebrow}>KHARON · WORKSPACE TREE</div>
            <h1 className={s.title}>主工作区树</h1>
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
          <div className={s.zoomGroup} role="group" aria-label="缩放">
            <button
              type="button"
              className={s.zoomBtn}
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              title="缩小（Ctrl + 滚轮）"
              disabled={zoom <= ZOOM_MIN}
            >
              −
            </button>
            <span className={s.zoomVal}>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className={s.zoomBtn}
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              title="放大（Ctrl + 滚轮）"
              disabled={zoom >= ZOOM_MAX}
            >
              +
            </button>
            <button type="button" className={s.zoomFit} onClick={fit} title="按内容缩放，一屏看全">
              适应
            </button>
          </div>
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

      <main className={s.viewport} ref={viewportRef}>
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
          <div className={s.canvas} style={{ zoom }}>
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

            {filtered.length === 0 ? (
              <div className={s.noHit}>没有匹配 “{query}” 的节点</div>
            ) : (
              <div className={s.lanes} data-cols={filtered.length}>
                {filtered.map((node) => (
                  <Lane
                    key={node.id}
                    node={node}
                    open={effectiveOpen.has(node.id)}
                    onToggle={() => toggle(node.id)}
                  >
                    {node.children.map((child) => (
                      <BranchRow
                        key={child.id}
                        node={child}
                        depth={1}
                        openSet={effectiveOpen}
                        toggle={toggle}
                        onOpenProject={onOpenProject}
                        onPullModule={(name) => { void pullModule(name); }}
                        pullStates={pullStates}
                        pulling={pulling}
                      />
                    ))}
                  </Lane>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className={s.footer}>
        <span>分支图 · 一级分支等宽并排，区内是纵向支线；点分支头折叠/展开，Ctrl + 滚轮缩放</span>
        <span className={s.footerDim}>点工程行进入原驾驶舱 · 数据 /api/workspace/tree</span>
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
