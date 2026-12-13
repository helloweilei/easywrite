import type { AgentStep, ProposalCard } from '@shared/types'

/** chip 悬停展示所需的引用原文（时间线只关心 token 与文本） */
export interface SessionReferenceText {
  token: string
  text: string
}

/**
 * Agent 会话时间线上的一条内容。
 * 思考过程会随消息落库，历史会话打开后仍按同一格式展示。
 */
export type SessionItem =
  | {
      kind: 'message'
      id: string
      role: 'user' | 'assistant'
      content: string
      /** 用户消息随存的引用原文，供 chip 悬停展示 */
      references?: SessionReferenceText[] | null
    }
  | { kind: 'thinking'; id: string; content: string }
  | { kind: 'step'; id: string; step: AgentStep; stream?: string }
  /** 历史里的工具留痕：只有工具名与结果摘要，没有实时步骤的完整入参 */
  | { kind: 'tool'; id: string; tool: string | null; ok: boolean; content: string }
  /** 全局向导产出的作品方案卡（结构化数据，渲染成卡片而非普通气泡） */
  | { kind: 'proposal'; id: string; card: ProposalCard }
