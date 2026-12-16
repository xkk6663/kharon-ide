/**
 * dsh-kharon-cockpit — Client 半（由 scripts/build-client.mjs 生成，勿手改）。
 * Source: src/client/**（原生侧栏；不打包 kharon-ide 的前端）
 *
 * 直接执行 window.__ModuleLoader__.load(...)：套外层 IIFE 或前置守卫时宿主不认，
 * Client 半永远不激活（elab 实测）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-kharon-cockpit',
  factory(require) {
    const __hostReact = require('react')
    globalThis.__KHARON_HOST_REACT__ = __hostReact
    const module = { exports: {} }
    try {
      // 样式必须在任何渲染之前进 DOM：面板根靠 .kharon-cockpit 拿到容器语义。
      ;(function injectKharonCss() {
        try {
          if (document.querySelector('style[data-kharon-cockpit]')) return
          const st = document.createElement('style')
          st.setAttribute('data-kharon-cockpit', '1')
          st.textContent = "/* src/client/pane.css */\n.kharon-cockpit,\n.kharon-cockpit *,\n.kharon-cockpit *::before,\n.kharon-cockpit *::after {\n  box-sizing: border-box;\n}\n.kharon-cockpit {\n  position: relative;\n  flex: 1 1 auto;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  overflow: hidden;\n  container-type: size;\n  background: var(--kharon-bg-canvas);\n  color: var(--kharon-fg-primary);\n  font-family: var(--kharon-font-sans);\n  -webkit-font-smoothing: antialiased;\n}\n.kharon-cockpit :focus-visible {\n  outline: 1px solid var(--kharon-accent);\n  outline-offset: 1px;\n}\n.kharon-cockpit ::-webkit-scrollbar {\n  width: 8px;\n  height: 8px;\n}\n.kharon-cockpit ::-webkit-scrollbar-track {\n  background: transparent;\n}\n.kharon-cockpit ::-webkit-scrollbar-thumb {\n  background: var(--kharon-border-strong);\n  border-radius: 4px;\n}\n.kharon-cockpit ::-webkit-scrollbar-thumb:hover {\n  background: var(--kharon-fg-dimmed);\n}\n.kharon-cockpit button {\n  font-family: inherit;\n}\n.kharon-cockpit select,\n.kharon-cockpit input {\n  font-family: inherit;\n  outline: none;\n}\n.kharon-cockpit ::selection {\n  background: var(--kharon-btn-bg);\n}\n\n/* src/client/settings.css */\n.kharon-settings {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  width: 100%;\n  height: auto;\n  min-height: 0;\n  overflow: visible;\n  container-type: inline-size;\n  padding: 2px 2px 28px;\n  color: var(--kharon-fg-primary);\n  font: var(--kharon-fs-md)/1.55 var(--kharon-font-sans);\n  background: transparent;\n}\n.kharon-settings * {\n  box-sizing: border-box;\n}\n.kharon-settings .ks-card {\n  border: 1px solid var(--kharon-border);\n  border-radius: var(--kharon-radius-lg);\n  background: var(--kharon-bg-raised);\n  box-shadow: var(--kharon-shadow-sm);\n  overflow: hidden;\n}\n.kharon-settings .ks-card-head {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  padding: 11px 14px;\n  border-bottom: 1px solid var(--kharon-border);\n  background: var(--kharon-header-grad);\n  flex-wrap: wrap;\n}\n.kharon-settings .ks-card-title {\n  font: 650 var(--kharon-fs-sm)/1.2 var(--kharon-font-sans);\n  letter-spacing: 0.02em;\n}\n.kharon-settings .ks-card-sub {\n  color: var(--kharon-fg-muted);\n  font: var(--kharon-fs-xs)/1.3 var(--kharon-font-sans);\n}\n.kharon-settings .ks-card-body {\n  padding: 12px 14px;\n}\n.kharon-settings .ks-card-head .ks-spacer {\n  flex: 1 1 auto;\n}\n.kharon-settings .ks-badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  padding: 1px 7px;\n  border: 1px solid var(--kharon-border);\n  border-radius: 999px;\n  background: var(--kharon-bg-sunken);\n  color: var(--kharon-fg-secondary);\n  font: 600 var(--kharon-fs-xs)/1.5 var(--kharon-font-mono);\n  white-space: nowrap;\n}\n.kharon-settings .ks-badge[data-tone=ok] {\n  color: var(--kharon-status-ok);\n  border-color: color-mix(in srgb, var(--kharon-status-ok) 40%, transparent);\n  background: color-mix(in srgb, var(--kharon-status-ok) 10%, transparent);\n}\n.kharon-settings .ks-badge[data-tone=warn] {\n  color: var(--kharon-status-run);\n  border-color: color-mix(in srgb, var(--kharon-status-run) 40%, transparent);\n  background: color-mix(in srgb, var(--kharon-status-run) 10%, transparent);\n}\n.kharon-settings .ks-badge[data-tone=fail] {\n  color: var(--kharon-status-fail);\n  border-color: color-mix(in srgb, var(--kharon-status-fail) 40%, transparent);\n  background: color-mix(in srgb, var(--kharon-status-fail) 10%, transparent);\n}\n.kharon-settings .ks-badge[data-tone=accent] {\n  color: var(--kharon-accent);\n  border-color: color-mix(in srgb, var(--kharon-accent) 40%, transparent);\n  background: var(--kharon-accent-bg);\n}\n.kharon-settings .ks-stats {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));\n  gap: 8px;\n}\n.kharon-settings .ks-stat {\n  padding: 8px 10px;\n  border: 1px solid var(--kharon-border);\n  border-radius: var(--kharon-radius);\n  background: var(--kharon-bg-sunken);\n}\n.kharon-settings .ks-stat-label {\n  color: var(--kharon-fg-muted);\n  font: var(--kharon-fs-xs)/1.3 var(--kharon-font-sans);\n}\n.kharon-settings .ks-stat-value {\n  margin-top: 2px;\n  font: 650 var(--kharon-fs-lg)/1.2 var(--kharon-font-mono);\n}\n.kharon-settings .ks-stat[data-tone=fail] .ks-stat-value {\n  color: var(--kharon-status-fail);\n}\n.kharon-settings .ks-alert {\n  margin-top: 10px;\n  padding: 8px 10px;\n  border: 1px solid color-mix(in srgb, var(--kharon-status-fail) 45%, transparent);\n  border-radius: var(--kharon-radius);\n  background: color-mix(in srgb, var(--kharon-status-fail) 8%, transparent);\n  color: var(--kharon-status-fail);\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-facts {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));\n  gap: 8px 14px;\n}\n.kharon-settings .ks-fact {\n  min-width: 0;\n}\n.kharon-settings .ks-fact-label {\n  color: var(--kharon-fg-muted);\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-fact-value {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-family: var(--kharon-font-mono);\n  font-size: var(--kharon-fs-sm);\n}\n.kharon-settings .ks-fact-sub {\n  margin-top: 2px;\n  color: var(--kharon-fg-muted);\n  font-size: var(--kharon-fs-xs);\n  word-break: break-all;\n}\n.kharon-settings .ks-scroll {\n  overflow: auto;\n  max-height: 460px;\n}\n.kharon-settings table.ks-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-table th {\n  position: sticky;\n  top: 0;\n  z-index: 1;\n  padding: 7px 9px;\n  border-bottom: 1px solid var(--kharon-border);\n  background: var(--kharon-bg-surface);\n  color: var(--kharon-fg-muted);\n  font-weight: 600;\n  text-align: left;\n  white-space: nowrap;\n}\n.kharon-settings .ks-table td {\n  padding: 7px 9px;\n  border-bottom: 1px solid var(--kharon-border);\n  vertical-align: top;\n}\n.kharon-settings .ks-table tbody tr {\n  cursor: pointer;\n}\n.kharon-settings .ks-table tbody tr:hover {\n  background: var(--kharon-bg-hover);\n}\n.kharon-settings .ks-table tbody tr[data-active=\"1\"] {\n  background: var(--kharon-accent-bg);\n}\n.kharon-settings .ks-table td[data-tone=fail] {\n  color: var(--kharon-status-fail);\n}\n.kharon-settings .ks-mono {\n  font-family: var(--kharon-font-mono);\n}\n.kharon-settings .ks-dim {\n  color: var(--kharon-fg-muted);\n}\n.kharon-settings .ks-empty {\n  padding: 18px 4px;\n  color: var(--kharon-fg-muted);\n  text-align: center;\n  font-size: var(--kharon-fs-sm);\n}\n.kharon-settings .ks-tree-host {\n  height: 540px;\n  border: 1px solid var(--kharon-border);\n  border-radius: var(--kharon-radius);\n  overflow: auto;\n  container-type: size;\n}\n.kharon-settings .ks-tree-note {\n  margin-top: 8px;\n  color: var(--kharon-fg-muted);\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-group {\n  border: 1px solid var(--kharon-border);\n  border-radius: var(--kharon-radius);\n  background: var(--kharon-bg-sunken);\n  overflow: hidden;\n}\n.kharon-settings .ks-group + .ks-group {\n  margin-top: 8px;\n}\n.kharon-settings .ks-group > summary {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 7px 10px;\n  cursor: pointer;\n  font: 600 var(--kharon-fs-sm)/1.3 var(--kharon-font-sans);\n  list-style: none;\n}\n.kharon-settings .ks-group > summary::-webkit-details-marker {\n  display: none;\n}\n.kharon-settings .ks-group > summary::before {\n  content: \"\\25b8\";\n  color: var(--kharon-fg-muted);\n  font-size: 10px;\n}\n.kharon-settings .ks-group[open] > summary::before {\n  content: \"\\25be\";\n}\n.kharon-settings .ks-tool {\n  display: flex;\n  align-items: flex-start;\n  gap: 8px;\n  padding: 5px 10px;\n  border-top: 1px solid var(--kharon-border);\n}\n.kharon-settings .ks-tool-name {\n  flex: 0 0 auto;\n  max-width: 46%;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font: 500 var(--kharon-fs-xs)/1.6 var(--kharon-font-mono);\n}\n.kharon-settings .ks-tool-desc {\n  flex: 1 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  color: var(--kharon-fg-muted);\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-actions {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  align-items: center;\n}\n.kharon-settings .ks-select {\n  min-width: 240px;\n  max-width: 100%;\n  padding: 4px 8px;\n  border: 1px solid var(--kharon-border-strong);\n  border-radius: var(--kharon-radius-sm);\n  background: var(--kharon-bg-surface);\n  color: var(--kharon-fg-primary);\n  font: 500 var(--kharon-fs-xs)/1.5 var(--kharon-font-sans);\n}\n.kharon-settings .ks-select:disabled {\n  opacity: 0.6;\n  cursor: not-allowed;\n}\n.kharon-settings .ks-btn {\n  padding: 4px 11px;\n  border: 1px solid var(--kharon-border-strong);\n  border-radius: var(--kharon-radius-sm);\n  background: var(--kharon-bg-surface);\n  color: var(--kharon-fg-primary);\n  font: 550 var(--kharon-fs-xs)/1.5 var(--kharon-font-sans);\n  cursor: pointer;\n  white-space: nowrap;\n  flex: 0 0 auto;\n}\n.kharon-settings .ks-btn:hover:not(:disabled) {\n  background: var(--kharon-bg-hover);\n}\n.kharon-settings .ks-btn:disabled {\n  opacity: 0.5;\n  cursor: default;\n}\n.kharon-settings .ks-btn[data-variant=danger] {\n  color: var(--kharon-status-fail);\n  border-color: color-mix(in srgb, var(--kharon-status-fail) 45%, transparent);\n}\n.kharon-settings .ks-btn[data-variant=primary] {\n  color: #ffffff;\n  border-color: transparent;\n  background: var(--kharon-cta-bg);\n}\n.kharon-settings .ks-btn[data-variant=primary]:hover:not(:disabled) {\n  background: var(--kharon-cta-bg-hover);\n}\n.kharon-settings .ks-check {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 2px 7px;\n  border: 1px solid var(--kharon-border);\n  border-radius: 999px;\n  background: var(--kharon-bg-surface);\n  font: var(--kharon-fs-xs)/1.6 var(--kharon-font-mono);\n  cursor: pointer;\n}\n.kharon-settings .ks-check input {\n  margin: 0;\n}\n.kharon-settings .ks-checks {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-top: 8px;\n}\n.kharon-settings .ks-notice {\n  margin-top: 8px;\n  color: var(--kharon-fg-muted);\n  font-size: var(--kharon-fs-xs);\n}\n.kharon-settings .ks-notice[data-tone=fail] {\n  color: var(--kharon-status-fail);\n}\n.kharon-settings .ks-notice[data-tone=ok] {\n  color: var(--kharon-status-ok);\n}\n.kharon-settings .ks-audit {\n  margin-top: 10px;\n  padding: 8px 10px;\n  border: 1px dashed var(--kharon-border);\n  border-radius: var(--kharon-radius);\n  background: var(--kharon-bg-code);\n  font: var(--kharon-fs-xs)/1.7 var(--kharon-font-mono);\n  color: var(--kharon-fg-muted);\n  max-height: 150px;\n  overflow: auto;\n}\n.kharon-settings .ks-audit-line {\n  white-space: pre-wrap;\n  word-break: break-all;\n}\n.kharon-settings .ks-row-2 {\n  display: grid;\n  grid-template-columns: 1fr 1fr;\n  gap: 12px;\n}\n.kharon-settings .ks-error {\n  padding: 10px 12px;\n  border: 1px solid color-mix(in srgb, var(--kharon-status-fail) 40%, transparent);\n  border-radius: var(--kharon-radius);\n  background: color-mix(in srgb, var(--kharon-status-fail) 8%, transparent);\n  color: var(--kharon-status-fail);\n  font-size: var(--kharon-fs-xs);\n  white-space: pre-wrap;\n}\n"
          document.head.appendChild(st)
        } catch (error) {
          console.error('[dsh-kharon-cockpit] 样式注入失败', error)
        }
      })()
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/client/entry.ts
var entry_exports = {};
__export(entry_exports, {
  KharonPane: () => KharonPane,
  KharonSettings: () => KharonSettings,
  PLUGIN_ID: () => PLUGIN_ID,
  TAB_KIND: () => TAB_KIND,
  apply: () => apply
});
module.exports = __toCommonJS(entry_exports);

// src/client/runtime.ts
var ROOT_CLASS = "kharon-cockpit";
var g = globalThis;
var activeRoot = null;
function setActiveRoot(el) {
  activeRoot = el;
}
function withSession(url) {
  const sid = typeof g.__kharonSessionId === "function" ? g.__kharonSessionId() : void 0;
  if (!sid) return url;
  const i = url.indexOf("?");
  const base = i === -1 ? url : url.slice(0, i);
  const search = i === -1 ? "" : url.slice(i);
  if (/(^|[?&])sessionId=/.test(search)) return url;
  return `${base}${search ? `${search}&` : "?"}sessionId=${encodeURIComponent(String(sid))}`;
}
if (typeof g.__kharonSessionId !== "function") g.__kharonSessionId = () => void 0;

// kharon-host:react
var R = globalThis.__KHARON_HOST_REACT__;
var react_default = R.default ?? R;
var CSSProperties = R["CSSProperties"];
var ReactNode = R["ReactNode"];
var createElement = R["createElement"];
var useCallback = R["useCallback"];
var useEffect = R["useEffect"];
var useLayoutEffect = R["useLayoutEffect"];
var useMemo = R["useMemo"];
var useRef = R["useRef"];
var useState = R["useState"];
var useSyncExternalStore = R["useSyncExternalStore"];

// src/client/api.ts
var API = "/kharon/api/";
var TIMEOUT_MS = 2e4;
var ApiError = class extends Error {
  constructor(code, message, status, hint) {
    super(message);
    __publicField(this, "code");
    __publicField(this, "status");
    __publicField(this, "hint");
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.hint = hint;
  }
};
function str(v) {
  return typeof v === "string" ? v : "";
}
async function request(path, init) {
  const method = init?.method ?? "GET";
  const ctrl = new AbortController();
  const timer2 = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  const abort = () => ctrl.abort();
  init?.signal?.addEventListener("abort", abort);
  try {
    const res = await fetch(withSession(`${API}${path}`), {
      method,
      headers: init?.body === void 0 ? void 0 : { "Content-Type": "application/json" },
      body: init?.body === void 0 ? void 0 : JSON.stringify(init.body),
      signal: ctrl.signal
    });
    const text = await res.text();
    let body = null;
    if (text !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    if (!res.ok) {
      const b = body ?? {};
      const nested = b.error !== null && typeof b.error === "object" ? b.error : null;
      throw new ApiError(
        str(nested?.code) || str(b.code) || `http-${res.status}`,
        str(nested?.message) || str(b.message) || `HTTP ${res.status}`,
        res.status,
        str(nested?.hint) || str(b.hint)
      );
    }
    return body;
  } finally {
    clearTimeout(timer2);
    init?.signal?.removeEventListener("abort", abort);
  }
}
function post(path, body, timeoutMs) {
  return request(path, { method: "POST", body, timeoutMs });
}
function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === void 0 || v === null || v === "") continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return s === "" ? "" : `?${s}`;
}
var api = {
  capabilities: () => request("capabilities"),
  projects: () => request("projects"),
  runsActive: () => request("runs/active"),
  runEvents: (run, from = 0) => request(`run-events${qs({ run, from })}`),
  plan: (opts) => request(`plan${qs({
    project: opts.project,
    steps: opts.steps?.length ? opts.steps.join(",") : void 0,
    clean: opts.clean ? "1" : void 0,
    jobs: opts.jobs,
    target: opts.target
  })}`),
  startRun: (opts) => post("run", opts, 6e4),
  cancelRun: (run, reason = "\u9762\u677F\u53D6\u6D88") => post("cancel", { run, reason }),
  // ── 串口 ────────────────────────────────────────────────────────
  serialMonitor: (after) => request(`serial/monitor${qs({ after })}`),
  serialPoll: (cursors) => request(`serial/monitor/poll${qs({
    line: cursors.line,
    byte: cursors.byte ?? 0,
    issue: cursors.issue ?? 0,
    dec: cursors.dec ?? 0,
    dir: cursors.dir ?? "all"
  })}`),
  serialAction: (action, opts) => post("serial/monitor", { action, ...opts }),
  serialWrite: (opts) => post("serial", opts, 3e4),
  serialConsole: (limit = 50) => request(`serial/console${qs({ limit })}`),
  // ── 调试 ────────────────────────────────────────────────────────
  debugSession: (debugSession) => request(`debug/session${qs({ debug_session: debugSession })}`),
  debugOpen: (project, allowWrite = false) => post("debug/session", { project, actor: "human", allow_write: allowWrite }, 6e4),
  debugClose: (debugSession) => request(`debug/session${qs({ debug_session: debugSession })}`, { method: "DELETE" }),
  debugControl: (opts) => post("debug/control", {
    action: opts.action,
    ...opts.addr === void 0 ? {} : { addr: opts.addr },
    ...opts.file === void 0 ? {} : { file: opts.file },
    ...opts.line === void 0 ? {} : { line: opts.line },
    ...opts.confirm === void 0 ? {} : { confirm: opts.confirm },
    debug_session: opts.debugSession ?? ""
  }, 45e3),
  debugRegisters: (debugSession, group = "core") => request(`debug/registers${qs({ group, debug_session: debugSession })}`),
  debugStack: (debugSession) => request(`debug/stack${qs({ debug_session: debugSession })}`),
  debugBreakpoints: (debugSession) => request(`debug/breakpoints${qs({ debug_session: debugSession })}`),
  debugBreakpointOp: (op, opts) => post("debug/breakpoints", {
    op,
    id: opts.id,
    kind: opts.kind ?? "func",
    location: opts.location,
    enabled: opts.enabled,
    debug_session: opts.debugSession ?? ""
  }),
  // ── Modbus ──────────────────────────────────────────────────────
  modbusState: (project, after = 0) => request(`modbus/state${qs({ project, after })}`),
  modbusOpen: (body) => post("modbus/open", body, 3e4),
  modbusClose: () => post("modbus/close", {}),
  modbusStart: () => post("modbus/start", {}),
  modbusStop: () => post("modbus/stop", {}),
  modbusRead: (body) => post("modbus/read", body, 3e4),
  modbusWrite: (body) => post("modbus/write", { ...body, confirm: true }, 3e4),
  // ── 工作区视图（通用 ICD：`workspaces/{id}/views/{view}`）─────────
  workspaceTree: (refresh = false) => request(`workspace/tree${refresh ? "?refresh=1" : ""}`, { timeoutMs: 4e4 }),
  /** 按需拉取一个 west 模块（import 项目自动改走钉定 commit 取；可能几十秒）。 */
  pullModule: (name) => post("workspace/modules/pull", { name }, 6e5),
  /** 装缺失的 Zephyr SDK 工具链：202 + 用 pkgJob 轮询。 */
  installToolchain: (opts) => post("workspace/tools/install", {
    toolchain: opts.toolchain,
    dir: opts.dir,
    confirm: true
  }, 3e4),
  pkgJob: (job) => request(`pkg/job${qs({ job })}`),
  kconfig: (project) => request(`workspaces/current/views/kconfig${qs({ project })}`, { timeoutMs: 4e4 }),
  devicetree: (project) => request(`workspaces/current/views/devicetree${qs({ project })}`, { timeoutMs: 4e4 }),
  footprint: (project, depth = 3) => request(`workspaces/current/views/footprint${qs({ project, depth })}`, { timeoutMs: 4e4 }),
  matrix: (group = "") => request(`matrix${qs({ group })}`),
  // ── 芯片接入（料号 → 最小工程）────────────────────────────────────
  /** 只读：料号 → board 候选（要扫 board.yml，给足 60s）。 */
  chipResolve: (model, limit = 8) => request(`chip/resolve${qs({ model, limit })}`, { timeoutMs: 6e4 }),
  /** 202 + job：建工程 + 拉环境 + 构建 + 断言（长任务，只负责拿到 job id）。 */
  chipOnboard: (opts) => post("chip/onboard", {
    model: opts.model,
    name: opts.name,
    board: opts.board,
    install_tools: opts.installTools ?? true,
    build: opts.build ?? true,
    force: opts.force === true ? true : void 0
  }, 3e4),
  chipJob: (job) => request(`chip/job${qs({ job })}`)
};
function messageOf(error) {
  if (error instanceof ApiError) return error.hint ? `${error.message}\uFF08${error.hint}\uFF09` : error.message;
  if (error instanceof Error) {
    if (error.name === "AbortError") return "\u8BF7\u6C42\u8D85\u65F6\uFF08\u5185\u6838\u53EF\u80FD\u4E0D\u5728\u6216\u6B63\u5FD9\uFF09";
    return error.message;
  }
  return String(error);
}

// src/client/event-stream.ts
var KNOWN_TOPICS = [
  "run/start",
  "run/step-enter",
  "run/step-exit",
  "run/end",
  "run/cancel",
  "proc/stdout",
  "proc/stderr",
  "proc/stdout-batch",
  "proc/exit",
  "serial/open",
  "serial/line",
  "serial/close",
  "serial/error",
  "serial/closed-loop",
  "debug/opened",
  "debug/state",
  "debug/stop",
  "debug/breakpoint",
  "debug/output",
  "debug/error",
  "debug/closed",
  "stream/overrun"
];
var EventStream = class {
  constructor(opts, sink) {
    __publicField(this, "es");
    __publicField(this, "state", "idle");
    __publicField(this, "lastSeq", 0);
    __publicField(this, "retries", 0);
    __publicField(this, "visible", true);
    __publicField(this, "disposed", false);
    __publicField(this, "retryTimer");
    __publicField(this, "run");
    __publicField(this, "maxBackoffMs");
    __publicField(this, "maxRetries");
    __publicField(this, "sink");
    this.run = opts.run;
    this.maxBackoffMs = opts.maxBackoffMs ?? 15e3;
    this.maxRetries = opts.maxRetries ?? 6;
    this.sink = sink;
    if (this.run !== null) this.connect();
  }
  getState() {
    return { state: this.state, lastSeq: this.lastSeq };
  }
  switchRun(run) {
    if (this.run === run) return;
    this.run = run;
    this.lastSeq = 0;
    this.retries = 0;
    this.disconnect();
    if (run !== null && this.visible) this.connect();
  }
  setVisible(visible) {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.disconnect();
      this.state = "idle";
      return;
    }
    if (this.run !== null && this.es === void 0) this.connect();
  }
  dispose() {
    this.disposed = true;
    if (this.retryTimer !== void 0) clearTimeout(this.retryTimer);
    this.disconnect();
  }
  connect() {
    if (this.disposed || this.run === null) return;
    this.disconnect();
    this.state = "connecting";
    const q = new URLSearchParams({ run: this.run, from: String(this.lastSeq) });
    const es = new EventSource(withSession(`/kharon/api/events?${q.toString()}`));
    this.es = es;
    es.onopen = () => {
      this.state = "open";
      this.retries = 0;
    };
    es.onmessage = (ev) => this.ingestRaw(ev.data);
    for (const topic of KNOWN_TOPICS) {
      es.addEventListener(topic, (ev) => this.ingestRaw(ev.data));
    }
    es.addEventListener("stream/closed", (ev) => {
      const data = safeJson(ev.data);
      this.state = "closed";
      this.disconnect();
      this.sink.onClosed(String(data?.reason ?? "unknown"));
    });
    es.onerror = () => {
      if (this.state === "closed" || this.disposed) return;
      this.state = "error";
      this.scheduleReconnect();
    };
  }
  ingestRaw(raw) {
    const e = safeJson(raw);
    if (e === null) return;
    const seq = Number(e.seq ?? 0);
    if (Number.isFinite(seq) && seq > 0) {
      if (seq <= this.lastSeq) return;
      this.lastSeq = seq;
    }
    this.sink.onEvent(e);
  }
  scheduleReconnect() {
    if (this.disposed || !this.visible) return;
    if (this.retries >= this.maxRetries) return;
    this.retries += 1;
    const delay = Math.min(500 * 2 ** (this.retries - 1), this.maxBackoffMs);
    if (this.retryTimer !== void 0) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = void 0;
      this.connect();
    }, delay);
  }
  disconnect() {
    if (this.es === void 0) return;
    this.es.close();
    this.es = void 0;
  }
};
function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// src/client/logs.ts
var TAIL_CAPACITY = 1500;
var lines = [];
var version = 0;
var dirty = false;
var timer;
var listeners = /* @__PURE__ */ new Set();
function emit() {
  dirty = false;
  version += 1;
  for (const l of listeners) l();
}
function notify() {
  if (dirty) return;
  dirty = true;
  if (timer !== void 0) return;
  timer = setTimeout(() => {
    timer = void 0;
    if (dirty) emit();
  }, 80);
}
function clock(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return "--:--:--";
  const d = new Date(ts * 1e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function toneOf(text) {
  const low = text.toLowerCase();
  if (low.includes("hardfault") || low.includes("hard fault") || low.includes("panic")) return "alert";
  if (low.includes(" error") || low.includes("failed") || low.includes("\u2717") || low.startsWith("error")) return "alert";
  if (low.includes("warning") || low.includes("warn") || low.includes("\u26A0")) return "warn";
  return "normal";
}
function push(line) {
  lines.push(line);
  if (lines.length > TAIL_CAPACITY) lines.splice(0, lines.length - TAIL_CAPACITY);
  notify();
}
function pushText(seq, ts, text, channel, tone) {
  if (text === "") return;
  push({ seq, t: clock(ts), text, tone: tone ?? toneOf(text), channel });
}
function ingest(event) {
  const topic = String(event.topic || "");
  const seq = Number(event.seq || 0);
  const ts = Number(event.ts || 0);
  if (topic === "proc/stdout-batch") {
    const batch = event.lines || [];
    for (const text of batch) pushText(seq, ts, String(text), "stdout");
    return;
  }
  switch (topic) {
    case "proc/stdout":
      pushText(seq, ts, String(event.line ?? event.text ?? ""), "stdout");
      return;
    case "proc/stderr":
      pushText(seq, ts, String(event.line ?? event.text ?? ""), "stderr", "alert");
      return;
    case "proc/exit":
      pushText(seq, ts, `\u8FDB\u7A0B\u9000\u51FA rc=${String(event.rc ?? "?")}`, "proc", Number(event.rc) === 0 ? "dim" : "alert");
      return;
    case "serial/line":
      pushText(seq, ts, String(event.line ?? event.text ?? ""), "serial");
      return;
    case "serial/closed-loop":
      pushText(
        seq,
        ts,
        `\u95ED\u73AF\u5224\u5B9A\uFF1A${String(event.verdict || "?")}\uFF08${String(event.rule || "")}\uFF09`,
        "serial",
        String(event.verdict) === "ok" ? "ok" : "warn"
      );
      return;
    case "run/step-enter":
      pushText(seq, ts, `\u25B6 ${String(event.step || "?")}`, "run", "dim");
      return;
    case "run/step-exit":
      pushText(
        seq,
        ts,
        `${event.ok ? "\u2713" : "\u2717"} ${String(event.step || "?")} \xB7 ${String(event.detail || "")}`,
        "run",
        event.ok ? "ok" : "alert"
      );
      return;
    case "run/end":
      pushText(
        seq,
        ts,
        `run \u7ED3\u675F \xB7 ${String(event.verdict || (event.ok ? "ok" : "failed"))}`,
        "run",
        event.ok ? "ok" : "alert"
      );
      return;
    case "run/cancel":
      pushText(seq, ts, "run \u5DF2\u53D6\u6D88", "run", "warn");
      return;
    case "stream/overrun":
      pushText(
        seq,
        ts,
        `\u26A0 \u670D\u52A1\u7AEF\u80CC\u538B\u4E22\u5F03 ${String(event.dropped ?? "?")} \u6761\uFF08${String(event.topic_scope || "*")}\uFF09`,
        "run",
        "warn"
      );
      return;
    case "stream/closed":
      pushText(seq, ts, `\u6D41\u5DF2\u5173\u95ED \xB7 ${String(event.reason || "unknown")}`, "run", "dim");
      return;
    default:
      return;
  }
}
function getLines() {
  return lines;
}
function clearLogs() {
  if (lines.length === 0) return;
  lines.length = 0;
  emit();
}
function useLogVersion() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version
  );
}

// src/client/run-store.ts
var IDLE = {
  run: null,
  project: "",
  steps: [],
  actor: null,
  status: "idle",
  startedAt: null,
  endedAt: null,
  lastSeq: 0,
  currentStep: null,
  overrun: 0,
  overrunScope: "",
  lastBuild: null
};
function patch(s, p) {
  return { ...s, ...p };
}
function setStep(s, id, p) {
  let hit = false;
  const steps = s.steps.map((v) => {
    if (v.id !== id) return v;
    hit = true;
    return { ...v, ...p };
  });
  return hit ? patch(s, { steps }) : s;
}
function reduce(s, e) {
  const topic = String(e.topic || "");
  const seq = Number(e.seq || 0);
  if (topic.startsWith("proc/") || topic.startsWith("serial/") || topic.startsWith("debug/")) {
    return seq > s.lastSeq ? patch(s, { lastSeq: seq }) : s;
  }
  switch (topic) {
    case "run/start": {
      const declared = e.steps || [];
      return {
        ...IDLE,
        run: String(e.run),
        project: String(e.project || ""),
        actor: String(e.actor || "agent"),
        status: "running",
        startedAt: Number(e.ts) || null,
        lastSeq: seq,
        steps: declared.map((id, index) => ({
          id,
          index,
          state: "pending",
          detail: "",
          duration_s: 0
        }))
      };
    }
    case "run/step-enter":
      return patch(setStep(s, String(e.step || ""), { state: "running" }), {
        currentStep: String(e.step || ""),
        lastSeq: seq
      });
    case "run/step-exit": {
      const id = String(e.step || "");
      const ok = Boolean(e.ok);
      const result = e;
      const state = ok ? String(e.verdict || "") === "inconclusive" ? "inconclusive" : "ok" : "failed";
      const next = setStep(s, id, {
        state,
        detail: String(e.detail || ""),
        duration_s: Number(e.duration_s || 0),
        result
      });
      return patch(next, {
        currentStep: next.currentStep === id ? null : next.currentStep,
        lastSeq: seq,
        lastBuild: id === "build" ? result : next.lastBuild
      });
    }
    case "run/end": {
      const verdict = String(e.verdict || "");
      return patch(s, {
        status: verdict === "inconclusive" ? "inconclusive" : verdict === "failed" ? "failed" : e.ok ? "ok" : "failed",
        endedAt: Number(e.ts) || null,
        lastSeq: seq,
        currentStep: null,
        steps: s.steps.map((v) => v.state === "pending" ? { ...v, state: "skipped" } : v)
      });
    }
    case "run/cancel":
      return patch(s, {
        status: "cancelled",
        endedAt: Number(e.ts) || null,
        lastSeq: seq,
        currentStep: null,
        steps: s.steps.map((v) => v.state === "running" || v.state === "pending" ? { ...v, state: "cancelled" } : v)
      });
    case "stream/overrun":
      return patch(s, {
        lastSeq: seq > s.lastSeq ? seq : s.lastSeq,
        overrun: Math.max(s.overrun, Number(e.dropped || 0)),
        overrunScope: String(e.topic_scope || "") || s.overrunScope
      });
    default:
      return s;
  }
}
function markStreamClosed(s, reason) {
  if (s.status !== "running") return s;
  return patch(s, {
    status: "failed",
    endedAt: Date.now() / 1e3,
    currentStep: null,
    steps: s.steps.map((v) => v.state === "running" || v.state === "pending" ? { ...v, state: "failed", detail: v.detail || `\u6D41\u5DF2\u5173\u95ED\uFF08${reason}\uFF09\uFF0C\u672A\u89C1\u6536\u5C3E\u4E8B\u4EF6` } : v)
  });
}
var snapshot = IDLE;
var listeners2 = /* @__PURE__ */ new Set();
function emit2() {
  for (const l of listeners2) l();
}
function applyEvent(e) {
  const next = reduce(snapshot, e);
  if (next === snapshot) return;
  snapshot = next;
  emit2();
}
function resetRun() {
  if (snapshot === IDLE) return;
  snapshot = IDLE;
  emit2();
}
function applyClosed(reason) {
  const next = markStreamClosed(snapshot, reason);
  if (next === snapshot) return;
  snapshot = next;
  emit2();
}
function getRunSnapshot() {
  return snapshot;
}
function useRun() {
  return useSyncExternalStore(
    (l) => {
      listeners2.add(l);
      return () => listeners2.delete(l);
    },
    getRunSnapshot,
    getRunSnapshot
  );
}

// src/client/theme.ts
var ANSI_DARK = [
  ["black", "#4a4842"],
  ["red", "#ef8b8a"],
  ["green", "#a5d16b"],
  ["yellow", "#f6c667"],
  ["blue", "#7fb4e8"],
  ["magenta", "#d9a0e8"],
  ["cyan", "#6fd3e8"],
  ["white", "#c8c5bc"],
  ["bright-black", "#8e8b83"],
  ["bright-red", "#ff9f9e"],
  ["bright-green", "#c2e58f"],
  ["bright-yellow", "#ffd98a"],
  ["bright-blue", "#a5ccf4"],
  ["bright-magenta", "#eabcf5"],
  ["bright-cyan", "#9ee4f2"],
  ["bright-white", "#f2f0ea"]
];
var ANSI_LIGHT = [
  ["black", "#3b3b38"],
  ["red", "#c0392b"],
  ["green", "#2e7d32"],
  ["yellow", "#9a6700"],
  ["blue", "#185fa5"],
  ["magenta", "#8e3fa8"],
  ["cyan", "#0e7490"],
  ["white", "#6b6b6b"],
  ["bright-black", "#6b6b6b"],
  ["bright-red", "#e24b4a"],
  ["bright-green", "#4c9a2a"],
  ["bright-yellow", "#b3701a"],
  ["bright-blue", "#378add"],
  ["bright-magenta", "#b060cc"],
  ["bright-cyan", "#0891b2"],
  ["bright-white", "#1a1a1a"]
];
var ansiVars = (pairs) => pairs.map(([n, v]) => `  --kharon-ansi-${n}: ${v};`).join("\n");
var THEME_CSS = `.kharon-root,
.kharon-settings {
  /* \u9762 */
  --kharon-bg-canvas: var(--dsw-alias-bg-base, #ffffff);
  --kharon-bg-surface: var(--dsw-alias-bg-layer-1, #f7f7f5);
  --kharon-bg-raised: var(--dsw-alias-bg-layer-2, #efefec);
  --kharon-bg-code: var(--dsw-alias-bg-layer-2, #efefec);
  --kharon-bg-overlay: var(--dsw-alias-bg-overlay, #ffffff);
  /* \u7EBF */
  --kharon-border: var(--dsw-alias-border-l1, #e3e3df);
  --kharon-border-strong: var(--dsw-alias-border-l2, #cfcfc9);
  /* \u5B57 */
  --kharon-fg-primary: var(--dsw-alias-label-primary, #1f1f1c);
  --kharon-fg-secondary: var(--dsw-alias-label-secondary, #4a4a45);
  --kharon-fg-muted: var(--dsw-alias-label-tertiary, #7a7a72);
  --kharon-fg-faint: var(--dsw-alias-label-caption, #9a9a92);
  --kharon-fg-dimmed: var(--dsw-alias-label-dimmed, #b6b6ae);
  /* \u6001 */
  --kharon-status-ok: var(--dsw-alias-state-success-primary, #2e7d32);
  --kharon-status-fail: var(--dsw-alias-state-error-primary, #c0392b);
  --kharon-status-run: var(--dsw-alias-state-warn-primary, #b3701a);
  --kharon-status-idle: var(--dsw-alias-state-idle-primary, #9a9a92);
  --kharon-accent: var(--dsw-alias-brand-primary, #185fa5);
  /* \u4E3B\u6309\u94AE\uFF1A\u58C1\u7EB8\u900F\u660E\u4E3B\u9898\u4E0B\u54C1\u724C\u586B\u5145\u4F1A\u53D8\u9ED1\u5757\uFF0C\u6539\u4E3A\u63CF\u8FB9\u5F3A\u8C03 */
  --kharon-btn-bg: var(--dsw-alias-interactive-bg-hover-accent, rgba(24, 95, 165, 0.08));
  --kharon-btn-fg: var(--dsw-alias-label-primary, #1f1f1c);
  --kharon-btn-border: var(--dsw-alias-brand-primary, #185fa5);
  /* \u5B57\u4F53 */
  --kharon-font-sans: var(--dsh-font-family-default, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif);
  --kharon-font-mono: var(--dsh-font-family-code-default, ui-monospace, Consolas, "Cascadia Mono", monospace);
  --kharon-fs-xs: 11px;
  --kharon-fs-sm: 12px;
  --kharon-fs-md: 12px;
  --kharon-fs-lg: 14px;
  /* \u51E0\u4F55 */
  --kharon-space-1: 4px;
  --kharon-space-2: 8px;
  --kharon-space-3: 12px;
  --kharon-space-4: 16px;
  --kharon-radius-sm: 4px;
  --kharon-radius: 8px;
  --kharon-radius-lg: 10px;
  --kharon-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.08);
  /* \u6D3E\u751F\u9762\uFF08\u8BBE\u7F6E\u9875\u7684\u5361\u7247\u5934/\u60AC\u505C/\u5F3A\u8C03\u5E95\uFF09 */
  --kharon-header-grad: linear-gradient(180deg, var(--dsw-alias-bg-layer-1, #f7f7f5), var(--dsw-alias-bg-layer-2, #efefec));
  --kharon-bg-sunken: var(--dsw-alias-bg-base, #ffffff);
  --kharon-bg-hover: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
  --kharon-accent-bg: var(--dsw-alias-interactive-bg-hover-accent, rgba(24, 95, 165, 0.08));
  --kharon-accent-grad: linear-gradient(180deg, var(--kharon-accent), var(--kharon-accent));
  --kharon-fg-inverse: var(--dsw-alias-label-primary-inverse, #ffffff);
  /* \u4E3B\u6309\u94AE\u586B\u5145\uFF1A**\u4E0D\u80FD\u7528** brand-primary \u2014\u2014 \u5BBF\u4E3B\u6DF1\u8272\u4E3B\u9898\u628A\u5B83\u7ED1\u6210\u8FD1\u767D
     \uFF08\u89C1 dsh-client-ui-dockkit \u7684\u6CE8\u91CA\uFF09\uFF0C\u767D\u5E95\u914D\u767D\u5B57\u7B49\u4E8E\u9690\u5F62\u6309\u94AE\u3002 */
  --kharon-cta-bg: #2f6fb0;
  --kharon-cta-bg-hover: #3a7fc8;
${ansiVars(ANSI_DARK)}
}

.kharon-root[data-kharon-scheme="light"],
.kharon-settings[data-kharon-scheme="light"] {
${ansiVars(ANSI_LIGHT)}
}
`;
function ensureThemeStyle() {
  if (typeof document === "undefined") return;
  if (document.querySelector("style[data-kharon-theme]") !== null) return;
  const el = document.createElement("style");
  el.setAttribute("data-plugin", "dsh-kharon-cockpit");
  el.setAttribute("data-kharon-theme", "1");
  el.textContent = THEME_CSS;
  document.head.appendChild(el);
}
function currentScheme() {
  if (typeof document === "undefined" || !document.documentElement) return "dark";
  const attr = document.documentElement.getAttribute("data-theme") || document.documentElement.getAttribute("data-color-scheme") || "";
  if (attr.toLowerCase().includes("light")) return "light";
  if (attr.toLowerCase().includes("dark")) return "dark";
  if (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches) return "light";
  return "dark";
}

// kharon-host:react/jsx-runtime
var R2 = globalThis.__KHARON_HOST_REACT__;
var Fragment = R2.Fragment;
function jsx(type, props, key) {
  return key === void 0 ? R2.createElement(type, props) : R2.createElement(type, Object.assign({}, props, { key }));
}
var jsxs = jsx;

// src/client/ui.tsx
var TONE = {
  ok: "var(--kharon-status-ok)",
  fail: "var(--kharon-status-fail)",
  warn: "var(--kharon-status-run)",
  idle: "var(--kharon-status-idle)",
  accent: "var(--kharon-accent)"
};
function Dot({ tone }) {
  return /* @__PURE__ */ jsx(
    "span",
    {
      "aria-hidden": "true",
      style: {
        display: "inline-block",
        width: 7,
        height: 7,
        borderRadius: "50%",
        background: TONE[tone] ?? TONE.idle,
        flex: "0 0 auto"
      }
    }
  );
}
function Tag({ tone, children }) {
  const color = tone ? TONE[tone] ?? "var(--kharon-fg-muted)" : "var(--kharon-fg-muted)";
  return /* @__PURE__ */ jsx(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "0 5px",
        height: 16,
        borderRadius: "var(--kharon-radius-sm)",
        border: `1px solid ${tone ? color : "var(--kharon-border)"}`,
        color,
        fontSize: 10,
        lineHeight: "16px",
        whiteSpace: "nowrap"
      },
      children
    }
  );
}
function Btn(props) {
  const { primary, danger, disabled, compact } = props;
  return /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      title: props.title,
      disabled,
      onClick: props.onClick,
      style: {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        height: compact ? 20 : 24,
        padding: compact ? "0 6px" : "0 9px",
        borderRadius: "var(--kharon-radius-sm)",
        border: `1px solid ${primary && !disabled ? "var(--kharon-btn-border)" : "var(--kharon-border)"}`,
        background: primary && !disabled ? "var(--kharon-btn-bg)" : "transparent",
        color: disabled ? "var(--kharon-fg-dimmed)" : danger ? "var(--kharon-status-fail)" : primary ? "var(--kharon-btn-fg)" : "var(--kharon-fg-secondary)",
        fontFamily: "var(--kharon-font-sans)",
        fontSize: "var(--kharon-fs-xs)",
        cursor: disabled ? "not-allowed" : "pointer",
        whiteSpace: "nowrap",
        ...props.style
      },
      children: props.children
    }
  );
}
function Section(props) {
  return /* @__PURE__ */ jsxs(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        flex: props.grow ? "1 1 auto" : "0 0 auto",
        minHeight: 0,
        borderTop: "1px solid var(--kharon-border)"
      },
      children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 24,
              padding: "0 8px",
              flex: "0 0 auto",
              background: "var(--kharon-bg-surface)"
            },
            children: [
              /* @__PURE__ */ jsx("span", { style: { fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-muted)" }, children: props.title }),
              /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
              props.actions
            ]
          }
        ),
        /* @__PURE__ */ jsx(
          "div",
          {
            style: {
              flex: "1 1 auto",
              minHeight: 0,
              padding: props.pad === false ? 0 : "6px 8px",
              overflow: "auto"
            },
            children: props.children
          }
        )
      ]
    }
  );
}
function Empty({ text }) {
  return /* @__PURE__ */ jsx("div", { style: { padding: "10px 8px", fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-muted)", lineHeight: 1.6 }, children: text });
}
function Bar({ pct, tone }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return /* @__PURE__ */ jsx(
    "div",
    {
      style: {
        position: "relative",
        height: 5,
        flex: "1 1 auto",
        minWidth: 40,
        background: "var(--kharon-bg-raised)",
        borderRadius: 3,
        overflow: "hidden"
      },
      children: /* @__PURE__ */ jsx(
        "div",
        {
          style: {
            position: "absolute",
            inset: "0 auto 0 0",
            width: `${v}%`,
            background: tone ?? (v > 92 ? "var(--kharon-status-fail)" : v > 75 ? "var(--kharon-status-run)" : "var(--kharon-accent)"),
            borderRadius: 3
          }
        }
      )
    }
  );
}
function fmtDur(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "\u2014";
  if (sec < 60) return `${sec.toFixed(2)}s`;
  return `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s`;
}

// src/client/components/ChipPane.tsx
var POLL_MS = 500;
var inputStyle = {
  height: 22,
  padding: "0 6px",
  borderRadius: "var(--kharon-radius-sm)",
  border: "1px solid var(--kharon-border)",
  background: "var(--kharon-bg-code)",
  color: "var(--kharon-fg-primary)",
  fontSize: "var(--kharon-fs-xs)",
  minWidth: 0
};
function ChipPane(props) {
  const { active, onProjectCreated } = props;
  const [model, setModel] = useState("");
  const [resolved, setResolved] = useState(null);
  const [board, setBoard] = useState("");
  const [name, setName] = useState("");
  const [installTools, setInstallTools] = useState(true);
  const [doBuild, setDoBuild] = useState(true);
  const [jobId, setJobId] = useState("");
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const doneRef = useRef(false);
  const resolve = useCallback(async () => {
    const m = model.trim();
    if (m === "") {
      setError("\u5148\u586B\u4E00\u4E2A\u82AF\u7247\u578B\u53F7\uFF08\u5982 STM32F401RET6 / nRF52840 / ESP32-S3\uFF09");
      return;
    }
    setBusy(true);
    setError("");
    setJob(null);
    setJobId("");
    try {
      const rv = await api.chipResolve(m);
      setResolved(rv);
      setBoard(rv.best?.board ?? "");
      if (!rv.known) setError(rv.suggestion ?? "\u8FD9\u4E2A\u578B\u53F7\u89E3\u6790\u4E0D\u5230 board");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }, [model]);
  const start = useCallback(async () => {
    const m = model.trim();
    if (m === "") return;
    setBusy(true);
    setError("");
    doneRef.current = false;
    try {
      const started = await api.chipOnboard({
        model: m,
        name: name.trim() === "" ? void 0 : name.trim(),
        board: board === "" ? void 0 : board,
        installTools,
        build: doBuild
      });
      setJobId(String(started.id));
      setJob(null);
    } catch (err) {
      setBusy(false);
      setError(messageOf(err));
    }
  }, [model, name, board, installTools, doBuild]);
  useEffect(() => {
    if (jobId === "" || !active) return;
    let alive = true;
    const tick = async () => {
      try {
        const snap = await api.chipJob(jobId);
        if (!alive) return;
        setJob(snap);
        if (snap.state === "ok" || snap.state === "failed") {
          doneRef.current = true;
          setBusy(false);
          if (snap.state === "failed") setError(snap.error ?? "\u63A5\u5165\u5931\u8D25");
          const created = snap.result?.project;
          if (snap.state === "ok" && typeof created === "string" && created !== "") {
            onProjectCreated(created);
          }
        }
      } catch (err) {
        if (!alive) return;
        doneRef.current = true;
        setBusy(false);
        setError(messageOf(err));
      }
    };
    void tick();
    const id = window.setInterval(() => {
      if (!doneRef.current) void tick();
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [jobId, active, onProjectCreated]);
  const result = job?.result ?? null;
  const ver = result?.verify ?? null;
  const logs = job?.log ?? [];
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, padding: "6px 8px", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: model,
          placeholder: "\u82AF\u7247\u578B\u53F7\uFF1ASTM32F401RET6 / nRF52840 / ESP32-S3",
          onChange: (e) => setModel(String(e.target.value)),
          onKeyDown: (e) => {
            if (e.key === "Enter") void resolve();
          },
          style: { ...inputStyle, flex: "1 1 auto" }
        }
      ),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void resolve(), children: busy ? "\u89E3\u6790\u2026" : "\u89E3\u6790" })
    ] }),
    error !== "" ? /* @__PURE__ */ jsxs(
      "div",
      {
        role: "alert",
        style: {
          display: "flex",
          gap: 6,
          alignItems: "center",
          padding: "3px 8px",
          flex: "0 0 auto",
          borderBottom: "1px solid var(--kharon-border)",
          color: "var(--kharon-status-fail)",
          fontSize: "var(--kharon-fs-xs)"
        },
        children: [
          /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", wordBreak: "break-word" }, children: error }),
          /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => setError(""), children: "\xD7" })
        ]
      }
    ) : null,
    /* @__PURE__ */ jsx("div", { style: { flex: "1 1 auto", minHeight: 0, overflow: "auto" }, children: resolved === null ? /* @__PURE__ */ jsx(Empty, { text: "\u8F93\u5165\u578B\u53F7\u540E\u70B9\u300C\u89E3\u6790\u300D\uFF1A\u5185\u6838\u4F1A\u6309\u6599\u53F7\u89C4\u5219\u5F52\u4E00\u5230 SoC\uFF0C\u518D\u4ECE board.yml \u7684 soc \u4E8B\u5B9E\u53CD\u67E5\u5019\u9009\u677F\u3002\n\u6574\u4E2A\u8FC7\u7A0B\u53EA\u8BFB\uFF0C\u4E0D\u5199\u76D8\u3002" }) : /* @__PURE__ */ jsxs("div", { style: { padding: "6px 8px" }, children: [
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }, children: [
        /* @__PURE__ */ jsx(Tag, { tone: resolved.known ? "ok" : "fail", children: resolved.known ? "\u5DF2\u8BC6\u522B" : "\u672A\u8BC6\u522B" }),
        /* @__PURE__ */ jsx(Tag, { children: resolved.soc || "\u65E0 SoC" }),
        /* @__PURE__ */ jsx(Tag, { children: resolved.vendor || "\u901A\u7528\u5F52\u4E00" }),
        /* @__PURE__ */ jsxs("span", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
          resolved.boards.length,
          "/",
          resolved.board_count,
          " \u5019\u9009"
        ] })
      ] }),
      resolved.notes.map((n) => /* @__PURE__ */ jsxs("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", lineHeight: 1.6 }, children: [
        "\xB7 ",
        n
      ] }, n)),
      /* @__PURE__ */ jsx("div", { style: { marginTop: 6 }, children: resolved.boards.map((c) => {
        const on = c.board === board;
        return /* @__PURE__ */ jsxs(
          "div",
          {
            onClick: () => setBoard(c.board),
            style: {
              cursor: "pointer",
              padding: "4px 6px",
              borderBottom: "1px solid var(--kharon-border)",
              borderLeft: `2px solid ${on ? "var(--kharon-accent)" : "transparent"}`,
              background: on ? "var(--kharon-bg-raised)" : "transparent"
            },
            children: [
              /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }, children: [
                /* @__PURE__ */ jsx(Dot, { tone: on ? "accent" : "idle" }),
                /* @__PURE__ */ jsx("span", { style: { fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-primary)", fontWeight: on ? 600 : 400 }, children: c.board }),
                c.adapted ? /* @__PURE__ */ jsx(Tag, { tone: "ok", children: "\u5DF2\u9002\u914D" }) : null,
                /* @__PURE__ */ jsx(Tag, { children: c.soc }),
                /* @__PURE__ */ jsxs("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
                  c.runner || "\u65E0 runner",
                  " \xB7 flash ",
                  c.flash_kb,
                  "KB / ram ",
                  c.ram_kb,
                  "KB"
                ] })
              ] }),
              on ? /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", marginTop: 2 }, children: c.reasons.slice(0, 3).join("\uFF1B") || "\u65E0\u989D\u5916\u7406\u7531" }) : null
            ]
          },
          c.board
        );
      }) }),
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 8 }, children: [
        /* @__PURE__ */ jsx(
          "input",
          {
            value: name,
            placeholder: "\u5DE5\u7A0B\u540D\uFF08\u53EF\u7A7A\uFF0C\u9ED8\u8BA4\u7531\u578B\u53F7\u63A8\u5BFC\uFF09",
            onChange: (e) => setName(String(e.target.value)),
            style: { ...inputStyle, flex: "1 1 140px" }
          }
        ),
        /* @__PURE__ */ jsxs("label", { style: { display: "flex", gap: 4, alignItems: "center", fontSize: 10, color: "var(--kharon-fg-secondary)" }, children: [
          /* @__PURE__ */ jsx("input", { type: "checkbox", checked: installTools, onChange: (e) => setInstallTools(Boolean(e.target.checked)) }),
          "\u7F3A\u73AF\u5883\u5C31\u62C9"
        ] }),
        /* @__PURE__ */ jsxs("label", { style: { display: "flex", gap: 4, alignItems: "center", fontSize: 10, color: "var(--kharon-fg-secondary)" }, children: [
          /* @__PURE__ */ jsx("input", { type: "checkbox", checked: doBuild, onChange: (e) => setDoBuild(Boolean(e.target.checked)) }),
          "\u6784\u5EFA\u5E76\u65AD\u8A00"
        ] }),
        /* @__PURE__ */ jsx(
          Btn,
          {
            compact: true,
            primary: true,
            disabled: busy || board === "" || !resolved.known,
            onClick: () => void start(),
            children: busy ? "\u63A5\u5165\u4E2D\u2026" : "\u4E00\u952E\u63A5\u5165"
          }
        )
      ] })
    ] }) }),
    job !== null ? /* @__PURE__ */ jsxs("div", { style: { flex: "0 0 auto", borderTop: "1px solid var(--kharon-border)", maxHeight: "45%", display: "flex", flexDirection: "column" }, children: [
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, alignItems: "center", padding: "4px 8px", flex: "0 0 auto" }, children: [
        /* @__PURE__ */ jsx(Dot, { tone: job.state === "ok" ? "ok" : job.state === "failed" ? "fail" : "warn" }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-primary)" }, children: job.state === "ok" ? "\u5B8C\u6210" : job.state === "failed" ? "\u5931\u8D25" : job.stage }),
        /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
        result?.project ? /* @__PURE__ */ jsx(Tag, { tone: "ok", children: result.project }) : null,
        ver ? /* @__PURE__ */ jsx(Tag, { tone: ver.ok ? "ok" : "fail", children: ver.ok ? "\u65AD\u8A00\u5168\u8FC7" : "\u65AD\u8A00\u672A\u8FC7" }) : null
      ] }),
      ver ? /* @__PURE__ */ jsx("div", { style: { padding: "0 8px 4px", flex: "0 0 auto" }, children: ver.checks.map((c) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, fontSize: 10, color: c.ok ? "var(--kharon-fg-secondary)" : "var(--kharon-status-fail)" }, children: [
        /* @__PURE__ */ jsx("span", { style: { width: 10 }, children: c.ok ? "\u2713" : "\u2717" }),
        /* @__PURE__ */ jsx("span", { style: { fontFamily: "var(--kharon-font-mono)", minWidth: 128 }, children: c.name }),
        /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", wordBreak: "break-word" }, children: c.detail })
      ] }, c.name)) }) : null,
      /* @__PURE__ */ jsx("div", { style: { flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: "0 8px 6px" }, children: logs.slice(-40).map((line, i) => /* @__PURE__ */ jsx(
        "div",
        {
          style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-muted)", whiteSpace: "pre-wrap", wordBreak: "break-word" },
          children: line
        },
        `${i}-${line.slice(0, 12)}`
      )) })
    ] }) : null
  ] });
}

// src/client/components/Sunburst.tsx
function layoutSegments(root, maxDepth) {
  const out = [];
  let idx = 0;
  const walk = (node, a0, a1, depth, key) => {
    if (depth >= maxDepth) return;
    const kids = node.children ?? [];
    if (kids.length === 0) return;
    const sum = kids.reduce((acc, k) => acc + (k.size || 0), 0);
    const total = Math.max(node.size || 0, sum) || 1;
    const per = (a1 - a0) / total;
    let cur = a0;
    for (const kid of kids) {
      const span = (kid.size || 0) * per;
      const kk = `${key}/${kid.name}`;
      out.push({
        a0: cur,
        a1: cur + span,
        depth,
        name: kid.name,
        size: kid.size || 0,
        key: kk,
        idx: idx++,
        leaf: (kid.children ?? []).length === 0,
        node: kid
      });
      walk(kid, cur, cur + span, depth + 1, kk);
      cur += span;
    }
    if (sum < total - 1) {
      out.push({ a0: cur, a1, depth, name: "(\u672A\u5F52\u56E0)", size: total - sum, key: `${key}/(\u672A\u5F52\u56E0)`, idx: idx++, ghost: true });
    }
  };
  walk(root, 0, Math.PI * 2, 0, "");
  return out;
}
function arcPath(cx, cy, r0, r1, a0, a1) {
  const span = a1 - a0;
  const aEnd = span >= Math.PI * 2 - 1e-6 ? a1 - 1e-6 : a1;
  const large = aEnd - a0 > Math.PI ? 1 : 0;
  const px = (r, a) => cx + r * Math.cos(a);
  const py = (r, a) => cy + r * Math.sin(a);
  return [
    `M ${px(r0, a0).toFixed(2)} ${py(r0, a0).toFixed(2)}`,
    `L ${px(r1, a0).toFixed(2)} ${py(r1, a0).toFixed(2)}`,
    `A ${r1} ${r1} 0 ${large} 1 ${px(r1, aEnd).toFixed(2)} ${py(r1, aEnd).toFixed(2)}`,
    `L ${px(r0, aEnd).toFixed(2)} ${py(r0, aEnd).toFixed(2)}`,
    `A ${r0} ${r0} 0 ${large} 0 ${px(r0, a0).toFixed(2)} ${py(r0, a0).toFixed(2)}`,
    "Z"
  ].join(" ");
}
function segFill(seg) {
  if (seg.ghost) return "var(--kharon-border)";
  const hue = seg.idx * 137.508 % 360;
  const light = Math.max(34, 62 - seg.depth * 7);
  const sat = Math.max(26, 58 - seg.depth * 7);
  return `hsl(${hue.toFixed(0)}, ${sat}%, ${light}%)`;
}
function human(n) {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n >= 1024 * 1024) return `${(n / 1048576).toFixed(2)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}
function Sunburst({ root, maxDepth = 3, size = 240 }) {
  const [hover, setHover] = useState(null);
  const segs = useMemo(() => layoutSegments(root, maxDepth), [root, maxDepth]);
  const c = size / 2;
  const rMax = size / 2 - 10;
  const ring = rMax / maxDepth;
  const total = root.size || 1;
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }, children: [
    /* @__PURE__ */ jsxs("svg", { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": "\u5185\u5B58\u7528\u91CF\u65ED\u65E5\u56FE", children: [
      segs.map((seg) => /* @__PURE__ */ jsx(
        "path",
        {
          d: arcPath(c, c, seg.depth * ring, seg.leaf ? rMax : (seg.depth + 1) * ring - 0.8, seg.a0, seg.a1),
          fill: segFill(seg),
          fillOpacity: hover !== null && hover.key !== seg.key ? 0.4 : 0.92,
          stroke: "var(--kharon-bg-canvas)",
          strokeWidth: 0.6,
          onMouseEnter: () => setHover(seg),
          onMouseLeave: () => setHover(null),
          children: /* @__PURE__ */ jsx("title", { children: `${seg.name} \xB7 ${human(seg.size)}\uFF08${(seg.size / total * 100).toFixed(2)}%\uFF09` })
        },
        seg.key
      )),
      /* @__PURE__ */ jsx("text", { x: c, y: c - 3, textAnchor: "middle", style: { fill: "var(--kharon-fg-primary)", fontSize: 11 }, children: human(total) }),
      /* @__PURE__ */ jsx("text", { x: c, y: c + 12, textAnchor: "middle", style: { fill: "var(--kharon-fg-muted)", fontSize: 9 }, children: hover !== null ? `${(hover.size / total * 100).toFixed(1)}%` : "\u603B\u91CF" })
    ] }),
    /* @__PURE__ */ jsx("div", { style: { height: 14, fontSize: 10, color: "var(--kharon-fg-muted)", textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: size }, children: hover !== null ? `${hover.name} \xB7 ${human(hover.size)}` : "\u60AC\u505C\u6247\u533A\u770B\u660E\u7EC6" })
  ] });
}

// src/client/components/WorkspaceTreeView.tsx
var STATUS_COLOR = {
  ok: "var(--kharon-status-ok)",
  active: "var(--kharon-accent)",
  overlay: "var(--kharon-status-run)",
  missing: "var(--kharon-status-fail)",
  idle: "var(--kharon-fg-dimmed)"
};
var TRUNK = "color-mix(in srgb, var(--kharon-accent) 46%, var(--kharon-border-strong))";
var TICK = "color-mix(in srgb, var(--kharon-accent) 32%, var(--kharon-border-strong))";
var ZOOM_MIN = 0.6;
var ZOOM_MAX = 1.6;
var ZOOM_STEP = 0.1;
var LANE_MAX_H = 300;
function clampZoom(v) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(v * 100) / 100));
}
function showFactsOf(node) {
  const facts = node.facts ?? [];
  if (facts.length === 0) return false;
  return node.kind !== "product" && node.kind !== "target" && node.kind !== "module" && node.kind !== "vendor" && node.kind !== "family" && node.kind !== "projects";
}
function WorkspaceTreeView(props) {
  const [self, setSelf] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [openSet, setOpenSet] = useState(/* @__PURE__ */ new Set());
  const [zoom, setZoom] = useState(1);
  const seeded = useRef(false);
  const wrapRef = useRef(null);
  const data = props.data === void 0 ? self : props.data;
  const load = async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      setSelf(await api.workspaceTree(refresh));
      props.onRefresh?.();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (props.data !== void 0 || self !== null) return;
    void load();
  }, [props.data]);
  useEffect(() => {
    if (data === null || seeded.current) return;
    seeded.current = true;
    const ids = /* @__PURE__ */ new Set();
    (data.tree ?? []).forEach((n) => {
      if ((n.children ?? []).length > 0) ids.add(n.id);
      (n.children ?? []).forEach((c) => {
        if ((c.children ?? []).length > 0) ids.add(c.id);
      });
    });
    setOpenSet(ids);
  }, [data]);
  const toggle = (id) => {
    setOpenSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  useEffect(() => {
    const el = wrapRef.current;
    if (el === null) return;
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [data]);
  const fitWidth = () => {
    const el = wrapRef.current;
    if (el === null) return;
    setZoom(1);
    requestAnimationFrame(() => {
      const need = Math.max(1, el.scrollWidth);
      if (need <= el.clientWidth) return;
      setZoom(clampZoom(el.clientWidth / need));
    });
  };
  if (error !== "") {
    return /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-status-fail)", padding: 6 }, children: error });
  }
  if (data === null) {
    return /* @__PURE__ */ jsx(Empty, { text: loading ? "\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u533A\u6811\u2026" : "\u5DE5\u4F5C\u533A\u6811\u4E3A\u7A7A\u3002" });
  }
  const lanes = data.tree ?? [];
  return /* @__PURE__ */ jsxs("div", { ref: wrapRef, style: { display: "flex", flexDirection: "column", gap: 4 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }, children: [
      /* @__PURE__ */ jsxs(
        "span",
        {
          style: {
            flex: "1 1 auto",
            minWidth: 0,
            fontSize: 9.5,
            color: "var(--kharon-fg-muted)",
            fontFamily: "var(--kharon-font-mono)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          },
          title: data.root?.path ?? "",
          children: [
            data.root?.path ?? data.root?.label ?? "",
            data.root?.version ? ` \xB7 ${data.root.version}` : ""
          ]
        }
      ),
      /* @__PURE__ */ jsxs(
        "div",
        {
          role: "group",
          "aria-label": "\u7F29\u653E",
          title: "\u7F29\u653E\uFF08Ctrl + \u6EDA\u8F6E\u540C\u6837\u751F\u6548\uFF09",
          style: {
            display: "flex",
            alignItems: "center",
            gap: 1,
            flex: "0 0 auto",
            height: 18,
            padding: "0 2px",
            border: "1px solid var(--kharon-border)",
            borderRadius: 3,
            background: "var(--kharon-bg-sunken)"
          },
          children: [
            /* @__PURE__ */ jsx(ZoomBtn, { label: "\u2212", title: "\u7F29\u5C0F\uFF08Ctrl + \u6EDA\u8F6E\uFF09", disabled: zoom <= ZOOM_MIN, onClick: () => setZoom((z) => clampZoom(z - ZOOM_STEP)) }),
            /* @__PURE__ */ jsxs(
              "span",
              {
                role: "button",
                title: "\u70B9\u51FB\u56DE\u5230 100%",
                onClick: () => setZoom(1),
                style: {
                  minWidth: 30,
                  textAlign: "center",
                  fontSize: 9.5,
                  lineHeight: "16px",
                  cursor: zoom === 1 ? "default" : "pointer",
                  color: zoom === 1 ? "var(--kharon-fg-muted)" : "var(--kharon-fg-primary)",
                  fontFamily: "var(--kharon-font-mono)"
                },
                children: [
                  Math.round(zoom * 100),
                  "%"
                ]
              }
            ),
            /* @__PURE__ */ jsx(ZoomBtn, { label: "+", title: "\u653E\u5927\uFF08Ctrl + \u6EDA\u8F6E\uFF09", disabled: zoom >= ZOOM_MAX, onClick: () => setZoom((z) => clampZoom(z + ZOOM_STEP)) }),
            /* @__PURE__ */ jsx(ZoomBtn, { label: "\u9002\u5E94", title: "\u6309\u9762\u677F\u5BBD\u5EA6\u56DE\u843D\u5230\u80FD\u88C5\u4E0B\u7684\u6BD4\u4F8B", disabled: zoom === 1, onClick: fitWidth })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsx(
      "div",
      {
        style: {
          zoom,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
          gap: 6,
          alignItems: "stretch"
        },
        children: lanes.map((node) => /* @__PURE__ */ jsx(
          Lane,
          {
            node,
            open: openSet.has(node.id),
            onToggle: () => toggle(node.id),
            openSet,
            toggle,
            onOpenProject: props.onOpenProject,
            onPull: props.onPull,
            onInstall: props.onInstall
          },
          node.id
        ))
      }
    )
  ] });
}
function ZoomBtn({ label, title, disabled, onClick }) {
  return /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      title,
      disabled,
      onClick,
      style: {
        minWidth: 18,
        height: 16,
        padding: "0 4px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        fontSize: 9,
        lineHeight: 1,
        color: "var(--kharon-fg-secondary)",
        background: "transparent",
        border: "1px solid var(--kharon-border)",
        borderRadius: 3
      },
      children: label
    }
  );
}
function Lane({ node, open, onToggle, openSet, toggle, onOpenProject, onPull, onInstall }) {
  const kids = node.children ?? [];
  const tone = STATUS_COLOR[node.status ?? ""] ?? "var(--kharon-fg-dimmed)";
  return /* @__PURE__ */ jsxs(
    "section",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        border: `1px solid ${open ? "color-mix(in srgb, var(--kharon-accent) 32%, var(--kharon-border))" : "var(--kharon-border)"}`,
        borderRadius: 5,
        background: "var(--kharon-bg-surface)",
        overflow: "hidden"
      },
      children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            onClick: onToggle,
            role: "button",
            "aria-expanded": open,
            title: open ? "\u6298\u53E0\u8FD9\u6761\u5206\u652F" : "\u5C55\u5F00\u8FD9\u6761\u5206\u652F",
            style: {
              display: "flex",
              alignItems: "center",
              gap: 5,
              height: 24,
              padding: "0 6px",
              cursor: "pointer",
              userSelect: "none",
              borderBottom: open ? "1px solid var(--kharon-border)" : "none",
              background: "linear-gradient(180deg, color-mix(in srgb, var(--kharon-accent) 8%, transparent), transparent)"
            },
            children: [
              /* @__PURE__ */ jsx("span", { style: { width: 6, height: 6, borderRadius: "50%", background: tone, flex: "0 0 auto" } }),
              /* @__PURE__ */ jsx("span", { style: { fontSize: 11, fontWeight: 600, color: "var(--kharon-fg-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: node.label }),
              node.badge !== "" ? /* @__PURE__ */ jsx(Tag, { children: node.badge }) : null,
              /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
              /* @__PURE__ */ jsxs("span", { style: { fontSize: 9, color: "var(--kharon-fg-faint)", fontFamily: "var(--kharon-font-mono)" }, children: [
                kids.length,
                " \u652F"
              ] }),
              /* @__PURE__ */ jsx("span", { style: { width: 7, fontSize: 8, color: "var(--kharon-fg-dimmed)" }, children: open ? "\u25BE" : "\u25B8" })
            ]
          }
        ),
        open ? /* @__PURE__ */ jsxs("div", { style: { position: "relative", maxHeight: LANE_MAX_H, overflow: "auto", padding: "3px 4px 5px 0" }, children: [
          /* @__PURE__ */ jsx("span", { style: { position: "absolute", left: 7, top: 0, bottom: 6, width: 1, background: TRUNK } }),
          kids.map((k) => /* @__PURE__ */ jsx(
            Row,
            {
              node: k,
              openSet,
              toggle,
              onOpenProject,
              onPull,
              onInstall
            },
            k.id
          ))
        ] }) : null
      ]
    }
  );
}
function Row({ node, openSet, toggle, onOpenProject, onPull, onInstall }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const kids = node.children ?? [];
  const hasKids = kids.length > 0;
  const open = openSet.has(node.id);
  const tone = STATUS_COLOR[node.status ?? ""] ?? "var(--kharon-fg-dimmed)";
  const project = node.project?.name;
  const pullName = node.kind === "module" && !hasKids && node.status === "missing" ? typeof node.actions?.pull === "string" ? node.actions.pull : "" : "";
  const canInstall = node.kind === "tool" && node.status === "missing" && node.id.endsWith("tool-sdk") && Boolean(onInstall);
  const run = async (fn) => {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (err) {
      setNote(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs("div", { style: { position: "relative" }, children: [
    /* @__PURE__ */ jsx("span", { style: { position: "absolute", left: 7, top: 10, width: 6, height: 1, background: TICK } }),
    /* @__PURE__ */ jsxs(
      "div",
      {
        onClick: () => {
          if (hasKids) toggle(node.id);
          if (project && onOpenProject) onOpenProject(project);
        },
        style: {
          display: "flex",
          alignItems: "center",
          gap: 3,
          height: 20,
          marginLeft: 13,
          paddingRight: 2,
          cursor: hasKids || project ? "pointer" : "default"
        },
        children: [
          /* @__PURE__ */ jsx("span", { style: { width: 7, flex: "0 0 auto", fontSize: 8, color: "var(--kharon-fg-dimmed)" }, children: hasKids ? open ? "\u25BE" : "\u25B8" : "" }),
          /* @__PURE__ */ jsx("span", { style: { width: 5, height: 5, borderRadius: "50%", flex: "0 0 auto", background: tone } }),
          /* @__PURE__ */ jsx(
            "span",
            {
              style: {
                fontSize: "var(--kharon-fs-xs)",
                minWidth: 0,
                flex: "0 1 auto",
                color: project ? "var(--kharon-status-ok)" : "var(--kharon-fg-secondary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              },
              title: node.facts?.length ? `${node.label}
${node.facts.map((f) => `${f.label}: ${f.value}`).join("\n")}` : node.label,
              children: node.label
            }
          ),
          node.badge !== "" ? /* @__PURE__ */ jsx(Tag, { children: node.badge }) : null,
          /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
          pullName !== "" && onPull ? /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              disabled: busy,
              onClick: (e) => {
                e.stopPropagation();
                void run(() => onPull(pullName));
              },
              style: {
                fontSize: 9,
                lineHeight: 1.4,
                padding: "0 4px",
                cursor: busy ? "default" : "pointer",
                color: "var(--kharon-accent)",
                background: "transparent",
                border: "1px solid var(--kharon-accent)",
                borderRadius: 3
              },
              children: busy ? "\u62C9\u53D6\u4E2D\u2026" : "\u62C9\u53D6"
            }
          ) : null,
          canInstall ? /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              disabled: busy,
              onClick: (e) => {
                e.stopPropagation();
                void run(() => onInstall());
              },
              style: {
                fontSize: 9,
                lineHeight: 1.4,
                padding: "0 4px",
                cursor: busy ? "default" : "pointer",
                color: "var(--kharon-status-run)",
                background: "transparent",
                border: "1px solid var(--kharon-status-run)",
                borderRadius: 3
              },
              children: busy ? "\u5B89\u88C5\u4E2D\u2026" : "\u5B89\u88C5"
            }
          ) : null,
          node.subtitle !== "" && !hasKids ? /* @__PURE__ */ jsx("span", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 9, color: "var(--kharon-fg-muted)", maxWidth: "46%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: node.subtitle }) : null
        ]
      }
    ),
    note !== "" ? /* @__PURE__ */ jsx("div", { style: { marginLeft: 32, fontSize: 9, color: "var(--kharon-status-fail)" }, children: note }) : null,
    !hasKids && showFactsOf(node) ? (
      // 叶子（工具/适配包/内核）：facts 压成一行，超长省略；悬停看全量。
      /* @__PURE__ */ jsx(
        "div",
        {
          title: (node.facts ?? []).map((f) => `${f.label}: ${f.value}`).join("\n"),
          style: {
            margin: "0 4px 2px 32px",
            overflow: "hidden",
            fontSize: 9,
            lineHeight: 1.5,
            fontFamily: "var(--kharon-font-mono)",
            color: "var(--kharon-fg-muted)",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          },
          children: (node.facts ?? []).map((f) => `${f.label} ${f.value}`).join(" \xB7 ")
        }
      )
    ) : null,
    open && hasKids && showFactsOf(node) ? /* @__PURE__ */ jsx("div", { style: { marginLeft: 32, paddingBottom: 2 }, children: (node.facts ?? []).map((f) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, fontFamily: "var(--kharon-font-mono)", fontSize: 9, lineHeight: 1.45 }, children: [
      /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-muted)", width: 62, flex: "0 0 auto" }, children: f.label }),
      /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-secondary)", minWidth: 0, wordBreak: "break-all" }, children: f.value })
    ] }, f.label)) }) : null,
    open && hasKids ? /* @__PURE__ */ jsxs("div", { style: { position: "relative", marginLeft: 13 }, children: [
      /* @__PURE__ */ jsx("span", { style: { position: "absolute", left: 7, top: 0, bottom: 4, width: 1, background: TRUNK, opacity: 0.6 } }),
      kids.map((k) => /* @__PURE__ */ jsx(
        Row,
        {
          node: k,
          openSet,
          toggle,
          onOpenProject,
          onPull,
          onInstall
        },
        k.id
      ))
    ] }) : null
  ] });
}

// src/client/components/DashPane.tsx
var SUBS = [
  { id: "mem", label: "\u5185\u5B58" },
  { id: "dts", label: "\u8BBE\u5907\u6811" },
  { id: "kconfig", label: "Kconfig" },
  { id: "ws", label: "\u5DE5\u4F5C\u533A" }
];
function DashPane(props) {
  const [sub, setSub] = useState("mem");
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsx("div", { style: { display: "flex", gap: 3, padding: "6px 8px", flex: "0 0 auto" }, children: SUBS.map((s) => /* @__PURE__ */ jsx(
      "button",
      {
        type: "button",
        onClick: () => setSub(s.id),
        style: {
          height: 20,
          padding: "0 8px",
          borderRadius: "var(--kharon-radius-sm)",
          border: `1px solid ${sub === s.id ? "var(--kharon-btn-border)" : "var(--kharon-border)"}`,
          background: sub === s.id ? "var(--kharon-btn-bg)" : "transparent",
          color: sub === s.id ? "var(--kharon-fg-primary)" : "var(--kharon-fg-secondary)",
          fontSize: "var(--kharon-fs-xs)",
          cursor: "pointer"
        },
        children: s.label
      },
      s.id
    )) }),
    /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, overflow: "auto" }, children: [
      sub === "mem" ? /* @__PURE__ */ jsx(MemoryView, { project: props.project, card: props.card, active: props.active }) : null,
      sub === "dts" ? /* @__PURE__ */ jsx(DevicetreeView, { project: props.project, active: props.active }) : null,
      sub === "kconfig" ? /* @__PURE__ */ jsx(KconfigView, { project: props.project, active: props.active }) : null,
      sub === "ws" ? /* @__PURE__ */ jsx(WorkspaceView, { active: props.active, onOpenProject: props.onOpenProject }) : null
    ] })
  ] });
}
function MemoryView({ project, card, active }) {
  const [target, setTarget] = useState("rom");
  const [depth, setDepth] = useState(3);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (project === "") return;
    setBusy(true);
    setError("");
    try {
      setData(await api.footprint(project, depth));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!active || project === "" || data !== null) return;
    void load();
  }, [active, project]);
  if (project === "") return /* @__PURE__ */ jsx(Empty, { text: "\u5148\u9009\u5DE5\u7A0B\u3002" });
  const measured = card?.chip_info?.measured ?? {};
  const declared = card?.chip_info?.memory ?? {};
  const root = data?.targets?.[target]?.root;
  const regions = Object.keys(measured);
  return /* @__PURE__ */ jsxs("div", { style: { padding: "0 8px 8px" }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "4px 0", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || project === "", onClick: () => void load(), children: busy ? "\u8BFB\u53D6\u2026" : "\u5237\u65B0" }),
      /* @__PURE__ */ jsxs(
        "select",
        {
          value: target,
          onChange: (e) => setTarget(String(e.target.value) === "ram" ? "ram" : "rom"),
          style: { height: 20, border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 11 },
          children: [
            /* @__PURE__ */ jsx("option", { value: "rom", children: "ROM\uFF08Flash\uFF09" }),
            /* @__PURE__ */ jsx("option", { value: "ram", children: "RAM" })
          ]
        }
      ),
      /* @__PURE__ */ jsx(
        "select",
        {
          value: String(depth),
          onChange: (e) => {
            setDepth(Number(e.target.value));
            setData(null);
          },
          style: { height: 20, border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 11 },
          children: [2, 3, 4, 5].map((d) => /* @__PURE__ */ jsx("option", { value: String(d), children: `${d} \u5C42` }, d))
        }
      ),
      data?.targets?.[target]?.total !== void 0 ? /* @__PURE__ */ jsx(Tag, { children: human(data.targets[target].total ?? 0) }) : null,
      data?.targets?.[target]?.truncated ? /* @__PURE__ */ jsx(Tag, { tone: "warn", children: "\u5DF2\u622A\u65AD" }) : null
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-status-fail)", paddingBottom: 4 }, children: error }) : null,
    root !== void 0 ? /* @__PURE__ */ jsx(Sunburst, { root, maxDepth: depth, size: 220 }) : /* @__PURE__ */ jsx(Empty, { text: busy ? "\u6B63\u5728\u8BFB\u53D6 footprint\u2026" : "\u6CA1\u6709 footprint \u6570\u636E\uFF08\u5148\u7F16\u8BD1\u4E00\u6B21\uFF0C`size_report` \u624D\u4F1A\u4EA7\u51FA\uFF09\u3002" }),
    regions.length > 0 ? /* @__PURE__ */ jsxs("div", { style: { marginTop: 8 }, children: [
      /* @__PURE__ */ jsxs("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", marginBottom: 3 }, children: [
        "\u5206\u533A\u5360\u7528",
        card?.chip_info?.measured ? "" : "\uFF08\u672A\u6D4B\u91CF\uFF09"
      ] }),
      regions.map((name) => {
        const r = measured[name];
        return /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 6, height: 20 }, children: [
          /* @__PURE__ */ jsx(
            "span",
            {
              title: name,
              style: {
                width: 78,
                flex: "0 0 auto",
                fontFamily: "var(--kharon-font-mono)",
                fontSize: 10,
                color: "var(--kharon-fg-secondary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              },
              children: name
            }
          ),
          /* @__PURE__ */ jsx(Bar, { pct: r.pct }),
          /* @__PURE__ */ jsx(
            "span",
            {
              style: {
                width: 92,
                flex: "0 0 auto",
                textAlign: "right",
                fontFamily: "var(--kharon-font-mono)",
                fontSize: 10,
                color: "var(--kharon-fg-muted)",
                whiteSpace: "nowrap"
              },
              children: `${r.pct.toFixed(2)}% \xB7 ${human(r.used)}`
            }
          )
        ] }, name);
      })
    ] }) : Object.keys(declared).length > 0 ? /* @__PURE__ */ jsxs("div", { style: { marginTop: 8, fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
      "\u82AF\u7247\u58F0\u660E\u5206\u533A\uFF1A",
      Object.entries(declared).map(([k, v]) => `${k} ${human(v.length)}@0x${v.origin.toString(16)}`).join(" \xB7 ")
    ] }) : null
  ] });
}
function DevicetreeView({ project, active }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [openPath, setOpenPath] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (project === "") return;
    setBusy(true);
    setError("");
    try {
      setData(await api.devicetree(project));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!active || project === "" || data !== null) return;
    void load();
  }, [active, project]);
  const nodes = useMemo(() => {
    const list = data?.nodes ?? [];
    const key = q.trim().toLowerCase();
    if (key === "") return list;
    return list.filter((n) => n.path.toLowerCase().includes(key) || n.name.toLowerCase().includes(key) || n.props.some((p) => p.name.includes(key) || String(p.value).toLowerCase().includes(key)));
  }, [data, q]);
  if (project === "") return /* @__PURE__ */ jsx(Empty, { text: "\u5148\u9009\u5DE5\u7A0B\u3002" });
  return /* @__PURE__ */ jsxs("div", { style: { padding: "0 8px 8px" }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 4, padding: "4px 0" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: q,
          placeholder: "\u8FC7\u6EE4\u8282\u70B9 / \u5C5E\u6027",
          onChange: (e) => setQ(String(e.target.value)),
          style: { flex: "1 1 auto", minWidth: 0, height: 20, padding: "0 5px", border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 11 }
        }
      ),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void load(), children: busy ? "\u8BFB\u53D6\u2026" : "\u5237\u65B0" })
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-status-fail)" }, children: error }) : null,
    /* @__PURE__ */ jsxs("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", paddingBottom: 3 }, children: [
      data === null ? "\u5C1A\u672A\u8BFB\u53D6" : `${nodes.length}/${data.count} \u8282\u70B9`,
      data?.path ? ` \xB7 ${data.path}` : ""
    ] }),
    nodes.slice(0, 400).map((n) => {
      const open = openPath === n.path;
      return /* @__PURE__ */ jsxs("div", { style: { borderBottom: "1px solid var(--kharon-border)" }, children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            onClick: () => setOpenPath(open ? null : n.path),
            style: { display: "flex", alignItems: "center", gap: 5, height: 20, cursor: "pointer" },
            children: [
              /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-dimmed)", width: 8 }, children: open ? "\u25BE" : "\u25B8" }),
              /* @__PURE__ */ jsx("span", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-primary)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: n.path }),
              /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
              n.source !== "" ? /* @__PURE__ */ jsx(Tag, { children: n.source }) : null
            ]
          }
        ),
        open ? /* @__PURE__ */ jsx("div", { style: { padding: "2px 0 5px 13px" }, children: n.props.length === 0 ? /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "\u65E0\u5C5E\u6027" }) : n.props.map((p) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, fontFamily: "var(--kharon-font-mono)", fontSize: 10 }, children: [
          /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-secondary)" }, children: p.name }),
          /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-muted)", minWidth: 0, wordBreak: "break-all" }, children: String(p.value) })
        ] }, p.name)) }) : null
      ] }, n.path);
    })
  ] });
}
function KconfigView({ project, active }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (project === "") return;
    setBusy(true);
    setError("");
    try {
      setData(await api.kconfig(project));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!active || project === "" || data !== null) return;
    void load();
  }, [active, project]);
  const groups = useMemo(() => {
    const key = q.trim().toLowerCase();
    const all = data?.groups ?? [];
    return all.map((g2) => ({
      ...g2,
      items: g2.items.filter((it) => {
        if (onlyOn && !it.enabled) return false;
        if (key === "") return true;
        return it.name.toLowerCase().includes(key) || String(it.value).toLowerCase().includes(key);
      })
    })).filter((g2) => g2.items.length > 0);
  }, [data, q, onlyOn]);
  if (project === "") return /* @__PURE__ */ jsx(Empty, { text: "\u5148\u9009\u5DE5\u7A0B\u3002" });
  return /* @__PURE__ */ jsxs("div", { style: { padding: "0 8px 8px" }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "4px 0", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: q,
          placeholder: "\u8FC7\u6EE4 CONFIG_*",
          onChange: (e) => setQ(String(e.target.value)),
          style: { flex: "1 1 90px", minWidth: 0, height: 20, padding: "0 5px", border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 11 }
        }
      ),
      /* @__PURE__ */ jsxs("label", { style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10, color: "var(--kharon-fg-secondary)" }, children: [
        /* @__PURE__ */ jsx("input", { type: "checkbox", checked: onlyOn, onChange: (e) => setOnlyOn(Boolean(e.target.checked)) }),
        "\u53EA\u770B\u542F\u7528"
      ] }),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void load(), children: busy ? "\u8BFB\u53D6\u2026" : "\u5237\u65B0" })
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-status-fail)" }, children: error }) : null,
    /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", paddingBottom: 3 }, children: data === null ? "\u5C1A\u672A\u8BFB\u53D6" : `${data.enabled}/${data.count} \u5DF2\u542F\u7528${data.path ? ` \xB7 ${data.path}` : ""}` }),
    groups.map((g2) => /* @__PURE__ */ jsxs("div", { style: { marginBottom: 4 }, children: [
      /* @__PURE__ */ jsxs("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", background: "var(--kharon-bg-surface)", padding: "2px 4px" }, children: [
        g2.short || g2.name,
        " \xB7 ",
        g2.items.length
      ] }),
      g2.items.slice(0, 300).map((it) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 5, fontFamily: "var(--kharon-font-mono)", fontSize: 10, lineHeight: 1.5 }, children: [
        /* @__PURE__ */ jsx("span", { style: { color: it.enabled ? "var(--kharon-fg-primary)" : "var(--kharon-fg-dimmed)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: it.name }),
        /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
        /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-muted)" }, children: it.value })
      ] }, it.name))
    ] }, g2.name)),
    data !== null && groups.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: "\u6CA1\u6709\u5339\u914D\u7684\u914D\u7F6E\u3002" }) : null
  ] });
}
function WorkspaceView({ active, onOpenProject }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [toolNote, setToolNote] = useState("");
  const load = async (refresh = false) => {
    setError("");
    try {
      setData(await api.workspaceTree(refresh));
    } catch (err) {
      setError(messageOf(err));
    }
  };
  useEffect(() => {
    if (!active || data !== null) return;
    void load();
  }, [active]);
  const pull = async (name) => {
    const res = await api.pullModule(name);
    if (!res.ok) throw new Error(res.error || `\u62C9\u53D6 ${name} \u5931\u8D25`);
    await load(true);
  };
  const install = async () => {
    const snap = await api.installToolchain({});
    setToolNote(`\u5B89\u88C5\u4E2D\uFF08job ${snap.id}\uFF09\u2026`);
    for (let i = 0; i < 400; i += 1) {
      await new Promise((r) => setTimeout(r, 3e3));
      const cur = await api.pkgJob(snap.id);
      if (cur.state === "ok" || cur.state === "failed") {
        setToolNote(cur.state === "ok" ? "SDK \u5B89\u88C5\u5B8C\u6210" : `\u5B89\u88C5\u5931\u8D25\uFF1A${cur.error || cur.stage || "\u672A\u77E5\u539F\u56E0"}`);
        await load(true);
        return;
      }
    }
    setToolNote("\u5B89\u88C5\u4ECD\u5728\u540E\u53F0\u8FDB\u884C\uFF0C\u7A0D\u540E\u70B9\u300C\u5237\u65B0\u300D\u67E5\u770B");
  };
  return /* @__PURE__ */ jsxs("div", { style: { padding: "0 8px 8px" }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "4px 0" }, children: [
      /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", flex: "1 1 auto" }, children: data?.root ? `${data.root.label} \xB7 ${data.root.version ?? ""}` : "\u5DE5\u4F5C\u533A" }),
      /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => void load(true), children: "\u5237\u65B0" })
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-status-fail)" }, children: error }) : null,
    toolNote !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", padding: "2px 0" }, children: toolNote }) : null,
    /* @__PURE__ */ jsx(WorkspaceTreeView, { data, onOpenProject, onPull: pull, onInstall: install })
  ] });
}

// src/client/components/DebugPane.tsx
function DebugPane(props) {
  const [session, setSession] = useState(null);
  const [allowWrite, setAllowWrite] = useState(false);
  const [regs, setRegs] = useState([]);
  const [stack, setStack] = useState([]);
  const [bps, setBps] = useState([]);
  const [bpLoc, setBpLoc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [armed, setArmed] = useState(false);
  const stopSeqRef = useRef(-1);
  const sid = session?.id;
  const loadSession = useCallback(async () => {
    try {
      const res = await api.debugSession();
      const s = res.session;
      setSession(s);
      setAllowWrite(Boolean(res.allow_write));
      if (s === null) {
        setRegs([]);
        setStack([]);
        setBps([]);
        return;
      }
      if (s.state === "stopped" && s.stop !== null) {
        const stopSeq = Number(s.stop.seq ?? -1);
        if (stopSeq !== stopSeqRef.current) {
          stopSeqRef.current = stopSeq;
          void refreshViews(s.id);
        }
      }
    } catch (err) {
      setSession(null);
      setError(messageOf(err));
    }
  }, []);
  const refreshViews = async (sessionId) => {
    const jobs = [
      api.debugRegisters(sessionId, "core").then((r) => setRegs(r.groups ?? [])).catch(() => {
      }),
      api.debugStack(sessionId).then((r) => setStack(r.frames ?? [])).catch(() => {
      }),
      api.debugBreakpoints(sessionId).then((r) => setBps(r.breakpoints ?? [])).catch(() => {
      })
    ];
    await Promise.all(jobs);
  };
  useEffect(() => {
    if (!props.active) return;
    let alive = true;
    let timer2;
    const tick = async () => {
      if (alive) await loadSession();
      if (alive) timer2 = setTimeout(tick, 1500);
    };
    void tick();
    return () => {
      alive = false;
      if (timer2 !== void 0) clearTimeout(timer2);
    };
  }, [props.active, loadSession]);
  const open = async () => {
    if (props.project === "") return;
    setBusy(true);
    setError("");
    try {
      const res = await api.debugOpen(props.project, false);
      setSession(res.session);
      await loadSession();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    setBusy(true);
    setError("");
    try {
      await api.debugClose(sid);
      stopSeqRef.current = -1;
      await loadSession();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const control = async (action, confirm = false) => {
    setBusy(true);
    setError("");
    try {
      await api.debugControl({ action, confirm, debugSession: sid });
      await loadSession();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };
  const addBreakpoint = async () => {
    const loc = bpLoc.trim();
    if (loc === "") return;
    setError("");
    try {
      const r = await api.debugBreakpointOp("add", { kind: loc.includes(":") ? "source" : "func", location: loc, debugSession: sid });
      setBps(r.breakpoints ?? []);
      setBpLoc("");
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const toggleBreakpoint = async (bp) => {
    try {
      const r = await api.debugBreakpointOp("toggle", { id: bp.id, enabled: !bp.enabled, debugSession: sid });
      setBps(r.breakpoints ?? []);
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const removeBreakpoint = async (bp) => {
    try {
      const r = await api.debugBreakpointOp("remove", { id: bp.id, debugSession: sid });
      setBps(r.breakpoints ?? []);
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const stopped = session !== null && session.state === "stopped";
  const running = session !== null && session.state === "running";
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", flexWrap: "wrap", flex: "0 0 auto" }, children: [
      session === null ? /* @__PURE__ */ jsx(Btn, { compact: true, primary: true, disabled: busy || props.project === "", onClick: () => void open(), children: "\u542F\u52A8\u8C03\u8BD5\u4F1A\u8BDD" }) : /* @__PURE__ */ jsx(Btn, { compact: true, danger: true, disabled: busy, onClick: () => void close(), children: "\u5173\u95ED\u4F1A\u8BDD" }),
      /* @__PURE__ */ jsx(Tag, { tone: session === null ? "idle" : session.state === "stopped" ? "warn" : session.state === "error" ? "fail" : "ok", children: session === null ? "\u65E0\u4F1A\u8BDD" : session.state }),
      session !== null ? /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: session.chip }) : null,
      session !== null && session.lease_remaining_s !== void 0 ? /* @__PURE__ */ jsxs("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
        "\u79DF\u7EA6 ",
        Math.round(session.lease_remaining_s),
        "s"
      ] }) : null,
      !allowWrite && session !== null ? /* @__PURE__ */ jsx(Tag, { tone: "warn", children: "\u53EA\u8BFB" }) : null
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { padding: "0 8px 4px", fontSize: 11, color: "var(--kharon-status-fail)" }, children: error }) : null,
    session === null ? /* @__PURE__ */ jsx(Empty, { text: props.project === "" ? "\u5148\u9009\u5DE5\u7A0B\u3002" : "\u6253\u5F00\u8C03\u8BD5\u4F1A\u8BDD\u540E\u53EF\u4EE5\u770B\u5230\u5BC4\u5B58\u5668\u3001\u8C03\u7528\u6808\u4E0E\u65AD\u70B9\u3002" }) : /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }, children: [
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 3, padding: "0 8px 6px", flexWrap: "wrap", flex: "0 0 auto" }, children: [
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !stopped, onClick: () => void control("continue"), children: "\u7EE7\u7EED" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !running, onClick: () => void control("pause"), children: "\u6682\u505C" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !stopped, onClick: () => void control("step_over"), children: "\u5355\u6B65" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !stopped, onClick: () => void control("step_in"), children: "\u6B65\u5165" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !stopped, onClick: () => void control("step_out"), children: "\u6B65\u51FA" }),
        /* @__PURE__ */ jsx(
          Btn,
          {
            compact: true,
            danger: armed,
            disabled: busy,
            title: "\u590D\u4F4D\u76EE\u6807\uFF08\u4F1A\u771F\u590D\u4F4D\u82AF\u7247\uFF0C\u9700\u70B9\u4E24\u6B21\uFF09",
            onClick: () => {
              if (!armed) {
                setArmed(true);
                setTimeout(() => setArmed(false), 3e3);
                return;
              }
              void control("reset", true);
            },
            children: armed ? "\u786E\u8BA4\u590D\u4F4D\uFF1F" : "\u590D\u4F4D"
          }
        )
      ] }),
      session.stop !== null ? /* @__PURE__ */ jsxs("div", { style: { padding: "0 8px 6px", fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-secondary)", flex: "0 0 auto" }, children: [
        session.stop.reason,
        session.stop.func ? ` @ ${session.stop.func}` : "",
        session.stop.file ? ` (${session.stop.file}:${session.stop.line ?? "?"})` : "",
        session.stop.addr ? ` [${session.stop.addr}]` : ""
      ] }) : null,
      /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", overflow: "auto" }, children: [
        /* @__PURE__ */ jsx(
          Section,
          {
            title: "\u8C03\u7528\u6808",
            actions: /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => void refreshViews(session.id), children: "\u5237\u65B0" }),
            pad: false,
            children: stack.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: "\u6CA1\u6709\u6808\u5E27\uFF08\u76EE\u6807\u5728\u8DD1\u6216\u5728\u542F\u52A8\uFF09\u3002" }) : stack.slice(0, 24).map((f) => /* @__PURE__ */ jsxs(
              "div",
              {
                style: {
                  display: "flex",
                  gap: 6,
                  padding: "1px 8px",
                  fontFamily: "var(--kharon-font-mono)",
                  fontSize: 10,
                  background: f.pc ? "var(--kharon-bg-raised)" : "transparent",
                  color: f.pc ? "var(--kharon-fg-primary)" : "var(--kharon-fg-secondary)"
                },
                children: [
                  /* @__PURE__ */ jsxs("span", { style: { width: 16, color: "var(--kharon-fg-dimmed)" }, children: [
                    "#",
                    f.level
                  ] }),
                  /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: f.func || "?" }),
                  /* @__PURE__ */ jsxs("span", { style: { color: "var(--kharon-fg-muted)" }, children: [
                    f.file,
                    ":",
                    f.line ?? "?"
                  ] })
                ]
              },
              `${f.level}-${f.addr}`
            ))
          }
        ),
        /* @__PURE__ */ jsx(Section, { title: `\u5BC4\u5B58\u5668\uFF08${regs.reduce((n, g2) => n + g2.regs.length, 0)}\uFF09`, pad: false, children: regs.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: "\u505C\u5728\u65AD\u70B9\u540E\u53EF\u89C1\u3002" }) : regs.map((g2) => /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("div", { style: { padding: "2px 8px", fontSize: 10, color: "var(--kharon-fg-muted)", background: "var(--kharon-bg-surface)" }, children: g2.label || g2.name }),
          g2.regs.map((r) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, padding: "0 8px", fontFamily: "var(--kharon-font-mono)", fontSize: 10 }, children: [
            /* @__PURE__ */ jsx("span", { style: { width: 46, color: r.pc ? "var(--kharon-accent)" : "var(--kharon-fg-muted)" }, children: r.name }),
            /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", color: "var(--kharon-fg-primary)" }, children: r.hex }),
            /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-secondary)" }, children: r.natural })
          ] }, `${g2.name}-${r.name}`))
        ] }, g2.name)) }),
        /* @__PURE__ */ jsx(
          Section,
          {
            title: `\u65AD\u70B9\uFF08${bps.length}\uFF09`,
            actions: /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 3 }, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  value: bpLoc,
                  placeholder: "\u51FD\u6570 / file:line",
                  onChange: (e) => setBpLoc(String(e.target.value)),
                  onKeyDown: (e) => {
                    if (e.key === "Enter") void addBreakpoint();
                  },
                  style: {
                    width: 98,
                    height: 18,
                    padding: "0 4px",
                    border: "1px solid var(--kharon-border)",
                    borderRadius: "var(--kharon-radius-sm)",
                    background: "var(--kharon-bg-code)",
                    color: "var(--kharon-fg-primary)",
                    fontSize: 10
                  }
                }
              ),
              /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => void addBreakpoint(), disabled: bpLoc.trim() === "", children: "\u6DFB\u52A0" })
            ] }),
            pad: false,
            children: bps.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: "\u8FD8\u6CA1\u6709\u65AD\u70B9\u3002" }) : bps.map((bp) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "1px 8px", fontFamily: "var(--kharon-font-mono)", fontSize: 10 }, children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  title: bp.enabled ? "\u505C\u7528" : "\u542F\u7528",
                  onClick: () => void toggleBreakpoint(bp),
                  style: {
                    width: 14,
                    height: 14,
                    padding: 0,
                    borderRadius: "50%",
                    border: `1px solid ${bp.enabled ? "var(--kharon-status-fail)" : "var(--kharon-border)"}`,
                    background: bp.enabled ? "var(--kharon-status-fail)" : "transparent",
                    cursor: "pointer",
                    flex: "0 0 auto"
                  }
                }
              ),
              /* @__PURE__ */ jsxs("span", { style: { flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--kharon-fg-secondary)" }, children: [
                bp.location,
                bp.condition ? ` if ${bp.condition}` : ""
              ] }),
              /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => void removeBreakpoint(bp), children: "\u5220" })
            ] }, bp.id))
          }
        )
      ] })
    ] })
  ] });
}

// src/client/components/ModbusPane.tsx
function ModbusPane(props) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [port, setPort] = useState("");
  const [baud, setBaud] = useState(String(props.defaultBaud || 115200));
  const [unit, setUnit] = useState("1");
  const [rfc, setRfc] = useState("3");
  const [raddr, setRaddr] = useState("0");
  const [rcount, setRcount] = useState("1");
  const [readOut, setReadOut] = useState("");
  const [wfc, setWfc] = useState("6");
  const [waddr, setWaddr] = useState("0");
  const [wvalue, setWvalue] = useState("0");
  const [writeOut, setWriteOut] = useState("");
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!props.active || props.project === "") return;
    let alive = true;
    let timer2;
    const tick = async () => {
      try {
        const next = await api.modbusState(props.project);
        if (alive) setState(next);
      } catch (err) {
        if (alive) setError(messageOf(err));
      } finally {
        if (alive) timer2 = setTimeout(tick, 1200);
      }
    };
    void tick();
    return () => {
      alive = false;
      if (timer2 !== void 0) clearTimeout(timer2);
    };
  }, [props.active, props.project]);
  const engine = state?.engine;
  const active = engine?.active === true;
  const points = engine?.points ?? state?.map?.points?.map((def) => ({
    name: def.name,
    def,
    raw: null,
    value: null,
    unit: def.unit ?? "",
    ts: 0,
    error: ""
  })) ?? [];
  const run = async (label, fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      if (props.project !== "") setState(await api.modbusState(props.project));
      setReadOut(label);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };
  const open = () => run("", () => api.modbusOpen({
    project: props.project,
    port: port || void 0,
    baud: Number(baud) > 0 ? Number(baud) : void 0,
    unit_id: Number(unit) > 0 ? Number(unit) : void 0,
    probe: true
  }));
  const doRead = () => run("", async () => {
    const r = await api.modbusRead({
      fc: Number(rfc),
      address: Number(raddr),
      count: Number(rcount),
      unit_id: Number(unit) > 0 ? Number(unit) : void 0
    });
    setReadOut(r.ok ? `\u8BFB\u56DE\uFF1A${JSON.stringify(r.values ?? [])}` : `\u5931\u8D25\uFF1A${typeof r.error === "string" ? r.error : r.error?.detail ?? "\u672A\u77E5"}`);
  });
  const doWrite = () => {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 3e3);
      return;
    }
    void run("", async () => {
      const r = await api.modbusWrite({
        fc: Number(wfc),
        address: Number(waddr),
        value: Number(wvalue),
        unit_id: Number(unit) > 0 ? Number(unit) : void 0
      });
      setWriteOut(r.ok ? "\u5199\u5165\u6210\u529F" : `\u5931\u8D25\uFF1A${typeof r.error === "string" ? r.error : r.error?.detail ?? "\u672A\u77E5"}`);
    });
  };
  if (props.project === "") return /* @__PURE__ */ jsx(Empty, { text: "\u5148\u9009\u5DE5\u7A0B\uFF08\u70B9\u8868\u7684\u9879\u76EE\u7EA7\u58F0\u660E\u5728 projects/*.modbus.json\uFF09\u3002" });
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", flexWrap: "wrap", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx(Tag, { tone: active ? "ok" : "idle", children: active ? engine?.polling ? "\u8F6E\u8BE2\u4E2D" : "\u5DF2\u8FDE\u63A5" : "\u672A\u8FDE\u63A5" }),
      engine?.session ? /* @__PURE__ */ jsxs("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
        engine.session.port,
        "@",
        engine.session.baud
      ] }) : null,
      engine?.stats ? /* @__PURE__ */ jsxs("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: [
        "ok ",
        engine.stats.ok,
        " \xB7 \u8D85\u65F6 ",
        engine.stats.timeout,
        " \xB7 \u5F02\u5E38 ",
        engine.stats.exception
      ] }) : null,
      /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
      active ? /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void run("", () => api.modbusStart()), children: "\u5F00\u59CB\u8F6E\u8BE2" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void run("", () => api.modbusStop()), children: "\u505C\u6B62" }),
        /* @__PURE__ */ jsx(Btn, { compact: true, danger: true, disabled: busy, onClick: () => void run("", () => api.modbusClose()), children: "\u65AD\u5F00" })
      ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsxs(
          "select",
          {
            value: port,
            onChange: (e) => setPort(String(e.target.value)),
            style: { height: 20, border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 11 },
            children: [
              /* @__PURE__ */ jsx("option", { value: "", children: "\u81EA\u52A8\u9009\u53E3" }),
              props.ports.map((p) => /* @__PURE__ */ jsx("option", { value: p.name, children: p.name }, p.name))
            ]
          }
        ),
        /* @__PURE__ */ jsx(
          "input",
          {
            value: baud,
            onChange: (e) => setBaud(String(e.target.value).replace(/[^\d]/g, "")),
            style: { width: 58, height: 20, padding: "0 4px", border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 10 }
          }
        ),
        /* @__PURE__ */ jsx(
          "input",
          {
            value: unit,
            onChange: (e) => setUnit(String(e.target.value).replace(/[^\d]/g, "")),
            title: "\u4ECE\u7AD9\u5730\u5740",
            style: { width: 34, height: 20, padding: "0 4px", border: "1px solid var(--kharon-border)", borderRadius: "var(--kharon-radius-sm)", background: "var(--kharon-bg-code)", color: "var(--kharon-fg-primary)", fontSize: 10 }
          }
        ),
        /* @__PURE__ */ jsx(Btn, { compact: true, primary: true, disabled: busy, onClick: () => void open(), children: "\u8FDE\u63A5" })
      ] })
    ] }),
    error !== "" ? /* @__PURE__ */ jsx("div", { style: { padding: "0 8px 4px", fontSize: 11, color: "var(--kharon-status-fail)" }, children: error }) : null,
    /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", overflow: "auto" }, children: [
      /* @__PURE__ */ jsx(Section, { title: `\u70B9\u8868\uFF08${points.length}\uFF09`, pad: false, children: points.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: "\u5DE5\u7A0B\u6CA1\u6709\u58F0\u660E\u70B9\u8868\uFF08projects/*.modbus.json\uFF09\u3002" }) : points.map((p) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 6, padding: "1px 8px", fontFamily: "var(--kharon-font-mono)", fontSize: 10 }, children: [
        /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--kharon-fg-secondary)" }, children: p.name }),
        /* @__PURE__ */ jsx("span", { style: { color: p.error !== "" ? "var(--kharon-status-fail)" : "var(--kharon-fg-primary)" }, children: p.error !== "" ? p.error : p.value === null ? "\u2014" : `${p.value}${p.unit ? ` ${p.unit}` : ""}` }),
        /* @__PURE__ */ jsxs("span", { style: { color: "var(--kharon-fg-dimmed)" }, children: [
          "FC",
          p.def.fc,
          "@",
          p.def.address
        ] })
      ] }, p.name)) }),
      /* @__PURE__ */ jsx(Section, { title: "\u5355\u6B21\u8BFB", pad: false, children: /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "3px 8px", flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "FC" }),
        /* @__PURE__ */ jsx(NumInput, { value: rfc, onChange: setRfc, width: 32 }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "\u5730\u5740" }),
        /* @__PURE__ */ jsx(NumInput, { value: raddr, onChange: setRaddr, width: 52 }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "\u6570\u91CF" }),
        /* @__PURE__ */ jsx(NumInput, { value: rcount, onChange: setRcount, width: 36 }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !active, onClick: doRead, children: "\u8BFB" }),
        readOut !== "" ? /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-secondary)" }, children: readOut }) : null
      ] }) }),
      /* @__PURE__ */ jsx(Section, { title: "\u5355\u6B21\u5199\uFF08\u9700\u4E8C\u6B21\u786E\u8BA4\uFF09", pad: false, children: /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "3px 8px", flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "FC" }),
        /* @__PURE__ */ jsx(NumInput, { value: wfc, onChange: setWfc, width: 32 }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "\u5730\u5740" }),
        /* @__PURE__ */ jsx(NumInput, { value: waddr, onChange: setWaddr, width: 52 }),
        /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: "\u503C" }),
        /* @__PURE__ */ jsx(NumInput, { value: wvalue, onChange: setWvalue, width: 52 }),
        /* @__PURE__ */ jsx(Btn, { compact: true, danger: armed, disabled: busy || !active, onClick: doWrite, children: armed ? "\u786E\u8BA4\u5199\uFF1F" : "\u5199" }),
        writeOut !== "" ? /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-secondary)" }, children: writeOut }) : null
      ] }) })
    ] })
  ] });
}
function NumInput({ value, onChange, width }) {
  return /* @__PURE__ */ jsx(
    "input",
    {
      value,
      onChange: (e) => onChange(String(e.target.value).replace(/[^\d]/g, "")),
      style: {
        width,
        height: 18,
        padding: "0 4px",
        border: "1px solid var(--kharon-border)",
        borderRadius: "var(--kharon-radius-sm)",
        background: "var(--kharon-bg-code)",
        color: "var(--kharon-fg-primary)",
        fontFamily: "var(--kharon-font-mono)",
        fontSize: 10
      }
    }
  );
}

// src/client/components/ProjectPane.tsx
function ProjectPane(props) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const key = q.trim().toLowerCase();
    if (key === "") return props.projects;
    return props.projects.filter((p) => p.name.toLowerCase().includes(key) || String(p.chip).toLowerCase().includes(key) || String(p.target ?? "").toLowerCase().includes(key));
  }, [props.projects, q]);
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, padding: "6px 8px", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: q,
          placeholder: "\u8FC7\u6EE4\u5DE5\u7A0B / \u82AF\u7247 / target",
          onChange: (e) => setQ(String(e.target.value)),
          style: {
            flex: "1 1 auto",
            height: 22,
            padding: "0 6px",
            borderRadius: "var(--kharon-radius-sm)",
            border: "1px solid var(--kharon-border)",
            background: "var(--kharon-bg-code)",
            color: "var(--kharon-fg-primary)",
            fontSize: "var(--kharon-fs-xs)"
          }
        }
      ),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: props.loading, onClick: props.onRefresh, children: props.loading ? "\u8BFB\u53D6\u2026" : "\u5237\u65B0" })
    ] }),
    /* @__PURE__ */ jsx("div", { style: { flex: "1 1 auto", minHeight: 0, overflow: "auto" }, children: list.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: props.loading ? "\u6B63\u5728\u8BFB\u53D6\u5DE5\u7A0B\u5361\u2026" : "\u5185\u6838\u6CA1\u6709\u8FD4\u56DE\u5DE5\u7A0B\u3002\u5168\u65B0\u5B89\u88C5\u8BF7\u5230\u300C\u8BBE\u7F6E \u2192 Kharon \u5F00\u53D1\u73AF\u5883 \u2192 \u793A\u4F8B\u5DE5\u4F5C\u533A\u300D\u5199\u5165\u793A\u4F8B\uFF08\u6BCF\u9897\u82AF\u7247\u4E00\u4E2A\u6700\u5C0F\u5DE5\u7A0B\uFF09\uFF1B\u5DF2\u6709\u5DE5\u7A0B\u7684\u8BDD\uFF0C\u5728\u5DE5\u4F5C\u533A\u91CC\u7528 `kharon adapt --write` \u767B\u8BB0\u3002" }) : list.map((p) => {
      const on = p.name === props.selected;
      const built = p.derived?.built === true;
      const stepCount = Object.keys(p.steps ?? {}).length;
      const okCount = Object.values(p.steps ?? {}).filter((s) => s.ok).length;
      return /* @__PURE__ */ jsxs(
        "div",
        {
          onClick: () => props.onSelect(p.name),
          style: {
            cursor: "pointer",
            padding: "6px 8px",
            borderBottom: "1px solid var(--kharon-border)",
            background: on ? "var(--kharon-bg-raised)" : "transparent",
            borderLeft: `2px solid ${on ? "var(--kharon-accent)" : "transparent"}`
          },
          children: [
            /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }, children: [
              /* @__PURE__ */ jsx("span", { style: { fontSize: "var(--kharon-fs-sm)", color: "var(--kharon-fg-primary)", fontWeight: on ? 600 : 400 }, children: p.name }),
              built ? /* @__PURE__ */ jsx(Tag, { tone: "ok", children: "\u5DF2\u6784\u5EFA" }) : /* @__PURE__ */ jsx(Tag, { children: "\u672A\u6784\u5EFA" }),
              p.target ? /* @__PURE__ */ jsx(Tag, { children: p.target }) : null
            ] }),
            /* @__PURE__ */ jsxs("div", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-muted)", marginTop: 2 }, children: [
              p.chip,
              p.chip_info?.core_name ? ` \xB7 ${p.chip_info.core_name}` : "",
              " \xB7 \u6B65\u9AA4 ",
              okCount,
              "/",
              stepCount
            ] })
          ]
        },
        p.name
      );
    }) })
  ] });
}

// src/client/components/EvidenceTail.tsx
var TONE_COLOR = {
  normal: "var(--kharon-fg-secondary)",
  ok: "var(--kharon-status-ok)",
  warn: "var(--kharon-status-run)",
  alert: "var(--kharon-status-fail)",
  dim: "var(--kharon-fg-muted)"
};
function EvidenceTail({ filter, height = 0 }) {
  useLogVersion();
  const boxRef = useRef(null);
  const stickRef = useRef(true);
  const lines2 = getLines();
  const shown = filter === "all" ? lines2 : lines2.filter((l) => l.channel === filter);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el === null || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  });
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", minHeight: 0, flex: height > 0 ? "0 0 auto" : "1 1 auto" }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 6, height: 22, padding: "0 8px", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsxs("span", { style: { fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-muted)" }, children: [
        "\u8BC1\u636E\u8F68 \xB7 ",
        shown.length,
        lines2.length !== shown.length ? `/${lines2.length}` : "",
        " \u884C"
      ] }),
      /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
      /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => clearLogs(), disabled: lines2.length === 0, children: "\u6E05\u7A7A" })
    ] }),
    /* @__PURE__ */ jsx(
      "div",
      {
        ref: boxRef,
        onScroll: (e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
        },
        style: {
          flex: "1 1 auto",
          minHeight: height > 0 ? height : 60,
          overflow: "auto",
          padding: "4px 8px 8px",
          background: "var(--kharon-bg-code)",
          borderTop: "1px solid var(--kharon-border)",
          fontFamily: "var(--kharon-font-mono)",
          fontSize: 11,
          lineHeight: 1.45
        },
        children: shown.length === 0 ? /* @__PURE__ */ jsx("div", { style: { color: "var(--kharon-fg-muted)" }, children: "\u8FD8\u6CA1\u6709\u65E5\u5FD7\u3002\u8DD1\u4E00\u6B21\u95ED\u73AF\u6216\u6253\u5F00\u4E32\u53E3\u540E\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002" }) : shown.map((line, i) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, whiteSpace: "pre-wrap", wordBreak: "break-word" }, children: [
          /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-dimmed)", flex: "0 0 auto" }, children: line.t }),
          /* @__PURE__ */ jsx("span", { style: { color: TONE_COLOR[line.tone], minWidth: 0 }, children: line.text })
        ] }, `${line.seq}-${i}`))
      }
    )
  ] });
}

// src/client/components/StageLadder.tsx
var STATE_TONE = {
  pending: { dot: "var(--kharon-status-idle)", text: "var(--kharon-fg-muted)", label: "\u5F85\u8DD1" },
  running: { dot: "var(--kharon-accent)", text: "var(--kharon-fg-primary)", label: "\u8FD0\u884C\u4E2D" },
  ok: { dot: "var(--kharon-status-ok)", text: "var(--kharon-fg-primary)", label: "\u6210\u529F" },
  failed: { dot: "var(--kharon-status-fail)", text: "var(--kharon-status-fail)", label: "\u5931\u8D25" },
  inconclusive: { dot: "var(--kharon-status-run)", text: "var(--kharon-status-run)", label: "\u672A\u9A8C\u8BC1" },
  skipped: { dot: "var(--kharon-fg-dimmed)", text: "var(--kharon-fg-dimmed)", label: "\u672A\u6267\u884C" },
  cancelled: { dot: "var(--kharon-status-run)", text: "var(--kharon-status-run)", label: "\u5DF2\u53D6\u6D88" }
};
var DOT = {
  pending: "\u25CB",
  running: "\u25D0",
  ok: "\u25CF",
  failed: "\u2715",
  inconclusive: "?",
  skipped: "\u2013",
  cancelled: "\u25CB"
};
var FALLBACK_LABEL = {
  doctor: "\u4F53\u68C0",
  doctor_deep: "\u6DF1\u5EA6\u4F53\u68C0",
  build: "\u7F16\u8BD1",
  report: "\u7528\u91CF\u62A5\u544A",
  flash: "\u70E7\u5F55",
  debug_verify: "\u8C03\u8BD5\u6821\u9A8C",
  monitor: "\u4E32\u53E3\u95ED\u73AF"
};
function stepLabelOf(id, labels) {
  if (labels && typeof labels[id] === "string" && labels[id] !== "") return labels[id];
  if (FALLBACK_LABEL[id]) return FALLBACK_LABEL[id];
  return id.startsWith("tool:") ? `\u5DE5\u5177\xB7${id.slice(5)}` : id;
}
function StageLadder(props) {
  const { steps, availability, labels, focusStep, running, density } = props;
  if (steps.length === 0) return null;
  return /* @__PURE__ */ jsx("div", { role: "list", "aria-label": "\u6D41\u6C34\u7EBF\u72B6\u6001", children: steps.map((step) => {
    const tone = STATE_TONE[step.state] ?? STATE_TONE.pending;
    const available = availability[step.id];
    const ok = available?.ok ?? true;
    const disabled = running || !ok;
    const label = stepLabelOf(step.id, labels);
    const showDetail = density !== "narrow" && step.detail !== "";
    return /* @__PURE__ */ jsxs(
      "div",
      {
        role: "listitem",
        title: available && !ok ? `\u4E0D\u53EF\u7528\uFF1A${available.reason || "\u672A\u77E5\u539F\u56E0"}` : (available?.warn ?? "") !== "" ? available.warn : step.detail || label,
        onClick: () => props.onFocus(step.id),
        style: {
          cursor: "pointer",
          background: focusStep === step.id ? "var(--kharon-bg-raised)" : "transparent",
          borderBottom: "1px solid var(--kharon-border)",
          opacity: step.state === "skipped" ? 0.55 : 1
        },
        children: [
          /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 6, height: 26, padding: "0 8px" }, children: [
            /* @__PURE__ */ jsx("span", { style: { color: tone.dot, width: 12, textAlign: "center" }, children: DOT[step.state] ?? "\u25CB" }),
            /* @__PURE__ */ jsx(
              "span",
              {
                style: {
                  flex: "1 1 auto",
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: "var(--kharon-fs-sm)",
                  color: tone.text,
                  fontWeight: step.state === "running" ? 600 : 400
                },
                children: label
              }
            ),
            /* @__PURE__ */ jsx("span", { style: { fontSize: 10, color: "var(--kharon-fg-muted)", whiteSpace: "nowrap" }, children: tone.label }),
            step.duration_s > 0 ? /* @__PURE__ */ jsx("span", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-muted)" }, children: fmtDur(step.duration_s) }) : null,
            /* @__PURE__ */ jsx(
              Btn,
              {
                compact: true,
                disabled,
                title: ok ? `\u53EA\u8DD1\u8FD9\u4E00\u6B65\uFF1A${label}` : `\u4E0D\u53EF\u7528\uFF1A${available?.reason ?? "\u672A\u77E5\u539F\u56E0"}`,
                onClick: () => props.onRunOne(step.id),
                style: { width: 20, padding: 0 },
                children: "\u25B6"
              }
            )
          ] }),
          showDetail ? /* @__PURE__ */ jsx(
            "div",
            {
              style: {
                padding: "0 8px 5px 26px",
                fontFamily: "var(--kharon-font-mono)",
                fontSize: 11,
                lineHeight: 1.5,
                color: "var(--kharon-fg-secondary)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word"
              },
              children: step.detail
            }
          ) : null
        ]
      },
      step.id
    );
  }) });
}

// src/client/components/RunPane.tsx
function RunPane(props) {
  const { project, card, stepsAll, defaultSteps, run, running, busy, density } = props;
  const [picked, setPicked] = useState(null);
  const [clean, setClean] = useState(false);
  const [jobs, setJobs] = useState("");
  const [plan, setPlan] = useState(null);
  const [planError, setPlanError] = useState(null);
  const [planning, setPlanning] = useState(false);
  const [filter, setFilter] = useState("all");
  const [focusStep, setFocusStep] = useState(null);
  const availability = card?.steps ?? {};
  const selected = picked ?? defaultSteps.filter((s) => stepsAll.includes(s));
  const labels = card?.step_labels;
  const ladder = useMemo(() => {
    if (run.steps.length > 0) return run.steps;
    return selected.map((id, index) => ({ id, index, state: "pending", detail: "", duration_s: 0 }));
  }, [run.steps, selected.join(",")]);
  const toggle = (id) => {
    const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
    setPicked(next);
    setPlan(null);
  };
  const jobsNum = (() => {
    const n = Number(jobs);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const doPreview = async () => {
    if (project === "") return;
    setPlanning(true);
    setPlanError(null);
    try {
      setPlan(await api.plan({ project, steps: selected, clean, jobs: jobsNum ?? void 0 }));
    } catch (error) {
      setPlanError(messageOf(error));
    } finally {
      setPlanning(false);
    }
  };
  const doRun = () => {
    if (project === "") return;
    setPlan(null);
    props.onRun(selected, clean, jobsNum);
  };
  if (project === "") {
    return /* @__PURE__ */ jsx(Empty, { text: "\u5148\u5728\u9876\u90E8\u9009\u4E00\u4E2A\u5DE5\u7A0B\uFF0C\u6216\u5728\u300C\u5DE5\u7A0B\u300D\u9875\u91CC\u6311\u4E00\u4E2A\u3002" });
  }
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { padding: "6px 8px", display: "flex", flexDirection: "column", gap: 6, flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx("div", { style: { display: "flex", flexWrap: "wrap", gap: 4 }, children: stepsAll.map((id) => {
        const on = selected.includes(id);
        const av = availability[id];
        const ok = av?.ok ?? true;
        const label = stepLabelOf(id, labels);
        const tip = !ok ? `${label} \u4E0D\u53EF\u7528\uFF1A${av?.reason ?? "\u672A\u77E5\u539F\u56E0"}` : (av?.warn ?? "") !== "" ? `${label}\uFF1A${av.warn}` : on ? `\u53D6\u6D88 ${label}` : `\u9009\u4E2D ${label}`;
        return /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            title: tip,
            onClick: () => toggle(id),
            style: {
              height: 20,
              padding: "0 7px",
              borderRadius: "var(--kharon-radius-sm)",
              border: `1px solid ${on ? "var(--kharon-btn-border)" : "var(--kharon-border)"}`,
              background: on ? "var(--kharon-btn-bg)" : "transparent",
              color: on ? "var(--kharon-fg-primary)" : ok ? "var(--kharon-fg-secondary)" : "var(--kharon-fg-dimmed)",
              fontSize: "var(--kharon-fs-xs)",
              cursor: "pointer"
            },
            children: label
          },
          id
        );
      }) }),
      /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsxs("label", { style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-secondary)" }, children: [
          /* @__PURE__ */ jsx("input", { type: "checkbox", checked: clean, onChange: (e) => {
            setClean(Boolean(e.target.checked));
            setPlan(null);
          } }),
          "clean"
        ] }),
        /* @__PURE__ */ jsxs("label", { style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: "var(--kharon-fs-xs)", color: "var(--kharon-fg-secondary)" }, children: [
          "jobs",
          /* @__PURE__ */ jsx(
            "input",
            {
              value: jobs,
              placeholder: "\u81EA\u52A8",
              onChange: (e) => {
                setJobs(String(e.target.value).replace(/[^\d]/g, ""));
                setPlan(null);
              },
              style: {
                width: 42,
                height: 18,
                padding: "0 4px",
                borderRadius: "var(--kharon-radius-sm)",
                border: "1px solid var(--kharon-border)",
                background: "var(--kharon-bg-code)",
                color: "var(--kharon-fg-primary)",
                fontSize: 11
              }
            }
          )
        ] }),
        /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
        /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || running || planning || selected.length === 0, onClick: doPreview, children: "\u9884\u89C8\u547D\u4EE4" }),
        running ? /* @__PURE__ */ jsx(Btn, { compact: true, danger: true, onClick: props.onCancel, disabled: busy, children: "\u53D6\u6D88 run" }) : /* @__PURE__ */ jsx(Btn, { compact: true, primary: true, disabled: busy || selected.length === 0, onClick: doRun, children: "\u8FD0\u884C" })
      ] })
    ] }),
    planError !== null ? /* @__PURE__ */ jsx("div", { style: { padding: "0 8px 6px", color: "var(--kharon-status-fail)", fontSize: "var(--kharon-fs-xs)" }, children: planError }) : null,
    plan !== null ? /* @__PURE__ */ jsxs(
      "div",
      {
        style: {
          maxHeight: "38%",
          overflow: "auto",
          borderTop: "1px solid var(--kharon-border)",
          padding: "4px 8px",
          background: "var(--kharon-bg-code)",
          flex: "0 0 auto"
        },
        children: [
          plan.warnings.map((w, i) => /* @__PURE__ */ jsxs("div", { style: { color: "var(--kharon-status-run)", fontSize: 11 }, children: [
            "\u26A0 ",
            w
          ] }, `w-${i}`)),
          plan.plan.map((p) => /* @__PURE__ */ jsxs("div", { style: { marginBottom: 6 }, children: [
            /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4 }, children: [
              /* @__PURE__ */ jsx("span", { style: { fontSize: 11, color: "var(--kharon-fg-primary)" }, children: stepLabelOf(p.step, labels) }),
              p.blocked ? /* @__PURE__ */ jsx(Tag, { tone: "fail", children: "\u4F1A\u88AB\u524D\u7F6E\u4EA7\u7269\u6321\u4F4F" }) : null,
              !p.spawns ? /* @__PURE__ */ jsx(Tag, { children: "\u540C\u8FDB\u7A0B" }) : null
            ] }),
            p.commands.map((argv, i) => /* @__PURE__ */ jsxs("div", { style: { fontFamily: "var(--kharon-font-mono)", fontSize: 10, color: "var(--kharon-fg-secondary)", wordBreak: "break-all" }, children: [
              "$ ",
              argv.join(" ")
            ] }, `c-${i}`)),
            p.note !== "" ? /* @__PURE__ */ jsx("div", { style: { fontSize: 10, color: "var(--kharon-fg-muted)" }, children: p.note }) : null,
            p.effects.map((ef, i) => /* @__PURE__ */ jsxs("div", { style: { fontSize: 10, color: "var(--kharon-status-run)" }, children: [
              "\u526F\u4F5C\u7528\uFF1A",
              ef
            ] }, `e-${i}`))
          ] }, p.step)),
          plan.plan.length === 0 ? /* @__PURE__ */ jsx("div", { style: { fontSize: 11, color: "var(--kharon-fg-muted)" }, children: "\u6CA1\u6709\u8981\u6267\u884C\u7684\u6B65\u9AA4\u3002" }) : null
        ]
      }
    ) : null,
    /* @__PURE__ */ jsxs(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "3px 8px",
          borderTop: "1px solid var(--kharon-border)",
          fontSize: "var(--kharon-fs-xs)",
          color: "var(--kharon-fg-muted)",
          flex: "0 0 auto"
        },
        children: [
          /* @__PURE__ */ jsx("span", { children: run.run === null ? "\u672A\u5F00\u59CB" : `run ${run.run.slice(0, 12)}` }),
          /* @__PURE__ */ jsx("span", { children: "\xB7" }),
          /* @__PURE__ */ jsx("span", { style: { color: run.status === "failed" ? "var(--kharon-status-fail)" : run.status === "ok" ? "var(--kharon-status-ok)" : "var(--kharon-fg-muted)" }, children: run.status }),
          run.endedAt !== null && run.startedAt !== null ? /* @__PURE__ */ jsxs("span", { children: [
            "\xB7 ",
            fmtDur(run.endedAt - run.startedAt)
          ] }) : null,
          run.overrun > 0 ? /* @__PURE__ */ jsxs(Tag, { tone: "warn", children: [
            "\u4E22\u5F03 ",
            run.overrun
          ] }) : null,
          /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto" } }),
          /* @__PURE__ */ jsxs(
            "select",
            {
              value: filter,
              onChange: (e) => setFilter(String(e.target.value)),
              style: {
                height: 18,
                border: "1px solid var(--kharon-border)",
                borderRadius: "var(--kharon-radius-sm)",
                background: "transparent",
                color: "var(--kharon-fg-secondary)",
                fontSize: 10
              },
              children: [
                /* @__PURE__ */ jsx("option", { value: "all", children: "\u5168\u90E8\u65E5\u5FD7" }),
                /* @__PURE__ */ jsx("option", { value: "stdout", children: "stdout" }),
                /* @__PURE__ */ jsx("option", { value: "stderr", children: "stderr" }),
                /* @__PURE__ */ jsx("option", { value: "run", children: "\u6B65\u9AA4\u6458\u8981" }),
                /* @__PURE__ */ jsx("option", { value: "serial", children: "\u4E32\u53E3" })
              ]
            }
          )
        ]
      }
    ),
    /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }, children: [
      ladder.length > 0 ? /* @__PURE__ */ jsx("div", { style: { flex: "0 0 auto", maxHeight: "46%", overflow: "auto" }, children: /* @__PURE__ */ jsx(
        StageLadder,
        {
          steps: ladder,
          availability,
          labels,
          focusStep,
          running,
          density,
          onFocus: setFocusStep,
          onRunOne: (step) => props.onRun([step], clean, jobsNum)
        }
      ) }) : null,
      /* @__PURE__ */ jsx(EvidenceTail, { filter })
    ] })
  ] });
}

// src/client/components/SerialPane.tsx
var PREF_KEY = "kharon.serial.pref";
var TAIL_MAX = 800;
function readPref() {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw === null) return {};
    const o = JSON.parse(raw);
    const out = {};
    if (typeof o.port === "string" && o.port !== "") out.port = o.port;
    if (typeof o.baud === "number" && o.baud > 0) out.baud = o.baud;
    return out;
  } catch {
    return {};
  }
}
function writePref(p) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
  }
}
function SerialPane(props) {
  const pref = readPref();
  const [snap, setSnap] = useState(null);
  const [lines2, setLines] = useState([]);
  const [port, setPort] = useState(pref.port ?? "");
  const [baud, setBaud] = useState(String(pref.baud ?? props.defaultBaud ?? 115200));
  const [data, setData] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const afterRef = useRef(0);
  const boxRef = useRef(null);
  const stickRef = useRef(true);
  const baudNum = Number(baud) > 0 ? Number(baud) : void 0;
  useEffect(() => {
    if (!props.active) return;
    let alive = true;
    let timer2;
    const tick = async () => {
      try {
        const tail = await api.serialMonitor(afterRef.current);
        if (!alive) return;
        const { lines: incoming, gap: _gap, ...rest } = tail;
        setSnap(rest);
        if (incoming.length > 0) {
          afterRef.current = incoming[incoming.length - 1].seq;
          setLines((prev) => {
            const next = prev.concat(incoming);
            return next.length > TAIL_MAX ? next.slice(next.length - TAIL_MAX) : next;
          });
        }
      } catch (error) {
        if (alive) setNotice({ tone: "fail", text: messageOf(error) });
      } finally {
        if (alive) timer2 = setTimeout(tick, 800);
      }
    };
    void tick();
    return () => {
      alive = false;
      if (timer2 !== void 0) clearTimeout(timer2);
    };
  }, [props.active, props.project]);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el === null || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [lines2]);
  const act = async (action) => {
    setBusy(true);
    setNotice(null);
    try {
      writePref({ port: port || void 0, baud: baudNum });
      const out = await api.serialAction(action, {
        project: props.project,
        port: port || void 0,
        baud: baudNum
      });
      const err = typeof out.error === "string" ? out.error : "";
      if (err !== "") setNotice({ tone: "fail", text: err });
      else if (action === "clear") {
        setLines([]);
        afterRef.current = 0;
      } else setNotice({ tone: "ok", text: `${action} \u6210\u529F` });
    } catch (error) {
      setNotice({ tone: "fail", text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (data === "") return;
    setBusy(true);
    setNotice(null);
    try {
      const out = await api.serialWrite({
        project: props.project,
        data,
        port: port || void 0,
        baud: baudNum
      });
      if (out.ok) setNotice({ tone: "ok", text: `\u5DF2\u5199 ${out.written}/${out.payload_bytes} \u5B57\u8282${out.via === "monitor" ? "\uFF08\u8D70\u76D1\u89C6\u4F1A\u8BDD\uFF09" : ""}` });
      else setNotice({ tone: "fail", text: out.error ?? "\u5199\u5165\u5931\u8D25" });
      setData("");
    } catch (error) {
      setNotice({ tone: "fail", text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };
  const active = snap?.active === true;
  const stateText = active ? snap?.state ?? "live" : "\u672A\u6253\u5F00";
  return /* @__PURE__ */ jsxs("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", flexWrap: "wrap", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsxs(
        "select",
        {
          value: port,
          onChange: (e) => setPort(String(e.target.value)),
          title: "\u7AEF\u53E3\uFF08\u7A7A = \u8DDF\u968F\u5DE5\u7A0B/\u5BBF\u4E3B\u9ED8\u8BA4\uFF0Cauto \u7531\u5185\u6838\u9009\uFF09",
          style: {
            flex: "1 1 100px",
            minWidth: 0,
            height: 20,
            border: "1px solid var(--kharon-border)",
            borderRadius: "var(--kharon-radius-sm)",
            background: "var(--kharon-bg-code)",
            color: "var(--kharon-fg-primary)",
            fontSize: 11
          },
          children: [
            /* @__PURE__ */ jsx("option", { value: "", children: "\u81EA\u52A8\uFF08\u5185\u6838\u9009\u53E3\uFF09" }),
            props.ports.map((p) => /* @__PURE__ */ jsx("option", { value: p.name, children: p.name }, p.name))
          ]
        }
      ),
      /* @__PURE__ */ jsx(
        "input",
        {
          value: baud,
          onChange: (e) => setBaud(String(e.target.value).replace(/[^\d]/g, "")),
          style: {
            width: 62,
            height: 20,
            padding: "0 4px",
            border: "1px solid var(--kharon-border)",
            borderRadius: "var(--kharon-radius-sm)",
            background: "var(--kharon-bg-code)",
            color: "var(--kharon-fg-primary)",
            fontSize: 11
          }
        }
      ),
      active ? /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy, onClick: () => void act("close"), children: "\u5173\u95ED" }) : /* @__PURE__ */ jsx(Btn, { compact: true, primary: true, disabled: busy || props.project === "", onClick: () => void act("open"), children: "\u6253\u5F00" }),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !active, onClick: () => void act(snap?.paused ? "resume" : "pause"), children: snap?.paused ? "\u7EE7\u7EED" : "\u6682\u505C" }),
      /* @__PURE__ */ jsx(Btn, { compact: true, disabled: busy || !active, onClick: () => void act("clear"), children: "\u6E05\u7A7A" })
    ] }),
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", alignItems: "center", gap: 5, padding: "0 8px 5px", fontSize: 10, color: "var(--kharon-fg-muted)", flexWrap: "wrap", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx(Tag, { tone: active ? "ok" : "idle", children: stateText }),
      snap?.port ? /* @__PURE__ */ jsxs("span", { children: [
        snap.port,
        " @ ",
        snap.baud ?? "?"
      ] }) : null,
      snap?.backend ? /* @__PURE__ */ jsxs("span", { children: [
        "\xB7 ",
        snap.backend
      ] }) : null,
      snap?.paused ? /* @__PURE__ */ jsx(Tag, { tone: "warn", children: "\u5DF2\u6682\u505C" }) : null,
      snap?.error ?? snap?.last_error ? /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-status-fail)" }, children: snap?.error ?? snap?.last_error }) : null
    ] }),
    notice !== null ? /* @__PURE__ */ jsx("div", { style: { padding: "0 8px 4px", fontSize: 11, color: notice.tone === "ok" ? "var(--kharon-status-ok)" : "var(--kharon-status-fail)" }, children: notice.text }) : null,
    /* @__PURE__ */ jsx(
      "div",
      {
        ref: boxRef,
        onScroll: (e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
        },
        style: {
          flex: "1 1 auto",
          minHeight: 0,
          overflow: "auto",
          margin: "0 8px",
          padding: "4px 6px",
          background: "var(--kharon-bg-code)",
          border: "1px solid var(--kharon-border)",
          borderRadius: "var(--kharon-radius-sm)",
          fontFamily: "var(--kharon-font-mono)",
          fontSize: 11,
          lineHeight: 1.45
        },
        children: lines2.length === 0 ? /* @__PURE__ */ jsx(Empty, { text: props.project === "" ? "\u5148\u9009\u5DE5\u7A0B\u3002" : "\u6253\u5F00\u4E32\u53E3\u540E\uFF0C\u8BBE\u5907\u8BF4\u7684\u8BDD\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002" }) : lines2.map((l) => /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 6, whiteSpace: "pre-wrap", wordBreak: "break-word" }, children: [
          /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-dimmed)", flex: "0 0 auto" }, children: l.t }),
          /* @__PURE__ */ jsx("span", { style: { color: "var(--kharon-fg-secondary)" }, children: l.text })
        ] }, l.seq))
      }
    ),
    /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: 4, padding: "6px 8px", flex: "0 0 auto" }, children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: data,
          placeholder: "\u53D1\u4E00\u6761\uFF08\u56DE\u8F66\u53D1\u9001\uFF09",
          onChange: (e) => setData(String(e.target.value)),
          onKeyDown: (e) => {
            if (e.key === "Enter") void send();
          },
          style: {
            flex: "1 1 auto",
            minWidth: 0,
            height: 22,
            padding: "0 6px",
            border: "1px solid var(--kharon-border)",
            borderRadius: "var(--kharon-radius-sm)",
            background: "var(--kharon-bg-code)",
            color: "var(--kharon-fg-primary)",
            fontFamily: "var(--kharon-font-mono)",
            fontSize: 11
          }
        }
      ),
      /* @__PURE__ */ jsx(Btn, { compact: true, primary: true, disabled: busy || data === "", onClick: () => void send(), children: "\u53D1\u9001" })
    ] })
  ] });
}

// src/client/KharonPane.tsx
var PROJECT_KEY = "kharon.project";
var TABS = [
  { id: "project", label: "\u5DE5\u7A0B" },
  { id: "chip", label: "\u63A5\u5165" },
  { id: "run", label: "\u8FD0\u884C" },
  { id: "serial", label: "\u4E32\u53E3" },
  { id: "debug", label: "\u8C03\u8BD5" },
  { id: "modbus", label: "Modbus" },
  { id: "dash", label: "\u8BBE\u5907\u6811" }
];
function tierOf(width) {
  if (width < 420) return "narrow";
  if (width < 700) return "mid";
  return "wide";
}
function readProject() {
  try {
    return localStorage.getItem(PROJECT_KEY) ?? "";
  } catch {
    return "";
  }
}
function writeProject(name) {
  try {
    localStorage.setItem(PROJECT_KEY, name);
  } catch {
  }
}
function KharonPane(props) {
  const { sessionId, visible = true } = props;
  const rootRef = useRef(null);
  const streamRef = useRef(null);
  const claimedRef = useRef("");
  const run = useRun();
  const [tab, setTab] = useState("run");
  const [width, setWidth] = useState(0);
  const [caps, setCaps] = useState(null);
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(readProject());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState(null);
  const [scheme, setScheme] = useState(currentScheme());
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    setActiveRoot(el);
    globalThis.__kharonSessionId = () => sessionId;
    return () => setActiveRoot(null);
  }, [sessionId]);
  useLayoutEffect(() => {
    ensureThemeStyle();
    setScheme(currentScheme());
  }, []);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const ob = new MutationObserver(() => setScheme(currentScheme()));
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-color-scheme", "class"] });
    return () => ob.disconnect();
  }, []);
  useEffect(() => {
    const el = rootRef.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(Math.round(entry.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.projects();
      setProjects(res.projects ?? []);
      setProject((prev) => {
        if (prev !== "" && (res.projects ?? []).some((p) => p.name === prev)) return prev;
        const first = res.projects?.[0]?.name ?? "";
        writeProject(first);
        return first;
      });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let alive = true;
    void api.capabilities().then((c) => {
      if (alive) setCaps(c);
    }).catch((err) => {
      if (alive) setError(messageOf(err));
    });
    void loadProjects();
    return () => {
      alive = false;
    };
  }, [loadProjects]);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let timer2;
    const tick = async () => {
      try {
        const { active } = await api.runsActive();
        if (!alive) return;
        const mine = active.find((a) => a.project === project) ?? active[0];
        if (mine && mine.run !== claimedRef.current) {
          claimedRef.current = mine.run;
          resetRun();
          setRunId(mine.run);
        }
      } catch {
      } finally {
        if (alive) timer2 = setTimeout(tick, 2500);
      }
    };
    void tick();
    return () => {
      alive = false;
      if (timer2 !== void 0) clearTimeout(timer2);
    };
  }, [visible, project]);
  useEffect(() => {
    if (runId === null) return;
    const stream = new EventStream({ run: runId }, {
      onEvent: (event) => {
        applyEvent(event);
        ingest(event);
      },
      onClosed: (reason) => {
        applyClosed(reason);
      }
    });
    streamRef.current = stream;
    return () => {
      stream.dispose();
      streamRef.current = null;
    };
  }, [runId]);
  useEffect(() => {
    streamRef.current?.setVisible(visible);
  }, [visible, runId]);
  const selectProject = (name) => {
    setProject(name);
    writeProject(name);
    if (run.project !== name && run.status === "idle") setRunId(null);
  };
  const onChipProjectCreated = useCallback((name) => {
    setProject(name);
    writeProject(name);
    void loadProjects();
  }, [loadProjects]);
  const card = useMemo(() => projects.find((p) => p.name === project) ?? null, [projects, project]);
  const stepsAll = caps?.steps?.all ?? ["doctor", "build", "flash", "monitor"];
  const defaultSteps = caps?.steps?.default ?? ["doctor", "build"];
  const startRun = async (steps, clean, jobs) => {
    if (project === "") return;
    setBusy(true);
    setError("");
    try {
      resetRun();
      const started = await api.startRun({
        project,
        steps,
        clean,
        jobs: jobs ?? void 0
      });
      claimedRef.current = started.run;
      setRunId(started.run);
      setTab("run");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const cancelRun = async () => {
    if (run.run === null) return;
    setBusy(true);
    setError("");
    try {
      await api.cancelRun(run.run);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const running = run.status === "running";
  const tier = tierOf(width);
  const kernelOk = caps !== null;
  return /* @__PURE__ */ jsxs(
    "div",
    {
      ref: rootRef,
      className: `${ROOT_CLASS} kharon-root`,
      "data-kharon-scheme": scheme,
      style: {
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        background: "var(--kharon-bg-canvas)",
        color: "var(--kharon-fg-primary)",
        fontFamily: "var(--kharon-font-sans)",
        fontSize: "var(--kharon-fs-sm)",
        containerType: "size"
      },
      children: [
        /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "5px 8px",
              flex: "0 0 auto",
              borderBottom: "1px solid var(--kharon-border)",
              background: "var(--kharon-bg-surface)"
            },
            children: [
              /* @__PURE__ */ jsx(Dot, { tone: kernelOk ? "ok" : "fail" }),
              /* @__PURE__ */ jsxs(
                "select",
                {
                  value: project,
                  onChange: (e) => selectProject(String(e.target.value)),
                  title: "\u5F53\u524D\u5DE5\u7A0B\uFF08\u7A7A = \u5185\u6838\u6CA1\u6709\u767B\u8BB0\u4EFB\u4F55\u5DE5\u7A0B\uFF09",
                  style: {
                    flex: "1 1 auto",
                    minWidth: 0,
                    height: 22,
                    padding: "0 4px",
                    border: "1px solid var(--kharon-border)",
                    borderRadius: "var(--kharon-radius-sm)",
                    background: "var(--kharon-bg-code)",
                    color: "var(--kharon-fg-primary)",
                    fontFamily: "var(--kharon-font-sans)",
                    fontSize: "var(--kharon-fs-xs)"
                  },
                  children: [
                    projects.length === 0 ? /* @__PURE__ */ jsx("option", { value: "", children: "\uFF08\u65E0\u5DE5\u7A0B\uFF09" }) : null,
                    projects.map((p) => /* @__PURE__ */ jsx("option", { value: p.name, children: p.name }, p.name))
                  ]
                }
              ),
              running ? /* @__PURE__ */ jsx(Tag, { tone: "warn", children: "\u8FD0\u884C\u4E2D" }) : null,
              /* @__PURE__ */ jsx(Btn, { compact: true, disabled: loading, onClick: () => void loadProjects(), children: loading ? "\u2026" : "\u5237\u65B0" })
            ]
          }
        ),
        /* @__PURE__ */ jsx(
          "div",
          {
            style: {
              display: "flex",
              gap: 0,
              flex: "0 0 auto",
              borderBottom: "1px solid var(--kharon-border)",
              overflowX: "auto"
            },
            children: TABS.map((t) => {
              const on = tab === t.id;
              return /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  onClick: () => setTab(t.id),
                  style: {
                    height: 24,
                    padding: "0 9px",
                    border: "none",
                    borderBottom: `2px solid ${on ? "var(--kharon-accent)" : "transparent"}`,
                    background: "transparent",
                    color: on ? "var(--kharon-fg-primary)" : "var(--kharon-fg-muted)",
                    fontSize: "var(--kharon-fs-xs)",
                    cursor: "pointer",
                    whiteSpace: "nowrap"
                  },
                  children: t.label
                },
                t.id
              );
            })
          }
        ),
        error !== "" ? /* @__PURE__ */ jsxs(
          "div",
          {
            role: "alert",
            style: {
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 8px",
              flex: "0 0 auto",
              borderBottom: "1px solid var(--kharon-border)",
              color: "var(--kharon-status-fail)",
              fontSize: "var(--kharon-fs-xs)"
            },
            children: [
              /* @__PURE__ */ jsx("span", { style: { flex: "1 1 auto", wordBreak: "break-word" }, children: error }),
              /* @__PURE__ */ jsx(Btn, { compact: true, onClick: () => setError(""), children: "\xD7" })
            ]
          }
        ) : null,
        /* @__PURE__ */ jsxs("div", { style: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }, children: [
          tab === "project" ? /* @__PURE__ */ jsx(
            ProjectPane,
            {
              projects,
              selected: project,
              loading,
              onSelect: selectProject,
              onRefresh: () => void loadProjects(),
              onOpenRun: () => setTab("run")
            }
          ) : null,
          tab === "chip" ? /* @__PURE__ */ jsx(ChipPane, { active: visible && tab === "chip", onProjectCreated: onChipProjectCreated }) : null,
          tab === "run" ? /* @__PURE__ */ jsx(
            RunPane,
            {
              project,
              card,
              stepsAll,
              defaultSteps,
              run,
              running,
              busy,
              density: tier,
              onRun: (steps, clean, jobs) => void startRun(steps, clean, jobs),
              onCancel: () => void cancelRun()
            }
          ) : null,
          tab === "serial" ? /* @__PURE__ */ jsx(
            SerialPane,
            {
              project,
              ports: caps?.serial?.ports ?? [],
              defaultBaud: card?.serial?.baud ?? caps?.serial?.host_baud ?? 115200,
              active: visible && tab === "serial"
            }
          ) : null,
          tab === "debug" ? /* @__PURE__ */ jsx(DebugPane, { project, active: visible && tab === "debug" }) : null,
          tab === "modbus" ? /* @__PURE__ */ jsx(
            ModbusPane,
            {
              project,
              ports: caps?.serial?.ports ?? [],
              defaultBaud: card?.serial?.baud ?? caps?.serial?.host_baud ?? 115200,
              active: visible && tab === "modbus"
            }
          ) : null,
          tab === "dash" ? /* @__PURE__ */ jsx(DashPane, { project, card, active: visible && tab === "dash", onOpenProject: selectProject }) : null
        ] })
      ]
    }
  );
}

// src/client/KharonSettings.tsx
var BOOT_COMMAND = "cd kharon-ide && kharon.cmd bootstrap --full";
var EX_COMMAND = "cd kharon-ide && kharon.cmd examples --init";
function msgOf(error) {
  return error instanceof Error ? error.message : String(error);
}
async function getJson(path) {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  const text = await res.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!res.ok) {
    const record = body && typeof body === "object" ? body : {};
    const detail = record.message || record.error || `HTTP ${res.status}`;
    throw new Error(String(detail));
  }
  return body;
}
async function postJson(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body ?? {})
  });
  const text = await res.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const record = parsed && typeof parsed === "object" ? parsed : {};
    throw new Error(String(record.message || record.error || `HTTP ${res.status}`));
  }
  return parsed;
}
function flatten(nodes) {
  const out = [];
  const walk = (list) => {
    for (const node of list || []) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return out;
}
function factsOf(node) {
  const out = {};
  for (const f of node?.facts || []) out[f.label] = f.value;
  return out;
}
function childOf(node, suffix) {
  return (node.children || []).find((c) => c.id === `${node.id}:${suffix}`) || null;
}
function versionOf(node) {
  const v = factsOf(node)["\u7248\u672C"];
  return v && v !== "\u2014" ? v : "";
}
function compactVersion(text) {
  const value = String(text || "");
  const m = value.match(/\d+\.\d+(?:\.\d+)?/);
  return m ? m[0] : value || "\u2014";
}
function clip(text, max) {
  const t = String(text || "");
  return t.length > max ? `${t.slice(0, max - 1)}\u2026` : t;
}
function chipRows(tree) {
  const all = flatten(tree);
  const sharedModules = all.find((n) => n.id === "shared:modules");
  const modules = sharedModules ? flatten(sharedModules.children).filter((n) => n.kind === "module") : [];
  const unpulled = modules.filter((n) => n.status === "missing").length;
  return all.filter((n) => n.kind === "part" || n.kind === "chip").map((chip) => {
    const facts = factsOf(chip);
    const packs = childOf(chip, "packs");
    const env = childOf(chip, "env");
    const tools = childOf(chip, "toolchain");
    const projects = childOf(chip, "projects");
    const envMissing = flatten(env?.children).filter((n) => n.status === "missing");
    const toolMissing = flatten(tools?.children).filter((n) => n.status === "missing");
    const packKids = packs?.children || [];
    const fail = envMissing.length > 0 || toolMissing.length > 0 || packKids.length === 0;
    const status = fail ? "fail" : unpulled > 0 ? "warn" : "ok";
    const packText = packKids.length > 0 ? packKids.map((k) => {
      const v = versionOf(k);
      return v ? `${k.label} ${v}` : k.label;
    }).join(" \xB7 ") : "\u2014";
    const toolKids = tools?.children || [];
    const gcc = toolKids.find((k) => /gcc/i.test(k.label));
    const openocd = toolKids.find((k) => /openocd/i.test(k.label));
    const toolText = toolKids.length > 0 ? [gcc ? `gcc ${versionOf(gcc) || "\u2014"}` : "", openocd ? `ocd ${versionOf(openocd) || "\u2014"}` : ""].filter(Boolean).join(" \xB7 ") : "\u2014";
    const hal = flatten(env?.children).find((n) => n.kind === "group" && n.id.endsWith(":hal"));
    const westText = hal?.badge || "\u2014";
    return {
      id: chip.id,
      label: chip.label,
      vendor: facts["\u5382\u5546"] || "\u2014",
      core: facts["\u5185\u6838"] || "\u2014",
      target: chip.target || "",
      status,
      packsText: packText,
      envText: env ? `${env.badge || "\u73AF\u5883"}${envMissing.length ? ` \xB7 \u7F3A ${envMissing.length}` : ""}` : "\u2014",
      toolText,
      westText,
      projects: (projects?.children || []).length,
      missing: envMissing.length + toolMissing.length
    };
  });
}
function chipIdOfProject(tree, projectName) {
  if (!projectName) return null;
  for (const chip of flatten(tree).filter((n) => n.kind === "part" || n.kind === "chip")) {
    const hit = flatten(chip.children).some((n) => n.project && n.project.name === projectName);
    if (hit) return chip.id;
  }
  return null;
}
function collectProjects(tree) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const node of flatten(tree)) {
    const project = node.project;
    if (!project || !project.name || seen.has(project.name)) continue;
    seen.add(project.name);
    out.push({ name: project.name, target: project.target || "" });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
function levelTone(level) {
  if (level === "L0") return "ok";
  if (level === "L1") return "accent";
  if (level === "L2") return "warn";
  if (level === "L3") return "fail";
  return "";
}
function paramTitle(params) {
  if (!params || params.length === 0) return "\u65E0\u53C2\u6570";
  return params.map((p) => `${p.required ? "* " : ""}${p.name}: ${p.type}`).join("\n");
}
function deepLabel(deep) {
  if (!deep) return { text: "\u672A\u8DD1", tone: "" };
  if (deep.status === "running") return { text: "\u8FD0\u884C\u4E2D", tone: "warn" };
  if (deep.status === "ok") return { text: "\u901A\u8FC7", tone: "ok" };
  if (deep.status === "timeout") return { text: "\u8D85\u65F6\uFF08\u5185\u6838\u5FD9\uFF09", tone: "warn" };
  return { text: `\u672A\u901A\u8FC7\uFF08${deep.status}\uFF09`, tone: "fail" };
}
function formatAudit(line) {
  if (typeof line.raw === "string") return line.raw;
  const at = typeof line.at === "string" ? line.at.slice(11, 19) : "--:--:--";
  return `${at}  ${String(line.action || "?")}  ${String(line.target || "")}  \u2192 ${String(line.result || "?")}`;
}
function Badge({ tone, children }) {
  return /* @__PURE__ */ jsx("span", { className: "ks-badge", "data-tone": tone || void 0, children });
}
function KharonSettings(_props) {
  const scheme = currentScheme();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cap, setCap] = useState(null);
  const [tree, setTree] = useState(null);
  const [face, setFace] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState("");
  const [selectedChip, setSelectedChip] = useState("");
  const [projectName, setProjectName] = useState("");
  const [deny, setDeny] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [deep, setDeep] = useState(null);
  const pollCount = useRef(0);
  const [boot, setBoot] = useState(null);
  const [bootBusy, setBootBusy] = useState("");
  const [bootConfirm, setBootConfirm] = useState(false);
  const [bootShowPlan, setBootShowPlan] = useState(false);
  const [bootJob, setBootJob] = useState(null);
  const [bootFail, setBootFail] = useState("");
  const [bootNotice, setBootNotice] = useState(null);
  const [bootCopied, setBootCopied] = useState(false);
  const [plat, setPlat] = useState(null);
  const [platBusy, setPlatBusy] = useState("");
  const [platRef, setPlatRef] = useState("");
  const [platMode, setPlatMode] = useState("full");
  const [platChip, setPlatChip] = useState("");
  const [platPreview, setPlatPreview] = useState(null);
  const [platAccept, setPlatAccept] = useState(false);
  const [platConfirm, setPlatConfirm] = useState(false);
  const [platJob, setPlatJob] = useState(null);
  const [platFail, setPlatFail] = useState("");
  const [platNotice, setPlatNotice] = useState(null);
  const [platCopied, setPlatCopied] = useState(false);
  const bootLogRef = useRef(null);
  const [ex, setEx] = useState(null);
  const [exBusy, setExBusy] = useState("");
  const [exConfirm, setExConfirm] = useState(false);
  const [exFail, setExFail] = useState("");
  const [exNotice, setExNotice] = useState(null);
  const [ws, setWs] = useState(null);
  const [wsPath, setWsPath] = useState("");
  const [wsBusy, setWsBusy] = useState("");
  const [wsFail, setWsFail] = useState("");
  const [wsNotice, setWsNotice] = useState(null);
  const [wsConfirm, setWsConfirm] = useState(false);
  const [wsCandidates, setWsCandidates] = useState([]);
  const [wsPkg, setWsPkg] = useState("");
  const [wsLaunchUrl, setWsLaunchUrl] = useState("");
  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    const [capResult, treeResult, faceResult] = await Promise.allSettled([
      getJson("/kharon/api/capabilities"),
      getJson(`/kharon/api/workspace/tree${refresh ? "?refresh=1" : ""}`),
      getJson("/kharon/api/toolface")
    ]);
    const problems = [];
    if (capResult.status === "fulfilled") setCap(capResult.value);
    else problems.push(`\u5185\u6838\u80FD\u529B\uFF1A${msgOf(capResult.reason)}`);
    if (treeResult.status === "fulfilled") setTree(treeResult.value);
    else problems.push(`\u5DE5\u4F5C\u533A\u6811\uFF1A${msgOf(treeResult.reason)}`);
    if (faceResult.status === "fulfilled") setFace(faceResult.value);
    else problems.push(`\u5DE5\u5177\u80FD\u529B\u9875\uFF1A${msgOf(faceResult.reason)}`);
    setError(problems.join("\n"));
    setLoading(false);
    return faceResult;
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  const loadBoot = useCallback(async () => {
    setBootBusy("plan");
    try {
      const body = await getJson(withSession("/kharon/api/bootstrap"));
      setBoot(body);
      if (body.ok) setBootFail("");
      return body;
    } catch (error2) {
      setBoot(null);
      setBootFail(`\u73AF\u5883\u8BA1\u5212\u8BFB\u53D6\u5931\u8D25\uFF1A${msgOf(error2)}`);
      return null;
    } finally {
      setBootBusy("");
    }
  }, []);
  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);
  const loadPlat = useCallback(async (refresh = false) => {
    setPlatBusy(refresh ? "refresh" : "versions");
    setPlatFail("");
    try {
      const query = refresh ? "?refresh=1" : "";
      const body = await getJson(withSession(`/kharon/api/platform${query}`));
      setPlat(body);
      if (body.ok && body.verified?.commit) {
        setPlatRef((prev) => prev || body.verified?.commit || "");
      }
      return body;
    } catch (error2) {
      setPlatFail(`\u7248\u672C\u5217\u8868\u8BFB\u53D6\u5931\u8D25\uFF1A${msgOf(error2)}`);
      return null;
    } finally {
      setPlatBusy("");
    }
  }, []);
  useEffect(() => {
    void loadPlat(false);
  }, [loadPlat]);
  const previewPlat = useCallback(async (ref, mode, chip) => {
    if (ref === "") return;
    setPlatBusy("preview");
    setPlatPreview(null);
    try {
      const params = new URLSearchParams({ ref });
      if (mode === "full") params.set("mode", "full");
      else if (chip !== "") params.set("chip", chip);
      const body = await getJson(
        withSession(`/kharon/api/platform?${params.toString()}`)
      );
      setPlatPreview(body);
      setPlatAccept(false);
    } catch (error2) {
      setPlatFail(`\u9884\u89C8\u5931\u8D25\uFF1A${msgOf(error2)}`);
    } finally {
      setPlatBusy("");
    }
  }, []);
  useEffect(() => {
    if (platRef === "") return;
    if (platMode === "chip" && platChip === "") return;
    void previewPlat(platRef, platMode, platChip);
  }, [platRef, platMode, platChip, previewPlat]);
  const startPlat = useCallback(async () => {
    setPlatConfirm(false);
    setPlatBusy("start");
    setPlatNotice(null);
    setPlatFail("");
    try {
      const res = await fetch(withSession("/kharon/api/platform"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: platRef,
          mode: platMode,
          chip: platMode === "chip" ? platChip : "",
          confirm: true,
          acceptUnverified: platAccept === true
        })
      });
      const raw = await res.text();
      let body = null;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join("\uFF1B");
        setPlatFail(detail || `\u542F\u52A8\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`);
        return;
      }
      setPlatJob(body.job || null);
      setPlatNotice({ tone: "ok", text: `\u5DF2\u5F00\u59CB\u5207\u7248\uFF1Ajob ${body.job?.id || "?"}\uFF08git checkout \u671F\u95F4\u522B\u5173\u9875\u9762\uFF09` });
    } catch (error2) {
      setPlatFail(`\u542F\u52A8\u5931\u8D25\uFF1A${msgOf(error2)}`);
    } finally {
      setPlatBusy("");
    }
  }, [platRef, platMode, platChip, platAccept]);
  const platJobId = platJob?.id || "";
  const platRunning = platJob?.status === "running";
  useEffect(() => {
    if (!platRunning || platJobId === "") return;
    let alive = true;
    const timer2 = setInterval(() => {
      void (async () => {
        try {
          const body = await getJson(
            withSession(`/kharon/api/platform?job=${encodeURIComponent(platJobId)}`)
          );
          if (!alive || !body.job) return;
          setPlatJob(body.job);
          if (body.job.status && body.job.status !== "running") {
            if (body.job.status === "ok") {
              setPlatNotice({ tone: "ok", text: "\u7248\u672C\u5DF2\u5207\u6362\uFF1A\u70B9\u300C\u4E00\u952E\u51C6\u5907\u300D\u62C9\u53D6\u6A21\u5757\u4E0E\u73AF\u5883\u5305" });
              setPlatFail("");
              setPlatPreview(null);
            } else {
              setPlatNotice({ tone: "fail", text: `\u5207\u7248\u672A\u5B8C\u6210\uFF08${body.job.status}\uFF0C\u9000\u51FA\u7801 ${body.job.code ?? "?"}\uFF09` });
            }
            void loadBoot();
            void loadPlat(false);
          }
        } catch {
        }
      })();
    }, 1e3);
    return () => {
      alive = false;
      clearInterval(timer2);
    };
  }, [platJobId, platRunning, loadBoot, loadPlat]);
  const loadEx = useCallback(async () => {
    setExBusy("check");
    try {
      const body = await getJson(withSession("/kharon/api/examples"));
      setEx(body);
      if (body.ok !== false) setExFail("");
      return body;
    } catch (error2) {
      setEx(null);
      setExFail(`\u793A\u4F8B\u9AA8\u67B6\u4F53\u68C0\u5931\u8D25\uFF1A${msgOf(error2)}`);
      return null;
    } finally {
      setExBusy("");
    }
  }, []);
  useEffect(() => {
    void loadEx();
  }, [loadEx]);
  const loadWs = useCallback(async () => {
    try {
      const body = await getJson(withSession("/kharon/api/workspaces"));
      setWs(body);
      setWsPath((prev) => prev || body.active || body.root || "");
      setWsFail("");
      return body;
    } catch (error2) {
      setWsFail(`\u8BFB\u5DE5\u4F5C\u533A\u767B\u8BB0\u7C3F\u5931\u8D25\uFF1A${msgOf(error2)}`);
      return null;
    }
  }, []);
  useEffect(() => {
    void loadWs();
  }, [loadWs]);
  const wsUse = useCallback(async (target) => {
    setWsBusy(`use:${target}`);
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces/active"), { target });
      setWsNotice({ tone: "ok", text: `\u5DF2\u5207\u6362\u6307\u9488 \u2192 ${r.active || target}\u3002${r.hint || ""}` });
      await loadWs();
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [loadWs]);
  const wsAdd = useCallback(async (use) => {
    const path = wsPath.trim();
    if (path === "") {
      setWsFail("\u5148\u586B/\u9009\u4E00\u4E2A\u5DE5\u4F5C\u533A\u76EE\u5F55\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF09");
      return;
    }
    setWsBusy(use ? "add:use" : "add");
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces"), { path, use });
      setWsNotice({
        tone: "ok",
        text: `\u5DF2\u767B\u8BB0 ${r.entry?.name || ""} \u2192 ${r.entry?.path || path}${use ? "\uFF0C\u5E76\u8BBE\u4E3A\u5F53\u524D\u5DE5\u4F5C\u533A" : ""}\u3002${r.hint || ""}`
      });
      await loadWs();
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [wsPath, loadWs]);
  const wsInit = useCallback(async () => {
    const path = wsPath.trim();
    if (path === "") {
      setWsFail("\u5148\u586B/\u9009\u4E00\u4E2A\u76EE\u5F55\uFF0C\u793A\u4F8B\u4F1A\u5199\u5230\u8FD9\u4E2A\u76EE\u5F55");
      return;
    }
    setWsBusy("init");
    setWsFail("");
    setWsNotice(null);
    setWsConfirm(false);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces/init"), { path, use: true });
      setWsNotice({
        tone: "ok",
        text: `\u5DF2\u5199\u5165 ${r.created ?? 0} \u4E2A\u6587\u4EF6\uFF08\u8DF3\u8FC7 ${r.skipped ?? 0} \u4E2A\u5DF2\u5B58\u5728\uFF09\u5230 ${path}${r.examples?.length ? `\uFF1B\u793A\u4F8B\uFF1A${r.examples.join(" / ")}` : ""}\u3002${r.hint || ""}`
      });
      await loadWs();
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [wsPath, loadWs]);
  const wsBrowse = useCallback(async () => {
    setWsFail("");
    try {
      const r = await postJson(
        withSession("/kharon/api/pick-folder"),
        { initial: wsPath }
      );
      if (r.path) setWsPath(r.path);
    } catch (error2) {
      setWsFail(`\u6253\u4E0D\u5F00\u7CFB\u7EDF\u76EE\u5F55\u9009\u62E9\u6846\uFF08${msgOf(error2)}\uFF09\u2014\u2014 \u8BF7\u624B\u5DE5\u8F93\u5165\u7EDD\u5BF9\u8DEF\u5F84`);
    }
  }, [wsPath]);
  const wsDiscover = useCallback(async () => {
    setWsBusy("scan");
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await getJson(withSession("/kharon/api/workspaces/discover?depth=3"));
      const list = r.candidates || [];
      setWsCandidates(list);
      if (list.length === 0) setWsNotice({ tone: "ok", text: r.hint || "\u9644\u8FD1\u6CA1\u53D1\u73B0\u5E26 .west/config \u7684\u5DE5\u4F5C\u533A" });
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, []);
  const wsAddCandidate = useCallback(async (path) => {
    setWsBusy(`add:${path}`);
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces"), { path, use: true });
      setWsNotice({ tone: "ok", text: `\u5DF2\u767B\u8BB0 ${r.entry?.name || ""} \u2192 ${path}\uFF0C\u5E76\u8BBE\u4E3A\u5F53\u524D\u5DE5\u4F5C\u533A\u3002${r.hint || ""}` });
      await loadWs();
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [loadWs]);
  const wsPull = useCallback(async () => {
    const src = wsPkg.trim();
    if (src === "") {
      setWsFail("\u586B\u4E00\u4E2A zip / \u5DF2\u89E3\u538B\u76EE\u5F55\u7684\u7EDD\u5BF9\u8DEF\u5F84");
      return;
    }
    setWsBusy("pull");
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces/pull"), { src, use: true });
      setWsNotice({
        tone: "ok",
        text: `\u5DF2\u62C9\u5165\u5230 ${r.target || ""}\uFF08\u65B0\u5199 ${r.created ?? 0} \xB7 \u8DF3\u8FC7 ${r.skipped ?? 0}\uFF09${r.entry ? `\uFF0C\u767B\u8BB0\u4E3A ${r.entry.name}` : ""}\u3002${r.hint || ""}`
      });
      await loadWs();
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [wsPkg, loadWs]);
  const wsLaunch = useCallback(async () => {
    const target = ws?.active || wsPath.trim();
    if (target === "") {
      setWsFail("\u5F53\u524D\u8FD8\u6CA1\u6709\u6D3B\u52A8\u5DE5\u4F5C\u533A\uFF1A\u5148\u767B\u8BB0/\u5207\u6362\u4E00\u4E2A");
      return;
    }
    setWsBusy("launch");
    setWsFail("");
    setWsNotice(null);
    try {
      const r = await postJson(withSession("/kharon/api/workspaces/launch"), { target });
      setWsLaunchUrl(r.url || "");
      setWsNotice({
        tone: "ok",
        text: `\u5DF2\u5728\u65B0\u7AEF\u53E3\u6253\u5F00\uFF1A${r.url || ""}\uFF08${r.reused ? "\u590D\u7528\u5DF2\u6709\u5B9E\u4F8B" : `\u65B0\u5B9E\u4F8B pid ${r.pid}`}\uFF09`
      });
      if (r.url) window.open(r.url, "_blank", "noopener");
    } catch (error2) {
      setWsFail(msgOf(error2));
    } finally {
      setWsBusy("");
    }
  }, [ws?.active, wsPath]);
  const startExamples = useCallback(async () => {
    setExConfirm(false);
    setExBusy("init");
    setExNotice(null);
    setExFail("");
    try {
      const res = await fetch(withSession("/kharon/api/examples"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true })
      });
      const raw = await res.text();
      let body = null;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join("\uFF1B");
        setExFail(detail || `\u5199\u5165\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`);
        return;
      }
      setEx(body);
      const reloadText = body.reload?.attempted ? body.reload.ok ? "\u5DF2\u91CD\u8F7D\u5185\u6838\uFF08\u5DE5\u7A0B\u5217\u8868\u5DF2\u66F4\u65B0\uFF09" : "\u5185\u6838\u91CD\u8F7D\u672A\u5B8C\u6210\uFF0C\u5237\u65B0\u9762\u677F\u5373\u53EF" : "";
      setExNotice({
        tone: "ok",
        text: `\u5199\u5165 ${body.created ?? 0} \u4E2A \xB7 \u8DF3\u8FC7 ${body.skipped ?? 0} \u4E2A${reloadText ? ` \xB7 ${reloadText}` : ""}`
      });
      void load(true);
    } catch (error2) {
      setExFail(`\u5199\u5165\u5931\u8D25\uFF1A${msgOf(error2)}`);
    } finally {
      setExBusy("");
    }
  }, [load]);
  const startBoot = useCallback(async () => {
    setBootConfirm(false);
    setBootBusy("start");
    setBootNotice(null);
    setBootFail("");
    try {
      const res = await fetch(withSession("/kharon/api/bootstrap"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true })
      });
      const raw = await res.text();
      let body = null;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
      }
      if (!res.ok || !body || body.ok === false) {
        const detail = [body?.message, body?.hint].filter(Boolean).join("\uFF1B");
        setBootFail(detail || `\u542F\u52A8\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`);
        return;
      }
      setBootJob(body.job || null);
      setBootNotice({ tone: "ok", text: `\u5DF2\u5F00\u59CB\uFF1Ajob ${body.job?.id || "?"}\uFF08\u4E0B\u8F7D\u671F\u95F4\u522B\u5173\u8FD9\u4E2A\u9875\u9762\uFF09` });
    } catch (error2) {
      setBootFail(`\u542F\u52A8\u5931\u8D25\uFF1A${msgOf(error2)}`);
    } finally {
      setBootBusy("");
    }
  }, []);
  const bootJobId = bootJob?.id || "";
  const bootRunning = bootJob?.status === "running";
  useEffect(() => {
    if (!bootRunning || bootJobId === "") return;
    let alive = true;
    const timer2 = setInterval(() => {
      void (async () => {
        try {
          const body = await getJson(
            withSession(`/kharon/api/bootstrap?job=${encodeURIComponent(bootJobId)}`)
          );
          if (!alive || !body.job) return;
          setBootJob(body.job);
          if (body.job.status && body.job.status !== "running") {
            if (body.job.status === "ok") {
              setBootNotice({ tone: "ok", text: "\u73AF\u5883\u51C6\u5907\u5B8C\u6210\uFF1A\u5DF2\u91CD\u65B0\u8BFB\u53D6\u8BA1\u5212" });
              setBootFail("");
            } else {
              setBootNotice({ tone: "fail", text: `\u73AF\u5883\u51C6\u5907\u672A\u5B8C\u6210\uFF08${body.job.status}\uFF0C\u9000\u51FA\u7801 ${body.job.code ?? "?"}\uFF09` });
            }
            void loadBoot();
          }
        } catch {
        }
      })();
    }, 1e3);
    return () => {
      alive = false;
      clearInterval(timer2);
    };
  }, [bootJobId, bootRunning, loadBoot]);
  useEffect(() => {
    const el = bootLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [bootJob?.lineCount]);
  const copyCommand = useCallback(async (text, done) => {
    const mark = done || setBootCopied;
    try {
      const nav = globalThis.navigator;
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(text);
        mark(true);
        setTimeout(() => mark(false), 1500);
        return;
      }
    } catch {
    }
    mark(false);
  }, []);
  useEffect(() => {
    const next = Array.isArray(face?.restrict?.deny) ? face.restrict.deny : [];
    setDeny(next);
  }, [face?.at]);
  const chips = useMemo(() => chipRows(tree?.tree), [tree]);
  useEffect(() => {
    if (platChip !== "") return;
    const first = chips.find((chip) => chip.target !== "")?.target || "";
    if (first !== "") setPlatChip(first);
  }, [chips, platChip]);
  const projects = useMemo(() => collectProjects(tree?.tree), [tree]);
  const deepProjectChip = useMemo(() => chipIdOfProject(tree?.tree, projectName), [tree, projectName]);
  useEffect(() => {
    if (!projectName && projects.length > 0) setProjectName(projects[0].name);
  }, [projects, projectName]);
  const runFace = useCallback(async (action, payload = {}) => {
    setBusy(action);
    setNotice(null);
    try {
      const res = await fetch("/kharon/api/toolface", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload })
      });
      const raw = await res.text();
      let body = null;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
      }
      if (!res.ok || !body || body.ok === false) {
        throw new Error(String(body?.message || `HTTP ${res.status}`));
      }
      const fresh = await getJson("/kharon/api/toolface");
      setFace(fresh);
      setNotice({ tone: "ok", text: `${action} \u5B8C\u6210` });
      return body;
    } catch (error2) {
      setNotice({ tone: "fail", text: `${action} \u5931\u8D25\uFF1A${msgOf(error2)}` });
      return null;
    } finally {
      setBusy("");
    }
  }, []);
  const probe = useCallback(async () => {
    const body = await runFace("probe");
    if (!body) return;
    const result = body.result || {};
    setNotice({
      tone: result.ok ? "ok" : "fail",
      text: `\u63A2\u6D4B\uFF1A${result.ok ? "OK" : "\u5931\u8D25"} \xB7 ${(result.toolNames || []).length} \u4E2A\u5DE5\u5177 \xB7 ${result.durationMs ?? "\u2014"}ms`
    });
  }, [runFace]);
  const runDeep = useCallback(async () => {
    if (!projectName) {
      setNotice({ tone: "fail", text: "\u5148\u5728\u4E0B\u9762\u7684\u6811\u91CC\u70B9\u4E00\u4E2A\u5DE5\u7A0B\uFF0C\u518D\u8DD1\u6DF1\u68C0" });
      return;
    }
    setBusy("deep");
    setNotice(null);
    try {
      const res = await fetch("/kharon/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project: projectName, steps: ["doctor_deep"], actor: "human" })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(String(body?.message || body?.error || `HTTP ${res.status}`));
      setDeep({ run: String(body.run || ""), status: "running" });
      pollCount.current = 0;
      setNotice({ tone: "ok", text: `\u6DF1\u68C0\u5DF2\u63D0\u4EA4\uFF1Arun ${body.run}\uFF08\u9879\u76EE ${body.project || projectName}\uFF09` });
    } catch (error2) {
      setNotice({ tone: "fail", text: `\u6DF1\u68C0\u63D0\u4EA4\u5931\u8D25\uFF1A${msgOf(error2)}` });
    } finally {
      setBusy("");
    }
  }, [projectName]);
  useEffect(() => {
    if (!deep || deep.status !== "running" || !deep.run) return;
    let alive = true;
    const timer2 = setInterval(() => {
      pollCount.current += 1;
      if (pollCount.current > 100) {
        clearInterval(timer2);
        if (alive) setDeep({ run: deep.run, status: "timeout" });
        return;
      }
      void (async () => {
        try {
          const body = await getJson("/kharon/api/runs");
          const hit = (body?.runs || []).find((r) => r.run === deep.run || r.id === deep.run);
          if (alive && hit && typeof hit.status === "string" && hit.status !== "running") {
            setDeep({ run: deep.run, status: hit.status });
          }
        } catch {
        }
      })();
    }, 3e3);
    return () => {
      alive = false;
      clearInterval(timer2);
    };
  }, [deep]);
  const toggleDeny = (name) => {
    setDeny((prev) => prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]);
  };
  const rootInfo = tree?.root || {};
  const env = tree?.environment || {};
  const capInfo = cap?.cockpit || {};
  const serial = cap?.serial || {};
  const overview = [
    { label: "IDE \u6839", value: rootInfo.ide_root || "\u2014" },
    // 标签用通用词汇：宿主只认识"工作区根/内核/SDK"这几个位置，
    // 具体是哪个生态由内核与 provider 决定（分层解耦 D4）。
    { label: "\u5DE5\u4F5C\u533A\u6839", value: rootInfo.path || "\u2014" },
    {
      label: "\u5185\u6838\u7248\u672C",
      value: rootInfo.version ? `v${rootInfo.version} \xB7 rev ${String(rootInfo.revision || "").slice(0, 12) || "\u2014"}` : "\u7248\u672C\u672A\u77E5"
    },
    {
      label: "\u9A7E\u9A76\u8231\u5185\u6838",
      value: capInfo.version ? `${capInfo.version} \xB7 schema ${capInfo.schema_version || "\u2014"}` : "\u672A\u8FDE\u63A5"
    },
    { label: "\u5DE5\u5177\u94FE SDK", value: compactVersion(env.sdk_version) },
    { label: "west", value: compactVersion(env.west) },
    { label: "CMake", value: compactVersion(env.cmake) },
    { label: "Ninja", value: compactVersion(env.ninja) },
    { label: "Python", value: compactVersion(env.python || cap?.python || "") },
    { label: "OpenOCD", value: compactVersion(env.openocd) },
    { label: "ccache", value: compactVersion(env.ccache) },
    {
      label: "\u4E32\u53E3",
      value: serial.available === false ? "\u4E0D\u53EF\u7528" : `${serial.backend || "unknown"} \xB7 ${(serial.ports || []).length} \u53E3`
    },
    { label: "\u6D3B\u8DC3 run", value: String((cap?.active_runs || []).length) }
  ];
  const counts = face?.counts || {};
  const levels = face?.levels || {};
  const groups = face?.groups || [];
  const bridged = groups.find((g2) => g2.id === "mcp-kharon")?.tools || [];
  const deepState = deepLabel(deep);
  const deepCell = deepState.text;
  const serverRows = face?.servers && face.servers.length > 0 ? face.servers : [{
    name: "kharon",
    configured: false,
    state: face?.bridgeOnline ? "connected" : "not-registered",
    toolCount: counts.bridged ?? null,
    lastError: "",
    transport: face?.entry?.transport || ""
  }];
  const bootKnown = Boolean(boot);
  const bootRows = boot?.status?.rows && boot.status.rows.length > 0 ? boot.status.rows : [
    { id: "kernel", label: "\u5185\u6838", ok: false, detail: bootBusy === "plan" ? "\u68C0\u67E5\u4E2D\u2026" : "\u2014" },
    { id: "python", label: "Python", ok: false, detail: "\u2014" },
    { id: "workspace", label: "\u5DE5\u4F5C\u533A", ok: false, detail: "\u2014" },
    { id: "packs", label: "\u73AF\u5883\u5305", ok: false, detail: "\u2014" }
  ];
  const bootReady = bootRows.every((row) => row.ok);
  const bootPacks = boot?.plan?.packs || {};
  const bootPlanLines = boot?.plan?.lines || [];
  const bootCommand = boot?.command || BOOT_COMMAND;
  const bootPackMB = Number(bootPacks.pendingMB || 0);
  const bootSizeText = bootPackMB > 0 ? `\u7EA6 ${bootPackMB} MB\uFF08\u672C\u6B21\u5F85\u4E0B\u8F7D\uFF09` : "\u5168\u91CF\u7EA6 1.4 GB\uFF08\u5DF2\u5C31\u7EEA\u7684\u4F1A\u8DF3\u8FC7\uFF09";
  const bootFailLines = bootJob && bootJob.status !== "running" && bootJob.status !== "ok" ? (bootJob.lines || []).slice(-5) : [];
  const bootBadge = bootRunning ? { tone: "warn", text: "\u51C6\u5907\u4E2D" } : !bootKnown ? { tone: "", text: bootBusy === "plan" ? "\u68C0\u67E5\u4E2D" : "\u672A\u68C0\u67E5" } : bootReady ? { tone: "ok", text: "\u73AF\u5883\u5C31\u7EEA" } : { tone: "warn", text: "\u5F85\u8865\u9F50" };
  const platTags = (plat?.tags || []).filter((tag) => !tag.rc);
  const platPlan = platPreview?.plan || null;
  const platChanges = platPlan?.changes || [];
  const platNeedAccept = platPlan?.needAccept === true;
  const platCanApply = platRef !== "" && Boolean(platPreview?.plan) && platBusy === "" && !platRunning && (platMode === "full" || platChip !== "") && (!platNeedAccept || platAccept);
  const platFailLines = platJob && platJob.status !== "running" && platJob.status !== "ok" ? (platJob.lines || []).slice(-5) : [];
  const platCommand = `cd kharon-ide && kharon.cmd platform use ${platRef || "<tag>"}`;
  const exExamples = ex?.examples || [];
  const exCounts = ex?.counts || {};
  const exTotal = Number(exCounts.files || 0);
  const exNew = Number(exCounts.new || 0);
  const exExisting = Number(exCounts.existing || 0);
  const exReady = ex?.ok === true && exTotal > 0 && exNew === 0;
  const exBadge = exBusy === "check" ? { tone: "", text: "\u68C0\u67E5\u4E2D" } : !ex ? { tone: "", text: "\u672A\u68C0\u67E5" } : ex.ok !== true ? { tone: "fail", text: "\u9AA8\u67B6\u7F3A\u5931" } : exReady ? { tone: "ok", text: "\u5DF2\u843D\u76D8" } : { tone: "warn", text: `\u5F85\u5199 ${exNew}` };
  const exCommand = ex?.command || EX_COMMAND;
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: `${ROOT_CLASS} kharon-root kharon-settings`,
      "data-kharon-scheme": scheme,
      children: [
        error ? /* @__PURE__ */ jsx("div", { className: "ks-error", children: error }) : null,
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u73AF\u5883\u51C6\u5907" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u9996\u6B21\u6253\u5F00\u5148\u770B\u8FD9\u91CC\uFF1A\u5185\u6838 / Python / \u5DE5\u4F5C\u533A / \u73AF\u5883\u5305\u56DB\u884C\u72B6\u6001\uFF0C\u7F3A\u4EC0\u4E48\u8865\u4EC0\u4E48\uFF08\u4F1A\u4E0B\u8F7D ~1.4 GB \u5E76\u5199\u672C\u673A kharon.local.yaml\uFF09" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx(Badge, { tone: bootBadge.tone, children: bootBadge.text }),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                disabled: bootBusy !== "" || bootRunning,
                onClick: () => {
                  void loadBoot();
                },
                children: bootBusy === "plan" ? "\u68C0\u67E5\u4E2D\u2026" : "\u91CD\u65B0\u68C0\u67E5"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                onClick: () => setBootShowPlan((open) => !open),
                children: bootShowPlan ? "\u6536\u8D77\u8BA1\u5212" : "\u67E5\u770B\u8BA1\u5212"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                "data-variant": "primary",
                disabled: bootBusy !== "" || bootRunning || boot?.ok !== true,
                onClick: () => setBootConfirm(true),
                children: bootRunning ? "\u51C6\u5907\u4E2D\u2026" : "\u4E00\u952E\u51C6\u5907"
              }
            )
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", children: [
            /* @__PURE__ */ jsx("div", { className: "ks-facts", children: bootRows.map((row) => /* @__PURE__ */ jsxs("div", { className: "ks-fact", title: row.detail, children: [
              /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: row.label }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact-value", children: [
                row.ok ? /* @__PURE__ */ jsx(Badge, { tone: "ok", children: "\u5C31\u7EEA" }) : bootKnown ? /* @__PURE__ */ jsx(Badge, { tone: "fail", children: "\u7F3A\u5931" }) : /* @__PURE__ */ jsx(Badge, { children: "\u2014" }),
                ` ${row.detail}`
              ] }),
              !row.ok && row.fix ? /* @__PURE__ */ jsx("div", { className: "ks-fact-sub ks-mono", children: `\u2192 ${row.fix}` }) : null
            ] }, row.id)) }),
            /* @__PURE__ */ jsxs("div", { className: "ks-fact", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "Zephyr \u7248\u672C" }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact-value", style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }, children: [
                /* @__PURE__ */ jsxs(
                  "select",
                  {
                    className: "ks-select",
                    value: platRef,
                    disabled: platBusy !== "" || platRunning,
                    onChange: (event) => setPlatRef(event.target.value),
                    children: [
                      plat?.verified?.commit ? /* @__PURE__ */ jsx("option", { value: plat.verified.commit, children: `${plat.verified.label || "\u4F5C\u8005\u5B9E\u6D4B\u57FA\u7EBF"}${plat.verified.version ? ` \xB7 ${plat.verified.version}` : ""}` }) : null,
                      platTags.map((tag) => /* @__PURE__ */ jsx("option", { value: tag.tag, children: `${tag.tag}${tag.lts ? " \xB7 LTS" : ""}${tag.verified ? " \xB7 \u4F5C\u8005\u5B9E\u6D4B" : ""}` }, tag.tag))
                    ]
                  }
                ),
                /* @__PURE__ */ jsxs(
                  "select",
                  {
                    className: "ks-select",
                    value: platMode,
                    disabled: platBusy !== "" || platRunning,
                    onChange: (event) => setPlatMode(event.target.value === "full" ? "full" : "chip"),
                    children: [
                      /* @__PURE__ */ jsx("option", { value: "full", children: "\u5168\u91CF\uFF08\u9ED8\u8BA4\uFF0C\u7EA6 1.1 GB\uFF09" }),
                      /* @__PURE__ */ jsx("option", { value: "chip", children: "\u6309\u9700\uFF08\u53EA\u62C9\u8BE5\u82AF\u7247\uFF09" })
                    ]
                  }
                ),
                platMode === "chip" ? /* @__PURE__ */ jsxs(
                  "select",
                  {
                    className: "ks-select",
                    value: platChip,
                    disabled: platBusy !== "" || platRunning,
                    onChange: (event) => setPlatChip(event.target.value),
                    children: [
                      chips.filter((chip) => chip.target !== "").length === 0 ? /* @__PURE__ */ jsx("option", { value: "", children: "\uFF08\u8FD8\u6CA1\u6709\u82AF\u7247\u5305\uFF1A\u5148\u88C5\u82AF\u7247\u5305\u6216\u5207\u5168\u91CF\uFF09" }) : null,
                      chips.filter((chip) => chip.target !== "").map((chip) => /* @__PURE__ */ jsx("option", { value: chip.target, children: `${chip.label} \xB7 ${chip.target}` }, chip.id))
                    ]
                  }
                ) : null,
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    className: "ks-btn",
                    type: "button",
                    disabled: platBusy !== "" || platRunning,
                    onClick: () => {
                      void loadPlat(true);
                    },
                    children: platBusy === "refresh" ? "\u5237\u65B0\u4E2D\u2026" : "\u5237\u65B0\u5217\u8868"
                  }
                ),
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    className: "ks-btn",
                    type: "button",
                    disabled: platBusy !== "" || platRef === "",
                    onClick: () => {
                      void previewPlat(platRef, platMode, platChip);
                    },
                    children: platBusy === "preview" ? "\u9884\u89C8\u4E2D\u2026" : "\u9884\u89C8\u5F71\u54CD"
                  }
                ),
                plat?.stale ? /* @__PURE__ */ jsx(Badge, { tone: "warn", children: "\u7F13\u5B58\u8FC7\u671F" }) : null
              ] }),
              /* @__PURE__ */ jsx("div", { className: "ks-fact-sub", children: plat?.stale ? "\u53EA\u6709\u672C\u5730\u7F13\u5B58\uFF1A\u70B9\u300C\u5237\u65B0\u5217\u8868\u300D\u8054\u7F51\u53D6\u5B98\u65B9 tag\uFF08RC \u5DF2\u6298\u53E0\uFF0CLTS \u6709\u6807\u8BB0\uFF09" : `\u5B98\u65B9 tag ${platTags.length} \u4E2A \xB7 \u9996\u9879\u662F\u4F5C\u8005\u5B9E\u6D4B\u57FA\u7EBF\uFF1B\u9ED8\u8BA4\u5168\u91CF\uFF08\u8DDF Zephyr \u6559\u7A0B\u4E00\u81F4\uFF09\uFF0C\u6309\u9700\u53EA\u62C9\u8BE5\u82AF\u7247\u5FC5\u9700\u6A21\u5757` }),
              plat?.hint ? /* @__PURE__ */ jsx("div", { className: "ks-fact-sub", children: plat.hint }) : null
            ] }),
            platPlan?.hint ? /* @__PURE__ */ jsx("div", { className: "ks-fact-sub", style: { marginTop: 6 }, children: platPlan.hint }) : null,
            platPlan ? /* @__PURE__ */ jsxs("div", { className: "ks-audit", style: { marginTop: 10, maxHeight: 220 }, children: [
              /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: `\u76EE\u6807 ${platPlan.tag || "(commit)"} ${String(platPlan.sha || "").slice(0, 12)} \xB7 ${platPlan.verified ? "\u4F5C\u8005\u5B9E\u6D4B" : "\u4F5C\u8005\u672A\u5B9E\u6D4B"} \xB7 ${platPlan.scope === "full" ? "\u5168\u91CF" : `\u6309\u9700 ${(platPlan.chips || []).join(", ") || "\uFF08\u672A\u9009\u82AF\u7247\uFF09"}`} \xB7 \u95ED\u5305 ${platPlan.closure || "\u2014"} \xB7 \u6A21\u5757 ${platPlan.modules?.updated ?? 0} \u6761` }),
              platChanges.map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: `- ${line}` }, `${index}-${line}`)),
              /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: platPlan.sdk?.sdkVersion ? `SDK ${platPlan.sdk.packId} / ${platPlan.sdk.sdkVersion}` : "SDK \u65E0\u517C\u5BB9\u6620\u5C04\uFF1A\u88C5\u5B8C\u9700\u8981\u4EBA\u5DE5\u5B89\u88C5" })
            ] }) : null,
            platNeedAccept ? /* @__PURE__ */ jsxs("label", { className: "ks-check", style: { marginTop: 8, display: "flex", gap: 6, alignItems: "center" }, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  type: "checkbox",
                  checked: platAccept,
                  onChange: (event) => setPlatAccept(event.target.checked)
                }
              ),
              /* @__PURE__ */ jsx("span", { children: "\u4F5C\u8005\u672A\u5B9E\u6D4B\u8FD9\u4E2A\u7248\u672C\uFF0C\u81EA\u884C\u627F\u62C5\u517C\u5BB9\u98CE\u9669" })
            ] }) : null,
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  "data-variant": "danger",
                  disabled: !platCanApply,
                  onClick: () => setPlatConfirm(true),
                  children: platRunning ? "\u5207\u6362\u4E2D\u2026" : "\u5207\u5230\u8BE5\u7248\u672C\uFF08L2\uFF09"
                }
              ),
              /* @__PURE__ */ jsx("span", { className: "ks-fact-sub", children: "\u5207\u6362\u53EA\u6539\u6E05\u5355 / lock \u5E76 checkout\uFF1B\u6A21\u5757\u4E0E SDK \u7531\u4E0A\u65B9\u300C\u4E00\u952E\u51C6\u5907\u300D\u62C9\u53D6\u3002" })
            ] }),
            platConfirm ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: `\u5207\u7248\uFF08L2 \u5199\u64CD\u4F5C\uFF0C${platMode === "full" ? "\u5168\u91CF\u6A21\u5F0F" : `\u6309\u9700\uFF1A${platChip || "\u672A\u9009\u82AF\u7247"}`}\uFF09\u4F1A\u6539\u8FD9\u4E9B\u6587\u4EF6\uFF0C\u5E76 git checkout\uFF1A` }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: "kharon-manifest/west.yml" }),
                "\uFF08zephyr revision + pinned \u6A21\u5757 revision",
                platMode === "chip" ? " / \u6536\u655B\u5230\u8BE5\u82AF\u7247" : "",
                "\uFF09\uFF1B"
              ] }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: "kharon-manifest/platform.lock.json" }),
                "\uFF08\u65B0\u589E/\u8986\u76D6\uFF1Acommit\u3001\u6A21\u5757\u3001SDK\u3001verified\uFF09\uFF1B"
              ] }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: "kharon-manifest/workspace.yaml" }),
                "\uFF08requires.west_revision \u5EFA\u8BAE\u503C\uFF09\uFF1B"
              ] }),
              /* @__PURE__ */ jsx("div", { children: "\xB7 \u4EFB\u4F55\u4E00\u6B65\u5931\u8D25\u6309\u5907\u4EFD\u56DE\u6EDA\uFF0Ccheckout \u5931\u8D25\u4F1A\u9000\u56DE\u539F\u7248\u672C\u3002" }),
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    className: "ks-btn",
                    type: "button",
                    "data-variant": "danger",
                    disabled: platBusy !== "",
                    onClick: () => {
                      void startPlat();
                    },
                    children: platBusy === "start" ? "\u63D0\u4EA4\u4E2D\u2026" : "\u786E\u8BA4\u5207\u6362\uFF08L2\uFF09"
                  }
                ),
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => setPlatConfirm(false), children: "\u53D6\u6D88" })
              ] })
            ] }) : null,
            platJob ? /* @__PURE__ */ jsx("div", { className: "ks-audit", style: { marginTop: 10, maxHeight: 200 }, children: (platJob.lines || []).length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: "\u7B49\u7B2C\u4E00\u884C\u8F93\u51FA\u2026" }) : (platJob.lines || []).map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: line }, `${index}-${line}`)) }) : null,
            platFail !== "" || platFailLines.length > 0 ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: platFail !== "" ? platFail : `\u5207\u7248\u672A\u5B8C\u6210\uFF08${platJob?.status || "failed"}\uFF0C\u9000\u51FA\u7801 ${platJob?.code ?? "?"}\uFF09` }),
              platFailLines.length > 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit", style: { marginTop: 8, maxHeight: 160 }, children: platFailLines.map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: line }, `${index}-${line}`)) }) : null,
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => {
                  void copyCommand(platCommand, setPlatCopied);
                }, children: platCopied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u547D\u4EE4" }),
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: platCommand })
              ] })
            ] }) : null,
            platNotice ? /* @__PURE__ */ jsx("div", { className: "ks-notice", "data-tone": platNotice.tone, children: platNotice.text }) : null,
            bootShowPlan ? /* @__PURE__ */ jsxs("div", { className: "ks-audit", style: { marginTop: 10, maxHeight: 300 }, children: [
              bootPlanLines.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: "\uFF08\u8FD8\u6CA1\u6709\u8BA1\u5212\u8F93\u51FA\uFF1A\u5148\u70B9\u300C\u91CD\u65B0\u68C0\u67E5\u300D\uFF09" }) : bootPlanLines.map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: line }, `${index}-${line}`)),
              /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: `\u2014\u2014 ${boot?.plan?.lineCount ?? 0} \u884C \xB7 \u9000\u51FA\u7801 ${boot?.plan?.code ?? "\u2014"} \xB7 \u901A\u9053 ${boot?.plan?.channel || "\u2014"}` })
            ] }) : null,
            bootConfirm ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: `\u4E00\u952E\u51C6\u5907\uFF08L2 \u5199\u64CD\u4F5C\uFF09\u4F1A\u505A\u8FD9\u4E9B\u4E8B\uFF0C\u4E0B\u8F7D ${bootSizeText}\uFF1A` }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 \u5EFA ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: ".deps/venv" }),
                " \u5E76\u88C5 west\uFF1B\u521D\u59CB\u5316 / \u589E\u91CF\u8865\u9F50 west \u5DE5\u4F5C\u533A\uFF1B"
              ] }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 \u4E0B\u8F7D\u73AF\u5883\u5305\uFF08Zephyr SDK / arm-gcc / cmake / ninja / openocd\uFF09\uFF0C\u6821\u9A8C sha256 \u540E\u89E3\u538B\u5230 ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: "%USERPROFILE%\\.kharon\\env" }),
                "\uFF1B"
              ] }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 \u5199\u672C\u673A ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: "kharon.local.yaml" }),
                "\uFF08\u5185\u6838 host \u89C6\u56FE\u7684\u6700\u9AD8\u4F18\u5148\u7EA7\u8986\u76D6\uFF0C\u5DF2\u5728 .gitignore\uFF09\uFF1B"
              ] }),
              /* @__PURE__ */ jsx("div", { children: "\xB7 Zephyr SDK \u662F .7z\uFF1A\u4E0B\u8F7D\u5B8C\u8FD8\u8981\u4F60\u624B\u52A8\u8FD0\u884C\u5B89\u88C5\u5668\uFF0C\u8FD9\u4E00\u6B65\u4E0D\u4F1A\u81EA\u52A8\u5B8C\u6210\u3002" }),
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    className: "ks-btn",
                    type: "button",
                    "data-variant": "danger",
                    disabled: bootBusy !== "",
                    onClick: () => {
                      void startBoot();
                    },
                    children: bootBusy === "start" ? "\u63D0\u4EA4\u4E2D\u2026" : "\u786E\u8BA4\u5F00\u59CB\uFF08L2\uFF09"
                  }
                ),
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => setBootConfirm(false), children: "\u53D6\u6D88" })
              ] })
            ] }) : null,
            bootJob ? /* @__PURE__ */ jsxs("div", { style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { className: "ks-notice", children: `\u8FDB\u5EA6\uFF1Ajob ${bootJob.id} \xB7 ${bootJob.status} \xB7 ${bootJob.lineCount ?? 0} \u884C` + (bootJob.status === "running" ? "\uFF08\u5B9E\u65F6\u6EDA\u52A8\uFF09" : "") }),
              /* @__PURE__ */ jsx("div", { className: "ks-audit", ref: bootLogRef, style: { maxHeight: 240 }, children: (bootJob.lines || []).length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: "\u7B49\u7B2C\u4E00\u884C\u8F93\u51FA\u2026" }) : (bootJob.lines || []).map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: line }, `${index}-${line}`)) })
            ] }) : null,
            bootFail !== "" || bootFailLines.length > 0 ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: bootFail !== "" ? bootFail : `\u73AF\u5883\u51C6\u5907\u672A\u5B8C\u6210\uFF08${bootJob?.status || "failed"}\uFF0C\u9000\u51FA\u7801 ${bootJob?.code ?? "?"}\uFF09` }),
              bootFailLines.length > 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit", style: { marginTop: 8, maxHeight: 160 }, children: bootFailLines.map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: line }, `${index}-${line}`)) }) : null,
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => {
                  void copyCommand(bootCommand);
                }, children: bootCopied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u547D\u4EE4" }),
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: bootCommand })
              ] })
            ] }) : null,
            bootNotice ? /* @__PURE__ */ jsx("div", { className: "ks-notice", "data-tone": bootNotice.tone, children: bootNotice.text }) : null
          ] })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u5DE5\u4F5C\u533A" }),
              /* @__PURE__ */ jsxs("div", { className: "ks-card-sub", children: [
                "\u767B\u8BB0\u5E76\u5207\u6362\u6574\u4E2A\u5DE5\u4F5C\u533A\uFF08applications/ + kharon-manifest/ \u7684\u90A3\u4E2A\u6839\uFF09\uFF0C\u4E5F\u53EF\u4EE5\u628A\u5B98\u65B9\u793A\u4F8B\u5BFC\u5165\u5230\u4EFB\u610F\u76EE\u5F55\u3002 \u5207\u6362\u53EA\u6539\u672C\u673A\u6307\u9488\uFF1ACLI \u4E0B\u4E00\u6761\u547D\u4EE4\u5373\u751F\u6548\uFF0C",
                /* @__PURE__ */ jsx("b", { children: "\u672C\u9762\u677F\u8981\u91CD\u542F\u5185\u6838\u540E\u624D\u6362\u6839" })
              ] })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx(Badge, { tone: "ok", children: `${(ws?.workspaces || []).length} \u4E2A\u5DF2\u767B\u8BB0` }),
            /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
              void loadWs();
            }, children: "\u5237\u65B0" })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", children: [
            /* @__PURE__ */ jsxs("div", { className: "ks-facts", children: [
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", title: ws?.root || "", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u5F53\u524D\u6839" }),
                /* @__PURE__ */ jsx("div", { className: "ks-fact-value ks-mono", children: ws?.root || "\u2014" })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u6765\u6E90" }),
                /* @__PURE__ */ jsx("div", { className: "ks-fact-value", children: ws?.source === "registry:active-workspace" ? "\u767B\u8BB0\u7C3F\u6307\u9488" : ws?.source || "\u2014" })
              ] })
            ] }),
            (ws?.workspaces || []).length > 0 ? /* @__PURE__ */ jsx("div", { style: { marginTop: 10 }, children: (ws?.workspaces || []).map((entry) => /* @__PURE__ */ jsxs(
              "div",
              {
                style: {
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 0",
                  borderTop: "1px solid var(--ks-line, #e4e7ec)"
                },
                children: [
                  /* @__PURE__ */ jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [
                    /* @__PURE__ */ jsxs("div", { children: [
                      entry.name,
                      entry.active ? " \xB7 \u5F53\u524D" : ""
                    ] }),
                    /* @__PURE__ */ jsx(
                      "div",
                      {
                        className: "ks-mono",
                        title: entry.path,
                        style: { opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                        children: entry.path
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsxs("span", { className: "ks-mono", style: { opacity: 0.7 }, children: [
                    entry.exists ? entry.west ? "west" : "\u65E0 .west" : "\u76EE\u5F55\u4E0D\u5B58\u5728",
                    ` \xB7 apps ${entry.apps} \xB7 products ${entry.products}`
                  ] }),
                  /* @__PURE__ */ jsx(
                    "button",
                    {
                      className: "ks-btn",
                      type: "button",
                      disabled: wsBusy !== "" || !entry.exists || entry.active,
                      onClick: () => {
                        void wsUse(entry.name);
                      },
                      children: "\u5207\u6362"
                    }
                  )
                ]
              },
              entry.path
            )) }) : /* @__PURE__ */ jsx("div", { className: "ks-card-sub", style: { marginTop: 8 }, children: "\u8FD8\u6CA1\u6709\u767B\u8BB0\u4EFB\u4F55\u5DE5\u4F5C\u533A\uFF1A\u5728\u4E0B\u9762\u9009\u4E00\u4E2A\u76EE\u5F55\u300C\u767B\u8BB0\u5E76\u5207\u6362\u300D\uFF0C\u6216\u76F4\u63A5\u300C\u5BFC\u5165\u793A\u4F8B\u300D\u3002" }),
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
                void wsDiscover();
              }, children: wsBusy === "scan" ? "\u626B\u63CF\u4E2D\u2026" : "\u626B\u63CF\u9644\u8FD1\u5DE5\u4F5C\u533A" }),
              /* @__PURE__ */ jsx("span", { className: "ks-card-sub", children: "\u53EA\u8BA4 .west/config\uFF0C\u6700\u591A 3 \u5C42\uFF0C\u4E0D\u6539\u4EFB\u4F55\u4E1C\u897F" })
            ] }),
            wsCandidates.length > 0 ? /* @__PURE__ */ jsx("div", { style: { marginTop: 6 }, children: wsCandidates.map((candidate) => /* @__PURE__ */ jsxs(
              "div",
              {
                style: {
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 0",
                  borderTop: "1px solid var(--ks-line, #e4e7ec)"
                },
                children: [
                  /* @__PURE__ */ jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [
                    /* @__PURE__ */ jsxs("div", { children: [
                      candidate.name || candidate.path.split(/[\\/]/).pop(),
                      candidate.active ? " \xB7 \u5F53\u524D" : ""
                    ] }),
                    /* @__PURE__ */ jsx(
                      "div",
                      {
                        className: "ks-mono",
                        title: candidate.path,
                        style: { opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                        children: candidate.path
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsxs("span", { className: "ks-mono", style: { opacity: 0.7 }, children: [
                    candidate.registered ? "\u5DF2\u767B\u8BB0" : "\u672A\u767B\u8BB0",
                    ` \xB7 apps ${candidate.apps} \xB7 products ${candidate.products}`
                  ] }),
                  /* @__PURE__ */ jsx(
                    "button",
                    {
                      className: "ks-btn",
                      type: "button",
                      disabled: wsBusy !== "" || candidate.active || candidate.registered,
                      onClick: () => {
                        void wsAddCandidate(candidate.path);
                      },
                      children: "\u767B\u8BB0\u5E76\u5207\u6362"
                    }
                  )
                ]
              },
              candidate.path
            )) }) : null,
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  value: wsPkg,
                  onChange: (e) => setWsPkg(e.target.value),
                  placeholder: "\u6216 zip / \u76EE\u5F55\u7EDD\u5BF9\u8DEF\u5F84\uFF08D:\\pkg\\my-ws.zip\uFF09",
                  spellCheck: false,
                  style: {
                    flex: 1,
                    minWidth: 220,
                    height: 28,
                    padding: "0 8px",
                    borderRadius: 6,
                    border: "1px solid var(--ks-line, #d0d5dd)",
                    background: "transparent",
                    color: "inherit",
                    font: "inherit"
                  }
                }
              ),
              /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
                void wsPull();
              }, children: wsBusy === "pull" ? "\u62C9\u5165\u4E2D\u2026" : "\u62C9\u5165\u5E76\u5207\u6362" })
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  value: wsPath,
                  onChange: (e) => setWsPath(e.target.value),
                  placeholder: "D:\\\\my-ws\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF09",
                  spellCheck: false,
                  style: {
                    flex: 1,
                    minWidth: 220,
                    height: 28,
                    padding: "0 8px",
                    borderRadius: 6,
                    border: "1px solid var(--ks-line, #d0d5dd)",
                    background: "transparent",
                    color: "inherit",
                    font: "inherit"
                  }
                }
              ),
              /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
                void wsBrowse();
              }, children: "\u6D4F\u89C8\u2026" }),
              /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
                void wsAdd(true);
              }, children: "\u767B\u8BB0\u5E76\u5207\u6362" }),
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  "data-variant": "primary",
                  disabled: wsBusy !== "",
                  onClick: () => setWsConfirm(true),
                  children: wsBusy === "init" ? "\u5199\u5165\u4E2D\u2026" : "\u5BFC\u5165\u793A\u4F8B\u2026"
                }
              ),
              /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: wsBusy !== "", onClick: () => {
                void wsLaunch();
              }, children: wsBusy === "launch" ? "\u542F\u52A8\u4E2D\u2026" : "\u5728\u65B0\u7AEF\u53E3\u6253\u5F00" })
            ] }),
            wsConfirm ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: "\u628A\u5B98\u65B9\u793A\u4F8B\u5DE5\u4F5C\u533A\uFF08applications/ kharon-boards/ elab-app-common/ kharon-manifest/\uFF09\u5199\u5230\uFF1A" }),
              /* @__PURE__ */ jsx("div", { className: "ks-mono", children: wsPath || "\uFF08\u5148\u9009\u76EE\u5F55\uFF09" }),
              /* @__PURE__ */ jsx("div", { children: "\xB7 \u53EA\u5199\u4E0D\u5B58\u5728\u7684\u6587\u4EF6\uFF0C\u5DF2\u6709\u5DE5\u7A0B\u4E00\u4E2A\u90FD\u4E0D\u52A8\uFF1B" }),
              /* @__PURE__ */ jsx("div", { children: "\xB7 \u5199\u5B8C\u4F1A\u767B\u8BB0\u5E76\u8BBE\u4E3A\u5F53\u524D\u5DE5\u4F5C\u533A\uFF08CLI \u7ACB\u5373\u751F\u6548\uFF1B\u672C\u9762\u677F\u91CD\u542F\u5185\u6838\u540E\u624D\u6362\u6839\uFF09\u3002" }),
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", "data-variant": "danger", disabled: wsBusy !== "", onClick: () => {
                  void wsInit();
                }, children: "\u786E\u8BA4\u5199\u5165\uFF08L2\uFF09" }),
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => setWsConfirm(false), children: "\u53D6\u6D88" })
              ] })
            ] }) : null,
            wsFail !== "" ? /* @__PURE__ */ jsx("div", { className: "ks-alert", style: { marginTop: 10 }, children: wsFail }) : null,
            wsNotice ? /* @__PURE__ */ jsx("div", { className: "ks-notice", "data-tone": wsNotice.tone, children: wsNotice.text }) : null,
            wsLaunchUrl !== "" ? /* @__PURE__ */ jsx("a", { className: "ks-card-sub ks-mono", href: wsLaunchUrl, target: "_blank", rel: "noreferrer", children: wsLaunchUrl }) : null
          ] })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u793A\u4F8B\u5DE5\u4F5C\u533A" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u7B2C\u4E8C\u6B65\uFF1A\u628A\u968F\u63D2\u4EF6\u53D1\u5E03\u7684\u9ED8\u8BA4\u5DE5\u4F5C\u533A\u9AA8\u67B6\u5199\u8FDB\u5DE5\u4F5C\u533A \u2014\u2014 applications/ \u91CC\u6BCF\u9897\u82AF\u7247\u4E00\u4E2A\u6700\u5C0F\u5DE5\u7A0B\uFF08\u80FD\u7F16\u3001\u80FD\u70E7\u3001\u4E32\u53E3\u6709\u5FC3\u8DF3\uFF09\uFF0C \u5916\u52A0 kharon-boards \u677F\u7EA7\u4E0E elab-app-common \u516C\u5171\u5C42\uFF1B\u53EA\u5199\u4E0D\u5B58\u5728\u7684\u6587\u4EF6\uFF0C\u5DF2\u5B58\u5728\u7684\u4E00\u5F8B\u8DF3\u8FC7" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx(Badge, { tone: exBadge.tone, children: exBadge.text }),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                disabled: exBusy !== "",
                onClick: () => {
                  void loadEx();
                },
                children: exBusy === "check" ? "\u68C0\u67E5\u4E2D\u2026" : "\u91CD\u65B0\u68C0\u67E5"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                "data-variant": "primary",
                disabled: exBusy !== "" || ex?.ok !== true || exNew === 0,
                onClick: () => setExConfirm(true),
                children: exBusy === "init" ? "\u5199\u5165\u4E2D\u2026" : exNew === 0 ? "\u5DF2\u843D\u76D8" : `\u5199\u5165\u793A\u4F8B\uFF08${exNew}\uFF09`
              }
            )
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", children: [
            /* @__PURE__ */ jsxs("div", { className: "ks-facts", children: [
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", title: ex?.template?.dir || "", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u9AA8\u67B6" }),
                /* @__PURE__ */ jsxs("div", { className: "ks-fact-value", children: [
                  ex?.template?.ok ? /* @__PURE__ */ jsx(Badge, { tone: "ok", children: "\u5728" }) : /* @__PURE__ */ jsx(Badge, { tone: "fail", children: "\u7F3A" }),
                  ` ${ex?.template?.dir || "\u2014"}`
                ] })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", title: ex?.target || "", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u843D\u70B9" }),
                /* @__PURE__ */ jsx("div", { className: "ks-fact-value", children: ex?.target || "\u2014" })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u6587\u4EF6" }),
                /* @__PURE__ */ jsx("div", { className: "ks-fact-value", children: `${exExisting}/${exTotal} \u5DF2\u5728\u78C1\u76D8` })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: "\u793A\u4F8B" }),
                /* @__PURE__ */ jsx("div", { className: "ks-fact-value", children: `${exExamples.length} \u4E2A\uFF08\u6BCF\u82AF\u7247\u4E00\u4E2A\uFF09` })
              ] })
            ] }),
            exExamples.length > 0 ? /* @__PURE__ */ jsx("div", { className: "ks-facts", style: { marginTop: 8 }, children: exExamples.map((item) => /* @__PURE__ */ jsxs("div", { className: "ks-fact", title: item.path, children: [
              /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: item.product }),
              /* @__PURE__ */ jsxs("div", { className: "ks-fact-value", children: [
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: item.chip || "\u2014" }),
                ` \xB7 ${item.app}`
              ] })
            ] }, item.product)) }) : null,
            exConfirm ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: "\u5199\u5165\u793A\u4F8B\uFF08L2 \u5199\u64CD\u4F5C\uFF09\u4F1A\u505A\u8FD9\u4E9B\u4E8B\uFF1A" }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 \u5F80 ",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: ex?.target || "\u5DE5\u4F5C\u533A" }),
                " \u5199",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: " applications/**" }),
                "\u3001",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: " kharon-boards/**" }),
                "\u3001",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: " elab-app-common/**" }),
                " \u4E0E",
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: " kharon-manifest/**" }),
                "\uFF08\u542B hello_*.yaml \u4EA7\u54C1\u5B9A\u4E49\u4E0E west.yml \u6E05\u5355\uFF09\uFF1B"
              ] }),
              /* @__PURE__ */ jsx("div", { children: "\xB7 \u53EA\u5199\u4E0D\u5B58\u5728\u7684\u6587\u4EF6\uFF0C\u5DF2\u5B58\u5728\u7684\u4E00\u5F8B\u8DF3\u8FC7\uFF08\u4E0D\u5220\u3001\u4E0D\u6539\u3001\u4E0D\u5408\u5E76\uFF09\uFF1B" }),
              /* @__PURE__ */ jsxs("div", { children: [
                "\xB7 \u5199\u5B8C\u4F1A\u91CD\u542F\u672C\u63D2\u4EF6\u6258\u7BA1\u7684\u5185\u6838\uFF0C\u597D\u8BA9\u65B0\u5DE5\u7A0B\u7ACB\u523B\u51FA\u73B0\u5728\u5217\u8868\u91CC \u2014\u2014 ",
                /* @__PURE__ */ jsx("b", { children: "\u6B63\u5728\u8DD1\u7684 run \u4F1A\u88AB\u4E2D\u65AD" }),
                "\u3002"
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    className: "ks-btn",
                    type: "button",
                    "data-variant": "danger",
                    disabled: exBusy !== "",
                    onClick: () => {
                      void startExamples();
                    },
                    children: exBusy === "init" ? "\u5199\u5165\u4E2D\u2026" : "\u786E\u8BA4\u5199\u5165\uFF08L2\uFF09"
                  }
                ),
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => setExConfirm(false), children: "\u53D6\u6D88" })
              ] })
            ] }) : null,
            exFail !== "" ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", style: { marginTop: 10 }, children: [
              /* @__PURE__ */ jsx("div", { children: exFail }),
              /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
                /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", onClick: () => {
                  void copyCommand(exCommand);
                }, children: bootCopied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u547D\u4EE4" }),
                /* @__PURE__ */ jsx("span", { className: "ks-mono", children: exCommand })
              ] })
            ] }) : null,
            exNotice ? /* @__PURE__ */ jsx("div", { className: "ks-notice", "data-tone": exNotice.tone, children: exNotice.text }) : null
          ] })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u73AF\u5883\u603B\u89C8" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u53CC\u6839\u3001\u5185\u6838\u3001SDK\u3001\u4E3B\u673A\u5DE5\u5177\u4E0E\u4E32\u53E3\uFF08\u4E0E\u5DE5\u4F5C\u533A\u6811\u540C\u4E00\u4EFD\u4E8B\u5B9E\uFF09" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: loading, onClick: () => {
              void load(true);
            }, children: loading ? "\u8BFB\u53D6\u4E2D\u2026" : "\u91CD\u65B0\u626B\u63CF" })
          ] }),
          /* @__PURE__ */ jsx("div", { className: "ks-card-body", children: /* @__PURE__ */ jsx("div", { className: "ks-facts", children: overview.map((item) => /* @__PURE__ */ jsxs("div", { className: "ks-fact", children: [
            /* @__PURE__ */ jsx("div", { className: "ks-fact-label", children: item.label }),
            /* @__PURE__ */ jsx("div", { className: "ks-fact-value", title: item.value, children: item.value })
          ] }, item.label)) }) })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u82AF\u7247\u4F9D\u8D56\u77E9\u9635" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u884C = \u82AF\u7247\u578B\u53F7\uFF1B\u5217 = \u9002\u914D\u5305 / \u73AF\u5883\u4F9D\u8D56 / \u5DE5\u5177\u94FE / west \u4F9D\u8D56 / \u5DE5\u7A0B\uFF1B`fail` \u7684\u82AF\u7247\u7981\u6B62 agent \u76F4\u8DD1 onhw \u6B65\u9AA4" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsxs(
              "select",
              {
                className: "ks-btn",
                "aria-label": "\u6DF1\u68C0\u5DE5\u7A0B",
                value: projectName,
                onChange: (e) => setProjectName(e.target.value),
                children: [
                  projects.length === 0 ? /* @__PURE__ */ jsx("option", { value: "", children: "\uFF08\u65E0\u5DE5\u7A0B\uFF09" }) : null,
                  projects.map((p) => /* @__PURE__ */ jsx("option", { value: p.name, children: p.target ? `${p.name} \xB7 ${p.target}` : p.name }, p.name))
                ]
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                className: "ks-btn",
                type: "button",
                "data-variant": "primary",
                disabled: busy === "deep" || !projectName,
                onClick: () => {
                  void runDeep();
                },
                children: busy === "deep" ? "\u63D0\u4EA4\u4E2D\u2026" : "\u8DD1\u6DF1\u68C0"
              }
            ),
            /* @__PURE__ */ jsx(Badge, { tone: deepState.tone, children: `\u6DF1\u68C0\uFF1A${deepState.text}` })
          ] }),
          /* @__PURE__ */ jsx("div", { className: "ks-card-body", style: { padding: 0 }, children: chips.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-empty", children: loading ? "\u6B63\u5728\u626B\u63CF\u82AF\u7247\u2026" : "\u6811\u91CC\u6CA1\u6709\u82AF\u7247\u8282\u70B9\uFF1A\u5148\u88C5\u9002\u914D\u5305 / \u8865\u82AF\u7247\u63CF\u8FF0" }) : /* @__PURE__ */ jsx("div", { className: "ks-scroll", children: /* @__PURE__ */ jsxs("table", { className: "ks-table", children: [
            /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
              /* @__PURE__ */ jsx("th", { children: "\u6001" }),
              /* @__PURE__ */ jsx("th", { children: "\u5382\u5546" }),
              /* @__PURE__ */ jsx("th", { children: "\u82AF\u7247\u578B\u53F7" }),
              /* @__PURE__ */ jsx("th", { children: "\u5185\u6838" }),
              /* @__PURE__ */ jsx("th", { children: "\u9002\u914D\u5305" }),
              /* @__PURE__ */ jsx("th", { children: "\u73AF\u5883\u4F9D\u8D56" }),
              /* @__PURE__ */ jsx("th", { children: "\u5DE5\u5177\u94FE" }),
              /* @__PURE__ */ jsx("th", { children: "west \u4F9D\u8D56" }),
              /* @__PURE__ */ jsx("th", { children: "\u5DE5\u7A0B" }),
              /* @__PURE__ */ jsx("th", { children: "\u6DF1\u68C0" })
            ] }) }),
            /* @__PURE__ */ jsx("tbody", { children: chips.map((row) => /* @__PURE__ */ jsxs(
              "tr",
              {
                "data-active": selectedChip === row.id ? "1" : "0",
                onClick: () => setSelectedChip(row.id),
                children: [
                  /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(Badge, { tone: row.status === "ok" ? "ok" : row.status === "warn" ? "warn" : "fail", children: row.status }) }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: row.vendor }),
                  /* @__PURE__ */ jsx("td", { className: "ks-mono", children: row.label }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: row.core }),
                  /* @__PURE__ */ jsx("td", { className: "ks-mono", children: clip(row.packsText, 42) }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", "data-tone": row.missing > 0 ? "fail" : void 0, children: row.envText }),
                  /* @__PURE__ */ jsx("td", { className: "ks-mono", children: clip(row.toolText, 34) }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: row.westText }),
                  /* @__PURE__ */ jsx("td", { children: row.projects }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: deepProjectChip && deepProjectChip === row.id ? deepCell : "\u2014" })
                ]
              },
              row.id
            )) })
          ] }) }) })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsx("div", { className: "ks-card-head", children: /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u4E3B\u5DE5\u4F5C\u533A\u6811" }),
            /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u5382\u5546 \u2192 \u7CFB\u5217 \u2192 \u82AF\u7247\u578B\u53F7 \u2192 \u9879\u76EE / \u73AF\u5883 / \u5DE5\u5177\u94FE / \u9002\u914D\u5305\uFF1B\u6811\u53EA\u6B64\u4E00\u4EFD\uFF0C\u53F3\u680F\u9A7E\u9A76\u8231\u4E0D\u653E\u6811" })
          ] }) }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", style: { padding: 8 }, children: [
            /* @__PURE__ */ jsx("div", { className: "ks-tree-host", children: /* @__PURE__ */ jsx(
              WorkspaceTreeView,
              {
                onOpenProject: (name) => setProjectName(name),
                onRefresh: () => {
                  void load(true);
                }
              }
            ) }),
            /* @__PURE__ */ jsx("div", { className: "ks-tree-note", children: "\u70B9\u5DE5\u7A0B\u884C = \u9009\u4E2D\u5B83\u4F5C\u4E3A\u6DF1\u68C0\u5BF9\u8C61\uFF08\u77E9\u9635\u300C\u6DF1\u68C0\u300D\u5217\u6309\u8BE5\u5DE5\u7A0B\u6240\u5C5E\u82AF\u7247\u56DE\u586B\uFF09\u3002 \u672A\u62C9\u53D6\u7684 west \u6A21\u5757\u53EF\u5728\u6811\u91CC\u76F4\u63A5\u300C\u62C9\u53D6\u300D\uFF08L3 \u5199\u64CD\u4F5C\uFF1A\u6E05\u5355\u7EA7\u9879\u76EE\u8D70 `west update`\uFF0C HAL \u8FD9\u7C7B import \u9879\u76EE\u6309\u6E05\u5355\u9489\u5B9A\u7684 commit \u53EA\u53D6\u8BE5\u6A21\u5757\uFF0C\u4E0D\u89E6\u53D1\u5168\u91CF\uFF09\u3002" })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u5DE5\u5177\u80FD\u529B\u9875 \xB7 \u7EDF\u8BA1" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "\u552F\u4E00\u4E8B\u5B9E\u6E90 `ctx.tools.getAll()`\uFF1B\u5199\u7EA7\u6765\u81EA\u5DE5\u5177\u63CF\u8FF0\u7ED3\u5C3E\u6807\u8BB0\uFF0C\u89E3\u6790\u4E0D\u5230\u6807 `L2?`\uFF08\u4FDD\u5B88\uFF09" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx(Badge, { tone: face?.bridgeOnline ? "ok" : "warn", children: face?.bridge ? `bridge \xB7 ${face.bridge.mode || "?"}` : "bridge \xB7 \u672A\u63A5" }),
            face?.fallback ? /* @__PURE__ */ jsx(Badge, { tone: "warn", children: "fallback-native" }) : null
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", children: [
            /* @__PURE__ */ jsxs("div", { className: "ks-stats", children: [
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "agent \u53EF\u89C1\u5DE5\u5177" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: counts.total ?? 0 })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "MCP \u6865" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: counts.bridged ?? 0 })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "\u539F\u751F\u515C\u5E95" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: counts.nativeFallback ?? 0 })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "\u522B\u5BB6\u63D2\u4EF6" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: counts.other ?? 0 })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", "data-tone": (counts.failedServers ?? 0) > 0 ? "fail" : void 0, children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "\u5931\u6548 server" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: counts.failedServers ?? 0 })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "\u5199\u7EA7 L0 / L1 / L2 / L3" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: `${levels.L0 ?? 0}/${levels.L1 ?? 0}/${levels.L2 ?? 0}/${levels.L3 ?? 0}` })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ks-stat", children: [
                /* @__PURE__ */ jsx("div", { className: "ks-stat-label", children: "\u672A\u6807\u8BB0\uFF08\u6309 L2 \u4FDD\u5B88\uFF09" }),
                /* @__PURE__ */ jsx("div", { className: "ks-stat-value", children: levels.unknown ?? 0 })
              ] })
            ] }),
            face?.dualFace ? /* @__PURE__ */ jsx("div", { className: "ks-alert", children: "\u53CC\u9762\u5E76\u5B58\uFF1A\u6865\u5DE5\u5177\u4E0E\u539F\u751F\u515C\u5E95\u5DE5\u5177\u540C\u65F6\u53EF\u89C1\u3002\u8FD9\u4E0D\u5408\u6CD5 \u2014\u2014 \u6865\u5728\u65F6\u515C\u5E95\u5FC5\u987B\u4E0B\u7EBF\uFF08\xA73.7.3\uFF09\u3002" }) : null,
            face?.toolsError ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", children: [
              "\u5DE5\u5177\u6E05\u5355\u8BFB\u53D6\u5931\u8D25\uFF1A",
              face.toolsError
            ] }) : null
          ] })
        ] }),
        /* @__PURE__ */ jsxs("section", { className: "ks-card", children: [
          /* @__PURE__ */ jsxs("div", { className: "ks-card-head", children: [
            /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsx("div", { className: "ks-card-title", children: "\u5DE5\u5177\u80FD\u529B\u9875 \xB7 \u6E05\u5355 / server / \u70ED\u63D2\u62D4" }),
              /* @__PURE__ */ jsx("div", { className: "ks-card-sub", children: "B \u5206\u7EC4\u6E05\u5355 \xB7 C \u6BCF\u53F0 MCP server \xB7 D \u52A8\u4F5C\uFF08\u53EA\u5141\u8BB8\u4EBA\u64CD\u4F5C\uFF09" })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-spacer" }),
            /* @__PURE__ */ jsx("button", { className: "ks-btn", type: "button", disabled: loading, onClick: () => {
              void load(false);
            }, children: "\u5237\u65B0" })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ks-card-body", children: [
            groups.map((group) => {
              const open = expanded[group.id] ?? group.id !== "other-plugins";
              return /* @__PURE__ */ jsxs(
                "details",
                {
                  className: "ks-group",
                  open,
                  onToggle: (event) => {
                    const next = event.currentTarget.open;
                    setExpanded((prev) => ({ ...prev, [group.id]: next }));
                  },
                  children: [
                    /* @__PURE__ */ jsxs("summary", { children: [
                      group.label,
                      /* @__PURE__ */ jsx(Badge, { children: group.tools.length })
                    ] }),
                    group.tools.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-empty", children: "\uFF08\u65E0\uFF09" }) : group.tools.map((tool) => /* @__PURE__ */ jsxs("div", { className: "ks-tool", title: paramTitle(tool.params), children: [
                      /* @__PURE__ */ jsx(Badge, { tone: levelTone(tool.level), children: tool.levelLabel }),
                      /* @__PURE__ */ jsx("span", { className: "ks-tool-name", title: tool.name, children: tool.name }),
                      /* @__PURE__ */ jsx("span", { className: "ks-tool-desc", children: clip(tool.description, 96) || "\uFF08\u65E0\u63CF\u8FF0\uFF09" })
                    ] }, tool.name))
                  ]
                },
                group.id
              );
            }),
            /* @__PURE__ */ jsx("div", { className: "ks-scroll", style: { marginTop: 12, maxHeight: 220 }, children: /* @__PURE__ */ jsxs("table", { className: "ks-table", children: [
              /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
                /* @__PURE__ */ jsx("th", { children: "server" }),
                /* @__PURE__ */ jsx("th", { children: "transport" }),
                /* @__PURE__ */ jsx("th", { children: "\u542F\u52A8\u547D\u4EE4" }),
                /* @__PURE__ */ jsx("th", { children: "env \u952E" }),
                /* @__PURE__ */ jsx("th", { children: "toolLoading" }),
                /* @__PURE__ */ jsx("th", { children: "\u72B6\u6001" }),
                /* @__PURE__ */ jsx("th", { children: "\u5DE5\u5177\u6570" })
              ] }) }),
              /* @__PURE__ */ jsx("tbody", { children: serverRows.map((server) => {
                const isKharon = server.name === "kharon";
                const entry = isKharon ? face?.entry : null;
                const command = entry ? `${entry.command || ""} ${(entry.args || []).join(" ")}`.trim() : "\u2014";
                return /* @__PURE__ */ jsxs("tr", { children: [
                  /* @__PURE__ */ jsxs("td", { className: "ks-mono", children: [
                    server.name,
                    server.configured ? " \xB7 profile" : ""
                  ] }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: entry?.transport || server.transport || "\u2014" }),
                  /* @__PURE__ */ jsx("td", { className: "ks-mono", title: command, children: clip(command, 72) }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: entry?.envKeys?.join(", ") || "\u2014" }),
                  /* @__PURE__ */ jsx("td", { className: "ks-dim", children: entry?.toolLoading || "\u2014" }),
                  /* @__PURE__ */ jsxs("td", { children: [
                    /* @__PURE__ */ jsx(Badge, { tone: server.state.startsWith("failed") ? "fail" : server.state === "connected" ? "ok" : "warn", children: server.state }),
                    server.lastError ? /* @__PURE__ */ jsx("div", { className: "ks-dim", children: clip(server.lastError, 80) }) : null
                  ] }),
                  /* @__PURE__ */ jsx("td", { children: server.toolCount ?? "\u2014" })
                ] }, server.name);
              }) })
            ] }) }),
            face?.serversError ? /* @__PURE__ */ jsxs("div", { className: "ks-alert", children: [
              "server \u5217\u8868\u8BFB\u53D6\u5931\u8D25\uFF1A",
              face.serversError
            ] }) : null,
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 14 }, children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  "data-variant": face?.bridgeOnline ? "danger" : "primary",
                  disabled: Boolean(busy),
                  onClick: () => {
                    void runFace(face?.bridgeOnline ? "bridge-off" : "bridge-on");
                  },
                  children: face?.bridgeOnline ? "\u5173\u6865\uFF08\u64A4 12 \u5DE5\u5177\uFF09" : "\u63A5\u6865\uFF08\u6302 12 \u5DE5\u5177\uFF09"
                }
              ),
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  disabled: Boolean(busy) || !face?.bridgeOnline,
                  onClick: () => {
                    void runFace("restart");
                  },
                  children: "\u91CD\u542F server"
                }
              ),
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  disabled: Boolean(busy) || !face?.bridgeOnline,
                  onClick: () => {
                    void probe();
                  },
                  children: "\u63A2\u6D4B\u80FD\u529B"
                }
              ),
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  "data-variant": "danger",
                  disabled: Boolean(busy),
                  onClick: () => {
                    void runFace("reset");
                  },
                  children: "\u6062\u590D\u9ED8\u8BA4"
                }
              )
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-checks", children: bridged.length === 0 ? /* @__PURE__ */ jsx("span", { className: "ks-dim", children: "\u6865\u5F53\u524D\u6CA1\u6709\u5DE5\u5177\u53EF\u6536\u7D27\uFF08\u5148\u63A5\u6865\uFF09" }) : bridged.map((tool) => /* @__PURE__ */ jsxs("label", { className: "ks-check", title: tool.name, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  type: "checkbox",
                  checked: deny.includes(tool.name),
                  onChange: () => toggleDeny(tool.name)
                }
              ),
              tool.raw
            ] }, tool.name)) }),
            /* @__PURE__ */ jsxs("div", { className: "ks-actions", style: { marginTop: 8 }, children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  className: "ks-btn",
                  type: "button",
                  disabled: Boolean(busy) || deny.length === 0,
                  onClick: () => {
                    void runFace("restrict", { deny });
                  },
                  children: `\u5E94\u7528\u6536\u7D27\uFF08${deny.length}\uFF09`
                }
              ),
              /* @__PURE__ */ jsxs("span", { className: "ks-dim", children: [
                "\u8F6F\u5F00\u5173 = `agent.ctx.tools.restrict(",
                deny,
                ")`\uFF1A\u53EA\u6539 agent \u53EF\u89C1\u6027\uFF0C\u5DE5\u5177\u4ECD\u6CE8\u518C\u7740\uFF1B\u653E\u5F00\u7528\u300C\u6062\u590D\u9ED8\u8BA4\u300D\u3002"
              ] })
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ks-audit", children: (face?.audit || []).length === 0 ? /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: "\u6682\u65E0\u52A8\u4F5C\u8BB0\u5F55\uFF08\u6BCF\u6B21\u5207\u6362\u90FD\u4F1A\u8FFD\u52A0\u4E00\u884C\uFF0C\u4E0D\u8BB0\u53C2\u6570\uFF09" }) : (face?.audit || []).slice(-8).reverse().map((line, index) => /* @__PURE__ */ jsx("div", { className: "ks-audit-line", children: formatAudit(line) }, `${index}-${String(line.at || "")}`)) }),
            notice ? /* @__PURE__ */ jsx("div", { className: "ks-notice", "data-tone": notice.tone, children: notice.text }) : null
          ] })
        ] })
      ]
    }
  );
}

// src/client/entry.ts
var PLUGIN_ID = "dsh-kharon-cockpit";
var TAB_KIND = "dsh-kharon-cockpit";
function KharonTabTitle() {
  return createElement("span", null, "Kharon");
}
function KharonGuideIcon(props) {
  const size = typeof props?.size === "number" ? props.size : 20;
  return createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      className: props?.className,
      "aria-hidden": "true",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    },
    // 一块芯片：外框 + 四个引脚 + 内核
    createElement("rect", { x: 7, y: 7, width: 10, height: 10, rx: 1.6 }),
    createElement("rect", { x: 10, y: 10, width: 4, height: 4, rx: 0.6 }),
    createElement("path", { d: "M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3" })
  );
}
function apply(ctx) {
  ensureThemeStyle();
  ctx.slots.inject("settings.section", () => {
    try {
      return ctx.slots.register({
        name: "settings.section",
        id: PLUGIN_ID,
        order: 90,
        label: () => "Kharon \u5F00\u53D1\u73AF\u5883"
      }, KharonSettings);
    } catch (error) {
      console.error("[dsh-kharon-cockpit] settings.section \u6CE8\u518C\u5931\u8D25", error);
      return void 0;
    }
  });
  ctx.slots.inject("sidebar.right.pane.tab", () => {
    try {
      return ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: PLUGIN_ID,
        id: PLUGIN_ID,
        inject: (sessionId) => ({ sessionId })
      }, KharonPane);
    } catch (error) {
      console.error("[dsh-kharon-cockpit] pane.tab \u6CE8\u518C\u5931\u8D25", error);
      return void 0;
    }
  });
  ctx.slots.inject("sidebar.right.pane.tab.title", () => {
    try {
      return ctx.slots.register({
        name: "sidebar.right.pane.tab.title",
        key: PLUGIN_ID
      }, KharonTabTitle);
    } catch (error) {
      console.error("[dsh-kharon-cockpit] pane.tab.title \u6CE8\u518C\u5931\u8D25", error);
      return void 0;
    }
  });
  ctx.inject(["betterSidebar"], (c) => {
    try {
      const dispose = c.betterSidebar.registerTab({
        id: PLUGIN_ID,
        title: () => "Kharon \u9A7E\u9A76\u8231",
        description: () => "\u53D1\u73B0 / \u6784\u5EFA / \u70E7\u5F55 / \u4E32\u53E3 / \u8C03\u8BD5 \u2014\u2014 \u4E0E agent \u540C\u5C4F\u540C\u6570\u636E",
        icon: (size) => KharonGuideIcon({ size }),
        order: 90,
        single: true,
        bottomOnly: true,
        component: ({ scope, visible }) => createElement(KharonPane, {
          sessionId: scope === void 0 || scope === null ? void 0 : scope.sessionId,
          visible: visible !== false
        })
      });
      ctx.effect(() => dispose, "kharon-cockpit.betterSidebarTab");
    } catch (error) {
      const msg = String(error?.message ?? error);
      if (!msg.includes("already")) console.error("[dsh-kharon-cockpit] betterSidebar \u6CE8\u518C\u5931\u8D25", error);
    }
  });
  ctx.inject(["sidebarRightTabs"], (c) => {
    try {
      const dispose = c.sidebarRightTabs.register({
        id: PLUGIN_ID,
        kind: TAB_KIND,
        title: () => "Kharon \u9A7E\u9A76\u8231",
        keepMounted: true,
        guide: [
          {
            id: `${PLUGIN_ID}-guide`,
            order: 90,
            title: () => "Kharon \u9A7E\u9A76\u8231",
            description: () => "\u53D1\u73B0 / \u6784\u5EFA / \u70E7\u5F55 / \u4E32\u53E3 / \u8C03\u8BD5 \u2014\u2014 \u4E0E agent \u540C\u5C4F\u540C\u6570\u636E",
            icon: KharonGuideIcon
          }
        ]
      });
      ctx.effect(() => dispose, "kharon-cockpit.sidebarRightTabs");
    } catch (error) {
      const msg = String(error?.message ?? error);
      if (!msg.includes("already registered")) {
        console.error("[dsh-kharon-cockpit] sidebarRightTabs \u6CE8\u518C\u5931\u8D25", error);
      }
      return void 0;
    }
  });
}

    } finally {
      // 产物已在求值期把 React 的成员绑进闭包，此处删除是安全的
      delete globalThis.__KHARON_HOST_REACT__
    }
    return {
      inject: ['slots'],
      apply(ctx) {
        return module.exports.apply(ctx)
      },
    }
  },
})
