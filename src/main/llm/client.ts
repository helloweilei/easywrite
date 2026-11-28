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
