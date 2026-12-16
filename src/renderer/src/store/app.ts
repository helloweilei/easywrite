import { create } from 'zustand'

// 应用级视图：首页 / 资料库 / 线索 / 世界观 / 角色 / 章节 / 大纲 / 一键托管 / 设置
// 写作技巧与文风预设不再是独立视图，统一收进设置的 Tab 中
export type AppView =
  | 'home'
  | 'library'
  | 'clues'
  | 'world'
  | 'characters'
  | 'chapters'
  | 'outline'
  | 'pipeline'
  | 'settings'

interface AppState {
  view: AppView
  projectId: string | null
  projectName: string
  /** 跨视图跳转时待打开的章节 id（如大纲页「前往章节」），由章节工作区消费后清空 */
  pendingChapterId: string | null
  setView: (view: AppView) => void
  openProject: (id: string, name: string) => void
  /** 跳转到「创作」并指定要打开的章节 */
  openChapter: (id: string) => void
  clearPendingChapter: () => void
  goHome: () => void
}

/** 全局导航与当前项目状态 */
export const useAppStore = create<AppState>((set) => ({
  view: 'home',
  projectId: null,
  projectName: '',
  pendingChapterId: null,
  setView: (view) => set({ view }),
  openProject: (id, name) =>
    set({ projectId: id, projectName: name, view: 'chapters', pendingChapterId: null }),
  openChapter: (id) => set({ view: 'chapters', pendingChapterId: id }),
  clearPendingChapter: () => set({ pendingChapterId: null }),
  goHome: () => set({ projectId: null, projectName: '', view: 'home', pendingChapterId: null })
}))
