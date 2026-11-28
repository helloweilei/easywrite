import { create } from 'zustand'

// 应用级视图：首页 / 章节 / 大纲 / 一键托管 / 设置
export type AppView = 'home' | 'chapters' | 'outline' | 'pipeline' | 'settings'

interface AppState {
  view: AppView
  projectId: string | null
  projectName: string
  setView: (view: AppView) => void
  openProject: (id: string, name: string) => void
  goHome: () => void
}

/** 全局导航与当前项目状态 */
export const useAppStore = create<AppState>((set) => ({
  view: 'home',
  projectId: null,
  projectName: '',
  setView: (view) => set({ view }),
  openProject: (id, name) => set({ projectId: id, projectName: name, view: 'chapters' }),
  goHome: () => set({ projectId: null, projectName: '', view: 'home' })
}))
