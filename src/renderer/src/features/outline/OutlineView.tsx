import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { Pagination, PAGE_SIZE } from '@renderer/components/ui/pagination'
import { usePagination } from '@renderer/lib/use-pagination'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { OutlineNode } from '@shared/types'

interface NodeCardProps {
  node: OutlineNode
  index: number
  total: number
  onSave: (id: string, title: string, content: string) => Promise<void>
  onRemove: (node: OutlineNode) => void
  onMove: (index: number, direction: -1 | 1) => void
  onCreateChapter: (id: string) => void
  onOpenChapter: (chapterId: string) => void
}

/** 单个大纲节点卡片：默认只读，显式「编辑」进入、保存/取消退出；支持排序、删除与章节联动 */
function OutlineNodeCard({
  node,
  index,
  total,
  onSave,
  onRemove,
  onMove,
  onCreateChapter,
  onOpenChapter
}: NodeCardProps) {
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(node.title)
  const [draftContent, setDraftContent] = useState(node.content)

  // 外部数据变化（AI 重新生成、保存后）时同步草稿
  useEffect(() => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
  }, [node.id, node.title, node.content])

  const startEdit = () => {
    setDraftTitle(node.title)
    setDraftContent(node.content)
    setEditing(true)
  }

  const cancelEdit = () => setEditing(false)

  const save = async () => {
    await onSave(node.id, draftTitle, draftContent)
    setEditing(false)
  }

  return (
    <li className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{index + 1}</span>
        {editing ? (
          <Input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            className="h-8 font-medium"
          />
        ) : (
          <span className="truncate font-medium">{node.title}</span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            title="上移"
            disabled={index === 0}
            onClick={() => onMove(index, -1)}
          >
            <ChevronUp size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="下移"
            disabled={index === total - 1}
            onClick={() => onMove(index, 1)}
          >
            <ChevronDown size={16} />
          </Button>
          {editing ? (
            <>
              <Button variant="ghost" size="icon" title="取消" onClick={cancelEdit}>
                <X size={16} />
              </Button>
              <Button variant="ghost" size="icon" title="保存" onClick={() => void save()}>
                <Check size={16} className="text-success" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="icon" title="编辑" onClick={startEdit}>
                <Pencil size={16} />
              </Button>
              <Button variant="ghost" size="icon" title="删除" onClick={() => onRemove(node)}>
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
          placeholder="本章细纲：核心事件、冲突、转折、结尾钩子…"
          className="mt-3 resize-none text-sm"
        />
      ) : (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
          {node.content || '暂无细纲，点击「编辑」补充'}
        </p>
      )}

      {!editing && (
        <div className="mt-3 flex items-center gap-2">
          {node.chapterId ? (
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
              <span className="text-xs text-muted-foreground">已关联章节，可在创作页继续精修</span>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              title="创建空白章节并跳转，之后在创作页生成或编写正文"
              onClick={() => onCreateChapter(node.id)}
            >
              <BookOpen size={14} /> 创建章节
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/** 大纲视图：章节级细纲的增删改排序 + AI 生成 + 关联章节的生成与跳转（超 10 条分页） */
export function OutlineView() {
  const projectId = useAppStore((s) => s.projectId)
  const openChapter = useAppStore((s) => s.openChapter)
  const [nodes, setNodes] = useState<OutlineNode[]>([])
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<OutlineNode | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(nodes)
  // 当前页首条在完整列表中的下标，用于跨页显示正确的「第 N 章」序号
  const startIndex = (page - 1) * PAGE_SIZE

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setNodes(unwrap(await window.api.outline.get(projectId)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId])

  useEffect(() => {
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

  const addNode = async () => {
    if (!projectId) return
    setError(null)
    try {
      unwrap(await window.api.outline.create({ projectId, title: '未命名章节' }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const saveNode = async (id: string, title: string, content: string) => {
    const trimmed = title.trim()
    if (!trimmed) return
    try {
      const updated = unwrap(await window.api.outline.save({ id, title: trimmed, content }))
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

  const moveNode = async (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (!projectId || target < 0 || target >= nodes.length) return
    const next = [...nodes]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    setNodes(next)
    try {
      unwrap(await window.api.outline.reorder({ projectId, orderedIds: next.map((n) => n.id) }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      void load()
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

  return (
    <PageShell
      title="章节大纲"
      description="规划每一章的核心事件与钩子，可从节点直接生成对应章节正文。"
      actions={
        <>
          <Button variant="outline" onClick={() => void addNode()}>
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
          还没有大纲。点击「AI 生成大纲」自动规划，或「新增章节」手动搭建。
        </p>
      ) : (
        <>
          <ol className="flex flex-col gap-3">
            {pageItems.map((node, i) => (
              <OutlineNodeCard
                key={node.id}
                node={node}
                index={startIndex + i}
                total={nodes.length}
                onSave={saveNode}
                onRemove={setDeleting}
                onMove={(idx, dir) => void moveNode(idx, dir)}
                onCreateChapter={(id) => void createChapter(id)}
                onOpenChapter={openChapter}
              />
            ))}
          </ol>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="mt-6" />
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.title ?? ''}」`}
        description="该大纲条目将从大纲中移除。若已生成关联章节，章节正文会保留。"
        confirmText="删除条目"
        destructive
        onConfirm={() => deleting && void removeNode(deleting)}
      />
    </PageShell>
  )
}
