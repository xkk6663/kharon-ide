/**
 * 校验 `lib/client.js`：
 *   A. **产物断言** —— 原生侧栏的形状（作用域 CSS、无 web 端残留、无 iframe）；
 *   B. **宿主装载模拟** —— 按真实宿主规则走一遍 `__ModuleLoader__.load` 与槽位注册，
 *      重点验 keyed 槽位必须带 `key`（只给 id 会抛错且被 entry-error 吞掉，
 *      fiber 照样 ACTIVE、occupant 永不出现 —— elab 2026-10-26 真机实测）。
 *
 * 不真渲染（那是浏览器的活），只验「宿主能否成功装载并注册槽位」。
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = resolve(here, '..')
const code = readFileSync(resolve(pkg, 'lib', 'client.js'), 'utf8')

// ── A. 产物断言 ──────────────────────────────────────────────────────

const cssMatch = code.match(/st\.textContent = ("(?:[^"\\]|\\.)*")/)
assert.ok(cssMatch, '产物里必须内嵌 CSS（否则样式整个丢失）')
const css = JSON.parse(cssMatch[1])

assert.ok(/\.kharon-cockpit/.test(css), 'CSS 必须作用域化到 .kharon-cockpit')
assert.ok(/container-type:\s*size/.test(css), '面板根必须声明 container-type: size（宽度档位基准）')
assert.ok(!/:root\s*[{[]/.test(css), 'CSS 里不能残留裸 :root（会把令牌写到宿主 <html>）')
assert.ok(
  !/(^|[\s,}])(html|body|#root)\s*[,{]/.test(css),
  'CSS 里不能残留 html/body/#root 选择器（overflow/background 会改宿主页面）',
)
assert.ok(!/100(vh|vw)/.test(css), '不能出现 100vh/100vw（侧栏里它们按整窗算，会溢出）')

// 原生侧栏的硬边界：不许再有「把 web 端搬进来」的痕迹。
assert.ok(!code.includes('@kharon/web'), '产物里不能有 @kharon/web（那是嵌入式 web 端）')
assert.ok(!/kharon-ide[\\/]cockpit[\\/]web/.test(code), '产物里不能引用 kharon-ide/cockpit/web')
assert.ok(!/createElement\(['"]iframe['"]/.test(code) && !code.includes('<iframe'), '产物里不能有 iframe')
assert.ok(!code.includes('document.body'), '产物里不能写 document.body（会污染宿主页面）')
assert.ok(code.includes('/kharon/api/'), '所有请求必须走宿主前缀 /kharon/api/')
assert.ok(code.includes('withSession('), '请求必须经 withSession 补 sessionId')

assert.ok(
  code.trimStart().startsWith('/**') && code.includes('window.__ModuleLoader__.load({'),
  '产物必须直接执行 __ModuleLoader__.load（套 IIFE / 前置守卫时宿主不认）',
)
assert.ok(!/\bimport\s*\(/.test(code), '产物里不能有动态 import（宿主模块表没有这些路径）')

// ── B. 宿主装载模拟 ──────────────────────────────────────────────────

const appended = []
const fakeEl = {
  style: { setProperty() {} },
  setAttribute() {},
  removeAttribute() {},
  getAttribute: () => null,
  clientWidth: 800,
  querySelector: () => null,
  textContent: '',
}
const fakeDoc = {
  documentElement: Object.assign(Object.create(fakeEl), { getAttribute: () => null }),
  head: { appendChild: (n) => appended.push(n) },
  createElement: () => Object.assign(Object.create(fakeEl), { textContent: '' }),
  querySelector: () => null,
}
const fakeWindow = {
  innerWidth: 1440,
  addEventListener() {},
  removeEventListener() {},
  setTimeout: () => 0,
  clearTimeout() {},
  setInterval: () => 0,
  clearInterval() {},
}
const store = new Map()
const fakeLocalStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}

let captured = null
fakeWindow.__ModuleLoader__ = { load: (entry) => { captured = entry } }

const saved = {
  document: globalThis.document,
  window: globalThis.window,
  localStorage: globalThis.localStorage,
  EventSource: globalThis.EventSource,
}
globalThis.document = fakeDoc
globalThis.window = fakeWindow
globalThis.localStorage = fakeLocalStorage
class FakeEventSource {
  constructor(url) {
    this.url = url
  }

  addEventListener() {}
  close() {}
}
globalThis.EventSource = FakeEventSource

const fakeReactCore = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: Symbol('Fragment'),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: (v) => ({ current: v }),
  useMemo: (f) => f(),
  useCallback: (f) => f,
  useSyncExternalStore: (_s, getSnapshot) => (typeof getSnapshot === 'function' ? getSnapshot() : undefined),
}
const fakeReact = { ...fakeReactCore, default: fakeReactCore }

let exitCode = 0
try {
  vm.runInThisContext(code, { filename: 'lib/client.js' })

  assert.ok(captured, '必须调用 __ModuleLoader__.load')
  assert.equal(captured.id, 'dsh-kharon-cockpit')
  assert.equal(typeof captured.factory, 'function')

  const required = []
  const requireFn = (name) => {
    required.push(name)
    assert.equal(name, 'react', `factory 只允许 require('react')，实际 require('${name}')`)
    return fakeReact
  }

  const entry = captured.factory(requireFn)
  assert.deepEqual(required, ['react'], 'factory 只能 require 一次 react')
  assert.deepEqual(entry.inject, ['slots'])
  assert.equal(typeof entry.apply, 'function')

  // —— 运行时钩子 ——
  assert.equal(typeof globalThis.__kharonSessionId, 'function')

  // —— 样式：CSS 产物一份 + 主题令牌一份 ——
  assert.ok(appended.length >= 1, '必须注入样式')
  const cssStyle = appended.find((n) => String(n.textContent).includes('.kharon-cockpit'))
  assert.ok(cssStyle, '必须注入作用域化的 CSS')

  // —— 槽位注册 ——
  const slotRegisters = []
  const tabsRegisters = []
  const KEYED = new Set(['sidebar.right.pane.tab'])

  /** 按「宿主有没有 dsh-better-sidebar」两种形态各装一次（它们是互斥的两条路径）。 */
  function mount(withBetterSidebar) {
    const slots = []
    const tabs = []
    const betters = []
    const ctx = {
      slots: {
        inject(ownerKey, cb) {
          assert.ok(
            ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'settings.section'].includes(ownerKey),
            `意外的槽位：${ownerKey}`,
          )
          return cb()
        },
        register(options, component) {
          assert.ok(options && typeof options === 'object', 'register 必须给 options')
          assert.equal(typeof options.name, 'string')
          if (KEYED.has(options.name)) {
            assert.ok(
              typeof options.key === 'string' && options.key !== '',
              `keyed 槽位 ${options.name} 必须带 options.key（只给 id 会抛错并被吞，occupant 永不出现）`,
            )
            assert.equal(typeof options.inject, 'function', 'pane.tab 必须用 inject(sessionId) 注入会话')
          }
          assert.equal(typeof component, 'function', 'occupant 必须是组件')
          slots.push({ options, component })
          return () => {}
        },
      },
      inject(services, cb) {
        assert.ok(Array.isArray(services) && services.length === 1, 'inject 必须一次只取一个服务')
        const name = services[0]
        if (name === 'sidebarRightTabs') {
          cb({ sidebarRightTabs: { register: (def) => { tabs.push(def); return () => {} } } })
        }
        else if (name === 'betterSidebar') {
          // 没有该服务时 cordis 不会调用回调 —— 这里保持一致
          if (withBetterSidebar) cb({ betterSidebar: { registerTab: (def) => { betters.push(def); return () => {} } } })
        }
        else {
          assert.fail(`意外的服务注入：${name}`)
        }
        return () => {}
      },
      effect(fn) {
        const d = fn()
        return typeof d === 'function' ? d : () => {}
      },
    }
    entry.apply(ctx)
    return { slots, tabs, betters }
  }

  const nativeHost = mount(false)
  slotRegisters.push(...nativeHost.slots)
  tabsRegisters.push(...nativeHost.tabs)

  const betterHost = mount(true)
  assert.equal(betterHost.betters.length, 1, '有 betterSidebar 时必须注册它的 tab')
  assert.equal(
    betterHost.betters[0].bottomOnly,
    true,
    'betterSidebar tab 必须 bottomOnly：否则它会再注册一个同名原生 kind，和原生注册抢 implementation',
  )
  assert.equal(
    betterHost.tabs.length,
    1,
    '有 betterSidebar 时原生注册仍要保留（原生右栏类型/胶囊由它提供）',
  )

  assert.equal(slotRegisters.length, 3, 'pane.tab / pane.tab.title / settings.section 都要注册')

  const themeStyle = appended.find((n) => String(n.textContent).includes('--kharon-bg-canvas'))
  assert.ok(themeStyle, 'apply 必须注入主题令牌样式（--kharon-* 映射）')

  assert.equal(slotRegisters.length, 3, 'pane.tab / pane.tab.title / settings.section 都要注册')
  const pane = slotRegisters.find((r) => r.options.name === 'sidebar.right.pane.tab')
  const title = slotRegisters.find((r) => r.options.name === 'sidebar.right.pane.tab.title')
  assert.equal(pane.options.key, 'dsh-kharon-cockpit')
  assert.equal(title.options.key, pane.options.key, 'title 槽位必须与 pane 同 key 配对')
  assert.deepEqual(pane.options.inject('s-1'), { sessionId: 's-1' })

  assert.equal(tabsRegisters.length, 1, '必须注册右栏入口卡（否则用户找不到面板）')
  const tab = tabsRegisters[0]
  assert.equal(tab.id, 'dsh-kharon-cockpit')
  assert.equal(tab.kind, 'dsh-kharon-cockpit')
  assert.equal(typeof tab.title, 'function')
  assert.equal(tab.keepMounted, true, '必须 keepMounted：切 tab 回来串口输出还在')
  assert.ok(Array.isArray(tab.guide) && tab.guide.length === 1)
  assert.equal(typeof tab.guide[0].icon, 'function')

  // —— 面板：原生 DOM 根（不是 iframe、不是 App）——
  const el = pane.component({ sessionId: 's-1', visible: true })
  assert.equal(el.type, 'div', '面板根必须是 DOM 元素')
  assert.match(String(el.props.className), /kharon-cockpit/, '面板根必须带 .kharon-cockpit')
  assert.match(String(el.props.className), /kharon-root/, '面板根必须带 .kharon-root（主题作用域）')
  assert.equal(el.props['data-kharon-scheme'] !== undefined, true, '面板根必须带 data-kharon-scheme')
  const children = Array.isArray(el.props.children) ? el.props.children.flat(4) : []
  assert.ok(!children.some((c) => c && c.type === 'iframe'), '面板里不能出现 iframe')
  assert.ok(!children.some((c) => typeof c?.type === 'function' && /App$/.test(String(c.type.name))), '面板里不能渲染 web 端 App')

  // —— 侧边栏增强：该 profile 的右栏由 dsh-better-sidebar 渲染，必须有同名 tab ——
  const better = betterHost.betters[0]
  assert.ok(better, '必须注册 betterSidebar tab（否则右栏里看不到 Kharon 页签）')
  assert.equal(better.id, 'dsh-kharon-cockpit')
  assert.equal(better.single, true)
  assert.equal(typeof better.title, 'function')
  assert.equal(typeof better.icon, 'function')
  const betterEl = better.component({ scope: { sessionId: 's-2' }, visible: true })
  assert.equal(typeof betterEl.type, 'function', 'betterSidebar 面板必须渲染 KharonPane 组件')
  assert.equal(betterEl.props.sessionId, 's-2', 'betterSidebar 面板必须把 scope.sessionId 透传给 pane')

  // —— 标题组件 ——
  const t = title.component()
  assert.equal(t.type, 'span')

  // —— 设置分区：list 槽位必须带 id / order / label，且根带作用域类 ——
  const settings = slotRegisters.find((r) => r.options.name === 'settings.section')
  assert.equal(settings.options.id, 'dsh-kharon-cockpit')
  assert.equal(typeof settings.options.order, 'number')
  assert.equal(typeof settings.options.label, 'function')
  assert.equal(settings.options.label(), 'Kharon 开发环境')
  const section = settings.component({ close: () => {} })
  assert.equal(typeof section.type, 'string', '设置分区必须渲染一个 DOM 根')
  assert.match(String(section.props.className), /kharon-cockpit/, '设置页根也要带 .kharon-cockpit')
  assert.match(String(section.props.className), /kharon-settings/, '设置页根必须带 .kharon-settings')
  assert.equal(section.props['data-kharon-scheme'] !== undefined, true, '设置页根必须带 data-kharon-scheme')

  console.log('verify-client-contract: OK')
}
catch (err) {
  console.error('verify-client-contract: FAILED')
  console.error(err)
  exitCode = 1
}
finally {
  globalThis.document = saved.document
  globalThis.window = saved.window
  globalThis.localStorage = saved.localStorage
  globalThis.EventSource = saved.EventSource
  delete globalThis.__kharonSessionId
  delete globalThis.__KHARON_HOST_REACT__
}

process.exit(exitCode)
