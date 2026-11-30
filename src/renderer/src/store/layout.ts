import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// 聊天面板宽度约束：防止拖得过窄看不清或过宽挤压工作区
export const CHAT_MIN_WIDTH = 260
export const CHAT_MAX_WIDTH = 1200
export const CHAT_DEFAULT_WIDTH = 320

interface LayoutState {
  chatWidth: number
  setChatWidth: (width: number) => void
}

/** 布局偏好（聊天面板宽度），持久化到 localStorage */
export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      chatWidth: CHAT_DEFAULT_WIDTH,
      setChatWidth: (width) =>
        set({
          chatWidth: Math.min(CHAT_MAX_WIDTH, Math.max(CHAT_MIN_WIDTH, Math.round(width)))
        })
    }),
    { name: 'easywrite-layout' }
  )
)
