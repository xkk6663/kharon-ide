/**
 * Client 半入口。
 *
 * ★ 第一条 import 必须是 `./runtime`：它把 `__kharonSessionId` 钩子先落地，
 *   后面的任何请求（含首屏 caps 拉取）都要靠它补 `sessionId`。
 *   顺序被改坏时请求会打到「没有会话」的内核解析路径上 —— 宁可炸，不要静默打错实例。
 *
 * ★ 样式两条：`theme.ts` 的令牌映射（运行时注入 `<style data-plugin>`）
 *   与 `pane.css`（构建期打进产物、作用域在 `.kharon-cockpit`）。
 */
import './runtime'
import './pane.css'

import { createElement } from 'react'
import { KharonPane } from './KharonPane'
import { KharonSettings } from './KharonSettings'
import { ensureThemeStyle } from './theme'

export { KharonPane, KharonSettings }

/** cordis id / 槽位 key / tab kind 三处必须一致（平台按它配对 pane 与 title）。 */
export const PLUGIN_ID = 'dsh-kharon-cockpit'
export const TAB_KIND = 'dsh-kharon-cockpit'

function KharonTabTitle() {
  return createElement('span', null, 'Kharon')
}

function KharonGuideIcon(props: { size?: number, className?: string }) {
  const size = typeof props?.size === 'number' ? props.size : 20
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      className: props?.className,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    // 一块芯片：外框 + 四个引脚 + 内核
    createElement('rect', { x: 7, y: 7, width: 10, height: 10, rx: 1.6 }),
    createElement('rect', { x: 10, y: 10, width: 4, height: 4, rx: 0.6 }),
    createElement('path', { d: 'M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3' }),
  )
}

/**
 * 宿主侧注册（由 `scripts/build-client.mjs` 产出的 factory 调用）。
 *
 * 三段式，缺一段面板就「装上了但打不开」：
 *   ① `sidebarRightTabs.register` —— 右栏「开始」页的入口卡（没有它用户找不到面板）；
 *   ② `sidebar.right.pane.tab`（**keyed 槽位，必须带 `key`**）—— 面板内容；
 *   ③ `sidebar.right.pane.tab.title`（同 key 配对）—— tab 标题。
 *
 * 第四段：`settings.section`（list 槽位）—— 「Kharon 开发环境」页：
 *   环境总览 / 芯片矩阵 / **主树唯一入口** / 工具能力页。
 *
 * ★ `keepMounted: true`：切到别的 tab 再回来，串口输出与 run 现场还在
 *   （关掉它 React 会卸载面板，SSE 与日志缓冲一起没）。
 */
export function apply(ctx: any) {
  ensureThemeStyle()

  // 设置页独立于右栏：即使右栏还没挂载，设置里也要能看到环境与工具面。
  ctx.slots.inject('settings.section', () => {
    try {
      return ctx.slots.register({
        name: 'settings.section',
        id: PLUGIN_ID,
        order: 90,
        label: () => 'Kharon 开发环境',
      }, KharonSettings)
    }
    catch (error) {
      console.error('[dsh-kharon-cockpit] settings.section 注册失败', error)
      return undefined
    }
  })

  ctx.slots.inject('sidebar.right.pane.tab', () => {
    try {
      return ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: PLUGIN_ID,
        id: PLUGIN_ID,
        inject: (sessionId: string) => ({ sessionId }),
      }, KharonPane)
    }
    catch (error) {
      console.error('[dsh-kharon-cockpit] pane.tab 注册失败', error)
      return undefined
    }
  })

  ctx.slots.inject('sidebar.right.pane.tab.title', () => {
    try {
      return ctx.slots.register({
        name: 'sidebar.right.pane.tab.title',
        key: PLUGIN_ID,
      }, KharonTabTitle)
    }
    catch (error) {
      console.error('[dsh-kharon-cockpit] pane.tab.title 注册失败', error)
      return undefined
    }
  })

  // ★ 侧边栏增强（dsh-better-sidebar）：这台 profile 的右栏由它渲染，只注册原生槽位
  //   时右栏里看不到 Kharon 页签（实测）。它的 registerTab 默认会把同一个 kind 再注册
  //   成「原生右栏类型」，与下面自己的原生注册抢同一个 kind → 宿主判
  //   `already registered (extension)` 并丢一条。
  //   所以这里显式 `bottomOnly: true`：只做底部工作台页签，原生右栏类型/胶囊交给
  //   下面的 `sidebarRightTabs.register`，两边各管一处，互不抢 kind。
  ctx.inject(['betterSidebar'], (c: any) => {
    try {
      const dispose = c.betterSidebar.registerTab({
        id: PLUGIN_ID,
        title: () => 'Kharon 驾驶舱',
        description: () => '发现 / 构建 / 烧录 / 串口 / 调试 —— 与 agent 同屏同数据',
        icon: (size: number) => KharonGuideIcon({ size }),
        order: 90,
        single: true,
        bottomOnly: true,
        component: ({ scope, visible }: any) => createElement(KharonPane as any, {
          sessionId: scope === undefined || scope === null ? undefined : scope.sessionId,
          visible: visible !== false,
        }),
      })
      ctx.effect(() => dispose, 'kharon-cockpit.betterSidebarTab')
    }
    catch (error) {
      const msg = String((error as Error)?.message ?? error)
      if (!msg.includes('already')) console.error('[dsh-kharon-cockpit] betterSidebar 注册失败', error)
    }
  })

  ctx.inject(['sidebarRightTabs'], (c: any) => {
    try {
      const dispose = c.sidebarRightTabs.register({
        id: PLUGIN_ID,
        kind: TAB_KIND,
        title: () => 'Kharon 驾驶舱',
        keepMounted: true,
        guide: [
          {
            id: `${PLUGIN_ID}-guide`,
            order: 90,
            title: () => 'Kharon 驾驶舱',
            description: () => '发现 / 构建 / 烧录 / 串口 / 调试 —— 与 agent 同屏同数据',
            icon: KharonGuideIcon,
          },
        ],
      })
      ctx.effect(() => dispose, 'kharon-cockpit.sidebarRightTabs')
    }
    catch (error) {
      const msg = String((error as Error)?.message ?? error)
      // apply 被重复执行（HMR / 重载）时，kind 已由上一轮持有 —— 不是错误。
      if (!msg.includes('already registered')) {
        console.error('[dsh-kharon-cockpit] sidebarRightTabs 注册失败', error)
      }
      return undefined
    }
  })
}
