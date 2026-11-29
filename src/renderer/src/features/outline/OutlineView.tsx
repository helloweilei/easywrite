import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleDot,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/utils'
import { buildTree, type TreeNode } from '@shared/outline-tree'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { OutlineNode, OutlineNodeType } from '@shared/types'

// ---------------- 节点渲染 ----------------

const TYPE_META: Record<OutlineNodeType, { label: string; icon: typeof ScrollText }> = {
  root: { label: '总纲', icon: ScrollText },
  volume: { label: '卷', icon: Layers },
  chapter: { label: '章', icon: BookOpen },
  beat: { label: '细纲', icon: CircleDot }
}

/** 各类型节点允许创建的子节点类型：root -> 卷、volume -> 章、chapter -> 细纲 */
const CHILD_TYPE: Partial<Record<OutlineNodeType, OutlineNodeType>> = {
  root: 'volume',
  volume: 'chapter',
  chapter: 'beat'
}

interface TreeItemProps {
  tree: TreeNode
  depth: number
  collapsed: Set<string>
  toggleCollapse: (id: string) => void
  draggingId: string | null
  dropTargetId: string | null
  onDragStart: (id: string) => void
  onDragEnd: () => void
  onDragOverTarget: (id: string | null) => void
  onDropOn: (target: OutlineNode) => void
  onSave: (id: string, title: string, content: string) => Promise<void>
  onRemove: (node: OutlineNode) => void
  onAddChild: (parent: OutlineNode, childType: OutlineNodeType) => void
  onMoveSibling: (node: OutlineNode, direction: -1 | 1) => void
  onCreateChapter: (id: string) => void
  onOpenChapter: (chapterId: string) => void
  children: React.ReactNode
}

/**
 * 树节点行：默认只读、显式「编辑」；拖拽整行排序/换父；
 * 章节（chapter）节点保留「创建/前往章节」联动。
 */
function TreeItem(props: TreeItemProps) {
  const {
    tree,
    depth,
    collapsed,
    toggleCollapse,
    draggingId,
    dropTargetId,
    onDragStart,
    onDragEnd,
    onDragOverTarget,
    onDropOn,
    onSave,
    onRemove,
    onAddChild,
    onMoveSibling,
    onCreateChapter,
    onOpenChapter,
    children
  } = props
  const { node } = tree

  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(node.title)
  const [draftContent, setDraftContent] = useState(node.content)

  // 外部数据变化（拖拽重排、AI 重新生成、保存回填）时同步草稿
  useEffect(() => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
  }, [node.title, node.content])

  const meta = TYPE_META[node.type]
  const Icon = meta.icon
  const childType = CHILD_TYPE[node.type]
  const hasChildren = tree.children.length > 0
  const isCollapsed = collapsed.has(node.id)
  const isBeat = node.type === 'beat'

  const startEdit = () => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
    setEditing(true)
  }

  const save = async () => {
    const trimmed = draftTitle.trim()
    if (!trimmed) return
    await onSave(node.id, trimmed, draftContent)
    setEditing(false)
  }

  return (
    <li className="select-none">
      <div
        draggable={!editing}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', node.id)
          onDragStart(node.id)
        }}
        onDragEnd={onDragEnd}
        onDragOver={(e) => {
          e.preventDefault()
          onDragOverTarget(node.id)
        }}
        onDragLeave={() => onDragOverTarget(null)}
        onDrop={(e) => {
          e.preventDefault()
          onDropOn(node)
        }}
        className={cn(
          'group rounded-lg border bg-card p-3 shadow-sm',
          dropTargetId === node.id ? 'border-primary ring-1 ring-ring' : 'border-border',
          draggingId === node.id && 'opacity-50'
        )}
        style={{ marginLeft: depth * 20 }}
      >
        <div className="flex items-center gap-2">
          {hasChildren ? (
            <button
              title={isCollapsed ? '展开子节点' : '折叠子节点'}
              className="shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => toggleCollapse(node.id)}
            >
              {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <Icon size={15} className="shrink-0 text-muted-foreground" />
          {editing ? (
            <Input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              className="h-8 font-medium"
              autoFocus
            />
          ) : (
            <span className="min-w-0 flex-1 truncate font-medium">
              {node.title}
              {!isBeat && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {meta.label}
                </span>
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
            onChange={(e) => setDraftContent(e.target.value)}
            rows={3}
            placeholder={
              node.type === 'beat'
                ? '本条细纲：事件 / 冲突 / 钩子…'
                : node.type === 'chapter'
                  ? '本章细纲：核心事件、冲突、转折、结尾钩子…（也可以留空，用子细纲逐条描述）'
                  : '总纲 / 卷概述…'
            }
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
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {node.type === 'chapter' &&
              (node.chapterId ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    title="跳转到已创建的章节正文"
                    onClick={() => onOpenChapter(node.chapterId as string)}
                  >
                    前往章节
                    <ArrowRight size={14} />
                  </Button>
                  <span className="text-xs text-muted-foreground">已关联章节，可在创作页精修</span>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  title="创建空白章节并跳转，正文在创作页生成或编写"
                  onClick={() => onCreateChapter(node.id)}
                >
                  <BookOpen size={14} /> 创建章节
                </Button>
              ))}
            {childType && (
              <Button
                variant="ghost"
                size="sm"
                title={`在该${meta.label}下新增${TYPE_META[childType].label}`}
                onClick={() => onAddChild(node, childType)}
              >
                <Plus size={14} /> 新增{TYPE_META[childType].label}
              </Button>
            )}
          </div>
        )}
      </div>

      {hasChildren && !isCollapsed && (
        <ul className="mt-2 flex flex-col gap-2">{children}</ul>
      )}
    </li>
  )
}

// ---------------- 视图 ----------------

/**
 * 大纲视图（阶段 2 多层树）：总纲 / 卷 / 章 / 细纲 四级结构。
 * 拖拽到节点上 = 移动到其同级之后；不同父时 = 成为该节点的最后一个子节点；
 * 同级排序亦可用上移/下移按钮。AI 生成仍产出章节级扁平大纲，可再手工分层。
 */
export function OutlineView() {
  const projectId = useAppStore((s) => s.projectId)
  const openChapter = useAppStore((s) => s.openChapter)
  const [nodes, setNodes] = useState<OutlineNode[]>([])
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<OutlineNode | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)

  const tree = useMemo(() => buildTree(nodes), [nodes])
  const rootNode = nodes.find((n) => n.type === 'root') ?? null

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setNodes(unwrap(await window.api.outline.get(projectId)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId])

  useEffect(() => {
    setCollapsed(new Set())
    void load()
    // 增删改排序 / AI 生成 / 章节关联都会广播大纲变更
    const off = window.api.events.on(IPC_EVENTS.outlineChanged, () => void load())
    return off
  }, [load])

  const generate = async () => {
    if (!projectId) return
    setGenerating(true)
    setError(null)
    try {
      unwrap(await window.api.outline.generate(projectId))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setGenerating(false)
    }
  }

  const createNode = async (input: {
    title: string
    parentId: string | null
    type: OutlineNodeType
  }) => {
    if (!projectId) return
    setError(null)
    try {
      unwrap(
        await window.api.outline.create({
          projectId,
          title: input.title,
          parentId: input.parentId,
          type: input.type
        })
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const saveNode = async (id: string, title: string, content: string) => {
    try {
      const updated = unwrap(await window.api.outline.save({ id, title, content }))
      setNodes((prev) => prev.map((n) => (n.id === id ? updated : n)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const removeNode = async (node: OutlineNode) => {
    try {
      unwrap(await window.api.outline.remove(node.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  /** 同级上移/下移：取该父下的兄弟序列，交换后用 move 重排 */
  const moveSibling = async (node: OutlineNode, direction: -1 | 1) => {
    const siblings = nodes
      .filter((n) => n.parentId === node.parentId)
      .sort((a, b) => a.order - b.order)
    const index = siblings.findIndex((n) => n.id === node.id)
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= siblings.length) return
    const reordered = [...siblings]
    reordered.splice(targetIndex, 0, reordered.splice(index, 1)[0])
    await applyMove(node.id, node.parentId, orderedIdsToIndex(reordered, node.id))
  }

  /** 将「id 顺序数组」换算成 move 所需的（父, 下标）参数 */
  function orderedIdsToIndex(reordered: OutlineNode[], nodeId: string): number {
    return reordered.findIndex((n) => n.id === nodeId)
  }

  const applyMove = async (nodeId: string, parentId: string | null, index: number) => {
    setError(null)
    try {
      unwrap(await window.api.outline.move({ nodeId, parentId, index }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      void load()
    }
  }

  /**
   * 拖拽落点语义：同父 = 插到目标之后（同级重排）；异父 = 成为目标的最后一个子节点。
   * 类型合法性（如细纲只能挂章节下）由主进程校验，错误就地展示并回滚本地状态。
   */
  const dropOn = async (target: OutlineNode) => {
    setDropTargetId(null)
    const dragged = draggingId ? nodes.find((n) => n.id === draggingId) : null
    setDraggingId(null)
    if (!dragged || dragged.id === target.id) return

    if (dragged.parentId === target.parentId) {
      const siblings = nodes
        .filter((n) => n.parentId === target.parentId && n.id !== dragged.id)
        .sort((a, b) => a.order - b.order)
      const index = siblings.findIndex((n) => n.id === target.id)
      await applyMove(dragged.id, target.parentId, index + 1)
    } else {
      // 挂为目标末尾子节点：index 传大数由主进程收敛到末尾
      await applyMove(dragged.id, target.id, Number.MAX_SAFE_INTEGER)
    }
  }

  // 创建空白章节并跳转（不自动生成正文），生成由用户在创作页显式触发
  const createChapter = async (nodeId: string) => {
    if (!projectId) return
    setError(null)
    try {
      const chapterId = unwrap(await window.api.outline.createChapter({ projectId, nodeId }))
      openChapter(chapterId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** 渲染递归树；children 由父级传入以保持 props 单向 */
  const renderTree = (list: TreeNode[], depth: number): React.ReactNode =>
    list.map((item) => (
      <TreeItem
        key={item.node.id}
        tree={item}
        depth={depth}
        collapsed={collapsed}
        toggleCollapse={toggleCollapse}
        draggingId={draggingId}
        dropTargetId={dropTargetId}
        onDragStart={setDraggingId}
        onDragEnd={() => {
          setDraggingId(null)
          setDropTargetId(null)
        }}
        onDragOverTarget={setDropTargetId}
        onDropOn={(target) => void dropOn(target)}
        onSave={saveNode}
        onRemove={setDeleting}
        onAddChild={(parent, childType) =>
          void createNode({
            title: `未命名${TYPE_META[childType].label}`,
            parentId: parent.id,
            type: childType
          })
        }
        onMoveSibling={(node, dir) => void moveSibling(node, dir)}
        onCreateChapter={(id) => void createChapter(id)}
        onOpenChapter={openChapter}
      >
        {renderTree(item.children, depth + 1)}
      </TreeItem>
    ))

  return (
    <PageShell
      title="章节大纲"
      description="总纲 / 卷 / 章 / 细纲的树形结构。拖拽节点可重排或换层级，章节节点可关联正文。"
      contentClassName="max-w-4xl"
      actions={
        <>
          {!rootNode && (
            <Button
              variant="outline"
              title="创建全书总纲（每本书唯一）"
              onClick={() => void createNode({ title: '总纲', parentId: null, type: 'root' })}
            >
              <ScrollText size={16} /> 新增总纲
            </Button>
          )}
          <Button
            variant="outline"
            title={rootNode ? '在总纲下新增卷' : '顶层新增卷'}
            onClick={() =>
              void createNode({ title: '未命名卷', parentId: rootNode?.id ?? null, type: 'volume' })
            }
          >
            <Layers size={16} /> 新增卷
          </Button>
          <Button
            variant="outline"
            title="顶层新增章节节点"
            onClick={() =>
              void createNode({
                title: '未命名章节',
                parentId: rootNode?.id ?? null,
                type: 'chapter'
              })
            }
          >
            <Plus size={16} /> 新增章节
          </Button>
          <Button onClick={() => void generate()} disabled={generating}>
            {generating ? (
              <>
                <RefreshCw size={16} className="animate-spin" /> 生成中…
              </>
            ) : nodes.length > 0 ? (
              <>
                <RefreshCw size={16} /> 重新生成
              </>
            ) : (
              <>
                <Sparkles size={16} /> AI 生成大纲
              </>
            )}
          </Button>
        </>
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {nodes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有大纲。点击「AI 生成大纲」自动规划，或用上方按钮搭建总纲 / 卷 / 章节。
        </p>
      ) : (
        <ul className="flex flex-col gap-2">{renderTree(tree, 0)}</ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.title ?? ''}」`}
        description="该节点及其全部子节点（卷/章/细纲）都会被移除。若已生成关联章节，章节正文会保留。"
        confirmText="删除节点"
        destructive
        onConfirm={() => deleting && void removeNode(deleting)}
      />
    </PageShell>
  )
}
