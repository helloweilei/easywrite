import { create } from 'zustand'
import { unwrap } from '@renderer/lib/ipc'
import type { Project, ProjectSummary } from '@shared/types'
import type { CreateProjectInput, UpdateProjectInput } from '@shared/ipc-schema'

interface ProjectState {
  projects: ProjectSummary[]
  loading: boolean
  error: string | null
  load: () => Promise<void>
  /** 返回新建的作品：向导流程创建成功后要立刻打开它 */
  create: (input: CreateProjectInput) => Promise<Project>
  update: (input: UpdateProjectInput) => Promise<Project>
  remove: (id: string) => Promise<void>
}

// 项目列表的集中状态：创建/更新/删除后统一走 load 刷新，保证视图一致
export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null })
    try {
      const projects = unwrap(await window.api.project.list())
      set({ projects, loading: false })
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : String(err) })
    }
  },

  create: async (input) => {
    const project = unwrap(await window.api.project.create(input))
    await get().load()
    return project
  },

  update: async (input) => {
    const project = unwrap(await window.api.project.update(input))
    await get().load()
    return project
  },

  remove: async (id) => {
    unwrap(await window.api.project.remove(id))
    await get().load()
  }
}))
