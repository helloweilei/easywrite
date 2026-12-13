import { create } from 'zustand'

/** 面板外加入的一条引用：token 用于插入输入区，text 供 chip 悬停展示 */
export interface PendingAgentReference {
  token: string
  text: string
}

/**
 * 面板外的「添加到对话」入口（如正文右键菜单）。
 * 正文区只负责把引用 token 与原文放进队列，Agent 面板挂载或更新时取走并并入当前会话草稿，
 * 这样两个面板之间不需要互相持有引用，面板收起时加入的引用也不会丢失。
 */
interface AgentComposeState {
  /** 待并入草稿的引用，按加入顺序排列 */
  pendingReferences: PendingAgentReference[]
  pushReference: (reference: PendingAgentReference) => void
  /** 取走并清空队列：同一 token 只并入一次 */
  takeReferences: () => PendingAgentReference[]
}

export const useAgentComposeStore = create<AgentComposeState>((set, get) => ({
  pendingReferences: [],
  pushReference: (reference) =>
    set((state) =>
      state.pendingReferences.some((item) => item.token === reference.token)
        ? state
        : { pendingReferences: [...state.pendingReferences, reference] }
    ),
  takeReferences: () => {
    const pending = get().pendingReferences
    if (pending.length > 0) set({ pendingReferences: [] })
    return pending
  }
}))
