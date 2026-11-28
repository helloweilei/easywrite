import { useEffect, useState } from 'react'
import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { useProjectStore } from '@renderer/store/project'
import { useAppStore } from '@renderer/store/app'
import { CreateProjectModal } from './CreateProjectModal'

/** 首页工作台：项目卡片列表 + 新建入口 */
export function ProjectHome() {
  const { projects, loading, error, load, remove } = useProjectStore()
  const openProject = useAppStore((s) => s.openProject)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    void load()
    // 订阅主进程的项目变更事件（如其它窗口/Agent 触发的改动）
    const off = window.api.events.onProjectChanged(() => void load())
    return off
  }, [load])

  return (
    <div className="mx-auto max-w-4xl px-8 py-10">
      <div className="mb-8 text-center">
        <h2 className="text-2xl font-semibold">开始你的下一部作品</h2>
        <p className="mt-2 text-sm text-muted-foreground">从一个想法开始，或继续未完成的创作。</p>
      </div>

      <div className="mb-6 flex items-center justify-between">
        <h3 className="text-sm font-medium text-muted-foreground">全部作品（{projects.length}）</h3>
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} /> 新建作品
        </Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {loading && projects.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">加载中…</p>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-muted-foreground">
          <BookOpen size={32} />
          <p className="text-sm">还没有作品，点击「新建作品」开始</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <div
              key={project.id}
              onClick={() => openProject(project.id, project.name)}
              className="group relative cursor-pointer rounded-xl border border-border bg-card p-4 text-card-foreground transition-colors hover:border-ring"
            >
              <h4 className="truncate font-medium">{project.name}</h4>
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
                  if (confirm(`确定删除《${project.name}》吗？`)) void remove(project.id)
                }}
                className="absolute right-3 top-3 hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive group-hover:flex"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <CreateProjectModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
