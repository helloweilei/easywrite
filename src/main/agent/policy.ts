import type { AgentToolRisk, AgentTrustScope } from '@shared/types'

/**
 * 信任策略（文档 3.3）：
 * - read   → 直接执行
 * - write  → trust_scope=write 时执行，否则请求确认
 * - delete → 始终请求确认（不受信任影响）
 */
export function shouldConfirm(risk: AgentToolRisk, trustScope: AgentTrustScope): boolean {
  if (risk === 'read') return false
  if (risk === 'delete') return true
  return trustScope !== 'write'
}
