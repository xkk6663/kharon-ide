/**
 * 兜底原生工具契约（**只在 MCP 桥不可用时注册**）。
 *
 * 正常情况下工具面 = `mcp__kharon__*`（12 个，来自 kharon MCP server），这里两条
 * **下线**；只有 `ctx.get('mcpManager') === undefined`（profile 没跑 mcp-manager）
 * 或桥注册失败时才注册，保证 agent 至少能探活与看工程。
 *
 * 描述结尾的写级标记与 server 侧同一套（policy.mjs 解析），两侧口径一致。
 */

function failure(err) {
  if (err && typeof err.toJSON === 'function') return err.toJSON()
  return { ok: false, code: 'internal', message: String((err && err.message) || err) }
}

export const TOOL_SPECS = Object.freeze([
  {
    name: 'kharon_status',
    description:
      '读取本机 kharon cockpit（工作区驾驶舱）的状态：版本、Python、工作区根、'
      + '可用步骤与档位（plans）、活跃 run、串口后端与端口。先调这个再决定跑什么。'
      + '（MCP 桥不可用时的兜底工具）【只读】',
    parameters: {},
    async run(client) {
      try {
        return await client.status()
      }
      catch (err) {
        return failure(err)
      }
    },
  },
  {
    name: 'kharon_projects',
    description:
      '列出 kharon cockpit 当前识别到的工程卡（应用目录 / 产品 / target / 板级线索）及其可用步骤。'
      + '用于在编译或烧录前确认「要动的是哪个工程」。'
      + '（MCP 桥不可用时的兜底工具）【只读】',
    parameters: {},
    async run(client) {
      try {
        return await client.projects()
      }
      catch (err) {
        return failure(err)
      }
    },
  },
])

/** 契约自检用（不是运行时逻辑）：名字必须小写、唯一、带 kharon_ 前缀。 */
export function findSpec(name) {
  return TOOL_SPECS.find((t) => t.name === name)
}
