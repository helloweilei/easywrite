import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { MarkdownContent } from '@renderer/components/ui/markdown-content'
import { cn } from '@renderer/lib/utils'
import type { TreeNode } from '@shared/outline-tree'
import type { OutlineNode, OutlineNodeType } from '@shared/types'
import { formatOutlineTitle } from '@shared/outline-title'
import { OUTLINE_CHILD_TYPE, OUTLINE_TYPE_META } from './outline-meta'
import { OutlineNodeActions } from './OutlineNodeActions'
import { OutlineNodeEditDialog } from './OutlineNodeEditDialog'

/** 折叠时正文预览的最大高度（px）：约 3 行（0.875rem 字号 × 1.7 行高） */
const COLLAPSED_CONTENT_HEIGHT = 72

interface OutlineNodeItemProps {
  tree: TreeNode
  depth: number
  /** 卷/章在全书中的序号（按树顺序）；其他类型为 undefined */
  ordinal?: number
  collapsed: boolean
  dragging: boolean
  dropTarget: boolean
  onToggleCollapse: () => void
  onDragStart: () => void
  onDragEnd: () => void
  onDragOver: () => void
  onDragLeave: () => void
  onDrop: () => void
  /** 保存成功返回 true；失败时编辑弹窗保持打开 */
  onSave: (id: string, title: string, content: string) => Promise<boolean>
  onRemove: (node: OutlineNode) => void
  onAddChild: (parent: OutlineNode, childType: OutlineNodeType) => void
  onMoveSibling: (node: OutlineNode, direction: -1 | 1) => void
  onCreateChapter: (nodeId: string) => void
  onOpenChapter: (chapterId: string) => void
  children: React.ReactNode
}

/**
 * 大纲树节点卡片：卡片内只做约 3 行的富文本预览，超长时可在卡片右下角展开/收起；
 * 标题与正文的编辑集中在独立弹窗，避免长文把树结构撑高。整张卡片可拖拽排序或换父。
 */
export function OutlineNodeItem({
  tree,
  depth,
  ordinal,
  collapsed,
  dragging,
  dropTarget,
  onToggleCollapse,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onSave,
  onRemove,
  onAddChild,
  onMoveSibling,
  onCreateChapter,
  onOpenChapter,
  children
}: OutlineNodeItemProps) {
  const { node } = tree
  const [editOpen, setEditOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [contentOverflows, setContentOverflows] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)

  // 只有内容确实超出折叠高度时才给「展开」按钮，短正文保持卡片紧凑；
  // 监听尺寸变化，卷/章层级缩进与窗口宽度都会改变换行行数。
  useEffect(() => {
    const element = contentRef.current
    if (!element) {
      setContentOverflows(false)
      return
    }
    const measure = () => setContentOverflows(element.scrollHeight > COLLAPSED_CONTENT_HEIGHT + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [node.content])

  const meta = OUTLINE_TYPE_META[node.type]
  const Icon = meta.icon
  const childType = OUTLINE_CHILD_TYPE[node.type]
  const hasChildren = tree.children.length > 0
  const title = formatOutlineTitle(node, ordinal)

  return (
    <li className="select-none">
      <div
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', node.id)
          onDragStart()
        }}
        onDragEnd={onDragEnd}
        onDragOver={(event) => {
          event.preventDefault()
          onDragOver()
        }}
        onDragLeave={onDragLeave}
        onDrop={(event) => {
          event.preventDefault()
          onDrop()
        }}
        className={cn(
          'group rounded-lg border bg-card p-3 shadow-sm',
          dropTarget ? 'border-primary ring-1 ring-ring' : 'border-border',
          dragging && 'opacity-50'
        )}
        style={{ marginLeft: depth * 20 }}
      >
        <div className="flex items-center gap-2">
          {hasChildren ? (
            <button
              title={collapsed ? '展开子节点' : '折叠子节点'}
              className="shrink-0 text-muted-foreground hover:text-foreground"
              onClick={onToggleCollapse}
            >
              {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <Icon size={15} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-medium" title={title.text}>
            {title.text}
            {title.hint && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">{title.hint}</span>
            )}
          </span>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              title="上移（同级排序）"
              onClick={() => onMoveSibling(node, -1)}
            >
              <ChevronUp size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="下移（同级排序）"
              onClick={() => onMoveSibling(node, 1)}
            >
              <ChevronDown size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="编辑标题与正文"
              onClick={() => setEditOpen(true)}
            >
              <Pencil size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="删除（含全部子节点）"
              onClick={() => onRemove(node)}
            >
              <Trash2 size={16} className="text-destructive" />
            </Button>
          </div>
        </div>

        {node.content && (
          <div className="mt-2">
            <div
              ref={contentRef}
              className="relative overflow-hidden"
              // 折叠时裁到约 3 行，展开时高度自适应；展开与否只影响展示，不改数据
              style={expanded ? undefined : { maxHeight: COLLAPSED_CONTENT_HEIGHT }}
            >
              <MarkdownContent content={node.content} />
              {!expanded && contentOverflows && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-card to-transparent" />
              )}
            </div>
            {contentOverflows && (
              <div className="mt-1 flex justify-end">
                <button
                  type="button"
                  title={expanded ? '收起正文预览' : '展开全部正文'}
                  className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => setExpanded((previous) => !previous)}
                >
                  {expanded ? '收起' : '展开'}
                </button>
              </div>
            )}
          </div>
        )}

        <OutlineNodeActions
          node={node}
          childType={childType}
          onCreateChapter={() => onCreateChapter(node.id)}
          onOpenChapter={onOpenChapter}
          onAddChild={onAddChild}
        />
      </div>

      <OutlineNodeEditDialog
        open={editOpen}
        node={node}
        onOpenChange={setEditOpen}
        onSave={onSave}
      />

      {hasChildren && !collapsed && <ul className="mt-2 flex flex-col gap-2">{children}</ul>}
    </li>
  )
}
