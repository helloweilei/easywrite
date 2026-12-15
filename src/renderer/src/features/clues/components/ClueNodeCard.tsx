import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type MouseEvent
} from 'react'
import { Lock } from 'lucide-react'
import { Tag } from '@renderer/components/ui/tag'
import { cn } from '@renderer/lib/utils'
import {
  CLUE_CARD_TYPE_LABELS,
  CLUE_CONTENT_MAX,
  CLUE_STATUS_LABELS,
  CLUE_TITLE_MAX,
  type ClueNode
} from '@shared/clues'
import { CARD_WIDTH } from '../model/geometry'
import { CLUE_CARD_VISUALS, CLUE_STATUS_VARIANTS } from '../clue-style'

export type ConnectionDirection = 'in' | 'out'

interface ClueNodeCardProps {
  node: ClueNode
  selected: boolean
  /** 连线拖拽悬停在本卡片上：高亮为可连接目标 */
  connectTarget?: boolean
  dimmed: boolean
  editing: boolean
  onPointerDown: (event: PointerEvent<HTMLDivElement>, nodeId: string) => void
  onContextMenu: (event: MouseEvent<HTMLDivElement>, nodeId: string) => void
  onDoubleClick: (nodeId: string) => void
  onFinishEdit: (nodeId: string, patch: { title: string; content: string }) => void
  onCancelEdit: () => void
  onCycleStatus: (nodeId: string) => void
  onStartConnect: (
    nodeId: string,
    direction: ConnectionDirection,
    event: PointerEvent<HTMLSpanElement>
  ) => void
  onHeightChange: (nodeId: string, height: number) => void
}

/** 是否点击在需要保持原生交互的控件上（输入框/按钮/连接点），这类区域不触发卡片拖拽 */
function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, button, [data-port]'))
}

/** 线索卡片：展示/内联编辑、状态切换、拖拽手柄与左右连接点 */
export function ClueNodeCard({
  node,
  selected,
  connectTarget = false,
  dimmed,
  editing,
  onPointerDown,
  onContextMenu,
  onDoubleClick,
  onFinishEdit,
  onCancelEdit,
  onCycleStatus,
  onStartConnect,
  onHeightChange
}: ClueNodeCardProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  /** 按 Esc 取消编辑后，组件卸载可能补发 blur，用它跳过误提交 */
  const cancelledRef = useRef(false)
  const [draftTitle, setDraftTitle] = useState(node.title)
  const [draftContent, setDraftContent] = useState(node.content)

  const visual = CLUE_CARD_VISUALS[node.type]
  const TypeIcon = visual.icon
  const isNote = node.type === 'note'
  const statusLabel = node.status ? CLUE_STATUS_LABELS[node.status] : ''

  // 进入编辑态时载入当前内容；只在切换编辑态或换卡片时重置，避免输入被外部渲染覆盖
  useEffect(() => {
    if (!editing) return
    cancelledRef.current = false
    setDraftTitle(node.title)
    setDraftContent(node.content)
    requestAnimationFrame(() => {
      if (!isNote && !node.title) {
        titleRef.current?.focus()
        return
      }
      const textarea = contentRef.current
      if (!textarea) return
      textarea.focus()
      textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    })
  }, [editing, node.id])

  // 卡片高度随内容变化：上报给画布，让连线端点始终贴在卡片左右边缘中点
  useEffect(() => {
    const element = rootRef.current
    if (!element) return
    const report = (): void => onHeightChange(node.id, element.offsetHeight)
    report()
    const observer = new ResizeObserver(report)
    observer.observe(element)
    return () => observer.disconnect()
  }, [node.id, onHeightChange])

  const commitEdit = (): void => {
    onFinishEdit(node.id, {
      title: isNote ? '' : draftTitle.trim(),
      content: draftContent.trim()
    })
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (!editing) return
    if (cancelledRef.current) {
      cancelledRef.current = false
      return
    }
    // 标题与正文之间切换焦点不算结束编辑
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    commitEdit()
  }

  const stopInteractive = (event: PointerEvent | MouseEvent): void => {
    event.stopPropagation()
  }

  return (
    <div
      ref={rootRef}
      data-clue-node-id={node.id}
      onPointerDown={(event) => {
        if (editing || isInteractiveTarget(event.target)) return
        onPointerDown(event, node.id)
      }}
      onDoubleClick={(event) => {
        if (editing || isInteractiveTarget(event.target)) return
        event.stopPropagation()
        onDoubleClick(node.id)
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onContextMenu(event, node.id)
      }}
      onBlur={handleBlur}
      style={{ left: node.x, top: node.y, width: CARD_WIDTH }}
      className={cn(
        'group absolute select-none rounded-lg border p-3 shadow-sm transition-[box-shadow,opacity]',
        visual.cardClass,
        selected && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
        connectTarget && 'ring-2 ring-primary',
        dimmed ? 'pointer-events-auto opacity-25' : 'opacity-100',
        !editing && !node.locked && 'cursor-grab active:cursor-grabbing'
      )}
    >
      <div className="flex items-center gap-1.5">
        <TypeIcon size={13} className={cn('shrink-0', visual.iconClass)} />
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-muted-foreground">
          {CLUE_CARD_TYPE_LABELS[node.type]}
        </span>
        {node.locked && (
          <span title="已锁定位置" className="shrink-0 text-muted-foreground">
            <Lock size={11} />
          </span>
        )}
        {node.status && (
          <button
            type="button"
            title="点击切换状态"
            onPointerDown={stopInteractive}
            onDoubleClick={stopInteractive}
            onClick={(event) => {
              event.stopPropagation()
              if (editing) commitEdit()
              onCycleStatus(node.id)
            }}
            className="shrink-0 cursor-pointer"
          >
            <Tag variant={CLUE_STATUS_VARIANTS[node.status]} className="px-1.5 py-0 text-[10px]">
              {statusLabel}
            </Tag>
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-2 flex flex-col gap-1.5">
          {!isNote && (
            <input
              ref={titleRef}
              value={draftTitle}
              maxLength={CLUE_TITLE_MAX}
              onChange={(event) => setDraftTitle(event.target.value)}
              onPointerDown={stopInteractive}
              onDoubleClick={stopInteractive}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitEdit()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  cancelledRef.current = true
                  onCancelEdit()
                }
              }}
              placeholder="标题"
              className="w-full select-text rounded border border-input bg-background px-2 py-1 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
            />
          )}
          <textarea
            ref={contentRef}
            value={draftContent}
            maxLength={CLUE_CONTENT_MAX}
            rows={Math.min(10, Math.max(3, draftContent.split('\n').length))}
            onChange={(event) => setDraftContent(event.target.value)}
            onPointerDown={stopInteractive}
            onDoubleClick={stopInteractive}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                cancelledRef.current = true
                onCancelEdit()
              }
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                commitEdit()
              }
            }}
            placeholder={isNote ? '记下灵感、台词、片段…' : '补充说明…'}
            className="w-full select-text resize-none rounded border border-input bg-background px-2 py-1 text-xs leading-5 text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
          />
        </div>
      ) : (
        <>
          {!isNote && (
            <h3 className="mt-1.5 break-words text-sm font-semibold leading-5 text-foreground">
              {node.title || <span className="font-normal text-muted-foreground">未命名</span>}
            </h3>
          )}
          {node.content ? (
            <p
              className={cn(
                'whitespace-pre-wrap break-words text-foreground',
                isNote ? 'mt-1.5 text-sm leading-6' : 'mt-1 text-xs leading-5'
              )}
            >
              {node.content}
            </p>
          ) : (
            !isNote && (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">双击编辑内容…</p>
            )
          )}
          {isNote && !node.content && (
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">双击记录灵感…</p>
          )}
        </>
      )}

      {!editing && (
        <>
          <span
            data-port
            title="拖入连线（其他卡片 → 本卡）"
            onPointerDown={(event) => {
              event.stopPropagation()
              onStartConnect(node.id, 'in', event)
            }}
            className="absolute -left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-background bg-muted-foreground opacity-50 transition-all hover:scale-125 hover:bg-primary group-hover:opacity-100"
          />
          <span
            data-port
            title="拖出连线（本卡 → 其他卡片）"
            onPointerDown={(event) => {
              event.stopPropagation()
              onStartConnect(node.id, 'out', event)
            }}
            className="absolute -right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-background bg-muted-foreground opacity-50 transition-all hover:scale-125 hover:bg-primary group-hover:opacity-100"
          />
        </>
      )}
    </div>
  )
}
