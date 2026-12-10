import { describe, expect, it } from 'vitest'
import type { AgentStep } from '../src/shared/types'
import type { SessionItem } from '../src/renderer/src/features/agent/session-item'
import {
  appendStreamText,
  appendToolStream
} from '../src/renderer/src/features/agent/stream-items'

function stepItem(id: string): SessionItem {
  const step: AgentStep = {
    id,
    taskId: 'task-1',
    seq: 1,
    tool: 'chapter.rewrite_range',
    category: 'write',
    arguments: {},
    result: null,
    status: 'running',
    startedAt: 't0',
    finishedAt: null
  }
  return { kind: 'step', id, step }
}

describe('appendStreamText', () => {
  it('连续思考片段合并为同一个思考块', () => {
    const first = appendStreamText([], 'thinking', '先分析')
    const second = appendStreamText(first, 'thinking', '用户需求')
    expect(second).toHaveLength(1)
    expect(second[0]).toMatchObject({ kind: 'thinking', content: '先分析用户需求' })
  })

  it('思考之后出现答复时新起助手消息，顺序保持不变', () => {
    const items = appendStreamText([], 'thinking', '想一想')
    const withAnswer = appendStreamText(items, 'answer', '建议如下')
    expect(withAnswer.map((item) => item.kind)).toEqual(['thinking', 'message'])
    expect(withAnswer[1]).toMatchObject({ role: 'assistant', content: '建议如下' })
  })

  it('连续答复片段合并到同一条助手消息', () => {
    const first = appendStreamText([], 'answer', '第一段')
    const second = appendStreamText(first, 'answer', '第二段')
    expect(second).toHaveLength(1)
    expect(second[0]).toMatchObject({ kind: 'message', role: 'assistant', content: '第一段第二段' })
  })

  it('答复之后的思考会新起一个思考块（不会并回前一个）', () => {
    const items = appendStreamText(
      appendStreamText([], 'thinking', '第一轮'),
      'answer',
      '先读章节'
    )
    const withThinking = appendStreamText(items, 'thinking', '第二轮')
    expect(withThinking.map((item) => item.kind)).toEqual(['thinking', 'message', 'thinking'])
  })

  it('空片段不改变时间线', () => {
    const items = appendStreamText([], 'answer', '')
    expect(items).toEqual([])
  })
})

describe('appendToolStream', () => {
  it('只追加到对应步骤，保留其他条目不变', () => {
    const items = [stepItem('step-1'), stepItem('step-2')]
    const next = appendToolStream(items, 'step-2', '生成中')
    expect(next[0]).toEqual(items[0])
    expect(next[1]).toMatchObject({ kind: 'step', id: 'step-2', stream: '生成中' })

    const more = appendToolStream(next, 'step-2', '…继续')
    expect(more[1]).toMatchObject({ stream: '生成中…继续' })
  })

  it('步骤尚未出现时忽略该片段', () => {
    const items = [stepItem('step-1')]
    expect(appendToolStream(items, 'missing', '内容')).toEqual(items)
  })
})
