import { useEffect, useState } from 'react'
import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { Pagination } from '@renderer/components/ui/pagination'
import { usePagination } from '@renderer/lib/use-pagination'
import { useProjectStore } from '@renderer/store/project'
import { useAppStore } from '@renderer/store/app'
import { CreateProjectModal } from './CreateProjectModal'
import type { ProjectSummary } from '@shared/types'

/** 首页工作台：项目卡片列表 + 新建入口（超 10 个自动分页） */
export function ProjectHome() {
  const { projects, loading, error, load, remove } = useProjectStore()
  const openProject = useAppStore((s) => s.openProject)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(projects)

  useEffect(() => {
    void load()
    // 订阅主进程的项目变更事件（如其它窗口/Agent 触发的改动）
    const off = window.api.events.onProjectChanged(() => void load())
    return off
  }, [load])

  return (
    <PageShell
      title="全部作品"
      description="从一个想法开始，或继续未完成的创作。"
      contentClassName="max-w-5xl"
      actions={
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} /> 新建作品
        </Button>
      }
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {loading && projects.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">加载中…</p>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-muted-foreground">
          <BookOpen size={32} />
          <p className="text-sm">还没有作品，点击「新建作品」开始</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pageItems.map((project) => (
              <div
                key={project.id}
                onClick={() => openProject(project.id, project.name)}
                className="group relative cursor-pointer rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm transition-all hover:-translate-y-0.5 hover:border-ring hover:shadow-md"
              >
                <h4 className="truncate pr-8 font-medium">{project.name}</h4>
                <p className="mt-2 line-clamp-3 min-h-12 text-sm text-muted-foreground">
                  {project.synopsis || '暂无简介'}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  更新于 {new Date(project.updatedAt).toLocaleDateString()}
                </p>
                <button
                  title="删除作品"
                  onClick={(e) => {
                    e.stopPropagation()
                    setDeleting(project)
                  }}
                  className="absolute right-3 top-3 hidden h-7 w-7 items-center justify-center rounded-md text-destructive/80 hover:bg-destructive/10 hover:text-destructive group-hover:flex"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="mt-8" />
        </>
      )}

      <CreateProjectModal open={creating} onClose={() => setCreating(false)} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除《${deleting?.name ?? ''}》`}
        description="删除后该作品的世界观、角色、大纲与全部章节正文将一并移除，且无法恢复。"
        confirmText="删除作品"
        destructive
        onConfirm={() => deleting && void remove(deleting.id)}
      />
    </PageShell>
  )
}
