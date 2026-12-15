/**
 * 芯片环境判定（DSH 侧的**冗余保险**，§3.6.3）。
 *
 * 事实源是 `/api/workspace/tree` 的芯片节点（与设置页矩阵同一份 `facts`）：
 *   - `{part}:env` 的 HAL / 板级子节点 `status === 'missing'` → 缺件；
 *   - `{part}:toolchain` 的任一工具 `status === 'missing'` → 缺工具；
 *   - `{part}:packs` 没有子节点 → 适配包没装。
 *
 * 只做**一次**判定，不做"上次通过就一直绿"：调用方负责 60 s 缓存与树刷新。
 *
 * ★ fail-open 的边界：树里找不到该工程 / 树读取失败 → `determined:false`，
 *   调用方**不据此拒绝**。拒绝只发生在「能明确证明这颗芯片缺件」时 ——
 *   否则一个 UI 数据接口抖一下就会让烧录全被拦住。
 */

function flatten(nodes) {
  const out = []
  const walk = (list) => {
    for (const node of list || []) {
      out.push(node)
      walk(node.children)
    }
  }
  walk(nodes || [])
  return out
}

/**
 * 找到某工程（可选 target）所属的芯片节点，并记录它是否挂在「未归属芯片」下。
 *
 * @param {Array} tree `/api/workspace/tree` 的 `tree`
 * @param {string} project
 * @param {string} [target]
 * @returns {{chip: object, unassigned: boolean}|null}
 */
export function chipOfProject(tree, project, target = '') {
  if (!project) return null
  const walk = (node, chip, unassigned) => {
    if (!node) return null
    const nextChip = node.kind === 'part' || node.kind === 'chip' ? node : chip
    const nextUnassigned = unassigned || node.id === 'vendor:unassigned'
    if (node.project && node.project.name === project) {
      const nodeTarget = String(node.project.target || '')
      if (!target || nodeTarget === target) {
        // 没有芯片祖先也要返回：这是「工程直接挂在厂商/未归属下」，
        // 必须判定成 fail（缺芯片描述 / 适配包），不能当成「树里没这个工程」。
        return { chip: nextChip || null, unassigned: nextUnassigned || !nextChip }
      }
    }
    for (const child of node.children || []) {
      const hit = walk(child, nextChip, nextUnassigned)
      if (hit) return hit
    }
    return null
  }
  for (const root of tree || []) {
    const hit = walk(root, null, false)
    if (hit) return hit
  }
  return null
}

function childOf(node, suffix) {
  return (node.children || []).find((c) => c.id === `${node.id}:${suffix}`) || null
}

/**
 * 判定一颗芯片的环境是否「无缺陷」。
 *
 * @param {Array} tree `/api/workspace/tree` 的 `tree`
 * @param {{project?: string, target?: string}} args
 * @returns {{determined: boolean, ok: boolean, chip?: string, missing?: string[]}}
 */
export function evaluateEnv(tree, args = {}) {
  const hit = chipOfProject(tree, String(args.project || ''), String(args.target || ''))
  if (!hit) return { determined: false, ok: true }

  if (hit.unassigned || !hit.chip) {
    return {
      determined: true,
      ok: false,
      chip: hit.chip ? hit.chip.label : '未归属芯片',
      missing: ['芯片描述 / 适配包'],
    }
  }

  const chip = hit.chip
  const env = childOf(chip, 'env')
  const tools = childOf(chip, 'toolchain')
  const packs = childOf(chip, 'packs')

  const missing = []
  if (!packs || (packs.children || []).length === 0) {
    missing.push('适配包未安装')
  }
  for (const node of flatten(env ? env.children : [])) {
    if (node.kind === 'module' && node.status === 'missing') {
      missing.push(node.label)
    }
  }
  for (const node of flatten(tools ? tools.children : [])) {
    if (node.status === 'missing') missing.push(node.label)
  }

  return {
    determined: true,
    ok: missing.length === 0,
    chip: chip.label,
    missing: [...new Set(missing)],
  }
}
