/**
 * 主题令牌映射 —— 全仓唯一允许出现 `--dsw-*` 字面量的文件。
 *
 * 组件只准引用 `--kharon-*`；DSH 换主题时这里跟着变，组件一行不用改。
 * 注入方式是 `<style data-plugin="dsh-kharon-cockpit">`（与 dsh-m 的 ensureCss 同款），
 * 因为 client 半没有 CSS 构建管线。
 *
 * 作用域是 `.kharon-root`（面板根）与 `.kharon-settings`（设置页根）：
 * 令牌**绝不**挂到 `:root` —— 那会把宿主的颜色体系改写掉。
 */

const ANSI_DARK = [
  ['black', '#4a4842'],
  ['red', '#ef8b8a'],
  ['green', '#a5d16b'],
  ['yellow', '#f6c667'],
  ['blue', '#7fb4e8'],
  ['magenta', '#d9a0e8'],
  ['cyan', '#6fd3e8'],
  ['white', '#c8c5bc'],
  ['bright-black', '#8e8b83'],
  ['bright-red', '#ff9f9e'],
  ['bright-green', '#c2e58f'],
  ['bright-yellow', '#ffd98a'],
  ['bright-blue', '#a5ccf4'],
  ['bright-magenta', '#eabcf5'],
  ['bright-cyan', '#9ee4f2'],
  ['bright-white', '#f2f0ea'],
] as const

const ANSI_LIGHT = [
  ['black', '#3b3b38'],
  ['red', '#c0392b'],
  ['green', '#2e7d32'],
  ['yellow', '#9a6700'],
  ['blue', '#185fa5'],
  ['magenta', '#8e3fa8'],
  ['cyan', '#0e7490'],
  ['white', '#6b6b6b'],
  ['bright-black', '#6b6b6b'],
  ['bright-red', '#e24b4a'],
  ['bright-green', '#4c9a2a'],
  ['bright-yellow', '#b3701a'],
  ['bright-blue', '#378add'],
  ['bright-magenta', '#b060cc'],
  ['bright-cyan', '#0891b2'],
  ['bright-white', '#1a1a1a'],
] as const

const ansiVars = (pairs: readonly (readonly [string, string])[]) =>
  pairs.map(([n, v]) => `  --kharon-ansi-${n}: ${v};`).join('\n')

export const THEME_CSS = `\
.kharon-root,
.kharon-settings {
  /* 面 */
  --kharon-bg-canvas: var(--dsw-alias-bg-base, #ffffff);
  --kharon-bg-surface: var(--dsw-alias-bg-layer-1, #f7f7f5);
  --kharon-bg-raised: var(--dsw-alias-bg-layer-2, #efefec);
  --kharon-bg-code: var(--dsw-alias-bg-layer-2, #efefec);
  --kharon-bg-overlay: var(--dsw-alias-bg-overlay, #ffffff);
  /* 线 */
  --kharon-border: var(--dsw-alias-border-l1, #e3e3df);
  --kharon-border-strong: var(--dsw-alias-border-l2, #cfcfc9);
  /* 字 */
  --kharon-fg-primary: var(--dsw-alias-label-primary, #1f1f1c);
  --kharon-fg-secondary: var(--dsw-alias-label-secondary, #4a4a45);
  --kharon-fg-muted: var(--dsw-alias-label-tertiary, #7a7a72);
  --kharon-fg-faint: var(--dsw-alias-label-caption, #9a9a92);
  --kharon-fg-dimmed: var(--dsw-alias-label-dimmed, #b6b6ae);
  /* 态 */
  --kharon-status-ok: var(--dsw-alias-state-success-primary, #2e7d32);
  --kharon-status-fail: var(--dsw-alias-state-error-primary, #c0392b);
  --kharon-status-run: var(--dsw-alias-state-warn-primary, #b3701a);
  --kharon-status-idle: var(--dsw-alias-state-idle-primary, #9a9a92);
  --kharon-accent: var(--dsw-alias-brand-primary, #185fa5);
  /* 主按钮：壁纸透明主题下品牌填充会变黑块，改为描边强调 */
  --kharon-btn-bg: var(--dsw-alias-interactive-bg-hover-accent, rgba(24, 95, 165, 0.08));
  --kharon-btn-fg: var(--dsw-alias-label-primary, #1f1f1c);
  --kharon-btn-border: var(--dsw-alias-brand-primary, #185fa5);
  /* 字体 */
  --kharon-font-sans: var(--dsh-font-family-default, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif);
  --kharon-font-mono: var(--dsh-font-family-code-default, ui-monospace, Consolas, "Cascadia Mono", monospace);
  --kharon-fs-xs: 11px;
  --kharon-fs-sm: 12px;
  --kharon-fs-md: 12px;
  --kharon-fs-lg: 14px;
  /* 几何 */
  --kharon-space-1: 4px;
  --kharon-space-2: 8px;
  --kharon-space-3: 12px;
  --kharon-space-4: 16px;
  --kharon-radius-sm: 4px;
  --kharon-radius: 8px;
  --kharon-radius-lg: 10px;
  --kharon-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.08);
  /* 派生面（设置页的卡片头/悬停/强调底） */
  --kharon-header-grad: linear-gradient(180deg, var(--dsw-alias-bg-layer-1, #f7f7f5), var(--dsw-alias-bg-layer-2, #efefec));
  --kharon-bg-sunken: var(--dsw-alias-bg-base, #ffffff);
  --kharon-bg-hover: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
  --kharon-accent-bg: var(--dsw-alias-interactive-bg-hover-accent, rgba(24, 95, 165, 0.08));
  --kharon-accent-grad: linear-gradient(180deg, var(--kharon-accent), var(--kharon-accent));
  --kharon-fg-inverse: var(--dsw-alias-label-primary-inverse, #ffffff);
  /* 主按钮填充：**不能用** brand-primary —— 宿主深色主题把它绑成近白
     （见 dsh-client-ui-dockkit 的注释），白底配白字等于隐形按钮。 */
  --kharon-cta-bg: #2f6fb0;
  --kharon-cta-bg-hover: #3a7fc8;
${ansiVars(ANSI_DARK)}
}

.kharon-root[data-kharon-scheme="light"],
.kharon-settings[data-kharon-scheme="light"] {
${ansiVars(ANSI_LIGHT)}
}
`

/** 幂等注入：apply 时调一次。 */
export function ensureThemeStyle(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-kharon-theme]') !== null) return
  const el = document.createElement('style')
  el.setAttribute('data-plugin', 'dsh-kharon-cockpit')
  el.setAttribute('data-kharon-theme', '1')
  el.textContent = THEME_CSS
  document.head.appendChild(el)
}

/**
 * 把宿主色彩模式写到自己根的 `data-kharon-scheme`（唯一的主题订阅点）。
 *
 * 宿主把 DSL 的 colorScheme 交给 apply(ctx) 的 `ctx.theme`；拿不到就按深色兜底，
 * 但**读的是宿主的 `html[data-theme]`**而不是 `prefers-color-scheme` ——
 * DSH 主题可以独立于系统。
 */
export function currentScheme(): 'light' | 'dark' {
  if (typeof document === 'undefined' || !document.documentElement) return 'dark'
  const attr = document.documentElement.getAttribute('data-theme')
    || document.documentElement.getAttribute('data-color-scheme')
    || ''
  if (attr.toLowerCase().includes('light')) return 'light'
  if (attr.toLowerCase().includes('dark')) return 'dark'
  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches) return 'light'
  return 'dark'
}
