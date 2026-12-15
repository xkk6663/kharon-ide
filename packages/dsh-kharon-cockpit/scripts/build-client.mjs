/**
 * 构建 Client 半产物：`src/client/**` → 单文件 `lib/client.js`
 * （形如 `window.__ModuleLoader__.load({ id, factory(require) { … } })`）。
 *
 * ★ 与上一版的关键区别：**不再打包 kharon-ide 的前端**。
 *   上一版把 `cockpit/web/src` 当「嵌入版」编译进来（改写 `/api/` 前缀、
 *   视口单位、宿主访问、App.tsx 两处定点改写），那是把「独立网页」硬塞进侧栏；
 *   现在侧栏是原生组件，构建只编译本包自己的 `src/client/**`。
 *
 * 仍然必须保留的两件事：
 *   ① React 走宿主模块表（`window.__ModuleLoader__` 只提供 `require('react')`）；
 *   ② 产物**直接执行** `window.__ModuleLoader__.load(...)` —— 套外层 IIFE 或前置守卫时
 *      宿主不认，Client 半永远不激活（elab 实测）。
 */

import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = resolve(here, '..')
const clientSrc = join(pkg, 'src', 'client')

if (!existsSync(clientSrc)) throw new Error(`找不到 client 源码：${clientSrc}`)

/** esbuild 只作为构建工具借道（不是运行期依赖）；逐个候选路径找，找不到就报清楚。 */
function loadEsbuild() {
  const candidates = [
    join(pkg, 'node_modules', 'esbuild', 'package.json'),
    join(pkg, '..', '..', 'node_modules', 'esbuild', 'package.json'),
    // 现行布局：pkg = <kharon-ide>/packages/dsh-kharon-cockpit
    resolve(pkg, '..', '..', 'cockpit', 'web', 'package.json'),
    // 旧布局兜底：pkg = <kharon>/packages/dsh-kharon-cockpit
    resolve(pkg, '..', '..', 'kharon-ide', 'cockpit', 'web', 'package.json'),
  ]
  for (const c of candidates) {
    if (!existsSync(c)) continue
    try {
      return createRequire(c)('esbuild')
    }
    catch {
      /* 下一个候选 */
    }
  }
  throw new Error('找不到 esbuild：请在 packages/dsh-kharon-cockpit 下执行 npm i -D esbuild')
}

const esbuild = loadEsbuild()

/** 扫出所有从 `react` 具名导入的符号（上游加 hook 时自动跟上）。 */
function collectReactNamedExports() {
  const names = new Set()
  const re = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']react["']/g
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry)
      if (statSync(p).isDirectory()) {
        walk(p)
        continue
      }
      if (!/\.(ts|tsx)$/.test(entry)) continue
      const src = readFileSync(p, 'utf8')
      for (const m of src.matchAll(re)) {
        for (const raw of m[1].split(',')) {
          const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim()
          if (name !== '') names.add(name)
        }
      }
    }
  }
  walk(clientSrc)
  return [...names].sort()
}

const reactNames = collectReactNamedExports()

const hostReactPlugin = {
  name: 'kharon-host-react',
  setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'kharon-host' }))
    b.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({ path: 'react/jsx-runtime', namespace: 'kharon-host' }))
    b.onLoad({ filter: /^react$/, namespace: 'kharon-host' }, () => ({
      loader: 'js',
      contents: [
        'const R = globalThis.__KHARON_HOST_REACT__;',
        'export default R.default ?? R;',
        ...reactNames.map((n) => `export const ${n} = R[${JSON.stringify(n)}];`),
      ].join('\n'),
    }))
    // automatic JSX：children 在 props 里，createElement 正好认。
    b.onLoad({ filter: /^react\/jsx-runtime$/, namespace: 'kharon-host' }, () => ({
      loader: 'js',
      contents: [
        'const R = globalThis.__KHARON_HOST_REACT__;',
        'export const Fragment = R.Fragment;',
        'export function jsx(type, props, key) {',
        '  return key === undefined ? R.createElement(type, props) : R.createElement(type, Object.assign({}, props, { key }));',
        '}',
        'export const jsxs = jsx;',
        'export const jsxDEV = jsx;',
      ].join('\n'),
    }))
  },
}

const result = await esbuild.build({
  entryPoints: [join(clientSrc, 'entry.ts')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  jsxImportSource: 'react',
  external: ['react'],
  loader: { '.ts': 'ts', '.tsx': 'tsx', '.css': 'css' },
  outfile: join(pkg, 'lib', 'client.js'),
  plugins: [hostReactPlugin],
  logLevel: 'warning',
})

if (result.errors.length > 0) {
  console.error(result.errors)
  process.exit(1)
}

const jsOut = result.outputFiles.find((f) => f.path.endsWith('.js'))
const cssOut = result.outputFiles.find((f) => f.path.endsWith('.css'))
if (!jsOut) throw new Error('esbuild 没有产出 JS')
const css = cssOut ? cssOut.text : ''
if (css === '') throw new Error('esbuild 没有产出 CSS —— 样式会整个丢失，不能发布')

const out = `/**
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
          st.textContent = ${JSON.stringify(css)}
          document.head.appendChild(st)
        } catch (error) {
          console.error('[dsh-kharon-cockpit] 样式注入失败', error)
        }
      })()
${jsOut.text}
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
`

mkdirSync(join(pkg, 'lib'), { recursive: true })
writeFileSync(join(pkg, 'lib', 'client.js'), out, 'utf8')

console.log('wrote lib/client.js', out.length, 'bytes')
console.log('  css', css.length, 'bytes')
console.log('  react named exports:', reactNames.join(', '))
