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

import { api, type WorkspaceEntry, type WorkspacesResponse } from "../api/client";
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

  async function removeEntry(entry: WorkspaceEntry) {
    if (!window.confirm(`只移除登记，不删目录：\n${entry.path}\n继续？`)) return;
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

        {err ? <div className={s.err}>{err}</div> : null}
        {notice ? <div className={s.ok}>{notice}</div> : null}

        <div className={s.actions}>
          <Button size="sm" variant="outline" disabled={busy !== ""} onClick={onClose}>
            关闭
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
