/**
 * 工作区切换器（顶栏「工作区」入口）。
 *
 * 解决两件事：
 *   ① 手动选一个工作区路径（浏览器拿不到绝对路径 → 请同机内核开系统对话框，
 *      与 ProjectsRail 的「适配新工程」同一条 `POST /api/pick-folder`）；
 *   ② 在这个路径上「导入示例」—— 落官方骨架（6 个示例工程），只补缺、不覆盖。
 *
 * ★ 切换只改 `.kharon/active-workspace` 指针：CLI 下一条命令生效；**本进程的根
 *   在启动时固化**，所以界面上明确写「重启驾驶舱后生效」，不假装热切换。
 */
import { useCallback, useEffect, useState } from "react";

import { api, type WorkspaceCandidate, type WorkspaceEntry, type WorkspacesResponse } from "../api/client";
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
