#!/usr/bin/env node
/**
 * platform-survey.mjs —— 只读测绘 DSH 桌面 app.asar 里的平台包源码。
 *
 * 用途：确认面板 / 路由 / RPC 的**真实契约**，而不是照抄第三方插件。
 * 只读：不写 asar、不改 profile、不启动 DSH。
 *
 * 用法（在仓库根）：
 *   node packages/dsh-kharon-cockpit/tools/platform-survey.mjs list "ui-layout/src/client"
 *   node packages/dsh-kharon-cockpit/tools/platform-survey.mjs cat  "dsh-client-ui-layout/src/client/index.ts"
 *   node packages/dsh-kharon-cockpit/tools/platform-survey.mjs pkgs
 *
 * 路径约定：内部路径**不带前导斜杠**（Git Bash 会把 `/xxx` 改写成 MSYS 根）。
 */

import fs from 'node:fs'
import process from 'node:process'

/** 桌面版把全部平台包打进 app.asar；换主机时只改这一条。 */
const ASAR = process.env.DSH_ASAR
  || 'C:/Users/xiao1/AppData/Local/Programs/DeepSeek Harness/resources/app.asar'

/**
 * asar 头部是两层 pickle：`[u32=4][u32=headerSize][u32][u32=jsonLen][JSON(pad 到 4 字节)][数据区]`。
 * 头部前导 16 字节且 JSON 有 0–3 字节补位（实测本机 jsonLen 6059638 → 补 2），
 * 所以**不能**用 `8 + jsonLen` 当数据区起点（会整体前移，`cat` 出上一文件尾巴）：
 * 优先用 pickle 自带的 headerSize（`u32@4`，数据区 = 8 + headerSize），不合法再退回对齐公式。
 */
function readTree() {
  const { size } = fs.statSync(ASAR)
  const probeLen = Math.min(size, 64 * 1024 * 1024)
  const fd = fs.openSync(ASAR, 'r')
  const buf = Buffer.alloc(probeLen)
  fs.readSync(fd, buf, 0, probeLen, 0)
  fs.closeSync(fd)

  const text = buf.toString('latin1')
  const start = text.indexOf('{"files"')
  if (start < 0) throw new Error('asar 头部未找到：不是 asar，或版本过新')

  let depth = 0
  let inStr = false
  let esc = false
  let end = -1
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) { end = i + 1; break }
    }
  }
  if (end < 0) throw new Error('asar 头部不完整')

  const jsonLen = end - start
  const aligned = Math.ceil(jsonLen / 4) * 4
  let dataStart = 16 + aligned
  if (start >= 16 && buf.length >= 8) {
    const fromPickle = 8 + buf.readUInt32LE(4) // u32@4 = 头部 pickke 长度（数据区相对偏移 8）
    if (fromPickle >= 16 + jsonLen && fromPickle <= 16 + aligned + 4) dataStart = fromPickle
  }

  const tree = JSON.parse(Buffer.from(text.slice(start, end), 'latin1').toString('utf8'))
  return { tree, dataStart: BigInt(dataStart) }
}

function resolveInner(tree, innerPath) {
  const walk = (p) => {
    let node = tree
    for (const part of p.split('/').filter(Boolean)) {
      node = node.files?.[part]
      if (!node) return undefined
    }
    return node
  }
  // 允许三种写法：完整路径 / `@scope/pkg/...` / `pkg/...`（默认按平台包解析）。
  const candidates = [
    innerPath,
    `dsh/node_modules/@deepseek-ai/${innerPath}`,
  ]
  for (const p of candidates) {
    const node = walk(p)
    if (node) return node
  }
  return undefined
}

/** asar 里并非每个叶子都是可读文件：软链（`link`）没有 offset，`unpacked` 的实体在 asar 外。 */
function isInlineFile(node) {
  // 新版 Electron 把 offset 写成十进制字符串（避免 JSON 精度丢失），两种都要认。
  const hasOffset = typeof node?.offset === 'number' || typeof node?.offset === 'string'
  return !!node && !node.files && hasOffset && !node.unpacked
}

function readFileBytes(innerPath) {
  const { tree, dataStart } = readTree()
  const node = resolveInner(tree, innerPath)
  if (!node || node.files) throw new Error(`不是文件：${innerPath}`)
  if (node.link) throw new Error(`是软链（→ ${node.link}），按目标路径再取：${innerPath}`)
  if (node.unpacked) throw new Error(`是 unpacked 文件（在 app.asar.unpacked/），本工具只读包内：${innerPath}`)
  const fd = fs.openSync(ASAR, 'r')
  const out = Buffer.alloc(node.size)
  fs.readSync(fd, out, 0, node.size, Number(dataStart + BigInt(node.offset)))
  fs.closeSync(fd)
  return out
}

function allFiles() {
  const { tree } = readTree()
  const files = []
  const walk = (node, prefix) => {
    for (const [k, v] of Object.entries(node.files || {})) {
      const q = `${prefix}/${k}`
      if (v.files) walk(v, q)
      else files.push(q)
    }
  }
  walk(tree, '')
  return files
}

const [cmd, arg] = process.argv.slice(2)

try {
  if (cmd === 'pkgs') {
    for (const f of allFiles()) {
      const m = f.match(/^\/dsh\/node_modules\/@deepseek-ai\/([^/]+)\/package\.json$/)
      if (m) console.log(m[1])
    }
  }
  else if (cmd === 'list') {
    const re = new RegExp(arg || '.', 'i')
    const hits = allFiles().filter(f => re.test(f))
    console.error(`命中 ${hits.length} 个文件`)
    console.log(hits.join('\n'))
  }
  else if (cmd === 'cat') {
    process.stdout.write(readFileBytes(arg))
  }
  else if (cmd === 'grep') {
    // 按内容搜（文件名搜索看不到 slot 名这类字符串）。arg = needle，argv[3] = 文件名正则。
    const needle = Buffer.from(arg || '', 'utf8')
    if (!arg) throw new Error('grep 需要 needle')
    const fileRe = new RegExp(process.argv[4] || '.', 'i')
    const { tree, dataStart } = readTree()
    const fd = fs.openSync(ASAR, 'r')
    let scanned = 0
    let hits = 0
    const visit = (node, prefix) => {
      for (const [k, v] of Object.entries(node.files || {})) {
        const q = `${prefix}/${k}`
        if (v.files) { visit(v, q); continue }
        if (!fileRe.test(q)) continue
        if (!isInlineFile(v)) continue // 软链 / unpacked：包内没有字节可扫
        scanned++
        const b = Buffer.alloc(v.size)
        fs.readSync(fd, b, 0, v.size, Number(dataStart + BigInt(v.offset)))
        if (b.indexOf(needle) >= 0) { hits++; console.log(q) }
      }
    }
    visit(tree, '')
    fs.closeSync(fd)
    console.error(`scanned=${scanned} hits=${hits}`)
  }
  else {
    console.error('用法：platform-survey.mjs <pkgs|list|cat|grep> [参数] [文件名正则]')
    process.exit(1)
  }
}
catch (error) {
  console.error(String(error && error.message ? error.message : error))
  process.exit(2)
}
