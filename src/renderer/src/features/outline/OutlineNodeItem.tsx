import { useEffect, useState } from 'react'
import { Check, ChevronDown, ChevronRight, ChevronUp, Pencil, Trash2, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import type { TreeNode } from '@shared/outline-tree'
import type { OutlineNode, OutlineNodeType } from '@shared/types'
import { OUTLINE_CHILD_TYPE, OUTLINE_TYPE_META } from './outline-meta'
import { formatOutlineTitle } from '@shared/outline-title'
import { OutlineNodeActions } from './OutlineNodeActions'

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
  onSave: (id: string, title: string, content: string) => Promise<void>
  onRemove: (node: OutlineNode) => void
  onAddChild: (parent: OutlineNode, childType: OutlineNodeType) => void
  onMoveSibling: (node: OutlineNode, direction: -1 | 1) => void
  onCreateChapter: (nodeId: string) => void
  onOpenChapter: (chapterId: string) => void
  children: React.ReactNode
}

/** 不同层级的正文占位提示：按类型给出该写什么，避免用户面对空白无从下手 */
function contentPlaceholder(type: OutlineNode['type']): string {
  if (type === 'beat') return '本条细纲：事件 / 冲突 / 钩子…'
  if (type === 'chapter') {
    return '本章细纲：核心事件、冲突、转折、结尾钩子…（也可以留空，用子细纲逐条描述）'
  }
  return '总纲 / 卷概述…'
}

/**
 * 大纲树节点卡片：默认只读、显式「编辑」；整行可拖拽排序或换父。
 * 子节点由父级以 children 传入，保持单向数据流与递归可控。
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
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(node.title)
  const [draftContent, setDraftContent] = useState(node.content)

  // 外部数据变化（拖拽重排、AI 重新生成、保存回填）时同步草稿
  useEffect(() => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
  }, [node.title, node.content])

  const meta = OUTLINE_TYPE_META[node.type]
  const Icon = meta.icon
  const childType = OUTLINE_CHILD_TYPE[node.type]
  const hasChildren = tree.children.length > 0
  const title = formatOutlineTitle(node, ordinal)

  const startEdit = () => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
    setEditing(true)
  }

  const save = async () => {
    const trimmedTitle = draftTitle.trim()
    if (!trimmedTitle) return
    await onSave(node.id, trimmedTitle, draftContent)
    setEditing(false)
  }

  return (
    <li className="select-none">
      <div
        draggable={!editing}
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
          {editing ? (
            <Input
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              className="h-8 font-medium"
              autoFocus
            />
          ) : (
            <span className="min-w-0 flex-1 truncate font-medium">
              {title.text}
              {title.hint && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">{title.hint}</span>
              )}
            </span>
          )}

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
            {editing ? (
              <>
                <Button variant="ghost" size="icon" title="取消" onClick={() => setEditing(false)}>
                  <X size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="保存"
                  disabled={!draftTitle.trim()}
                  onClick={() => void save()}
                >
                  <Check size={16} className="text-success" />
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="icon" title="编辑" onClick={startEdit}>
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
              </>
            )}
          </div>
        </div>

        {editing ? (
          <Textarea
            value={draftContent}
            onChange={(event) => setDraftContent(event.target.value)}
            rows={3}
            placeholder={contentPlaceholder(node.type)}
            className="mt-3 resize-none text-sm"
          />
        ) : (
          node.content && (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {node.content}
            </p>
          )
        )}

        {!editing && (
          <OutlineNodeActions
            node={node}
            childType={childType}
            onCreateChapter={() => onCreateChapter(node.id)}
            onOpenChapter={onOpenChapter}
            onAddChild={onAddChild}
          />
        )}
      </div>

      {hasChildren && !collapsed && <ul className="mt-2 flex flex-col gap-2">{children}</ul>}
    </li>
  )
}
