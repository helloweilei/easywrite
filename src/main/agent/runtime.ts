import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { getActiveModel } from '../db/model.repo'
import * as agentRepo from '../db/agent.repo'
import { buildAgentSystemPrompt } from './context'
import { buildToolDefinitions, getTool, type AgentTool, type AgentToolContext } from './registry'
import { truncateToolResult } from './summary'
import { shouldConfirm } from './policy'
import {
  buildReactInstruction,
  isToolsUnsupportedError,
  looksLikeToolCallLeak,
  looksLikeUnfinishedPlan,
  nativeTurn,
  reactTurn,
  type AgentModelTurn,
  type ParsedToolCall
} from './protocol'
import type { AgentMessage } from '../llm/client'
import type { AgentTrustScope } from '@shared/types'

// 单任务运行约束：默认最多 12 步；单步超时与 token 预算在后续迭代接入（先保证取消与步数上限）
const MAX_STEPS = 12
// 标记泄漏纠正重试上限：防止「纠正 -> 再泄漏」死循环
const MAX_LEAK_RETRIES = 2
// 「只说计划不发起调用」的纠正重试上限：超过则把最后一次文本作为最终答复结束
const MAX_PLAN_RETRIES = 2

/** 进行中的任务：taskId -> AbortController，供 agent.stop 中止 */
const registry = new Map<string, AbortController>()

/** 中止指定任务：会触发 fetch abort，运行时捕获后把任务标记为 cancelled */
export function stopAgentTask(taskId: string): void {
  registry.get(taskId)?.abort()
}

function emitTask(taskId: string, status: string, steps: number, error?: string | null): void {
  broadcast(IPC_EVENTS.agentTask, { taskId, status, steps, error: error ?? null })
}

/**
 * 执行一个 Agent 任务：计划-执行循环。
 * read 工具直接执行；write/delete 走确认流程（迭代 1 未注册写工具，分支预留）。
 * 工具入参校验失败或执行异常时，把错误文本回喂模型让其自我修正，并继续循环。
 */
export async function runAgentTask(projectId: string, goal: string): Promise<void> {
  const task = agentRepo.createTask({ projectId, goal })
  const controller = new AbortController()
  registry.set(task.id, controller)

  const model = getActiveModel()
  const tools = buildToolDefinitions()
  const messages: AgentMessage[] = [
    { role: 'system', content: buildAgentSystemPrompt(projectId) },
    { role: 'user', content: goal }
  ]

  // 首次采用原生工具调用；端点不支持时降级为文本 ReAct，并回写任务 mode
  let mode: 'native' | 'react' = 'native'
  let stepCount = 0
  let leakRetries = 0
  let planRetries = 0

  try {
    emitTask(task.id, 'running', 0)

    while (true) {
      if (controller.signal.aborted) {
        agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
        emitTask(task.id, 'cancelled', stepCount)
        return
      }
      if (stepCount >= MAX_STEPS) {
        throw new Error(`已达单任务最大步数（${MAX_STEPS}），请拆分为更小的任务`)
      }

      // 原生模式流式转发助手文字；react 模式输出 JSON 流，不逐字转发（解析出 final 后再广播）
      const onDelta = (delta: string): void => {
        if (mode === 'native') broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta })
      }

      let turn: AgentModelTurn
      try {
        turn =
          mode === 'native'
            ? await nativeTurn(model, messages, tools, controller.signal, onDelta)
            : await reactTurn(model, messages, controller.signal, onDelta)
      } catch (err) {
        if (controller.signal.aborted) {
          agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
          emitTask(task.id, 'cancelled', stepCount)
          return
        }
        // 原生模式首次调用即报 400/404，判定端点不支持 tools，降级并重试当前轮
        if (mode === 'native' && isToolsUnsupportedError(err)) {
          mode = 'react'
          agentRepo.updateTask(task.id, { mode: 'react' })
          messages[0].content = `${messages[0].content ?? ''}\n\n${buildReactInstruction(tools)}`
          continue
        }
        throw err
      }

      // 无工具调用且给出结束语 -> 任务完成
      if (turn.toolCalls.length === 0) {
        // 模型可能把内部工具调用标记当文本输出（DSML 伪标记等）而非真正发起调用，
        // 检测到时回喂纠正提示重试，避免把标记垃圾当作最终答复、任务就此「异常终止」
        if (looksLikeToolCallLeak(turn.content) && leakRetries < MAX_LEAK_RETRIES) {
          leakRetries += 1
          messages.push({ role: 'assistant', content: turn.content })
          messages.push({
            role: 'user',
            content:
              '你的上一条回复包含了无效的工具调用标记文本。需要使用工具时请通过函数调用发起；若已可回答，请直接用简体中文给出最终答复，不要输出任何标记。'
          })
          continue
        }
        // 模型只说出下一步计划却未发起调用（如「我需要补读关键字段再作答」）：
        // 回喂提醒让其真正发起函数调用，避免任务在数据不足时提前结束
        if (looksLikeUnfinishedPlan(turn.content) && planRetries < MAX_PLAN_RETRIES) {
          planRetries += 1
          messages.push({ role: 'assistant', content: turn.content })
          messages.push({
            role: 'user',
            content:
              '如果你还需要读取或查询数据才能回答，请现在直接通过函数调用发起下一步工具调用；如果信息已足够，请直接给出完整的最终答复。'
          })
          continue
        }
        if (mode === 'react' && turn.content) {
          broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: turn.content })
        }
        messages.push({ role: 'assistant', content: turn.content || null })
        break
      }

      // 记录本轮 assistant 消息（native 模式带上 tool_calls 供协议层回传）
      messages.push({
        role: 'assistant',
        content: turn.content || null,
        ...(mode === 'native'
          ? {
              tool_calls: turn.toolCalls.map(toClientToolCall)
            }
          : {})
      })

      // 逐个执行工具调用
      for (const call of turn.toolCalls) {
        stepCount += 1
        if (stepCount > MAX_STEPS) {
          throw new Error(`已达单任务最大步数（${MAX_STEPS}），请拆分为更小的任务`)
        }
        if (controller.signal.aborted) {
          agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
          emitTask(task.id, 'cancelled', stepCount)
          return
        }

        // 提前定位工具：分类用于步骤打标签；未知工具按读类型兜底
        const tool = getTool(call.name)
        const step = agentRepo.createStep({
          taskId: task.id,
          seq: stepCount,
          tool: call.name,
          category: tool?.category ?? 'read',
          args: call.arguments
        })
        emitTask(task.id, 'running', stepCount)
        broadcast(IPC_EVENTS.agentStep, { taskId: task.id, step })

        const { resultText, fullResult, status } = await executeCall(
          task.id,
          projectId,
          task.trustScope,
          tool,
          call
        )
        // 完整结果落库（审计与回看），回喂模型的是截断摘要
        const finished = agentRepo.finishStep(step.id, fullResult ?? resultText, status)
        broadcast(IPC_EVENTS.agentStep, { taskId: task.id, step: finished })

        messages.push({ role: 'tool', tool_call_id: call.id, content: resultText })
      }
    }

    agentRepo.updateTask(task.id, { status: 'done', finishedAt: new Date().toISOString() })
    emitTask(task.id, 'done', stepCount)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[agent:${task.id}] 任务失败`, err)
    agentRepo.updateTask(task.id, {
      status: 'failed',
      error: message,
      finishedAt: new Date().toISOString()
    })
    emitTask(task.id, 'failed', stepCount, message)
  } finally {
    registry.delete(task.id)
  }
}

/** ParsedToolCall -> 协议层消息里的 tool_calls 结构（arguments 序列化回 JSON 字符串） */
function toClientToolCall(call: ParsedToolCall): { id: string; name: string; arguments: string } {
  return { id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) }
}

/** 执行单个工具调用，返回给模型的摘要文本、落库用完整结果与步骤状态 */
async function executeCall(
  taskId: string,
  projectId: string,
  trustScope: AgentTrustScope,
  tool: AgentTool<unknown> | undefined,
  call: ParsedToolCall
): Promise<{ resultText: string; fullResult: string | null; status: 'success' | 'failed' | 'skipped' }> {
  if (!tool) {
    return {
      resultText: `错误：不存在工具「${call.name}」，请从可用工具列表中选择。`,
      fullResult: null,
      status: 'failed'
    }
  }

  const ctx: AgentToolContext = {
    projectId,
    taskId,
    recordChange: (change) => agentRepo.recordChange({ taskId, ...change })
  }

  try {
    const input = tool.inputSchema.parse(call.arguments)

    // 写/删除工具需确认（迭代 1 未注册，分支预留；迭代 2 接入 agent:confirm 挂起）
    if (shouldConfirm(tool.risk, trustScope)) {
      return {
        resultText: `工具「${call.name}」属于写入/删除操作，需要用户确认，该交互将在下一迭代接入。`,
        fullResult: null,
        status: 'skipped'
      }
    }

    const raw = await tool.run(input, ctx)
    return {
      resultText: truncateToolResult(raw),
      fullResult: raw === undefined ? null : JSON.stringify(raw, null, 2),
      status: 'success'
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      resultText: `工具「${call.name}」执行失败：${message}`,
      fullResult: null,
      status: 'failed'
    }
  }
}
