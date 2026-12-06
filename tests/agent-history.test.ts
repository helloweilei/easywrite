import { describe, expect, it } from 'vitest'
import {
  buildHistoryMessages,
  HISTORY_MESSAGE_MAX_CHARS,
  HISTORY_TOTAL_MAX_CHARS
} from '../src/main/agent/history'
import type { ConversationMessage, ConversationMessageRole } from '../src/shared/types'

function message(
  role: ConversationMessageRole,
  content: string,
  index = 0
): ConversationMessage {
  return {
    id: `m${index}`,
    conversationId: 'c1',
    role,
    content,
    toolCalls: null,
    toolResults: null,
    createdAt: new Date(2026, 0, 1, 0, 0, index).toISOString()
  }
}

describe('buildHistoryMessages', () => {
  it('保留 user/assistant 文本并维持时间顺序', () => {
    const history = buildHistoryMessages([
      message('user', '我想写个末世种田文', 0),
      message('assistant', '想写偏爽文还是偏冷硬？', 1),
      message('user', '我选第三个', 2)
    ])
    expect(history).toEqual([
      { role: 'user', content: '我想写个末世种田文' },
      { role: 'assistant', content: '想写偏爽文还是偏冷硬？' },
      { role: 'user', content: '我选第三个' }
    ])
  })

  it('丢弃 tool 消息与空白消息，避免协议不配对与空气泡', () => {
    const history = buildHistoryMessages([
      message('user', '读一下第三章', 0),
      message('tool', '{"title":"第三章"}', 1),
      message('assistant', '   ', 2),
      message('assistant', '第三章讲主角进城。', 3)
    ])
    expect(history).toEqual([
      { role: 'user', content: '读一下第三章' },
      { role: 'assistant', content: '第三章讲主角进城。' }
    ])
  })

  it('单条超长历史按上限截断并标注省略', () => {
    const long = '甲'.repeat(HISTORY_MESSAGE_MAX_CHARS + 500)
    const [first] = buildHistoryMessages([message('user', long)])
    expect(first.content?.length).toBeGreaterThan(HISTORY_MESSAGE_MAX_CHARS)
    expect(first.content?.endsWith('后续内容已省略）')).toBe(true)
  })

  it('总预算超限时优先保留最近的消息', () => {
    const block = '乙'.repeat(HISTORY_MESSAGE_MAX_CHARS)
    const history = buildHistoryMessages([
      message('user', '最早的一句话', 0),
      message('assistant', block, 1),
      message('user', block, 2),
      message('assistant', block, 3)
    ])
    // 3 × 4000 = 12000 恰好用满预算，最早的一条被挤掉
    expect(history).toHaveLength(3)
    expect(history[0].content).toBe(block)
    expect(history.some((item) => item.content === '最早的一句话')).toBe(false)
    expect(
      history.reduce((total, item) => total + (item.content?.length ?? 0), 0)
    ).toBeLessThanOrEqual(HISTORY_TOTAL_MAX_CHARS)
  })

  it('只有一条超长消息时也保留（不能被预算全丢）', () => {
    const long = '丙'.repeat(HISTORY_TOTAL_MAX_CHARS + 1000)
    const history = buildHistoryMessages([message('user', long)])
    expect(history).toHaveLength(1)
  })
})
