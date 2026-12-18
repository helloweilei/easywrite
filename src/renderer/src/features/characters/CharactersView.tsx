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
import type { Character } from '@shared/types'

/** 角色视图：角色卡增删改查（默认只读，显式编辑 + 保存，删除二次确认） */
export function CharactersView() {
  const projectId = useAppStore((s) => s.projectId)
  const [characters, setCharacters] = useState<Character[]>([])
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Character | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(characters)
  // 扩写时的流式文本：按角色 id 累积，卡片内实时滚动显示
  const { streams, clear } = useDraftStream('character')

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setCharacters(unwrap(await window.api.character.list(projectId)))
      // 刷新成功说明此前错误（如网络/DB 瞬时失败）已恢复，清除过期提示
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId])

  useEffect(() => {
    void load()
    // 流水线生成或它处修改会广播角色变更
    const off = window.api.events.on(IPC_EVENTS.charactersChanged, () => void load())
    return off
  }, [load])

  const addCharacter = async () => {
    if (!projectId) return
    setError(null)
    try {
      const created = unwrap(await window.api.character.create({ projectId, name: '新角色' }))
      const next = [...characters, created]
      setCharacters(next)
      setPage(Math.ceil(next.length / PAGE_SIZE))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const saveCharacter = async (id: string, name: string, profile: string): Promise<boolean> => {
    const trimmed = name.trim()
    if (!trimmed) return false
    try {
      const updated = unwrap(await window.api.character.save({ id, name: trimmed, profile }))
      setCharacters((prev) => prev.map((c) => (c.id === id ? updated : c)))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    }
  }

  const removeCharacter = async (id: string) => {
    try {
      unwrap(await window.api.character.remove(id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  /** AI 扩写：成功后人设经 charactersChanged 事件刷新同步；异常就地提示 */
  const enhanceCharacter = async (id: string): Promise<boolean> => {
    setError(null)
    // 清掉上一次可能残留的流式文本，避免新任务从旧内容后面接着写
    clear(id)
    try {
      unwrap(await window.api.character.expand({ id }))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      clear(id)
    }
  }

  const openRelationGraph = () => {
    if (!projectId) return
    window.api.window.openGraphWindow(projectId)
  }

  return (
    <PageShell
      title="角色设定"
      description="维护主要角色卡（姓名、人设、背景等），可增删改查。"
      // 两列卡片需要比默认阅读宽度更宽，内宽仍不超过三列阈值（320×3+间距），保持最多两列
      contentClassName="max-w-5xl"
      actions={
        <>
          <Button key="add" onClick={() => void addCharacter()}>
            <Plus size={16} /> 新增角色
          </Button>
          <Button key="graph" onClick={() => void openRelationGraph()}>
            <Plus size={16} /> 关系图谱
          </Button>
        </>
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {characters.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有角色设定。点击「新增角色」手动添加，或运行「<PipelineLink />」由 AI 生成。
        </p>
      ) : (
        <>
          {/* 列数跟随父容器实际宽度：够宽排两列，被面板挤窄时自动退回单列 */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3">
            {pageItems.map((character) => (
              <EditableCard
                key={character.id}
                title={character.name}
                content={character.profile}
                titlePlaceholder="角色名"
                contentPlaceholder="角色人设：外貌、性格、背景、目标…"
                onSave={(name, profile) => saveCharacter(character.id, name, profile)}
                onEnhance={() => enhanceCharacter(character.id)}
                enhanceLabel="AI 扩写该角色人设"
                streamText={streams[character.id]}
                onDelete={() => setDeleting(character)}
                // 人设常是一大段文字：默认只显示前几行，按住展开查看全文
                collapsible
              />
            ))}
          </div>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="mt-6" />
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.name ?? ''}」`}
        description="该角色卡将被永久删除，且无法恢复。"
        confirmText="删除角色"
        destructive
        onConfirm={() => deleting && void removeCharacter(deleting.id)}
      />
    </PageShell>
  )
}
