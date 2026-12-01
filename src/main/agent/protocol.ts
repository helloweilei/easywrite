import {
  streamChat,
  streamChatWithTools,
  type AgentMessage,
  type AgentToolDefinition,
  type ToolCall
} from '../llm/client'
import type { ActiveModel } from '../db/model.repo'
import { extractJSON } from '../prompts'

/**
 * 协议适配层：优先走原生 tool_calls，端点不支持时降级为 JSON ReAct 文本协议。
 * 降级状态由 runtime 记录到任务的 mode 字段，UI 据此标注「兼容模式」。
 */

export interface ParsedToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface AgentModelTurn {
  content: string
  toolCalls: ParsedToolCall[]
}

/**
 * 检测疑似「工具调用标记泄漏」：部分模型会把内部调用协议当普通文本输出
 * （如 DSML 伪标记、invoke name= 之类），而非真正通过 tool_calls 字段发起调用。
 */
export function looksLikeToolCallLeak(text: string): boolean {
  return /\bDSML\b|invoke name=|<\|(?:tool|calls?|DSML)/i.test(text)
}

/**
 * 检测「只说计划、不发起调用」的未完成回复：模型说出下一步意图
 * （如「我需要补读关键字段再作答」）却没有同时发起 tool_calls，任务会在数据不足时提前结束。
 * 限定短文本 + 计划性措辞，避免把含「继续」字样的完整最终答复误判。
 */
export function looksLikeUnfinishedPlan(text: string): boolean {
  if (text.length > 120) return false
  return /我(要|将|需要|打算|准备)|让我|接下来|再(作答|补读|查询|读取|确认)|补读|重新读取|继续(读取|查询|查看|分析)/.test(
    text
  )
}

/**
 * 判断错误是否表示「端点不支持 tools」：HTTP 400/404 且报错文本与 tools 相关。
 * 不能只看状态码——上下文超长等原因同样返回 400，误判会错误降级导致后续 JSON 解析失败。
 */
export function isToolsUnsupportedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /HTTP 40[04]/.test(message) && /tool/i.test(message)
}

/** 把流式返回的原始工具调用解析成结构化对象（arguments 字符串 -> JSON） */
function parseToolCalls(calls: ToolCall[]): ParsedToolCall[] {
  return calls.map((call) => {
    let args: Record<string, unknown> = {}
    try {
      args = JSON.parse(call.arguments) as Record<string, unknown>
    } catch {
      // 参数不是合法 JSON：保留空对象，交给工具层 zod 校验回喂错误
    }
    return { id: call.id, name: call.name, arguments: args }
  })
}

/** 原生工具调用模式 */
export async function nativeTurn(
  model: ActiveModel,
  messages: AgentMessage[],
  tools: AgentToolDefinition[],
  signal: AbortSignal,
  onDelta: (delta: string) => void
): Promise<AgentModelTurn> {
  const { content, toolCalls } = await streamChatWithTools({
    ...model,
    messages,
    tools,
    signal,
    onDelta
  })
  return { content, toolCalls: parseToolCalls(toolCalls) }
}

/** 生成 React 降级模式的工具说明与输出格式指令（附加到系统提示） */
export function buildReactInstruction(tools: AgentToolDefinition[]): string {
  const toolList = tools
    .map((t) => `- ${t.function.name}: ${t.function.description}\n  参数：${JSON.stringify(t.function.parameters)}`)
    .join('\n')
  return [
    '当前端点不支持原生工具调用，你以文本 JSON 协议使用工具。',
    `可用工具：\n${toolList || '（无）'}`,
    '每轮你必须只输出一个 JSON 对象，二选一：',
    '调用工具：{"thought":"你的思考","tool":"工具名","arguments":{...}}',
    '结束回答：{"thought":"你的思考","final":"给用户的答复"}'
  ].join('\n\n')
}

/** 把 Agent 消息转成普通文本消息（react 模式：tool 结果降级为 user 消息） */
function toPlainMessages(messages: AgentMessage[]): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'user', content: `工具结果：\n${m.content ?? ''}` }
    }
    return { role: m.role, content: m.content ?? '' }
  })
}

/** 解析 React 文本协议输出：{"tool":...} 或 {"final":...} */
export function parseReactResponse(text: string): AgentModelTurn {
  let obj: {
    thought?: string
    tool?: string
    arguments?: Record<string, unknown>
    final?: string
  }
  try {
    obj = extractJSON(text)
  } catch {
    // 模型未按 JSON 协议输出（常见于输出被截断或直接作答）：把原文视作答复，任务不因此中断
    return { content: text, toolCalls: [] }
  }
  if (obj.tool) {
    return {
      content: obj.thought ?? '',
      toolCalls: [{ id: '', name: obj.tool, arguments: obj.arguments ?? {} }]
    }
  }
  return { content: obj.final ?? text, toolCalls: [] }
}

/** 文本 ReAct 降级模式 */
export async function reactTurn(
  model: ActiveModel,
  messages: AgentMessage[],
  signal: AbortSignal,
  onDelta: (delta: string) => void
): Promise<AgentModelTurn> {
  const full = await streamChat({
    ...model,
    messages: toPlainMessages(messages),
    signal,
    onDelta
  })
  return parseReactResponse(full)
}
