#!/usr/bin/env node
/**
 * check-host.mjs —— 桌面真会话验收用的**主机侧只读检查**。
 *
 * 只做三件事（不改任何东西、不起进程）：
 *   ① 探活 kharon cockpit：`GET http://127.0.0.1:<port>/api/capabilities`，看 steps.onhw
 *   ② 把含 kharon 的进程分类：cockpit / mcp-server / 其它（判「是不是只有一个 cockpit」）
 *   ③ 读审计日志尾部：`<ideRoot>/.work/dsh-toolface.log`，核对 {at,tool,level,outcome} 且**不含参数**
 *
 * 用法：
 *   node docs/验收/handoff/check-host.mjs            # 人读摘要
 *   node docs/验收/handoff/check-host.mjs --json     # 机器可读
 *   KHARON_PORT=8340 KHARON_IDE_ROOT=D:/kharon-ide node docs/验收/handoff/check-host.mjs
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.KHARON_PORT) > 0 ? Number(process.env.KHARON_PORT) : 8334
const IDE_ROOT = process.env.KHARON_IDE_ROOT || 'C:/Users/xiao1/Desktop/ELAB/kharon/kharon-ide'
const AUDIT = path.join(IDE_ROOT, '.work', 'dsh-toolface.log')
const AS_JSON = process.argv.includes('--json')

const PARAM_KEYS = ['args', 'arguments', 'params', 'input', 'payload']

async function probe() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/capabilities`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return { reachable: false, status: res.status }
    const body = await res.json()
    const onhw = body && body.steps ? body.steps.onhw : undefined
    return {
      reachable: true,
      status: res.status,
      onhw: Array.isArray(onhw) ? onhw : null,
      steps: body && body.steps ? Object.keys(body.steps) : null,
    }
  }
  catch (err) {
    return { reachable: false, error: String((err && err.message) || err) }
  }
}

function processes() {
  // 注意：PowerShell 里 `;` 后面不能直接接 `|`，所以只有第一条语句用 `;` 分隔，其余保持一条管道。
  // 过滤只认「python* 进程」或「命令行里真的在跑 kharon cockpit / kharon_mcp」，
  // 并且**排除 shell 与本脚本自己那条 powershell**——否则过滤串本身含 "kharon cockpit"，
  // 会把自己误判成一个 cockpit（实测踩过）。
  const ps = '$ErrorActionPreference = "SilentlyContinue"; '
    + 'Get-CimInstance Win32_Process '
    + '| Where-Object { $_.ProcessId -ne $PID -and ($_.Name -like "python*" -or ('
    + '$_.Name -notlike "powershell*" -and $_.Name -ne "pwsh.exe" -and $_.Name -ne "cmd.exe" -and $_.Name -ne "bash.exe"'
    + ' -and ($_.CommandLine -like "*kharon_mcp*" -or $_.CommandLine -like "*kharon cockpit*"))) } '
    + '| Select-Object ProcessId, Name, CommandLine '
    + '| ConvertTo-Json -Depth 2 -Compress'
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
  if (r.status !== 0 || !r.stdout || !r.stdout.trim()) {
    return { ok: false, error: (r.stderr || '').trim() || `powershell exit=${r.status}`, list: [] }
  }
  let parsed
  try {
    parsed = JSON.parse(r.stdout)
  }
  catch (err) {
    return { ok: false, error: `解析进程列表失败：${err}`, list: [] }
  }
  const list = Array.isArray(parsed) ? parsed : [parsed]
  const classified = list.map((p) => {
    const cmd = String(p.CommandLine || '')
    let kind = 'other'
    if (/-m\s+kharon\s+cockpit/.test(cmd) || /kharon\s+cockpit/.test(cmd)) kind = 'cockpit'
    else if (/kharon_mcp\.server/.test(cmd)) kind = 'mcp-server'
    return { pid: p.ProcessId, name: p.Name, kind, cmd: cmd.slice(0, 160) }
  })
  return { ok: true, list: classified }
}

function audit() {
  if (!fs.existsSync(AUDIT)) return { exists: false, path: AUDIT, lines: [] }
  const raw = fs.readFileSync(AUDIT, 'utf8').split('\n').filter((l) => l.trim() !== '')
  const tail = raw.slice(-5)
  const lines = tail.map((line) => {
    try {
      const obj = JSON.parse(line)
      const leaked = PARAM_KEYS.filter((k) => k in obj)
      return {
        at: obj.at ?? null,
        tool: obj.tool ?? null,
        level: obj.level ?? null,
        outcome: obj.outcome ?? null,
        leakedParamKeys: leaked,
        keys: Object.keys(obj),
      }
    }
    catch {
      return { unparsable: line.slice(0, 120) }
    }
  })
  return { exists: true, path: AUDIT, total: raw.length, lines }
}

const [cockpit, proc, aud] = [await probe(), processes(), audit()]

const cockpitProcs = proc.list.filter((p) => p.kind === 'cockpit')
const mcpProcs = proc.list.filter((p) => p.kind === 'mcp-server')
const leaked = aud.lines.filter((l) => Array.isArray(l.leakedParamKeys) && l.leakedParamKeys.length > 0)

const verdict = {
  kernelReachable: cockpit.reachable === true,
  onhwList: Array.isArray(cockpit.onhw),
  singleCockpit: cockpitProcs.length === 1,
  cockpitCount: cockpitProcs.length,
  mcpServerCount: mcpProcs.length,
  auditPresent: aud.exists === true,
  auditNoParams: leaked.length === 0,
}

if (AS_JSON) {
  console.log(JSON.stringify({ port: PORT, ideRoot: IDE_ROOT, cockpit, processes: proc, audit: aud, verdict }, null, 2))
  process.exit(0)
}

console.log(`kharon 主机侧检查（port ${PORT}）`)
console.log('─'.repeat(60))
console.log(`① cockpit 探活  ${cockpit.reachable ? '可达' : '不可达'}` +
  (cockpit.reachable ? `（HTTP ${cockpit.status}，steps.onhw=${JSON.stringify(cockpit.onhw)}）` : `（${cockpit.error || `HTTP ${cockpit.status}`}）`))
console.log(`② 进程分类${proc.ok ? '' : `（读取失败：${proc.error}）`}`)
for (const p of proc.list) {
  console.log(`   [${p.kind.padEnd(10)}] pid=${p.pid} ${p.name}`)
  console.log(`                ${p.cmd}`)
}
console.log(`   cockpit=${cockpitProcs.length}  mcp-server=${mcpProcs.length}  其它=${proc.list.length - cockpitProcs.length - mcpProcs.length}`)
console.log(`③ 审计日志 ${aud.path}`)
if (!aud.exists) {
  console.log('   （还不存在 —— 先调一次 kharon 工具再跑本脚本）')
}
else {
  console.log(`   共 ${aud.total} 行，尾部 ${aud.lines.length} 行：`)
  for (const l of aud.lines) {
    if (l.unparsable) { console.log(`   ! 无法解析：${l.unparsable}`); continue }
    console.log(`   ${String(l.at).padEnd(26)} ${String(l.tool).padEnd(34)} ${String(l.level).padEnd(4)} ${l.outcome}` +
      (l.leakedParamKeys.length ? `  ⚠ 泄漏参数字段：${l.leakedParamKeys.join(',')}` : ''))
  }
}
console.log('─'.repeat(60))
console.log('判定：')
console.log(`  内核可达            ${verdict.kernelReachable ? '✅' : '❌'}`)
console.log(`  steps.onhw 是数组   ${verdict.onhwList ? '✅' : '❌'}`)
console.log(`  只有一个 cockpit    ${verdict.singleCockpit ? '✅' : `❌（${verdict.cockpitCount} 个）`}`)
console.log(`  审计存在            ${verdict.auditPresent ? '✅' : '❌'}`)
console.log(`  审计不含参数        ${verdict.auditNoParams ? '✅' : '❌'}`)
