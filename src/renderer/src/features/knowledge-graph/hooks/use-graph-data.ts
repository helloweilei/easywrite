import { useCallback, useEffect, useState } from 'react'
import type { ProjectSummary } from '@shared/types'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import { useKnowledgeGraphStore } from '../store'

/**
 * 作品列表与当前作品：从工具菜单进入时不关联任何作品（通用图谱），
 * 只有窗口以作品方式打开、或用户在顶栏主动选择作品时才关联。
 * 窗口已打开时再从作品页进入会切换作品，从工具菜单进入则切回通用图谱。
 */
export function useGraphProjects(): ProjectSummary[] {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const setProjectId = useKnowledgeGraphStore((state) => state.setProjectId)

  const loadProjects = useCallback(async () => {
    try {
      const list = unwrap(await window.api.project.list())
      setProjects(list)
      // 当前作品被删除时回到通用图谱，避免停留在已不存在的作品上
      const { projectId } = useKnowledgeGraphStore.getState()
      if (projectId && !list.some((project) => project.id === projectId)) setProjectId(null)
    } catch (error) {
      toast.error(`读取作品列表失败：${(error as Error).message}`)
    }
  }, [setProjectId])

  useEffect(() => {
    void loadProjects()
    const offProjectChanged = window.api.events.onProjectChanged(() => void loadProjects())
    const offOpenProject = window.api.events.on(IPC_EVENTS.knowledgeGraphOpenProject, (payload) => {
      // projectId 为 null 表示从工具菜单进入，切回通用图谱
      const { projectId } = payload as { projectId: string | null }
      setProjectId(projectId)
    })
    return () => {
      offProjectChanged()
      offOpenProject()
    }
  }, [loadProjects, setProjectId])

  return projects
}

/** 加载当前作品图谱并订阅变更广播；通用图谱只存在内存里，不走主进程 */
export function useGraphData(): void {
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
  const setGraph = useKnowledgeGraphStore((state) => state.setGraph)
  const setLoading = useKnowledgeGraphStore((state) => state.setLoading)

  useEffect(() => {
    // 通用图谱（无关联作品）不落库，切换过来时 store 已恢复内存中的内容
    if (!projectId) {
      setLoading(false)
      return
    }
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
