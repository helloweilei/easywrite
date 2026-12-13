import type { AgentMessage } from '../llm/client'
import type { ConversationMessage } from '@shared/types'

/**
 * 续接会话时回喂模型的历史上下文：
 * 只保留 user / assistant 文本（thinking 属于内部过程，不回喂）。
 * tool 消息缺少配对的 assistant.tool_calls，直接回喂会让多数 OpenAI 兼容端点报协议错误；
 * 工具结论已经体现在随后的答复里。用户消息的引用原文随消息一并回喂，避免再次检索。
 */

/** 回喂的历史条数上限（按「最近优先」取） */
export const HISTORY_MESSAGE_LIMIT = 20
/** 单条历史消息的字符上限：避免把整章正文贴进对话时挤占上下文 */
export const HISTORY_MESSAGE_MAX_CHARS = 4000
/** 历史整体字符预算：超出后丢弃更早的消息，保证 prompt 不会被历史撑爆 */
export const HISTORY_TOTAL_MAX_CHARS = 12_000

/** 截断过长历史消息，并明确标注省略，避免模型误以为内容到此为止 */
function clampContent(content: string): string {
  if (content.length <= HISTORY_MESSAGE_MAX_CHARS) return content
  return `${content.slice(0, HISTORY_MESSAGE_MAX_CHARS)}\n…（历史消息过长，后续内容已省略）`
}

/**
 * 把随消息保存的引用原文附在用户消息后。
 * 续接会话时模型仍能直接看到当时引用的片段，不必为了指代「刚才那段」再检索一遍。
 */
function withReferences(message: ConversationMessage): string {
  if (!message.references?.length) return message.content
  const quoted = message.references.map((item) => `${item.token} 原文：\n${item.text}`).join('\n\n')
  return `${message.content}\n\n${quoted}`
}

/**
 * 把持久化的会话消息转换为回喂模型的历史上下文（纯函数，便于单测）。
 * 从最近一条往前取，确保「我选第三个」这类近期指代一定在窗口内；
 * 至少保留最近一条有效消息，即使它本身超过总预算。
 */
export function buildHistoryMessages(
  messages: readonly ConversationMessage[]
): AgentMessage[] {
  const picked: AgentMessage[] = []
  let totalChars = 0

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== 'user' && message.role !== 'assistant') continue
    const content = withReferences(message).trim()
    if (!content) continue

    const clamped = clampContent(content)
    if (picked.length > 0 && totalChars + clamped.length > HISTORY_TOTAL_MAX_CHARS) break

    picked.push({ role: message.role, content: clamped })
    totalChars += clamped.length
  }

  return picked.reverse()
}
