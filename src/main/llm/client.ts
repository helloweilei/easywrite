// OpenAI 兼容协议的 LLM 客户端：统一走 {baseUrl}/chat/completions，支持 SSE 流式。
// 兼容 Deepseek / OpenAI / Ollama 等任何遵循该协议的端点。

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface StreamChatOptions {
  baseUrl: string
  apiKey: string
  model: string
  temperature?: number
  messages: ChatMessage[]
  signal?: AbortSignal
  /** 每收到一段增量文本即回调（用于向渲染进程转发流式输出） */
  onDelta?: (delta: string) => void
}

/** 去掉 baseUrl 末尾多余斜杠，避免拼出 //chat/completions */
function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

function endpoint(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`
}

/** 解析单个 SSE data 载荷，返回其中的增量文本（无则空串） */
function extractDelta(data: string): string {
  if (!data || data === '[DONE]') return ''
  try {
    const json = JSON.parse(data)
    return json.choices?.[0]?.delta?.content ?? ''
  } catch {
    // 心跳或注释行，忽略
    return ''
  }
}

/**
 * 流式对话：边接收边通过 onDelta 输出增量，最终返回完整文本。
 * 可通过 AbortSignal 取消（用户点击「停止」）。
 */
export async function streamChat(options: StreamChatOptions): Promise<string> {
  const { baseUrl, apiKey, model, temperature = 0.8, messages, signal, onDelta } = options

  const res = await fetch(endpoint(baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model, messages, temperature, stream: true }),
    signal
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`模型请求失败（HTTP ${res.status}）：${text.slice(0, 300)}`)
  }
  if (!res.body) throw new Error('模型未返回流式响应')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  const push = (delta: string) => {
    if (!delta) return
    full += delta
    onDelta?.(delta)
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    // 最后一段可能不完整，留到下一轮拼接
    buffer = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (line.startsWith('data:')) push(extractDelta(line.slice(5).trim()))
    }
  }

  const last = buffer.trim()
  if (last.startsWith('data:')) push(extractDelta(last.slice(5).trim()))

  return full
}

// ---------------- Agent 工具调用协议（阶段 3） ----------------

/** 一次工具调用：arguments 为 JSON 字符串，流式分片已拼接完成 */
export interface ToolCall {
  id: string
  name: string
  arguments: string
}

/** Agent 对话消息：在普通消息基础上扩展 tool 角色与工具调用字段 */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  /** assistant 消息：模型发起的工具调用（与 content 可同时存在或仅其一） */
  tool_calls?: ToolCall[]
  /** tool 消息：回给模型的工具结果，关联 tool_calls 中的 id */
  tool_call_id?: string
}

/** 发给模型的工具定义（OpenAI function calling 格式） */
export interface AgentToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface StreamChatWithToolsResult {
  /** 助手文本（可能为空，尤其当模型只发起工具调用时） */
  content: string
  toolCalls: ToolCall[]
}

interface StreamDelta {
  content?: string | null
  tool_calls?: Array<{
    index?: number
    id?: string
    type?: string
    function?: { name?: string; arguments?: string }
  }>
}

/**
 * 带工具调用的流式对话：解析 delta.tool_calls（按 index 聚合 arguments 分片），
 * 文本增量经 onDelta 转发，最终返回完整文本与全部工具调用。
 * 端点不支持 tools 时（HTTP 4xx）直接抛错，由上层协议层降级为文本 ReAct。
 */
export async function streamChatWithTools(options: {
  baseUrl: string
  apiKey: string
  model: string
  temperature?: number
  messages: AgentMessage[]
  tools?: AgentToolDefinition[]
  signal?: AbortSignal
  onDelta?: (delta: string) => void
}): Promise<StreamChatWithToolsResult> {
  const { baseUrl, apiKey, model, temperature = 0.8, messages, tools, signal, onDelta } = options

  const body: Record<string, unknown> = { model, messages, temperature, stream: true }
  if (tools && tools.length > 0) {
    body.tools = tools
    body.tool_choice = 'auto'
  }

  const res = await fetch(endpoint(baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body),
    signal
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`模型请求失败（HTTP ${res.status}）：${text.slice(0, 300)}`)
  }
  if (!res.body) throw new Error('模型未返回流式响应')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  // 工具调用的 arguments 会分成多个分片，需按 index 聚合
  const byIndex = new Map<number, ToolCall>()

  const applyDelta = (delta: StreamDelta): void => {
    if (delta.content) {
      content += delta.content
      onDelta?.(delta.content)
    }
    for (const call of delta.tool_calls ?? []) {
      const index = call.index ?? 0
      const acc = byIndex.get(index) ?? { id: '', name: '', arguments: '' }
      if (call.id) acc.id = call.id
      if (call.function?.name) acc.name += call.function.name
      if (call.function?.arguments) acc.arguments += call.function.arguments
      byIndex.set(index, acc)
    }
  }

  const consumeLine = (line: string): void => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    try {
      const json = JSON.parse(data)
      applyDelta((json.choices?.[0]?.delta as StreamDelta) ?? {})
    } catch {
      // 心跳或注释行，忽略
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    // 最后一段可能不完整，留到下一轮拼接
    buffer = lines.pop() ?? ''
    for (const raw of lines) consumeLine(raw.trim())
  }
  consumeLine(buffer.trim())

  const toolCalls = [...byIndex.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, call]) => call)

  return { content, toolCalls }
}

/** 测试模型连通性：发送一个最小请求，成功即返回提示文案 */
export async function testConnection(options: {
  baseUrl: string
  apiKey: string
  model: string
}): Promise<string> {
  const res = await fetch(endpoint(options.baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.apiKey}`
    },
    body: JSON.stringify({
      model: options.model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false
    })
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`连接失败（HTTP ${res.status}）：${text.slice(0, 200)}`)
  }
  return '连接成功，模型可用'
}
