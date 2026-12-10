import {
  streamChat,
  streamChatWithTools,
  type AgentMessage,
  type AgentToolDefinition,
  type ToolCall
} from '../llm/client'
import type { ActiveModel } from '../db/model.repo'
import { extractJSON } from '../prompts'
import { wrapReferenceData } from './prompt-guard'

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
 * 显式结束工具名。根因约定：模型要结束任务必须调用它，把最终答复放在 answer 参数中，
 * 「输出纯文本」不再隐式等于「任务完成」——否则 runtime 只能靠措辞猜测文本是答复还是计划，
 * 而计划性措辞（「我先…」「我打算…」「接下来…」）永远枚举不完，必然漏判。
 */
export const FINISH_TOOL_NAME = 'task.finish'

/**
 * finish 工具的 function calling 定义（native 模式追加进 tools 列表；不进业务工具注册表）。
 * answer 刻意只作为「收尾说明」：工具参数不会经过流式回调，把整段答复塞进参数会让界面
 * 长时间空白后一次性弹出；答复写在正文里才能逐字显示。
 */
export function buildFinishToolDefinition(): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name: FINISH_TOOL_NAME,
      description:
        '任务完成时调用此工具结束任务。给用户的答复必须写在回复正文中（会实时逐字展示），answer 只写一句简短收尾（如「以上是我的建议」），不要把长篇答复放进 answer。正文为空时任务不会结束，会被要求重写正文。',
      parameters: {
        type: 'object',
        properties: {
          answer: { type: 'string', description: '一句话收尾说明（完整答复请写在正文里）' }
        },
        required: ['answer']
      }
    }
  }
}

/** 解码 JSON 字符串里的一个转义序列；不完整或非法时返回 null（等更多分片） */
function decodeJsonEscape(text: string, index: number): { value: string; nextIndex: number } | null {
  const char = text[index + 1]
  if (char === undefined) return null
  switch (char) {
    case 'n':
      return { value: '\n', nextIndex: index + 2 }
    case 't':
      return { value: '\t', nextIndex: index + 2 }
    case 'r':
      return { value: '\r', nextIndex: index + 2 }
    case 'b':
      return { value: '\b', nextIndex: index + 2 }
    case 'f':
      return { value: '\f', nextIndex: index + 2 }
    case '"':
    case '\\':
    case '/':
      return { value: char, nextIndex: index + 2 }
    case 'u': {
      const hex = text.slice(index + 2, index + 6)
      if (hex.length < 4) return null
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return { value: '', nextIndex: index + 2 }
      return { value: String.fromCharCode(parseInt(hex, 16)), nextIndex: index + 6 }
    }
    default:
      return { value: char, nextIndex: index + 2 }
  }
}

/**
 * 从（可能仍不完整的）ReAct JSON 输出中提取 "final" 字段已生成的部分。
 * 降级模式靠它做到逐字显示：只有确认是最终答复（而不是工具调用 JSON）时才有值，
 * 返回 null 表示当前无法判断，调用方应继续等待下一段增量。
 */
export function extractStreamedFinal(raw: string): string | null {
  const text = raw.trimStart()
  if (!text.startsWith('{')) return null
  const matched = /"final"\s*:\s*"/.exec(text)
  if (!matched) return null

  // 先出现 "tool" 说明这是工具调用 JSON，即使参数里恰好带 final 也不能当正文播出去
  const toolKey = /"tool"\s*:/.exec(text)
  if (toolKey && toolKey.index < matched.index) return null

  let index = matched.index + matched[0].length
  let value = ''
  while (index < text.length) {
    const char = text[index]
    if (char === '"') break
    if (char === '\\') {
      const decoded = decodeJsonEscape(text, index)
      // 转义被分片截断：先不显示，等下一段再解
      if (!decoded) break
      value += decoded.value
      index = decoded.nextIndex
      continue
    }
    value += char
    index += 1
  }
  return value
}

/**
 * 检测疑似「工具调用标记泄漏」：部分模型会把内部调用协议当普通文本输出
 * （如 DSML 伪标记、invoke name=、XML 形式的 <tool>/<arguments> 之类），
 * 而非真正通过 tool_calls 字段发起调用。
 * <tool_result>/<thought>/<system> 也要拦：端点可能把 tool/系统消息转成这类文本注入上下文，
 * 模型学到格式后会在输出里复现（伪造或复述工具结果、伪造系统消息），同样属于协议污染。
 * "tool": 覆盖混在文本里的 JSON 形式调用（{"thought":...,"tool":...}）。
 */
export function looksLikeToolCallLeak(text: string): boolean {
  return /\bDSML\b|invoke name=|<\|(?:tool|calls?|DSML)|<(?:tool|arguments)>|<\/?(?:tool_result|thought|tool_call|system)>|"tool"\s*:/i.test(
    text
  )
}

/**
 * 剥离文本中的协议标记块（工具结果、思考块、伪造系统消息等）。
 * 用途一：泄漏重试时替换 push 进上下文的原文，避免大块标记反复注入加剧模型模仿；
 * 用途二：重试耗尽后的兜底显示，宁可显示剩余正文也不把标记垃圾当最终答复。
 */
export function stripProtocolMarkup(text: string): string {
  return text
    .replace(/<tool_result>[\s\S]*?<\/tool_result>/gi, '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<system>[\s\S]*?<\/system>/gi, '')
    // 流被截断时标记块可能未闭合，残余部分一并剥到文末
    .replace(/<(?:tool_result|thought|system)>[\s\S]*$/gi, '')
    .trim()
}

/**
 * 尝试从「DSML 伪标记泄漏」文本中还原真实工具调用。
 * 部分模型把调用意图写成 `<|DSML|> invoke name="chapter.read" ...` 之类的伪标记文本，
 * 与其反复纠正重试，不如直接解析出工具名与参数按真实调用执行，任务才能继续推进。
 * 仅当文本中确实出现 invoke 标记时才返回结果，避免误伤正常答复。
 */
export function tryParseDsmlToolCalls(text: string): AgentModelTurn | null {
  const invokes = [...text.matchAll(/invoke\s+name="([^"]+)"/g)]
  if (invokes.length === 0) return null
  const toolCalls: ParsedToolCall[] = invokes.map((match, index) => {
    // 参数紧跟在各自 invoke 标记之后（name="arguments" {json}），逐个向后扫描提取
    const after = text.slice((match.index ?? 0) + match[0].length)
    return {
      // 文本形式调用没有协议分配的 id，用稳定前缀的伪 id 保证 tool 消息可关联
      id: `dsml_${Date.now().toString(36)}_${index}`,
      name: match[1],
      arguments: extractFirstJsonObject(after) ?? {}
    }
  })
  return { content: '', toolCalls }
}

/**
 * 尝试从「XML 标记泄漏」文本中还原真实工具调用。
 * 另一些模型会把调用意图写成 <thought>...</thought> <tool>工具名</tool> <arguments>{json}</arguments>
 * 的 XML 形式，同样按真实调用执行。thought 提取为消息内容，便于 UI 展示模型意图。
 */
export function tryParseXmlToolCalls(text: string): AgentModelTurn | null {
  const tools = [...text.matchAll(/<tool>\s*([^<]+?)\s*<\/tool>/g)]
  if (tools.length === 0) return null
  const thought = /<thought>\s*([\s\S]*?)\s*<\/thought>/i.exec(text)?.[1] ?? ''
  const toolCalls: ParsedToolCall[] = tools.map((match, index) => {
    // 参数只从 <arguments> 标签内提取：若模型同时伪造了 <tool_result>，
    // 「<tool> 之后第一个 JSON」会错取到工具结果里的数据而非调用参数
    const after = text.slice((match.index ?? 0) + match[0].length)
    const argsBlock = /<arguments>\s*([\s\S]*?)\s*<\/arguments>/i.exec(after)?.[1]
    return {
      id: `xml_${Date.now().toString(36)}_${index}`,
      name: match[1],
      arguments: (argsBlock ? extractFirstJsonObject(argsBlock) : null) ?? {}
    }
  })
  return { content: thought, toolCalls }
}

/**
 * 从文本中提取第一个完整 JSON 对象（括号配对扫描）。
 * 不能用非贪婪正则：参数值可能含嵌套对象，`{.*?}` 会在第一个 `}` 处截断。
 * 扫描时需跳过字符串字面量，避免字符串内的花括号干扰配对。
 */
function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  if (start === -1) return null
  const jsonText = extractJsonObjectAt(text, start)
  if (!jsonText) return null
  try {
    return JSON.parse(jsonText) as Record<string, unknown>
  } catch {
    return null
  }
}

/** 从 start（必须是 '{'）开始做括号配对扫描，返回完整 JSON 子串；配对失败返回 null */
function extractJsonObjectAt(text: string, start: number): string | null {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i += 1) {
    const char = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

/**
 * 尝试把文本输出解析成工具调用（{"thought":...,"tool":...,"arguments":{...}} 形式）。
 * 部分模型即使启用了原生 tools，也会把调用意图当普通文本输出；解析成功就按真实调用执行，
 * 避免任务把这些 JSON 当最终答复提前结束。
 * 先要求整体为 JSON（防止误伤含 JSON 的正常答复）；整体不是时退而扫描文本中的 JSON 对象——
 * 模型常把 JSON 调用混在伪造标记（如 <system>工具结果：...</system>）后面一起输出。
 */
export function tryParseJsonToolCall(text: string): AgentModelTurn | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const turn = toToolCallTurn(trimmed)
    if (turn) return turn
  }
  // 逐个扫描文本中的 JSON 对象，找到含 tool 字段的即按真实调用执行
  let from = 0
  while (true) {
    const start = text.indexOf('{', from)
    if (start === -1) return null
    const jsonText = extractJsonObjectAt(text, start)
    if (!jsonText) return null
    const turn = toToolCallTurn(jsonText)
    if (turn) return turn
    from = start + jsonText.length
  }
}

/** 把 JSON 文本解析为工具调用轮次（{"thought":...,"tool":...,"arguments":{...}} 形式）；不符合返回 null */
function toToolCallTurn(jsonText: string): AgentModelTurn | null {
  try {
    const obj = JSON.parse(jsonText) as {
      thought?: unknown
      tool?: unknown
      arguments?: unknown
    }
    if (typeof obj.tool !== 'string' || !obj.tool) return null
    return {
      content: typeof obj.thought === 'string' ? obj.thought : '',
      toolCalls: [
        {
          // 文本形式调用没有协议分配的 id，用稳定前缀的伪 id 保证 tool 消息可关联
          id: `textcall_${Date.now().toString(36)}`,
          name: obj.tool,
          arguments:
            obj.arguments && typeof obj.arguments === 'object'
              ? (obj.arguments as Record<string, unknown>)
              : {}
        }
      ]
    }
  } catch {
    return null
  }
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
  onDelta: (delta: string) => void,
  onReasoning?: (delta: string) => void
): Promise<AgentModelTurn> {
  const { content, toolCalls } = await streamChatWithTools({
    ...model,
    messages,
    tools,
    signal,
    onDelta,
    onReasoning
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
    '调用工具：{"thought":"为什么调用它、当前判断（会展示给用户）","tool":"工具名","arguments":{...}}',
    '结束回答：{"thought":"你的思考","final":"给用户的答复"}',
    'thought 会展示给用户：有需要解释的判断就写清目的与依据，没有则留空即可；不要只写「继续」「下一步」这类空话。'
  ].join('\n\n')
}

/**
 * 把 Agent 消息转成普通文本消息（react 模式：tool 结果降级为 user 消息）。
 * 工具结果里可能夹带正文中的指令性文本，必须包成引用数据再回喂，避免被当成用户指令执行。
 */
function toPlainMessages(messages: AgentMessage[]): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'user', content: wrapReferenceData('工具结果', m.content ?? '') }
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
  onDelta: (delta: string) => void,
  onReasoning?: (delta: string) => void
): Promise<AgentModelTurn> {
  const full = await streamChat({
    ...model,
    messages: toPlainMessages(messages),
    signal,
    onDelta,
    onReasoning
  })
  return parseReactResponse(full)
}
