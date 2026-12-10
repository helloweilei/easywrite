import type { SessionItem } from './session-item'

// 时间线的流式合并规则：正文、思考过程、工具实时输出都按到达顺序追加。
// 独立成纯函数，方便单测「思考 → 答复」「连续思考」等顺序断言。

/**
 * 追加正文或思考过程：连续同类合并到最后一条，类型切换时新起一条。
 * 这样模型「先思考、再答复」或「答复后又思考」都能在时间线上保持正确顺序。
 */
export function appendStreamText(
  items: SessionItem[],
  kind: 'thinking' | 'answer',
  text: string
): SessionItem[] {
  if (!text) return items
  const last = items[items.length - 1]

  if (kind === 'thinking') {
    if (last?.kind === 'thinking') {
      return [...items.slice(0, -1), { ...last, content: last.content + text }]
    }
    return [...items, { kind: 'thinking', id: crypto.randomUUID(), content: text }]
  }

  if (last?.kind === 'message' && last.role === 'assistant') {
    return [...items.slice(0, -1), { ...last, content: last.content + text }]
  }
  return [...items, { kind: 'message', id: crypto.randomUUID(), role: 'assistant', content: text }]
}

/** 追加到指定步骤卡片的实时输出；步骤尚未出现时忽略（随后会有完整事件补上） */
export function appendToolStream(
  items: SessionItem[],
  stepId: string,
  text: string
): SessionItem[] {
  if (!text) return items
  return items.map((item) =>
    item.kind === 'step' && item.id === stepId
      ? { ...item, stream: `${item.stream ?? ''}${text}` }
      : item
  )
}
