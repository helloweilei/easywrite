import { type RefObject } from 'react'
import MDEditor from '@uiw/react-md-editor'
import type { TextSelection } from './chapter-types'

interface ChapterEditorProps {
  content: string
  /** 编辑态用 Markdown 编辑器，只读态渲染 Markdown 结果 */
  editing: boolean
  /** 流式生成期间禁止输入 */
  readOnly: boolean
  selection: TextSelection | null
  containerRef: RefObject<HTMLDivElement>
  onContentChange: (content: string) => void
  onSelectionChange: (range: TextSelection | null) => void
}

/**
 * 正文区：编辑态（第三方 Markdown 编辑器）与只读态（渲染结果）二选一。
 * 编辑器放在定位容器里，便于后续在其上方/下方叠加覆盖层。
 */
export function ChapterEditor({
  content,
  editing,
  readOnly,
  containerRef,
  onContentChange,
  onSelectionChange
}: ChapterEditorProps) {
  if (!editing) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl">
          {content ? (
            <MDEditor.Markdown source={content} className="!bg-transparent" />
          ) : (
            <p className="text-base leading-8 text-muted-foreground">
              开始写作，或点击「编辑」开始创作本章…
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1" ref={containerRef}>
      <MDEditor
        value={content}
        onChange={(value) => onContentChange(value ?? '')}
        preview="edit"
        height="100%"
        visibleDragbar={false}
        textareaProps={{
          placeholder: '开始写作…（支持 Markdown）',
          readOnly,
          // 选区「粘住」：只有真正选中了非空白内容才更新；
          // 点编辑器外部导致的失焦/光标收拢不覆盖已记录的选区。
          onSelect: (event) => {
            const target = event.currentTarget
            const start = target.selectionStart ?? 0
            const end = target.selectionEnd ?? 0
            if (end > start && content.slice(start, end).trim()) {
              onSelectionChange({ start, end })
              return
            }
            // 用户在编辑器内主动把光标收拢（点击/方向键）才算放弃选区：
            // 判断焦点仍在输入框，排除失焦引起的事件
            if (document.activeElement === target) onSelectionChange(null)
          }
        }}
      />
    </div>
  )
}
