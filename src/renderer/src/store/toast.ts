import { create } from 'zustand'

export type ToastTone = 'success' | 'error' | 'info'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

// 不同语气的停留时长：错误信息需要更长的阅读时间
const VISIBLE_MS: Record<ToastTone, number> = { success: 5000, info: 5000, error: 7000 }
// 同时最多堆叠的条数，超出时挤掉最早的一条，避免刷屏遮住正文
const MAX_VISIBLE = 3

interface ToastState {
  toasts: ToastItem[]
  push: (message: string, tone: ToastTone) => void
  dismiss: (id: number) => void
  focus: (id: number) => void
  unfocus: (id: number) => void
}

// 计时器放在 store 之外管理：关闭提示时一并清理，避免悬挂的 setTimeout 触发无效更新
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let nextId = 1

/** 轻提示队列：浮层展示、自动消失，不占据任何布局空间 */
export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (message, tone) => {
    const id = nextId++
    set((state) => ({ toasts: [...state.toasts, { id, message, tone }].slice(-MAX_VISIBLE) }))
    timers.set(
      id,
      setTimeout(() => get().dismiss(id), VISIBLE_MS[tone])
    )
  },
  dismiss: (id) => {
    const timer = timers.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.delete(id)
    }
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }))
  },
  focus: (id) => {
    const timer = timers.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.delete(id)
    }
  },
  unfocus: (id) => {
    const toast = get().toasts.find((item) => item.id === id)
    if (!timers.has(id) && toast) {
      timers.set(
        id,
        setTimeout(() => get().dismiss(id), VISIBLE_MS[toast.tone])
      )
    }
  }
}))

/** 供非组件代码（hook / 事件回调）直接调用的提示入口 */
export const toast = {
  success: (message: string): void => useToastStore.getState().push(message, 'success'),
  error: (message: string): void => useToastStore.getState().push(message, 'error'),
  info: (message: string): void => useToastStore.getState().push(message, 'info')
}
