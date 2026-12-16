/**
 * 工作区切换器（顶栏「工作区」入口）。
 *
 * 解决两件事：
 *   ① 手动选一个工作区路径（浏览器拿不到绝对路径 → 请同机内核开系统对话框，
 *      与 ProjectsRail 的「适配新工程」同一条 `POST /api/pick-folder`）；
 *   ② 在这个路径上「导入示例」—— 落官方骨架（5 个示例工程），只补缺、不覆盖；
 *   ③ 「当前工作区 · Zephyr 版本」—— 版本 / 拉取模式（全量 / 按需芯片）与切版，
 *      与 DSH 插件的「环境准备」同源（同一套 `kharon platform` CLI）。
 *
 * ★ 切换只改 `.kharon/active-workspace` 指针：CLI 下一条命令生效；**本进程的根
 *   在启动时固化**，所以界面上明确写「重启驾驶舱后生效」，不假装热切换。
 */
import { useCallback, useEffect, useState } from "react";

import {
  api,
  type PlatformJob,
  type PlatformPlan,
  type PlatformVersionsResponse,
  type WorkspaceCandidate,
  type WorkspaceEntry,
  type WorkspacesResponse,
} from "../api/client";
import { Button } from "../primitives/Button";
import s from "./WorkspaceSwitch.module.css";

function errmsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function WorkspaceSwitch({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<WorkspacesResponse | null>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [scan, setScan] = useState<WorkspaceCandidate[] | null>(null);
  const [pkg, setPkg] = useState("");
  const [launchUrl, setLaunchUrl] = useState("");

  // 当前工作区 · Zephyr 版本（与 DSH 插件「环境准备」同源）
  const [plat, setPlat] = useState<PlatformVersionsResponse | null>(null);
  const [platRef, setPlatRef] = useState("");
  const [platMode, setPlatMode] = useState<"chip" | "full">("full");
  const [platChip, setPlatChip] = useState("");
  const [platPlan, setPlatPlan] = useState<PlatformPlan | null>(null);
  const [platAccept, setPlatAccept] = useState(false);
  const [platBusy, setPlatBusy] = useState("");
  const [platErr, setPlatErr] = useState("");
  const [platJob, setPlatJob] = useState<PlatformJob | null>(null);

  const loadPlat = useCallback(async (refresh = false) => {
    setPlatErr("");
    try {
      const res = await api.platformVersions(refresh);
      setPlat(res);
      if (!res.ok) {
        setPlatErr(res.message || res.hint || "版本列表读取失败");
        return;
      }
      setPlatRef((prev) => prev || res.verified?.commit || "");
      setPlatChip((prev) => prev || res.chips?.[0]?.target || "");
    } catch (e) {
      setPlatErr(`版本列表读取失败：${errmsg(e)}`);
    }
  }, []);

  useEffect(() => {
    void loadPlat();
  }, [loadPlat]);

  // 选中即预览（后端 `platform use --dry-run`：不写盘、不联网）
  useEffect(() => {
    if (platRef === "") return;
    if (platMode === "chip" && platChip === "") {
      setPlatPlan(null);
      return;
    }
    let alive = true;
    setPlatBusy("preview");
    setPlatErr("");
    api.platformPreview({ ref: platRef, mode: platMode, chip: platChip })
      .then((r) => {
        if (!alive) return;
        setPlatPlan(r.plan ?? null);
        setPlatAccept(false);
        if (!r.ok) setPlatErr(r.message || r.plan?.error || "预览失败");
      })
      .catch((e) => {
        if (alive) setPlatErr(`预览失败：${errmsg(e)}`);
      })
      .finally(() => {
        if (alive) setPlatBusy("");
      });
    return () => {
      alive = false;
    };
  }, [platRef, platMode, platChip]);

  // 一键拉取的进度轮询（1s 一拍；结束刷新版本 / lock 摘要）
  const platJobId = platJob?.id ?? "";
  const platJobStatus = platJob?.status ?? "";
  useEffect(() => {
    if (platJobId === "" || platJobStatus !== "running") return;
    let alive = true;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const r = await api.platformPrepareStatus(platJobId);
          if (!alive || !r.job) return;
          setPlatJob(r.job);
          if (r.job.status === "running") return;
          if (r.job.status === "ok") {
            setNotice("Zephyr 拉取完成：可以打开示例或新建工程了");
            setPlatErr("");
          } else {
            setPlatErr(`拉取未完成（退出码 ${r.job.code ?? "?"}），看下面的尾部输出`);
          }
          await loadPlat();
        } catch {
          /* 下一拍再试 */
        }
      })();
    }, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [platJobId, platJobStatus, loadPlat]);

  async function prepareZephyr() {
    const ok = window.confirm(
      "按当前 lock 的通道拉取 Zephyr 模块（全量可能 1 GB+；不含 SDK / 工具链）。\n\n继续？",
    );
    if (!ok) return;
    setPlatBusy("prepare");
    setPlatErr("");
    setNotice("");
    setPlatJob(null);
    try {
      const r = await api.platformPrepare();
      if (!r.ok || !r.job) {
        setPlatErr(r.message || r.code || "启动拉取失败");
        return;
      }
      setPlatJob(r.job);
    } catch (e) {
      setPlatErr(errmsg(e));
    } finally {
      setPlatBusy("");
    }
  }

  const load = useCallback(async () => {
    setErr("");
    try {
      const res = await api.workspaces();
      setData(res);
      setPath((prev) => prev || res.active || res.root);
    } catch (e) {
      setErr(`读工作区登记簿失败：${errmsg(e)}`);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function browse() {
    setErr("");
    try {
      const r = await api.pickFolder(path);
      if (r.path) setPath(r.path);
    } catch (e) {
      setErr(`无法打开系统目录选择框（${errmsg(e)}）—— 请手工输入绝对路径`);
    }
  }

  async function add(use: boolean) {
    if (!path.trim()) {
      setErr("先填/选一个工作区目录");
      return;
    }
    setBusy(use ? "add-use" : "add");
    setErr("");
    setNotice("");
    try {
      const r = await api.addWorkspace({ path: path.trim(), name: name.trim() || undefined, use });
      setNotice(
        `已登记 ${r.entry?.name ?? ""} → ${r.entry?.path ?? path}` +
        (use ? "\n已设为当前工作区；重启驾驶舱后本页才会用新根。" : ""),
      );
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function initHere() {
    if (!path.trim()) {
      setErr("先填/选一个目录，示例会写到这个目录");
      return;
    }
    const ok = window.confirm(
      `把官方示例工作区写到：\n${path.trim()}\n\n` +
      "只写不存在的文件（已有的工程一个都不动），随后登记并设为当前工作区。继续？",
    );
    if (!ok) return;
    setBusy("init");
    setErr("");
    setNotice("");
    try {
      const r = await api.initWorkspace({ path: path.trim(), name: name.trim() || undefined, use: true });
      setNotice(
        `已写入 ${r.target}\n新写 ${r.created} 个文件 · 跳过 ${r.skipped ?? 0} 个（已存在）` +
        (r.examples?.length ? ` · 示例：${r.examples.join(" / ")}` : "") +
        "\n重启驾驶舱后本页才会用新根。",
      );
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function useEntry(entry: WorkspaceEntry) {
    setBusy(`use:${entry.name}`);
    setErr("");
    setNotice("");
    try {
      const r = await api.useWorkspace(entry.name);
      setNotice(`已切换指针 → ${r.active}\n重启驾驶舱后本页才会用新根（CLI 下一条命令即生效）。`);
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function discover() {
    setBusy("scan");
    setErr("");
    setNotice("");
    try {
      const r = await api.discoverWorkspaces();
      setScan(r.candidates);
      if (r.candidates.length === 0) setNotice(r.hint || "附近没发现带 .west/config 的工作区");
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function addCandidate(candidate: WorkspaceCandidate) {
    setBusy(`add:${candidate.path}`);
    setErr("");
    setNotice("");
    try {
      const r = await api.addWorkspace({ path: candidate.path, use: true });
      setNotice(`已登记 ${r.entry?.name ?? ""} → ${candidate.path}，并设为当前工作区。\n重启驾驶舱后本页才会用新根。`);
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function pullHere() {
    const src = pkg.trim();
    if (!src) {
      setErr("填一个 zip / 已解压目录的绝对路径");
      return;
    }
    setBusy("pull");
    setErr("");
    setNotice("");
    try {
      const r = await api.pullWorkspace({ src, use: true });
      setNotice(
        `已拉入到 ${r.target}（新写 ${r.created ?? 0} · 跳过 ${r.skipped ?? 0}）` +
        (r.entry ? `，登记为 ${r.entry.name}` : "") +
        "\n重启驾驶舱后本页才会用新根。",
      );
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function launch() {
    const target = data?.active || path.trim();
    if (!target) {
      setErr("当前还没有活动工作区：先登记/切换一个");
      return;
    }
    setBusy("launch");
    setErr("");
    try {
      const r = await api.launchWorkspace(target);
      setLaunchUrl(r.url);
      setNotice(`已在新端口打开：${r.url}（${r.reused ? "复用已有实例" : `新实例 pid ${r.pid}`}）`);
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  async function applyPlatform() {
    if (!platPlan) {
      setPlatErr("先选一个版本，等预览出来再切");
      return;
    }
    const scope = platMode === "full" ? "全量" : `按需（${platChip}）`;
    const risk = platPlan.needAccept ? "\n\n注意：作者未实测这个版本，仍要切换？" : "";
    const ok = window.confirm(
      `把当前工作区切到 ${platRef}（${scope}）？\n\n` +
      "会改 kharon-manifest 下的 west.yml / platform.lock.json / workspace.yaml，并 git checkout。" +
      risk,
    );
    if (!ok) return;
    setPlatBusy("use");
    setPlatErr("");
    setNotice("");
    try {
      const r = await api.platformUse({
        ref: platRef,
        mode: platMode,
        chip: platMode === "chip" ? platChip : "",
        acceptUnverified: platAccept,
        confirm: true,
      });
      if (r.ok === false) {
        setPlatErr(r.message || r.error || "切版失败");
        return;
      }
      const zephyr = r.active?.zephyr || {};
      setNotice(
        `已切到 ${zephyr.tag || (zephyr.commit || platRef).slice(0, 12)}（${scope}）。\n` +
        "模块与工具链请在 DSH 设置页点「一键准备」，或命令行 kharon bootstrap --learning / --pinned。",
      );
      await loadPlat();
    } catch (e) {
      setPlatErr(errmsg(e));
    } finally {
      setPlatBusy("");
    }
  }

  async function removeEntry(entry: WorkspaceEntry) {    if (!window.confirm(`只移除登记，不删目录：\n${entry.path}\n继续？`)) return;
    setBusy(`remove:${entry.name}`);
    setErr("");
    try {
      await api.removeWorkspace(entry.name);
      setNotice(`已移除登记 ${entry.name}`);
      await load();
    } catch (e) {
      setErr(errmsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div
      className={s.overlay}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={s.card} role="dialog" aria-modal="true" aria-label="工作区">
        <div className={s.title}>工作区</div>
        <div className={s.sub}>
          当前根：<span className={s.mono}>{data?.root || "—"}</span>（来源 {data?.source || "—"}）。
          切换只改本机指针；<b>正在运行的驾驶舱要重启才会换根</b>，CLI 下一条命令即生效。
        </div>

        <div className={s.list}>
          {(data?.workspaces ?? []).length === 0 ? (
            <div className={s.sub}>还没有登记任何工作区：在下面选一个目录，或直接「导入示例」。</div>
          ) : (
            (data?.workspaces ?? []).map((entry) => (
              <div key={entry.path} className={`${s.row} ${entry.active ? s.rowActive : ""}`}>
                <div className={s.grow}>
                  <div className={s.name}>
                    {entry.name}
                    {entry.active ? " · 当前" : ""}
                  </div>
                  <div className={s.path} title={entry.path}>{entry.path}</div>
                </div>
                <span className={s.tags}>
                  {entry.exists ? (entry.west ? "west" : "无 .west") : "目录不存在"}
                  {` · apps ${entry.apps} · products ${entry.products}`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!entry.exists || busy !== "" || entry.active}
                  onClick={() => void useEntry(entry)}
                >
                  切换
                </Button>
                <Button
                  size="sm"
                  variant="toolbar"
                  disabled={busy !== ""}
                  onClick={() => void removeEntry(entry)}
                >
                  移除
                </Button>
              </div>
            ))
          )}
        </div>

        <label className={s.sub} htmlFor="plat-ref">
          当前工作区 · Zephyr 版本
          {plat?.active?.zephyr?.commit
            ? `（现在 ${plat.active.zephyr.tag || plat.active.zephyr.commit.slice(0, 12)}`
              + ` · ${plat.active.channel || "pinned"}${plat.active.verified ? "" : " · 未实测"}）`
            : "（还没有 platform.lock.json）"}
        </label>
        <div className={s.form}>
          <select
            id="plat-ref"
            className={s.input}
            style={{ maxWidth: 260 }}
            value={platRef}
            disabled={platBusy !== ""}
            onChange={(e) => setPlatRef(e.currentTarget.value)}
          >
            {plat?.verified?.commit ? (
              <option value={plat.verified.commit}>
                {`${plat.verified.label || "作者实测基线"}${plat.verified.version ? ` · ${plat.verified.version}` : ""}`}
              </option>
            ) : null}
            {(plat?.tags ?? []).filter((tag) => !tag.rc).map((tag) => (
              <option key={tag.tag} value={tag.tag}>
                {`${tag.tag}${tag.lts ? " · LTS" : ""}`}
              </option>
            ))}
          </select>
          <select
            className={s.input}
            style={{ maxWidth: 170 }}
            value={platMode}
            disabled={platBusy !== ""}
            onChange={(e) => setPlatMode(e.currentTarget.value === "chip" ? "chip" : "full")}
          >
            <option value="full">全量（默认）</option>
            <option value="chip">按需（芯片）</option>
          </select>
          {platMode === "chip" ? (
            <select
              className={s.input}
              style={{ maxWidth: 240 }}
              value={platChip}
              disabled={platBusy !== ""}
              onChange={(e) => setPlatChip(e.currentTarget.value)}
            >
              {(plat?.chips ?? []).length === 0 ? (
                <option value="">（没有芯片包：先装芯片包或切全量）</option>
              ) : null}
              {(plat?.chips ?? []).map((chip) => (
                <option key={chip.target} value={chip.target}>
                  {`${chip.label} · ${chip.target}`}
                </option>
              ))}
            </select>
          ) : null}
          <Button size="sm" variant="outline" disabled={platBusy !== ""} onClick={() => void loadPlat(true)}>
            {platBusy === "refresh" ? "刷新中…" : "刷新列表"}
          </Button>
          {plat?.stale ? <span className={s.tags}>缓存过期（刷新列表可联网取 tag）</span> : null}
        </div>
        {plat?.hint ? <div className={s.sub}>{plat.hint}</div> : null}
        {platPlan?.hint ? <div className={s.sub}>{platPlan.hint}</div> : null}
        {platPlan ? (
          <div className={s.sub} style={{ whiteSpace: "pre-wrap" }}>
            {`目标 ${platPlan.tag || "(commit)"} ${(platPlan.sha || "").slice(0, 12)}`
              + ` · ${platPlan.verified ? "作者实测" : "作者未实测"}`
              + ` · ${platPlan.scope === "full" ? "全量" : `按需 ${(platPlan.chips || []).join(", ")}`}`
              + ` · 闭包 ${platPlan.closure || "—"} · 模块 ${platPlan.modules?.updated ?? 0} 条\n`
              + (platPlan.changes || []).map((line) => `- ${line}`).join("\n")}
          </div>
        ) : null}
        {platPlan?.needAccept ? (
          <label className={s.sub}>
            <input
              type="checkbox"
              checked={platAccept}
              onChange={(e) => setPlatAccept(e.currentTarget.checked)}
            />
            {" 作者未实测这个版本，自行承担兼容风险"}
          </label>
        ) : null}
        {platErr ? <div className={s.err}>{platErr}</div> : null}
        <div className={s.form}>
          <Button
            size="sm"
            variant="primary"
            disabled={!platPlan || platBusy !== ""}
            onClick={() => void applyPlatform()}
          >
            {platBusy === "use" ? "切换中…" : "切到该版本"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={platBusy !== "" || platJobStatus === "running"}
            onClick={() => void prepareZephyr()}
          >
            {platJobStatus === "running" ? "拉取中…" : "一键拉取 Zephyr"}
          </Button>
          <span className={s.sub}>切版本只写清单 / lock；模块走「一键拉取」，SDK 与工具链用 kharon bootstrap --env</span>
        </div>
        {platJob ? (
          <pre className={s.console}>
            {(platJob.lines ?? []).join("\n") || "等第一行输出…"}
          </pre>
        ) : null}

        <div className={s.form} style={{ marginTop: 8 }}>
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => void discover()}>
            {busy === "scan" ? "扫描中…" : "扫描附近工作区"}
          </Button>
          <span className={s.sub}>只认 .west/config，最多 3 层，不改任何东西</span>
        </div>
        {scan && scan.length > 0 ? (
          <div className={s.list}>
            {scan.map((candidate) => (
              <div key={candidate.path} className={`${s.row} ${candidate.active ? s.rowActive : ""}`}>
                <div className={s.grow}>
                  <div className={s.name}>
                    {candidate.name || candidate.path.split(/[\\/]/).pop()}
                    {candidate.active ? " · 当前" : ""}
                  </div>
                  <div className={s.path} title={candidate.path}>{candidate.path}</div>
                </div>
                <span className={s.tags}>
                  {candidate.registered ? "已登记" : "未登记"}
                  {` · apps ${candidate.apps} · products ${candidate.products}`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== "" || candidate.active || candidate.registered}
                  onClick={() => void addCandidate(candidate)}
                >
                  登记并切换
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        <label className={s.sub} htmlFor="ws-path">工作区目录（绝对路径）</label>
        <div className={s.form}>
          <input
            id="ws-path"
            className={s.input}
            value={path}
            onChange={(e) => setPath(e.currentTarget.value)}
            placeholder="D:\\my-ws"
            disabled={busy !== ""}
          />
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => void browse()}>
            浏览…
          </Button>
          <input
            className={s.input}
            style={{ maxWidth: 150 }}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            placeholder="登记名（可选）"
            disabled={busy !== ""}
          />
        </div>

        <label className={s.sub} htmlFor="ws-pkg">或拉入别人打包的工作区（zip / 目录绝对路径）</label>
        <div className={s.form}>
          <input
            id="ws-pkg"
            className={s.input}
            value={pkg}
            onChange={(e) => setPkg(e.currentTarget.value)}
            placeholder="D:\\pkg\\my-ws.zip"
            disabled={busy !== ""}
          />
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => void pullHere()}>
            {busy === "pull" ? "拉入中…" : "拉入并切换"}
          </Button>
        </div>

        {err ? <div className={s.err}>{err}</div> : null}
        {notice ? <div className={s.ok}>{notice}</div> : null}
        {launchUrl ? (
          <a className={s.sub} href={launchUrl} target="_blank" rel="noreferrer">
            {launchUrl}
          </a>
        ) : null}

        <div className={s.actions}>
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={onClose}>
            关闭
          </Button>
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => void launch()}>
            {busy === "launch" ? "启动中…" : "在新端口打开"}
          </Button>
          <Button size="sm" variant="toolbar" disabled={busy !== ""} onClick={() => void add(false)}>
            仅登记
          </Button>
          <Button size="sm" variant="primary" disabled={busy !== ""} onClick={() => void add(true)}>
            登记并切换
          </Button>
          <Button size="sm" variant="primary" disabled={busy !== ""} onClick={() => void initHere()}>
            导入示例到这里
          </Button>
        </div>
      </div>
    </div>
  );
}
