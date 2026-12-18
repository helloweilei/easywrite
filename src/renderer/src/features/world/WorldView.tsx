import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { Pagination, PAGE_SIZE } from '@renderer/components/ui/pagination'
import { EditableCard } from '@renderer/components/ui/editable-card'
import { usePagination } from '@renderer/lib/use-pagination'
import { useDraftStream } from '@renderer/lib/use-draft-stream'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { PipelineLink } from '@renderer/features/pipeline/PipelineLink'
import type { WorldSection } from '@shared/types'

/** 世界观视图：分节增删改查（默认只读，显式编辑 + 保存，删除二次确认） */
export function WorldView() {
  const projectId = useAppStore((s) => s.projectId)
  const [sections, setSections] = useState<WorldSection[]>([])
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<WorldSection | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(sections)
  // 扩写时的流式文本：按分节 id 累积，卡片内实时滚动显示
  const { streams, clear } = useDraftStream('world')

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setSections(unwrap(await window.api.world.get(projectId)))
      // 刷新成功说明此前错误（如网络/DB 瞬时失败）已恢复，清除过期提示
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId])

  useEffect(() => {
    void load()
    // 流水线生成或它处修改会广播世界观变更
    const off = window.api.events.on(IPC_EVENTS.worldChanged, () => void load())
    return off
  }, [load])

  const addSection = async () => {
    if (!projectId) return
    setError(null)
    try {
      const created = unwrap(await window.api.world.create({ projectId, title: '新设定' }))
      const next = [...sections, created]
      setSections(next)
      // 新增项在最后一页，翻到该页便于查看
      setPage(Math.ceil(next.length / PAGE_SIZE))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const saveSection = async (id: string, title: string, content: string): Promise<boolean> => {
    const trimmed = title.trim()
    if (!trimmed) return false
    try {
      const updated = unwrap(await window.api.world.save({ id, title: trimmed, content }))
      setSections((prev) => prev.map((s) => (s.id === id ? updated : s)))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    }
  }

  const removeSection = async (id: string) => {
    try {
      unwrap(await window.api.world.remove(id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  /** AI 扩写：成功后内容经 worldChanged 事件刷新同步；异常就地提示 */
  const enhanceSection = async (id: string): Promise<boolean> => {
    setError(null)
    // 清掉上一次可能残留的流式文本，避免新任务从旧内容后面接着写
    clear(id)
    try {
      unwrap(await window.api.world.expand({ id }))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      clear(id)
    }
  }

  return (
    <PageShell
      title="世界观设定"
      description="维护世界观分节（地理、势力、力量体系等），可增删改查。"
      // 两列卡片需要比默认阅读宽度更宽，内宽仍不超过三列阈值（320×3+间距），保持最多两列
      contentClassName="max-w-5xl"
      actions={
        <Button onClick={() => void addSection()}>
          <Plus size={16} /> 新增设定
        </Button>
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {sections.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有世界观设定。点击「新增设定」手动添加，或运行「<PipelineLink />」由 AI 生成。
        </p>
      ) : (
        <>
          {/* 列数跟随父容器实际宽度：够宽排两列，被面板挤窄时自动退回单列 */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3">
            {pageItems.map((section) => (
              <EditableCard
                key={section.id}
                title={section.title}
                content={section.content}
                titlePlaceholder="设定分节标题，如：地理、力量体系"
                contentPlaceholder="详细设定内容…"
                onSave={(title, content) => saveSection(section.id, title, content)}
                onEnhance={() => enhanceSection(section.id)}
                enhanceLabel="AI 扩写该设定"
                streamText={streams[section.id]}
                onDelete={() => setDeleting(section)}
                // 设定正文常是大段文字：默认最多显示 6 行，超出后手动展开/收起
                collapsible
                collapsedLines={6}
              />
            ))}
          </div>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="mt-6" />
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.title ?? ''}」`}
        description="该世界观条目将被永久删除，且无法恢复。"
        confirmText="删除条目"
        destructive
        onConfirm={() => deleting && void removeSection(deleting.id)}
      />
    </PageShell>
  )
}
