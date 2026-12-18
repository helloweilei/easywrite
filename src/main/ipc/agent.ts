import { IPC_CHANNELS } from '@shared/ipc-channels'
import {
  agentArchivedListSchema,
  agentChooseSchema,
  agentConfirmSchema,
  agentConversationSchema,
  agentConversationsSchema,
  agentMessagesSchema,
  agentRenameConversationSchema,
  agentSendSchema,
  agentStopSchema,
  agentTaskSchema
} from '@shared/ipc-schema'
import * as agentRepo from '../db/agent.repo'
import * as conversationRepo from '../db/conversation.repo'
import { confirmAgentStep, runAgentTask, stopAgentTask } from '../agent/runtime'
import { resolveUserChoice } from '../agent/tools/choice-tool'
import { handle } from './shared'

/** Agent IPC：任务下发/停止、写操作确认、会话与消息读取、任务详情 */
export function registerAgentHandlers(): void {
  // 后台流式执行：立即返回，进度经 agent:delta / agent:step / agent:task 事件推送；
  // conversationId 缺省时由运行时新建会话，并通过 agent:task 事件回传
  handle(
    IPC_CHANNELS.agent.send,
    agentSendSchema,
    ({ scope, projectId, conversationId, goal, targets, mode, modelId }) => {
      void runAgentTask({
        scope,
        projectId,
        goal,
        conversationId,
        targets,
        mode,
        modelId
      }).catch((err) => {
        console.error('[agent] 任务启动失败', err)
      })
    }
  )
  handle(IPC_CHANNELS.agent.stop, agentStopSchema, ({ taskId }) => stopAgentTask(taskId))
  // 确认决策：唤醒运行时里挂起等待确认的写步骤
  handle(IPC_CHANNELS.agent.confirm, agentConfirmSchema, ({ stepId, decision }) =>
    confirmAgentStep(stepId, decision)
  )
  // 选项选择：唤醒 user.choice 挂起的步骤，返回用户选择作为卡片最终状态
  handle(
    IPC_CHANNELS.agent.choose,
    agentChooseSchema,
    ({ taskId, stepId, optionId, text }) => resolveUserChoice(stepId, taskId, optionId, text)
  )
  handle(IPC_CHANNELS.agent.conversations, agentConversationsSchema, ({ scope, projectId }) =>
    conversationRepo.listConversations({ scope, projectId })
  )
  handle(IPC_CHANNELS.agent.messages, agentMessagesSchema, ({ conversationId }) =>
    conversationRepo.listMessages(conversationId)
  )
  handle(IPC_CHANNELS.agent.task, agentTaskSchema, ({ taskId }) => ({
    task: agentRepo.getTask(taskId),
    steps: agentRepo.listSteps(taskId)
  }))
  // 重命名只改标题，返回更新后的会话供渲染进程同步 tab 与历史列表
  handle(
    IPC_CHANNELS.agent.renameConversation,
    agentRenameConversationSchema,
    ({ conversationId, title }) => conversationRepo.renameConversation(conversationId, title)
  )
  // 归档后会话退出历史列表；彻底删除会连同消息、任务、步骤一起清理
  handle(IPC_CHANNELS.agent.archiveConversation, agentConversationSchema, ({ conversationId }) =>
    conversationRepo.archiveConversation(conversationId)
  )
  handle(IPC_CHANNELS.agent.archivedConversations, agentArchivedListSchema, () =>
    conversationRepo.listArchivedConversations()
  )
  handle(IPC_CHANNELS.agent.removeConversation, agentConversationSchema, ({ conversationId }) =>
    conversationRepo.deleteConversation(conversationId)
  )
  handle(IPC_CHANNELS.agent.clearArchivedConversations, agentArchivedListSchema, () =>
    conversationRepo.deleteArchivedConversations()
  )
}
