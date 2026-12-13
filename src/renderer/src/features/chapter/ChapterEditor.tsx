import { useState, type MouseEvent, type RefObject } from 'react'
import MDEditor from '@uiw/react-md-editor'
import { MessageSquarePlus } from 'lucide-react'
import { ContextMenu } from '@renderer/components/ui/context-menu'
import type { TextSelection } from './chapter-types'
import { countOccurrences, locateSelectionInContent } from './selection-range'

interface ChapterEditorProps {
  content: string
  /** 编辑态用 Markdown 编辑器，只读态渲染 Markdown 结果 */
  editing: boolean
  /** 流式生成期间禁止输入 */
  readOnly: boolean
  containerRef: RefObject<HTMLDivElement>
  onContentChange: (content: string) => void
  onSelectionChange: (range: TextSelection | null) => void
  /** 右键「添加到对话」：把正文选区交给上层转成 Agent 引用 */
  onAddToConversation: (range: TextSelection) => void
}

/** 右键菜单位置与生效选区 */
interface SelectionMenu {
  x: number
  y: number
  range: TextSelection
}

/**
 * 把阅读态 DOM 选区换算成 Markdown 源文偏移。
 * 选区可能跨过多个渲染块，用「选区前的渲染文本里出现过几次」定位源文中的第 n 次出现。
 */
function readSelectionRange(root: HTMLElement, content: string): TextSelection | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null

  const selected = range.toString().trim()
  if (!selected) return null

  const before = document.createRange()
  before.selectNodeContents(root)
  before.setEnd(range.startContainer, range.startOffset)
  return locateSelectionInContent(content, selected, countOccurrences(before.toString(), selected))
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
  onSelectionChange,
  onAddToConversation
}: ChapterEditorProps) {
  const [menu, setMenu] = useState<SelectionMenu | null>(null)

  /** 选区非空时才拦截右键，否则保留系统默认行为 */
  const openMenu = (event: MouseEvent, range: TextSelection | null): void => {
    if (!range || range.end <= range.start) return
    if (!content.slice(range.start, range.end).trim()) return
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY, range })
  }

  const menuNode = menu ? (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      onClose={() => setMenu(null)}
      items={[
        {
          id: 'add-to-conversation',
          label: '添加到对话',
          icon: <MessageSquarePlus size={13} />,
          onSelect: () => onAddToConversation(menu.range)
        }
      ]}
    />
  ) : null

  if (!editing) {
    return (
      <>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-8 py-6"
          onContextMenu={(event) => {
            openMenu(event, readSelectionRange(event.currentTarget, content))
          }}
        >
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
        {menuNode}
      </>
    )
  }

  return (
    <>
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
            },
            // 编辑态直接用 textarea 的实时选区，比锁存的选区更贴合用户右键的那一次选择
            onContextMenu: (event) => {
              const target = event.currentTarget
              openMenu(event, {
                start: target.selectionStart ?? 0,
                end: target.selectionEnd ?? 0
              })
            }
          }}
        />
      </div>
      {menuNode}
    </>
  )
}
