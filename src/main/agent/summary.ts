// 工具结果摘要化：避免多步循环把全书反复塞进上下文。
// 关键约束：截断不得破坏 JSON 结构——早期版本对整段 JSON 做字符串切片，
// 导致 chapter.list 只剩「首条 + 尾条」，模型看不到中间章节的 id，被迫改用搜索绕路。

export const SUMMARY_KEEP = 400
/** 数组最多保留的项数：超出时截断并注明省略数量，而不是破坏数组结构 */
export const SUMMARY_MAX_ITEMS = 50

/** 长文本截断为「前 keep 字 + 省略提示 + 后 keep 字」 */
export function truncateText(text: string, keep = SUMMARY_KEEP): string {
  if (text.length <= keep * 2) return text
  return `${text.slice(0, keep)}\n…[中间省略 ${text.length - keep * 2} 字]…\n${text.slice(-keep)}`
}

/** 递归摘要：字符串截断、超长数组截断项数并注明、对象逐字段处理，完整保留 JSON 结构 */
export function truncateToolResult(value: unknown, keep = SUMMARY_KEEP): string {
  // 字符串结果直接返回原文，不包 JSON 引号（与回喂模型的文本形态一致）
  if (typeof value === 'string') return truncateText(value, keep)
  return JSON.stringify(summarizeValue(value, keep), null, 2)
}

function summarizeValue(value: unknown, keep: number): unknown {
  if (typeof value === 'string') return truncateText(value, keep)
  if (Array.isArray(value)) {
    if (value.length <= SUMMARY_MAX_ITEMS) return value.map((item) => summarizeValue(item, keep))
    return {
      omittedCount: value.length - SUMMARY_MAX_ITEMS,
      items: value.slice(0, SUMMARY_MAX_ITEMS).map((item) => summarizeValue(item, keep))
    }
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, field] of Object.entries(value)) {
      out[key] = summarizeValue(field, keep)
    }
    return out
  }
  return value
}
