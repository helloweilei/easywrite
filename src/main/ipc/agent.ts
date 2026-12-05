import { IPC_CHANNELS } from '@shared/ipc-channels'
import {
  agentConfirmSchema,
  agentConversationsSchema,
  agentMessagesSchema,
  agentSendSchema,
  agentStopSchema,
  agentTaskSchema
} from '@shared/ipc-schema'
import * as agentRepo from '../db/agent.repo'
import { confirmAgentStep, runAgentTask, stopAgentTask } from '../agent/runtime'
import { handle } from './shared'

/** Agent IPC：任务下发/停止、写操作确认与任务详情 */
export function registerAgentHandlers(): void {
  // 后台流式执行：立即返回，进度经 agent:delta / agent:step / agent:task 事件推送
  handle(IPC_CHANNELS.agent.send, agentSendSchema, ({ projectId, goal }) => {
    void runAgentTask(projectId, goal).catch(() => {})
  })
  handle(IPC_CHANNELS.agent.stop, agentStopSchema, ({ taskId }) => stopAgentTask(taskId))
  // 确认决策：唤醒运行时里挂起等待确认的写步骤
  handle(IPC_CHANNELS.agent.confirm, agentConfirmSchema, ({ stepId, decision }) =>
    confirmAgentStep(stepId, decision)
  )
  // 会话与消息持久化在迭代 3 接入，当前返回空集
  handle(IPC_CHANNELS.agent.conversations, agentConversationsSchema, () => [])
  handle(IPC_CHANNELS.agent.messages, agentMessagesSchema, () => [])
  handle(IPC_CHANNELS.agent.task, agentTaskSchema, ({ taskId }) => ({
    task: agentRepo.getTask(taskId),
    steps: agentRepo.listSteps(taskId)
  }))
}
