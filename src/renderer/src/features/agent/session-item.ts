import type { AgentStep, ProposalCard } from '@shared/types'

/**
 * Agent 会话时间线上的一条内容。
 * 思考过程与工具实时输出只存在于当前会话（不落库），刷新历史后不再出现。
 */
export type SessionItem =
  | { kind: 'message'; id: string; role: 'user' | 'assistant'; content: string }
  | { kind: 'thinking'; id: string; content: string }
  | { kind: 'step'; id: string; step: AgentStep; stream?: string }
  /** 历史里的工具留痕：只有工具名与结果摘要，没有实时步骤的完整入参 */
  | { kind: 'tool'; id: string; tool: string | null; ok: boolean; content: string }
  /** 全局向导产出的作品方案卡（结构化数据，渲染成卡片而非普通气泡） */
  | { kind: 'proposal'; id: string; card: ProposalCard }
