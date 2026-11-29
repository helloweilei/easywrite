import { countWords } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'

interface EditorStatusBarProps {
  content: string
  selectedText: string
  hasSelection: boolean
}

/**
 * 编辑器底部状态栏：左侧提示选区状态（选中字数与可执行的操作），右侧显示全章字数。
 * 选区的锁定由 useChapterSelection 负责，点击编辑器外部后仍会保留，因此这里能持续提示。
 */
export function EditorStatusBar({ content, selectedText, hasSelection }: EditorStatusBarProps) {
  const totalWords = countWords(content)
  const selectedWords = countWords(selectedText)

  return (
    <div className="flex h-7 shrink-0 items-center justify-between gap-4 border-t border-border px-4 text-xs">
      <span className={cn('truncate text-muted-foreground', hasSelection && 'text-foreground')}>
        {hasSelection
          ? `已选中 ${selectedWords} 字 · 可用「改写」只改这段`
          : '未选中文本 · 选中后可局部改写'}
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">共 {totalWords} 字</span>
    </div>
  )
}
