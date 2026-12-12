import {
  streamChat,
  streamChatWithTools,
  type AgentMessage,
  type AgentToolDefinition,
  type ToolArgsDelta,
  type ToolCall
} from '../llm/client'
import type { ActiveModel } from '../db/model.repo'
import { extractJSON } from '../prompts'
import { wrapReferenceData } from './prompt-guard'

/**
 * 协议适配层：优先走原生 tool_calls，端点不支持时降级为文本 JSON 协议。
 * 两种传输共享同一套语义：正文由 tool.text_output 输出、tool.finish 表示结束；
 * 输出经 normalizeTurn 收敛后由 runtime 统一处理，不再各自维护结束规则。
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
 * 协议控制工具名：text_output 负责输出正文，finish 只表示任务结束。
 * 两者都不进业务工具注册表，由 runtime 直接拦截处理。
 */
export const TEXT_OUTPUT_TOOL_NAME = 'tool.text_output'
export const FINISH_TOOL_NAME = 'tool.finish'

/** 读取协议工具文本参数；非字符串或空白一律视为未提供 */
function readTextArgument(args: Record<string, unknown>): string {
  return typeof args.text === 'string' ? args.text.trim() : ''
}

/**
 * text_output 的 function calling 定义：给用户看的正文一律走这里，
 * 参数分片会被增量解析并逐字展示，因此正文长度不受限制。
 */
export function buildTextOutputToolDefinition(): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name: TEXT_OUTPUT_TOOL_NAME,
      description:
        '向用户输出正文。给用户的答复一律通过它输出（会逐字实时展示），可多次调用、按顺序拼接；任务结束前用它输出一两句收尾总结。不要用 tool.finish 的 text 代替它。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要展示给用户的正文（支持 Markdown）' }
        },
        required: ['text']
      }
    }
  }
}

/**
 * finish 的 function calling 定义：只表示任务结束，参数完全可选、不参与结束判定。
 * 正常流程是先用 text_output 输出答复再调用它；text 仅用于「答复只有一句话」的简写。
 */
export function buildFinishToolDefinition(): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name: FINISH_TOOL_NAME,
      description:
        '结束当前任务，只表示结束，不负责输出正文。正常流程：先用 tool.text_output 输出完整答复，再调用本工具（通常不带参数）。仅当答复只有一句话、不值得单独输出时，才用 text 参数携带它。',
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: '可选：仅用于答复只有一句话、且未调用 tool.text_output 时的简写'
          }
        }
      }
    }
  }
}

/** 两种模式共用的协议工具清单：native 追加进 tools 参数，react 写进协议说明 */
export function buildProtocolToolDefinitions(): AgentToolDefinition[] {
  return [buildTextOutputToolDefinition(), buildFinishToolDefinition()]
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
 * 从（可能仍不完整的）JSON 文本中提取字符串字段当前已生成的值。
 * 分片到达时转义序列可能被截断，此时只返回已确定的部分，等下一段继续解码；
 * 字段不存在或值尚未开始时返回 null，调用方据此判断「还不能显示」。
 */
export function extractJsonStringField(raw: string, field: string): string | null {
  const text = raw.trimStart()
  if (!text.startsWith('{')) return null
  const escapedField = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matched = new RegExp(`"${escapedField}"\\s*:\\s*"`).exec(text)
  if (!matched) return null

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
 * react 流式阶段判断当前 JSON 是否在调用协议文本工具。
 * 只有 text_output / finish 的参数 text 才能当正文展示，
 * 否则业务工具参数里的 text 字段会被误播到答复区。
 */
export function isProtocolTextTool(raw: string): boolean {
  const matched = /"tool"\s*:\s*"([^"]*)"/.exec(raw)
  if (!matched) return false
  return matched[1] === TEXT_OUTPUT_TOOL_NAME || matched[1] === FINISH_TOOL_NAME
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
  onReasoning?: (delta: string) => void,
  onToolArgsDelta?: (delta: ToolArgsDelta) => void
): Promise<AgentModelTurn> {
  const { content, toolCalls } = await streamChatWithTools({
    ...model,
    messages,
    tools,
    signal,
    onDelta,
    onReasoning,
    onToolArgsDelta
  })
  return { content, toolCalls: parseToolCalls(toolCalls) }
}

/**
 * 协议说明单源：业务系统提示只讲业务规则，与模式相关的「怎么输出、怎么结束」只在这里注入一次。
 * native 与 react 的工具清单同源，避免两套描述漂移；协议工具（text_output / finish）也在其中。
 */
export function buildProtocolInstruction(
  mode: 'native' | 'react',
  tools: AgentToolDefinition[]
): string {
  const catalog = [...tools, ...buildProtocolToolDefinitions()]
  const toolList = catalog
    .map(
      (tool) =>
        `- ${tool.function.name}: ${tool.function.description}\n  参数：${JSON.stringify(tool.function.parameters)}`
    )
    .join('\n')

  if (mode === 'native') {
    // 原生模式工具 schema 已在 tools 参数里，这里只列名字，避免同一份定义重复占上下文
    const names = catalog.map((tool) => tool.function.name).join('、')
    return [
      '【输出约定】',
      `可用工具：${names}`,
      'tool.text_output 是给用户输出正文的唯一通道：任何答复都必须通过它输出（逐字实时展示，可多次调用、按顺序拼接）。',
      'tool.finish 只表示任务结束，不负责输出正文：正常流程是先调用 tool.text_output 输出完整答复，再调用 tool.finish（通常不带参数）。',
      '收尾约定：结束前先调用 tool.text_output 输出一两句简短总结（完成了什么、结果在哪里），再调用 tool.finish；总结只回顾结果，不要复述正文或原始 JSON。',
      '仅当答复只有一句话、不值得单独输出时，才可以省略 tool.text_output，直接用 tool.finish 的 text 参数携带这句话。',
      '回复正文（content）只写简短的决策说明，不要在这里写最终答复，也不要把计划写成正文后停下。'
    ].join('\n\n')
  }

  return [
    '当前端点不支持原生工具调用，你以文本 JSON 协议使用工具。',
    `可用工具：\n${toolList}`,
    '每轮只输出一个 JSON 对象，从以下三类中选一种：',
    '调用业务工具：{"thought":"为什么调用它、当前判断（会展示给用户）","tool":"工具名","arguments":{...}}',
    `输出正文：{"thought":"...","tool":"${TEXT_OUTPUT_TOOL_NAME}","arguments":{"text":"给用户的完整答复"}}（正文一律走这里）`,
    `结束任务：{"tool":"${FINISH_TOOL_NAME}"}（只表示结束，通常不带参数；应先输出正文，再单独发一轮结束）`,
    '不要把 tool.finish 的 text 当成主要答复通道：正常流程是 text_output 输出完整答复，再单独调用 tool.finish 结束。',
    `收尾约定：结束前先发一轮 {"tool":"${TEXT_OUTPUT_TOOL_NAME}","arguments":{"text":"一两句简短总结"}}（完成了什么、结果在哪里），再发一轮 {"tool":"${FINISH_TOOL_NAME}"}；总结只回顾结果，不要复述正文或原始 JSON。`,
    `仅当答复只有一句话、不值得单独输出时，才可用 {"tool":"${FINISH_TOOL_NAME}","arguments":{"text":"一句话答复"}} 一步结束。`,
    'thought 会展示给用户：有需要解释的判断就写清目的与依据，没有则省略；不要只写「继续」「下一步」这类空话。'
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

/** 解析 React 文本协议输出：{"tool":...}；{"final":...} 作为旧协议兼容 */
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
    // 模型未按 JSON 协议输出（常见于输出被截断或直接作答）：把原文视作说明，交给 runtime 兜底
    return { content: text, toolCalls: [] }
  }
  if (obj.tool) {
    return {
      content: obj.thought ?? '',
      toolCalls: [{ id: '', name: obj.tool, arguments: obj.arguments ?? {} }]
    }
  }
  // 旧协议的 {"final":...} 等价于「输出文本并结束」，兼容历史提示词残留，避免任务悬空
  if (typeof obj.final === 'string') {
    return {
      content: obj.thought ?? '',
      toolCalls: [
        { id: '', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: obj.final } },
        { id: '', name: FINISH_TOOL_NAME, arguments: {} }
      ]
    }
  }
  return { content: text, toolCalls: [] }
}

/** 一轮输出归并后的语义：说明、正文、业务调用、结束信号与未知工具各自独立 */
export interface AgentTurn {
  /** 决策说明（native 的 content / react 的 thought），只展示在过程区 */
  thought: string
  /** 通过 text_output 或 finish 的 text 参数产出的正文 */
  text: string
  /** finish 自身携带的文本；为空表示「结束了但没写收尾」，由 runtime 补固定提示 */
  finishText: string
  /** 业务工具调用（已剔除协议工具） */
  toolCalls: ParsedToolCall[]
  /** 是否调用了 finish：调用即结束，与是否携带参数无关 */
  finished: boolean
  /** 协议未识别的工具名：不执行也不结束，交给 runtime 回喂纠正 */
  invalidTools: string[]
}

/**
 * 把原生与文本两种传输的输出收敛成同一语义。
 * 协议工具在这里被剥离：text_output 与 finish 的文本合并为正文，finish 只置结束标志；
 * 未知工具既不执行也不当成答复，避免任务被静默结束。
 */
export function normalizeTurn(
  turn: AgentModelTurn,
  isKnownTool: (name: string) => boolean
): AgentTurn {
  const textParts: string[] = []
  const toolCalls: ParsedToolCall[] = []
  const invalidTools: string[] = []
  let finishText = ''
  let finished = false

  for (const call of turn.toolCalls) {
    if (call.name === FINISH_TOOL_NAME) {
      finished = true
      const text = readTextArgument(call.arguments)
      if (text) {
        finishText = text
        textParts.push(text)
      }
      continue
    }
    if (call.name === TEXT_OUTPUT_TOOL_NAME) {
      const text = readTextArgument(call.arguments)
      if (text) textParts.push(text)
      continue
    }
    if (isKnownTool(call.name)) toolCalls.push(call)
    else invalidTools.push(call.name)
  }

  return {
    thought: turn.content.trim(),
    text: textParts.join(''),
    finishText,
    toolCalls,
    finished,
    invalidTools
  }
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
