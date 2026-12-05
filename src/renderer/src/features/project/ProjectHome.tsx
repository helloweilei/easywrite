import { useEffect, useMemo, useState } from 'react'
import { BookOpen, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Pagination } from '@renderer/components/ui/pagination'
import { Tag } from '@renderer/components/ui/tag'
import { formatWordCount } from '@renderer/lib/format'
import { usePagination } from '@renderer/lib/use-pagination'
import { cn } from '@renderer/lib/utils'
import { useProjectStore } from '@renderer/store/project'
import { useAppStore } from '@renderer/store/app'
import { ProjectFormModal } from './ProjectFormModal'
import { PROJECT_STATUS_META, PROJECT_STATUS_OPTIONS } from './project-meta'
import type { ProjectStatus, ProjectSummary } from '@shared/types'

type StatusFilter = 'all' | ProjectStatus

const MAX_VISIBLE_GENRES = 3

/** 首页工作台：作品卡片列表（含封面、类型、状态与字数） + 新建/编辑入口 */
export function ProjectHome() {
  const { projects, loading, error, load, remove } = useProjectStore()
  const openProject = useAppStore((state) => state.openProject)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ProjectSummary | null>(null)
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  const filteredProjects = useMemo(() => {
    if (statusFilter === 'all') return projects
    return projects.filter((item) => item.status === statusFilter)
  }, [projects, statusFilter])

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: projects.length,
      draft: 0,
      completed: 0,
      abandoned: 0
    }
    for (const item of projects) {
      counts[item.status] += 1
    }
    return counts
  }, [projects])

  const { page, pageCount, pageItems, setPage } = usePagination(filteredProjects)

  useEffect(() => {
    void load()
    // 订阅主进程的项目变更事件（如其它窗口/Agent 触发的改动）
    const off = window.api.events.onProjectChanged(() => void load())
    return off
  }, [load])

  const openCreateModal = () => {
    setEditing(null)
    setModalOpen(true)
  }

  const openEditModal = (project: ProjectSummary) => {
    setEditing(project)
    setModalOpen(true)
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditing(null)
  }

  return (
    <PageShell
      title="全部作品"
      description="从一个想法开始，或继续未完成的创作。"
      contentClassName="max-w-5xl"
      actions={
        <Button onClick={openCreateModal}>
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
          {/* 写作状态筛选栏 */}
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {(
              [
                { value: 'all', label: '全部' },
                ...PROJECT_STATUS_OPTIONS
              ] as { value: StatusFilter; label: string }[]
            ).map((item) => {
              const active = statusFilter === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(item.value)
                    setPage(1)
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  )}
                >
                  <span>{item.label}</span>
                  <span className={cn('tabular-nums', active ? 'opacity-90' : 'opacity-70')}>
                    {statusCounts[item.value]}
                  </span>
                </button>
              )
            })}
          </div>

          {filteredProjects.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border py-12 text-sm text-muted-foreground">
              <p>当前状态下暂无作品</p>
            </div>
          ) : (
            <>
              {/* 按容器实际可用宽度自动决定列数：侧边 Agent 面板拉宽或窗口变窄时（< 736px）自动降为单列 */}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
                {pageItems.map((project) => {
                  const statusMeta = PROJECT_STATUS_META[project.status]
                  const visibleGenres = project.genre.slice(0, MAX_VISIBLE_GENRES)
                  const extraGenreCount = project.genre.length - visibleGenres.length

                  return (
                    <div
                      key={project.id}
                      onClick={() => openProject(project.id, project.name)}
                      className="group relative flex cursor-pointer gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm transition-all hover:-translate-y-0.5 hover:border-ring hover:shadow-md"
                    >
                      {/* 左侧封面缩略图：状态角标固定在封面右上角 */}
                      <div className="relative flex h-32 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40">
                        {project.cover ? (
                          <img
                            src={project.cover}
                            alt={project.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-muted-foreground/60">
                            <BookOpen size={22} />
                            <span className="text-[11px]">无封面</span>
                          </div>
                        )}
                        <span className="absolute right-1.5 top-1.5 inline-flex rounded-full bg-background/85 shadow-sm backdrop-blur-sm">
                          <Tag variant={statusMeta.variant} className="px-1.5 py-0.5 text-[10px]">
                            {statusMeta.label}
                          </Tag>
                        </span>
                      </div>

                      {/* 右侧作品元信息 */}
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-center gap-2">
                          <h4 className="min-w-0 flex-1 truncate font-medium" title={project.name}>{project.name}</h4>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                title="更多操作"
                                aria-label="更多操作"
                                onClick={(event) => event.stopPropagation()}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              >
                                <MoreHorizontal size={16} />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <DropdownMenuItem
                                onSelect={() => openProject(project.id, project.name)}
                              >
                                <BookOpen size={14} />
                                <span>打开作品</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => openEditModal(project)}>
                                <Pencil size={14} />
                                <span>编辑信息</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => setDeleting(project)}
                                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                              >
                                <Trash2 size={14} />
                                <span>删除作品</span>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        {visibleGenres.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            {visibleGenres.map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-secondary-foreground"
                              >
                                {tag}
                              </span>
                            ))}
                            {extraGenreCount > 0 && (
                              <span className="text-[11px] text-muted-foreground">
                                +{extraGenreCount}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="mt-2 line-clamp-2 text-sm text-muted-foreground" title={project.synopsis}>
                          {project.synopsis || '暂无简介'}
                        </p>

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-3 text-xs text-muted-foreground">
                          <span
                            className="whitespace-nowrap tabular-nums"
                            title={`当前共 ${project.wordCount.toLocaleString('zh-CN')} 字`}
                          >
                            <strong className="font-medium text-foreground">
                              {formatWordCount(project.wordCount)}
                            </strong>
                            {project.targetWords > 0 && (
                              <span> / {formatWordCount(project.targetWords)}</span>
                            )}
                            <span className="ml-1.5">· {project.chapterCount} 章</span>
                          </span>
                          <span className="shrink-0 whitespace-nowrap">
                            更新于 {new Date(project.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <Pagination
                page={page}
                pageCount={pageCount}
                onPageChange={setPage}
                className="mt-8"
              />
            </>
          )}
        </>
      )}

      <ProjectFormModal open={modalOpen} project={editing} onClose={closeModal} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(nextOpen) => !nextOpen && setDeleting(null)}
        title={`删除《${deleting?.name ?? ''}》`}
        description="删除后该作品的世界观、角色、大纲与全部章节正文将一并移除，且无法恢复。"
        confirmText="删除作品"
        destructive
        onConfirm={() => deleting && void remove(deleting.id)}
      />
    </PageShell>
  )
}
