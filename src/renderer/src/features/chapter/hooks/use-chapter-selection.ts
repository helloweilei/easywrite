import { useCallback, useEffect, useState, type RefObject } from 'react'
import type { TextSelection } from '../chapter-types'

interface ChapterSelectionOptions {
  /** 当前正文：内容一旦变化，旧偏移即失效 */
  content: string
  /** 编辑区容器：用于找回 MDEditor 内部的 textarea */
  containerRef: RefObject<HTMLDivElement>
}

export interface ChapterSelection {
  selectionRange: TextSelection | null
  /** 选区对应的正文片段（折叠或越界时为空串） */
  selectedText: string
  hasSelection: boolean
  selectText: (range: TextSelection | null) => void
  clearSelection: () => void
}

/**
 * 正文选区锁定：记录编辑器内的字符偏移，供「局部改写」与选区相关 UI 使用。
 * 正文一变（输入 / AI 重载 / 换章）偏移即失效，必须丢弃；
 * 仅点击编辑器外部不改变正文，因此选区会保留——满足「点外面不取消选中」。
 */
export function useChapterSelection({
  content,
  containerRef
}: ChapterSelectionOptions): ChapterSelection {
  const [selectionRange, setSelectionRange] = useState<TextSelection | null>(null)

  useEffect(() => {
    setSelectionRange(null)
  }, [content])

  /**
   * 把锁定的选区写回 textarea：MDEditor 是受控组件，重渲染（如选区状态更新）可能把
   * DOM 选区重置到末尾，导致界面上看不到选中效果。这里不抢焦点，只恢复 selection 范围，
   * 让高亮在点击编辑器外部后依然可见。
   */
  useEffect(() => {
    if (!selectionRange) return
    const textarea = containerRef.current?.querySelector('textarea')
    if (!textarea || textarea.value !== content) return
    const { start, end } = selectionRange
    if (textarea.selectionStart === start && textarea.selectionEnd === end) return
    textarea.setSelectionRange(start, end)
  }, [selectionRange, content, containerRef])

  /** 记录选区；同一区间重复上报时复用旧对象，避免无意义的重渲染 */
  const selectText = useCallback((range: TextSelection | null) => {
    setSelectionRange((previous) => {
      if (previous === range) return previous
      if (previous && range && previous.start === range.start && previous.end === range.end) {
        return previous
      }
      return range
    })
  }, [])

  const clearSelection = useCallback(() => setSelectionRange(null), [])

  const selectedText =
    selectionRange && selectionRange.end > selectionRange.start
      ? content.slice(selectionRange.start, selectionRange.end)
      : ''

  return {
    selectionRange,
    selectedText,
    hasSelection: selectedText.trim().length > 0,
    selectText,
    clearSelection
  }
}
