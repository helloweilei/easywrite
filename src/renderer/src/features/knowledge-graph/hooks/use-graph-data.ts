import { useCallback, useEffect, useState } from 'react'
import type { ProjectSummary } from '@shared/types'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import { useKnowledgeGraphStore } from '../store'

/** 窗口 URL 上的初始作品 id（主进程打开窗口时通过查询参数传入） */
function readInitialProjectId(): string | null {
  return new URLSearchParams(window.location.search).get('projectId')
}

/**
 * 作品列表与当前作品：优先用打开窗口时带入的作品；没有则默认第一部（列表按最近更新排序）。
 * 窗口已打开时再次从菜单进入，主进程推送 openProject 事件切换作品。
 */
export function useGraphProjects(): ProjectSummary[] {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const setProjectId = useKnowledgeGraphStore((state) => state.setProjectId)

  const loadProjects = useCallback(async () => {
    try {
      const initialProjectId  = readInitialProjectId()
      if (!initialProjectId) {
        setProjects([])
        setProjectId(null)
        return
      }
      const list = unwrap(await window.api.project.list())
      setProjects(list)
      const { projectId } = useKnowledgeGraphStore.getState()
      const preferredId = projectId ?? initialProjectId
      const exists = list.some((project) => project.id === preferredId)
      setProjectId(exists ? preferredId : (list[0]?.id ?? null))
    } catch (error) {
      toast.error(`读取作品列表失败：${(error as Error).message}`)
    }
  }, [setProjectId])

  useEffect(() => {
    void loadProjects()
    const offProjectChanged = window.api.events.onProjectChanged(() => void loadProjects())
    const offOpenProject = window.api.events.on(IPC_EVENTS.knowledgeGraphOpenProject, (payload) => {
      const { projectId } = payload as { projectId: string }
      setProjectId(projectId)
    })
    return () => {
      offProjectChanged()
      offOpenProject()
    }
  }, [loadProjects, setProjectId])

  return projects
}

/** 加载当前作品的图谱，并订阅变更广播（本窗口或 Agent 等其他来源的修改都会刷新） */
export function useGraphData(): void {
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
  const setGraph = useKnowledgeGraphStore((state) => state.setGraph)
  const setLoading = useKnowledgeGraphStore((state) => state.setLoading)

  useEffect(() => {
    if (!projectId) return
    let isCancelled = false

    const load = async (): Promise<void> => {
      setLoading(true)
      try {
        const graph = unwrap(await window.api.knowledgeGraph.get(projectId))
        // 加载期间切换了作品则丢弃旧结果，防止旧作品图谱覆盖新作品
        if (!isCancelled) setGraph(graph)
      } catch (error) {
        if (!isCancelled) toast.error(`读取知识图谱失败：${(error as Error).message}`)
      } finally {
        if (!isCancelled) setLoading(false)
      }
    }

    void load()
    const off = window.api.events.on(IPC_EVENTS.knowledgeGraphChanged, (payload) => {
      if ((payload as { projectId: string }).projectId === projectId) void load()
    })
    return () => {
      isCancelled = true
      off()
    }
  }, [projectId, setGraph, setLoading])
}
