import type { TextSelection } from './chapter-types'

/** 统计 target 在 text 中不重叠出现的次数（空串计 0 次） */
export function countOccurrences(text: string, target: string): number {
  if (!target) return 0
  let count = 0
  let index = text.indexOf(target)
  while (index !== -1) {
    count += 1
    index = text.indexOf(target, index + target.length)
  }
  return count
}

/**
 * 把阅读态选区映射回 Markdown 源文偏移。
 * 阅读态渲染会吞掉 Markdown 标记，DOM 偏移无法直接换算；
 * 这里用「选区之前已经出现过几次相同文字」在源文里找第 n 次出现，
 * 让重复片段也落到用户真正选中的那一处。
 */
export function locateSelectionInContent(
  content: string,
  selected: string,
  priorOccurrences: number
): TextSelection | null {
  const text = selected.trim()
  if (!text) return null
  let index = -1
  for (let count = 0; count <= Math.max(0, priorOccurrences); count += 1) {
    index = content.indexOf(text, index === -1 ? 0 : index + text.length)
    if (index === -1) return null
  }
  return { start: index, end: index + text.length }
}
