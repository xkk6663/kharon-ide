/**
 * 内存旭日图：footprint 树 → 扇区（角度按字节数分配，半径按层深分环）。
 *
 * 纯函数布局 + 纯 SVG，不依赖任何第三方图表库：client 半没有额外依赖，
 * 而且这个图的数据就是 `size_report --json` 的树，画法越直白越不容易撒谎。
 */

import { useMemo, useState } from 'react'
import type { FpNode } from '../types'

interface Seg {
  a0: number
  a1: number
  depth: number
  name: string
  size: number
  key: string
  idx: number
  ghost?: boolean
  leaf?: boolean
  node?: FpNode
}

function layoutSegments(root: FpNode, maxDepth: number): Seg[] {
  const out: Seg[] = []
  let idx = 0
  const walk = (node: FpNode, a0: number, a1: number, depth: number, key: string) => {
    if (depth >= maxDepth) return
    const kids = node.children ?? []
    if (kids.length === 0) return
    const sum = kids.reduce((acc, k) => acc + (k.size || 0), 0)
    // 父节点 size 常大于子节点之和（对齐/填充未归因），补一段灰色扇区，
    // 否则圆盘会出现缺口，看起来像渲染坏了。
    const total = Math.max(node.size || 0, sum) || 1
    const per = (a1 - a0) / total
    let cur = a0
    for (const kid of kids) {
      const span = (kid.size || 0) * per
      const kk = `${key}/${kid.name}`
      out.push({
        a0: cur,
        a1: cur + span,
        depth,
        name: kid.name,
        size: kid.size || 0,
        key: kk,
        idx: idx++,
        leaf: (kid.children ?? []).length === 0,
        node: kid,
      })
      walk(kid, cur, cur + span, depth + 1, kk)
      cur += span
    }
    if (sum < total - 1) {
      out.push({ a0: cur, a1, depth, name: '(未归因)', size: total - sum, key: `${key}/(未归因)`, idx: idx++, ghost: true })
    }
  }
  walk(root, 0, Math.PI * 2, 0, '')
  return out
}

function arcPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const span = a1 - a0
  const aEnd = span >= Math.PI * 2 - 1e-6 ? a1 - 1e-6 : a1
  const large = aEnd - a0 > Math.PI ? 1 : 0
  const px = (r: number, a: number) => cx + r * Math.cos(a)
  const py = (r: number, a: number) => cy + r * Math.sin(a)
  return [
    `M ${px(r0, a0).toFixed(2)} ${py(r0, a0).toFixed(2)}`,
    `L ${px(r1, a0).toFixed(2)} ${py(r1, a0).toFixed(2)}`,
    `A ${r1} ${r1} 0 ${large} 1 ${px(r1, aEnd).toFixed(2)} ${py(r1, aEnd).toFixed(2)}`,
    `L ${px(r0, aEnd).toFixed(2)} ${py(r0, aEnd).toFixed(2)}`,
    `A ${r0} ${r0} 0 ${large} 0 ${px(r0, a0).toFixed(2)} ${py(r0, a0).toFixed(2)}`,
    'Z',
  ].join(' ')
}

/** 色相按黄金角散开，亮度随层深下降（层级靠明度读出来）。 */
function segFill(seg: Seg): string {
  if (seg.ghost) return 'var(--kharon-border)'
  const hue = (seg.idx * 137.508) % 360
  const light = Math.max(34, 62 - seg.depth * 7)
  const sat = Math.max(26, 58 - seg.depth * 7)
  return `hsl(${hue.toFixed(0)}, ${sat}%, ${light}%)`
}

export function human(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n >= 1024 * 1024) return `${(n / 1048576).toFixed(2)} MiB`
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${n} B`
}

export interface SunburstProps {
  root: FpNode
  maxDepth?: number
  size?: number
}

export function Sunburst({ root, maxDepth = 3, size = 240 }: SunburstProps) {
  const [hover, setHover] = useState<Seg | null>(null)
  const segs = useMemo(() => layoutSegments(root, maxDepth), [root, maxDepth])
  const c = size / 2
  const rMax = size / 2 - 10
  const ring = rMax / maxDepth
  const total = root.size || 1

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="内存用量旭日图">
        {segs.map((seg) => (
          <path
            key={seg.key}
            d={arcPath(c, c, seg.depth * ring, seg.leaf ? rMax : (seg.depth + 1) * ring - 0.8, seg.a0, seg.a1)}
            fill={segFill(seg)}
            fillOpacity={hover !== null && hover.key !== seg.key ? 0.4 : 0.92}
            stroke="var(--kharon-bg-canvas)"
            strokeWidth={0.6}
            onMouseEnter={() => setHover(seg)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${seg.name} · ${human(seg.size)}（${((seg.size / total) * 100).toFixed(2)}%）`}</title>
          </path>
        ))}
        <text x={c} y={c - 3} textAnchor="middle" style={{ fill: 'var(--kharon-fg-primary)', fontSize: 11 }}>
          {human(total)}
        </text>
        <text x={c} y={c + 12} textAnchor="middle" style={{ fill: 'var(--kharon-fg-muted)', fontSize: 9 }}>
          {hover !== null ? `${((hover.size / total) * 100).toFixed(1)}%` : '总量'}
        </text>
      </svg>
      <div style={{ height: 14, fontSize: 10, color: 'var(--kharon-fg-muted)', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: size }}>
        {hover !== null ? `${hover.name} · ${human(hover.size)}` : '悬停扇区看明细'}
      </div>
    </div>
  )
}
