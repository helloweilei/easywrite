/** 摘要片段在关键词两侧各取多少字符 */
const DEFAULT_RADIUS = 24

/**
 * 取关键词附近的摘要片段：命中在开头时省略前缀，过长时两端加省略号。
 * 未命中时退回开头片段，保证结果条目仍有上下文。
 */
export function snippetOf(text: string, keyword: string, radius = DEFAULT_RADIUS): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) return ''
  const index = normalized.toLowerCase().indexOf(keyword.toLowerCase())
  if (index === -1) return normalized.slice(0, radius * 2)
  const start = Math.max(0, index - radius)
  const end = Math.min(normalized.length, index + keyword.length + radius)
  return `${start > 0 ? '…' : ''}${normalized.slice(start, end)}${end < normalized.length ? '…' : ''}`
}
