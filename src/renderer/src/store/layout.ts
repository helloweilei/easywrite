import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// 聊天面板宽度约束：防止拖得过窄看不清或过宽挤压工作区
export const CHAT_MIN_WIDTH = 260
export const CHAT_MAX_WIDTH = 1200
export const CHAT_DEFAULT_WIDTH = 320

// Agent 输入区高度约束：工具条压紧后最矮仍可容纳两行正文；最高不过半屏
export const COMPOSER_MIN_HEIGHT = 124
export const COMPOSER_MAX_HEIGHT = 400
export const COMPOSER_DEFAULT_HEIGHT = 150

// 资料库三栏宽度约束：分类栏与笔记列表宽度可拖拽调节并持久化
export const LIBRARY_SIDEBAR_MIN_WIDTH = 140
export const LIBRARY_SIDEBAR_MAX_WIDTH = 320
export const LIBRARY_SIDEBAR_DEFAULT_WIDTH = 176
export const LIBRARY_LIST_MIN_WIDTH = 200
export const LIBRARY_LIST_MAX_WIDTH = 480
export const LIBRARY_LIST_DEFAULT_WIDTH = 224

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

interface LayoutState {
  chatWidth: number
  setChatWidth: (width: number) => void
  composerHeight: number
  setComposerHeight: (height: number) => void
  librarySidebarWidth: number
  setLibrarySidebarWidth: (width: number) => void
  libraryListWidth: number
  setLibraryListWidth: (width: number) => void
  /** 右侧 Agent 面板是否展开：正文「添加到对话」需要面板可见才能看到引用结果 */
  chatOpen: boolean
  setChatOpen: (open: boolean) => void
  toggleChat: () => void
}

/** 布局偏好（聊天面板宽度 / 输入区高度），持久化到 localStorage；展开状态不持久化 */
export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      chatWidth: CHAT_DEFAULT_WIDTH,
      setChatWidth: (width) => set({ chatWidth: clamp(width, CHAT_MIN_WIDTH, CHAT_MAX_WIDTH) }),
      composerHeight: COMPOSER_DEFAULT_HEIGHT,
      setComposerHeight: (height) =>
        set({ composerHeight: clamp(height, COMPOSER_MIN_HEIGHT, COMPOSER_MAX_HEIGHT) }),
      librarySidebarWidth: LIBRARY_SIDEBAR_DEFAULT_WIDTH,
      setLibrarySidebarWidth: (width) =>
        set({
          librarySidebarWidth: clamp(width, LIBRARY_SIDEBAR_MIN_WIDTH, LIBRARY_SIDEBAR_MAX_WIDTH)
        }),
      libraryListWidth: LIBRARY_LIST_DEFAULT_WIDTH,
      setLibraryListWidth: (width) =>
        set({ libraryListWidth: clamp(width, LIBRARY_LIST_MIN_WIDTH, LIBRARY_LIST_MAX_WIDTH) }),
      chatOpen: true,
      setChatOpen: (open) => set({ chatOpen: open }),
      toggleChat: () => set((state) => ({ chatOpen: !state.chatOpen }))
    }),
    {
      name: 'easywrite-layout',
      partialize: (state) => ({
        chatWidth: state.chatWidth,
        composerHeight: state.composerHeight,
        librarySidebarWidth: state.librarySidebarWidth,
        libraryListWidth: state.libraryListWidth
      })
    }
  )
)
