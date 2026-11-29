/**
 * 改写选区处理（纯函数，供主进程与单测共用）。
 * 用「偏移区间」而非片段字符串标识选区：相同文字在正文出现多次时也不会改错位置。
 */

export interface TextRange {
  start: number
  end: number
}

/**
 * 规范化选区：夹取到正文长度内；空区间、逆序、纯空白选区都视为「未选中」。
 * 未选中时调用方按整章改写，因此返回 null。
 */
export function normalizeSelection(content: string, range?: TextRange | null): TextRange | null {
  if (!range) return null
  const start = Math.max(0, Math.min(range.start, content.length))
  const end = Math.max(0, Math.min(range.end, content.length))
  if (end <= start) return null
  if (!content.slice(start, end).trim()) return null
  return { start, end }
}

/** 取选区文本；range 为 null 时返回整章 */
export function sliceTarget(content: string, range: TextRange | null): string {
  return range ? content.slice(range.start, range.end) : content
}

/** 把改写结果写回：有选区则只替换该区间，否则整体替换 */
export function applyRewrite(content: string, range: TextRange | null, replacement: string): string {
  if (!range) return replacement
  return content.slice(0, range.start) + replacement + content.slice(range.end)
}
