import { create } from 'zustand'
import type { CharacterSeed, ProjectSummary, WorldSeed } from '@shared/types'

// 种子结构属于跨进程契约（createProjectSchema 同源），类型统一从 shared 取
export type { CharacterSeed, WorldSeed }

/**
 * 向导预填：既包含新建作品表单里可见的字段，也包含随项目一起落库的种子数据。
 * 开篇钩子属于示例文本，不进入表单也不落库（避免把示例当成作品简介）。
 */
export interface ProjectPrefill {
  name?: string
  synopsis?: string
  genre?: string[]
  targetWords?: number
  /** 建议文风名称：弹窗在文风列表加载后按名称匹配到具体预设 */
  styleName?: string
  /** 角色种子：创建成功后写入角色卡 */
  characterSeeds?: CharacterSeed[]
  /** 世界观种子：创建成功后写入世界观分节 */
  worldSeeds?: WorldSeed[]
}

interface ProjectFormState {
  open: boolean
  /** 传入作品时为编辑模式 */
  editing: ProjectSummary | null
  prefill: ProjectPrefill | null
  /** 创建成功后是否直接打开该作品（仅向导「用此方案新建」为 true） */
  autoOpen: boolean
  openCreate: (options?: { prefill?: ProjectPrefill; autoOpen?: boolean }) => void
  openEdit: (project: ProjectSummary) => void
  close: () => void
}

/**
 * 新建/编辑作品弹窗的提升状态：弹窗提升到应用根部渲染，
 * 这样右侧 Agent 面板的「用此方案新建作品」也能打开同一个弹窗并预填。
 */
export const useProjectFormStore = create<ProjectFormState>((set) => ({
  open: false,
  editing: null,
  prefill: null,
  autoOpen: false,
  openCreate: (options) =>
    set({
      open: true,
      editing: null,
      prefill: options?.prefill ?? null,
      autoOpen: options?.autoOpen ?? false
    }),
  openEdit: (project) => set({ open: true, editing: project, prefill: null, autoOpen: false }),
  close: () => set({ open: false, editing: null, prefill: null, autoOpen: false })
}))
