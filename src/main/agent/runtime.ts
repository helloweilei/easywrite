import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { getActiveModel } from '../db/model.repo'
import * as agentRepo from '../db/agent.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'
import * as conversationRepo from '../db/conversation.repo'
import {
  collectReferencedChapterOrders,
  describeAgentTargets,
  parseAgentTargets,
  type BookSnapshot
} from './targets'
import {
  appendAutoNamingGuidance,
  buildAgentSystemPrompt,
  buildGlobalWizardPrompt
} from './context'
import { buildToolDefinitions, getTool, type AgentTool, type AgentToolContext } from './registry'
import { truncateToolResult } from './summary'
import { shouldConfirm } from './policy'
import {
  buildFinishToolDefinition,
  buildReactInstruction,
  FINISH_TOOL_NAME,
  isToolsUnsupportedError,
  looksLikeToolCallLeak,
  nativeTurn,
  reactTurn,
  tryParseDsmlToolCalls,
  tryParseJsonToolCall,
  tryParseXmlToolCalls,
  stripProtocolMarkup,
  extractStreamedFinal,
  type AgentModelTurn,
  type ParsedToolCall
} from './protocol'
import type { AgentMessage } from '../llm/client'
import { PROPOSAL_TOOL_NAME } from '@shared/types'
import { buildHistoryMessages, HISTORY_MESSAGE_LIMIT } from './history'
import type {
  AgentConfirmDecision,
  AgentMode,
  AgentTarget,
  AgentTrustScope,
  ConversationScope
} from '@shared/types'

// 单任务运行约束：默认最多 12 步；单步超时与 token 预算在后续迭代接入（先保证取消与步数上限）
const MAX_STEPS = 12
// 全局向导没有作品上下文、只有方案卡一个工具，预算收紧到 4 步，防止空转烧 token
const GLOBAL_MAX_STEPS = 4
// 标记泄漏纠正重试上限：防止「纠正 -> 再泄漏」死循环
const MAX_LEAK_RETRIES = 2
// 「回复未包含函数调用」的提醒重试上限：超过则把最后一次文本作为最终答复兜底结束。
// 显式结束约定下，不发起调用一律视为未完成——不再按措辞猜测文本是计划还是答复
const MAX_PLAN_RETRIES = 2
// 正文为空的 finish 重试上限：正文没有内容即视为未给出答复，与 answer 措辞无关
const MAX_EMPTY_FINISH_RETRIES = 1

/** 进行中的任务：taskId -> AbortController，供 agent.stop 中止 */
const registry = new Map<string, AbortController>()

/** 挂起等待确认的步骤：stepId -> 所属任务与唤醒函数 */
const pendingConfirms = new Map<
  string,
  { taskId: string; resolve: (decision: AgentConfirmDecision) => void }
>()

/** 中止指定任务：触发 fetch abort，并唤醒其挂起的确认（按拒绝处理）避免任务卡死 */
export function stopAgentTask(taskId: string): void {
  registry.get(taskId)?.abort()
  for (const [stepId, pending] of pendingConfirms) {
    if (pending.taskId === taskId) {
      pending.resolve('reject')
      pendingConfirms.delete(stepId)
    }
  }
}

/** 用户对确认卡做出决策：唤醒挂起的步骤（apply / reject / trust） */
export function confirmAgentStep(stepId: string, decision: AgentConfirmDecision): void {
  const pending = pendingConfirms.get(stepId)
  if (pending) {
    pendingConfirms.delete(stepId)
    pending.resolve(decision)
  }
}

function emitTask(
  taskId: string,
  conversationId: string,
  status: string,
  steps: number,
  error?: string | null
): void {
  // conversationId 随任务状态回传，渲染层据此把新会话挂到当前面板
  broadcast(IPC_EVENTS.agentTask, {
    taskId,
    conversationId,
    status,
    steps,
    error: error ?? null
  })
}

/**
 * 任务入参：会话可选（缺省时新建），targets 可选（渲染层已解析时直接使用）。
 * 全局域没有作品归属，projectId 缺省即视为全局向导任务。
 * mode 为 ask 时进入只读问答：不注册任何写/删除工具，并在提示词里明确禁止修改。
 */
export interface AgentRunInput {
  scope: ConversationScope
  projectId?: string | null
  goal: string
  conversationId?: string
  targets?: AgentTarget[]
  mode?: AgentMode
}

/**
 * Ask（只读）模式约束。
 * 协议层已经过滤掉写工具，这段提示用于避免模型在正文里假装「已修改/已保存」，
 * 并引导它给出可执行的改法，让用户切回 Craft 再执行。
 */
const ASK_MODE_GUARD = [
  '【只读模式 · Ask】本轮你只能阅读与回答，禁止任何修改操作：',
  '- 可用工具里没有任何写入或删除工具，不要尝试调用，也不要声称已经修改、保存或删除了内容；',
  '- 用户要求改写、调整结构或落库时，给出具体的修改建议或示例片段，并提示切回 Craft 模式执行。'
].join('\n')

/**
 * 组装解析 @ 引用所需的书籍快照。
 * 只为「被提到的章节」加载正文，避免一次任务把全书正文读进内存。
 */
function buildBookSnapshot(projectId: string, goal: string): BookSnapshot {
  const orders = new Set(collectReferencedChapterOrders(goal))
  const chapters = chapterRepo.listChapters(projectId).map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    order: chapter.order,
    ...(orders.has(chapter.order) ? { content: chapterRepo.getChapter(chapter.id).content } : {})
  }))
  const nodes = outlineRepo.getOutline(projectId).map((node) => ({
    id: node.id,
    type: node.type,
    title: node.title,
    order: node.order,
    chapterId: node.chapterId
  }))
  return { chapters, nodes }
}

/** 解析目标并生成提示行；解析失败不影响任务执行（模型仍能读到原文） */
function resolveTargets(
  projectId: string,
  goal: string,
  provided?: AgentTarget[]
): { targets: AgentTarget[]; lines: string[] } {
  try {
    const book = buildBookSnapshot(projectId, goal)
    const targets = provided?.length ? provided : parseAgentTargets(goal, book)
    return { targets, lines: describeAgentTargets(targets, book) }
  } catch (err) {
    console.warn('[agent] 解析 @ 引用失败，按无引用继续', err)
    return { targets: [], lines: [] }
  }
}

/**
 * 执行一个 Agent 任务：计划-执行循环。
 * read 工具直接执行；write/delete 走确认流程。
 * 用户消息、工具结果与最终答复写入会话表，供面板回看与切换会话。
 */
export async function runAgentTask(input: AgentRunInput): Promise<void> {
  const { goal, scope } = input
  // Ask 模式：只读问答，工具清单里不会出现写/删除工具
  const readOnly = input.mode === 'ask'
  const projectId = scope === 'project' ? (input.projectId ?? null) : null
  if (scope === 'project' && !projectId) throw new Error('项目会话缺少作品归属')

  // 先确认模型可用：未配置模型时不建会话、不建任务，避免留下空任务与空会话
  const model = getActiveModel()

  const conversation = input.conversationId
    ? conversationRepo.getConversation(input.conversationId)
    : conversationRepo.createConversation({
        scope,
        projectId,
        title: conversationRepo.deriveConversationTitle(goal)
      })
  // 会话必须属于同一域（同一作品），避免不同作品或全局会话的消息串到一起
  if (conversation.scope !== scope || conversation.projectId !== projectId) {
    throw new Error(scope === 'global' ? '会话不属于全局域' : '会话不属于当前项目')
  }

  // 续接会话：先取历史、再写入本轮输入，避免把本次输入也当成历史回喂；
  // 没有历史时模型会把「我选第三个」当成全新对话，答非所问
  const historyMessages = buildHistoryMessages(
    conversationRepo.listMessages(conversation.id, HISTORY_MESSAGE_LIMIT)
  )
  conversationRepo.appendMessage({ conversationId: conversation.id, role: 'user', content: goal })
  const task = agentRepo.createTask({
    scope,
    projectId,
    goal,
    conversationId: conversation.id
  })
  const controller = new AbortController()
  registry.set(task.id, controller)

  const emit = (status: string, steps: number, error?: string | null): void =>
    emitTask(task.id, conversation.id, status, steps, error)

  /** 最终答复落库（空文本不落，避免历史里出现空气泡） */
  const persistReply = (content: string): void => {
    if (!content.trim()) return
    conversationRepo.appendMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content
    })
  }

  // 全局域只注册方案卡工具：没有作品可读，@ 引用也无从解析；
  // Ask 模式再按 readOnly 过滤，写/删除工具连协议定义都不会下发给模型
  const tools = buildToolDefinitions(scope, { readOnly })
  // finish 工具只出现在 native 模式的 tools 参数里（react 模式用 {"final":...} 显式结束，无需它）
  const toolsWithFinish = [...tools, buildFinishToolDefinition()]
  const { lines: targetLines } =
    scope === 'project' && projectId
      ? resolveTargets(projectId, goal, input.targets)
      : { lines: [] }
  const systemPrompt =
    scope === 'global' || !projectId
      ? buildGlobalWizardPrompt()
      : // 任务涉及角色（点名角色、人设/起名类需求）时自动追加「角色起名」技巧
        appendAutoNamingGuidance(buildAgentSystemPrompt(projectId, targetLines), projectId, goal)
  const messages: AgentMessage[] = [
    {
      role: 'system',
      // Ask 模式在系统提示里再讲一遍约束：工具清单已经过滤，这里防止模型「口头修改」
      content: readOnly ? `${systemPrompt}\n\n${ASK_MODE_GUARD}` : systemPrompt
    },
    // 上下文顺序：系统提示 -> 历史轮次 -> 本轮输入
    ...historyMessages,
    { role: 'user', content: goal }
  ]

  // 全局域预算更小：只有方案卡一个工具，多轮循环没有收益
  const maxSteps = scope === 'global' ? GLOBAL_MAX_STEPS : MAX_STEPS

  // 首次采用原生工具调用；端点不支持时降级为文本 ReAct，并回写任务 mode
  let mode: 'native' | 'react' = 'native'
  let stepCount = 0
  let leakRetries = 0
  let planRetries = 0
  let emptyFinishRetries = 0
  // 任务级信任范围：用户点「本任务内信任」后置为 write，后续 write 步骤跳过确认
  let trustScope: AgentTrustScope = 'none'

  try {
    emit('running', 0)

    while (true) {
      if (controller.signal.aborted) {
        agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
        emit('cancelled', stepCount)
        return
      }
      if (stepCount >= maxSteps) {
        throw new Error(`已达单任务最大步数（${maxSteps}），请拆分为更小的任务`)
      }

      // native 模式流式泄漏抑制：伪标记（DSML 等）一旦出现即停止广播，
      // 避免 UI 把调用标记当正文流式显示。尾部暂缓广播是为覆盖跨分片的泄漏哨兵——
      // 所有哨兵模式最长为 '</tool_result>'（14 字符），缓冲 16 字符可保证已广播内容不含标记残片
      const STREAM_TAIL_HOLD = 16
      let streamed = ''
      let broadcastLength = 0
      let leakSuppressed = false
      // react 降级模式：原始输出是 JSON 协议，只有 "final" 字段的文本可以逐字展示
      let reactRaw = ''
      let reactBroadcastLength = 0
      const onDelta = (delta: string): void => {
        if (leakSuppressed) return
        if (mode === 'native') {
          streamed += delta
          if (looksLikeToolCallLeak(streamed)) {
            leakSuppressed = true
            return
          }
          const safeEnd = Math.max(0, streamed.length - STREAM_TAIL_HOLD)
          if (safeEnd > broadcastLength) {
            broadcast(IPC_EVENTS.agentDelta, {
              taskId: task.id,
              delta: streamed.slice(broadcastLength, safeEnd)
            })
            broadcastLength = safeEnd
          }
          return
        }
        // react：先确认是 {"final": ...} 的答复正文，再逐字广播；工具调用 JSON 一律不显示
        reactRaw += delta
        const partial = extractStreamedFinal(reactRaw)
        if (partial === null) return
        const safeEnd = Math.max(0, partial.length - STREAM_TAIL_HOLD)
        if (safeEnd > reactBroadcastLength) {
          broadcast(IPC_EVENTS.agentDelta, {
            taskId: task.id,
            delta: partial.slice(reactBroadcastLength, safeEnd)
          })
          reactBroadcastLength = safeEnd
        }
      }

      // 推理模型的思考过程单独广播，和正文/工具输出分开渲染
      const onReasoning = (delta: string): void => {
        if (delta) broadcast(IPC_EVENTS.agentThinking, { taskId: task.id, delta })
      }

      let turn: AgentModelTurn
      try {
        turn =
          mode === 'native'
            ? await nativeTurn(model, messages, toolsWithFinish, controller.signal, onDelta, onReasoning)
            : await reactTurn(model, messages, controller.signal, onDelta, onReasoning)
      } catch (err) {
        if (controller.signal.aborted) {
          agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
          emit('cancelled', stepCount)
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

      // 轮次结束且未泄漏：补播被暂缓的尾部，保证 UI 文本与模型完整输出一致
      if (mode === 'native' && !leakSuppressed && streamed.length > broadcastLength) {
        broadcast(IPC_EVENTS.agentDelta, {
          taskId: task.id,
          delta: streamed.slice(broadcastLength)
        })
        broadcastLength = streamed.length
      }
      // react：补齐 final 的末尾（暂缓的 STREAM_TAIL_HOLD 字符）
      if (mode === 'react') {
        const partial = extractStreamedFinal(reactRaw) ?? ''
        if (partial.length > reactBroadcastLength) {
          broadcast(IPC_EVENTS.agentDelta, {
            taskId: task.id,
            delta: partial.slice(reactBroadcastLength)
          })
          reactBroadcastLength = partial.length
        }
      }

      // 无工具调用且给出结束语 -> 任务完成
      if (turn.toolCalls.length === 0) {
        // 部分模型把调用意图当普通文本输出（{"thought":...,"tool":...} JSON 形式）而非走 tool_calls：
        // 解析成功就按真实调用继续执行，避免任务把 JSON 当最终答复提前结束
        const jsonTurn = tryParseJsonToolCall(turn.content)
        if (jsonTurn) turn = jsonTurn
      }

      if (turn.toolCalls.length === 0 && looksLikeToolCallLeak(turn.content)) {
        // 泄漏文本里往往带着完整调用意图（DSML / XML 两种伪标记形态），
        // 直接解析成真实调用执行，避免反复纠正重试后把标记垃圾当最终答复结束任务
        const dsmlTurn = tryParseDsmlToolCalls(turn.content)
        if (dsmlTurn) {
          turn = dsmlTurn
        } else {
          const xmlTurn = tryParseXmlToolCalls(turn.content)
          if (xmlTurn) turn = xmlTurn
        }
      }

      // 显式结束拆分：finish 是结束信号，answer 参数即最终答复；
      // 空 answer 视为无效结束，按「未发起调用」走提醒重试
      const finishCall = turn.toolCalls.find((c) => c.name === FINISH_TOOL_NAME)
      const finishAnswer =
        finishCall && typeof finishCall.arguments.answer === 'string'
          ? finishCall.arguments.answer.trim()
          : ''
      const businessCalls = turn.toolCalls.filter((c) => c.name !== FINISH_TOOL_NAME)

      // 降级模式只有 final 会流式展示：工具轮次里的 thought 在这里补播，
      // 否则用户只看到一连串工具卡片，不知道每步的判断依据
      if (mode === 'react' && businessCalls.length > 0) {
        const thought = turn.content.trim()
        if (thought) broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: thought })
      }

      // React 降级协议里 {"final": ...} 本身就是显式结束：直接作为最终答复，
      // 不再走「未发起调用」的纠正重试（那会白跑两轮，同一个答复还会再出现一次）
      if (mode === 'react' && businessCalls.length === 0 && !finishAnswer) {
        const reactFinal = (extractStreamedFinal(turn.content) ?? '').trim()
        if (reactFinal) {
          const rest = reactFinal.slice(reactBroadcastLength)
          if (rest) broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: rest })
          reactBroadcastLength = reactFinal.length
          messages.push({ role: 'assistant', content: reactFinal })
          persistReply(reactFinal)
          break
        }
      }

      if (businessCalls.length === 0 && !finishAnswer) {
        // 模型可能把内部工具调用标记当文本输出（DSML 伪标记等）而非真正发起调用，
        // 检测到时回喂纠正提示重试，避免把标记垃圾当作最终答复、任务就此「异常终止」
        if (looksLikeToolCallLeak(turn.content) && leakRetries < MAX_LEAK_RETRIES) {
          leakRetries += 1
          // 回灌剥离后的文本而非原文：大块 <tool_result> 等标记反复注入上下文，
          // 会让模型把标记当成「上下文里的正常格式」继续模仿，且迅速撑爆上下文
          messages.push({
            role: 'assistant',
            content: stripProtocolMarkup(turn.content) || '（上一条回复为无效标记文本，已省略）'
          })
          messages.push({
            role: 'user',
            content:
              '你的上一条回复包含了工具协议标记文本（工具调用或工具结果），这是不允许的。工具执行结果由系统返回，不要自行生成或复述；需要数据时请通过函数调用发起；任务完成时请调用 task.finish 工具给出最终答复。不要输出任何标记。'
          })
          continue
        }
        // 根因约定：不发起函数调用一律视为任务未完成，提醒其继续调用或用 task.finish 显式结束。
        // 不按措辞猜测「是计划还是答复」——计划性表述枚举不完，措辞判断必然漏判
        if (planRetries < MAX_PLAN_RETRIES) {
          planRetries += 1
          // 同样剥离协议标记再回灌：此分支的文本也可能混有 <system> 等伪造块
          messages.push({
            role: 'assistant',
            content: stripProtocolMarkup(turn.content) || '（上一条回复无有效内容，已省略）'
          })
          messages.push({
            role: 'user',
            content:
              '你的回复未包含函数调用，任务不会因此结束。如需继续，请立即发起下一步工具调用；如这就是给用户的答复，请把答复写在正文里并调用 task.finish（answer 只写一句收尾即可）。'
          })
          continue
        }
        // 重试耗尽仍带标记：剥离后取剩余正文兜底；若整段都是标记则判定失败，
        // 宁可明确报错也不把协议垃圾当最终答复展示
        const finalContent = looksLikeToolCallLeak(turn.content)
          ? stripProtocolMarkup(turn.content)
          : turn.content
        if (!finalContent && looksLikeToolCallLeak(turn.content)) {
          throw new Error('模型多次输出协议标记文本，未能给出有效答复，请重试或换个说法')
        }
        if (mode === 'react' && finalContent) {
          // 已流式显示过的前缀不重复补发，避免答案接在自身后面
          const rest =
            finalContent.length > reactBroadcastLength ? finalContent.slice(reactBroadcastLength) : ''
          if (rest) broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: rest })
        }
        messages.push({ role: 'assistant', content: finalContent || null })
        persistReply(finalContent)
        break
      }

      if (businessCalls.length > 0) {
        // 记录本轮 assistant 消息（native 模式带上 tool_calls 供协议层回传；finish 不回传，它不是业务调用）
        messages.push({
          role: 'assistant',
          content: turn.content || null,
          ...(mode === 'native'
            ? {
                tool_calls: businessCalls.map(toClientToolCall)
              }
            : {})
        })
        // 这一步的决策说明也写入会话：刷新后仍能按「说明 → 工具卡片」的顺序回看
        const narration = (looksLikeToolCallLeak(turn.content)
          ? stripProtocolMarkup(turn.content)
          : turn.content
        ).trim()
        if (narration) {
          conversationRepo.appendMessage({
            conversationId: conversation.id,
            role: 'assistant',
            content: narration
          })
        }
      }

      // 逐个执行工具调用
      for (const call of businessCalls) {
        stepCount += 1
        if (stepCount > maxSteps) {
          throw new Error(`已达单任务最大步数（${maxSteps}），请拆分为更小的任务`)
        }
        if (controller.signal.aborted) {
          agentRepo.updateTask(task.id, { status: 'cancelled', finishedAt: new Date().toISOString() })
          emit('cancelled', stepCount)
          return
        }

        // 提前定位工具：分类用于步骤打标签；未知、跨域或只读模式下被禁用的工具按读类型兜底，
        // 执行时 executeCall 会因为拿不到工具而返回「工具不可用」，不会真正落库
        const tool = getTool(call.name, scope, { readOnly })
        const step = agentRepo.createStep({
          taskId: task.id,
          seq: stepCount,
          tool: call.name,
          category: tool?.category ?? 'read',
          args: call.arguments
        })
        emit('running', stepCount)
        broadcast(IPC_EVENTS.agentStep, { taskId: task.id, step })

        const { resultText, fullResult, status, trustScope: nextTrust } = await executeCall(
          task.id,
          projectId ?? '',
          trustScope,
          tool,
          step.id,
          controller.signal,
          call
        )
        trustScope = nextTrust
        // 完整结果落库（审计与回看），回喂模型的是截断摘要
        const finished = agentRepo.finishStep(step.id, fullResult ?? resultText, status)
        broadcast(IPC_EVENTS.agentStep, { taskId: task.id, step: finished })

        messages.push({ role: 'tool', tool_call_id: call.id, content: resultText })
        // 方案卡要原样存档才能还原成卡片：摘要化会截断长字段，导致历史里的卡片缺内容
        const persistSummary =
          call.name === PROPOSAL_TOOL_NAME && fullResult ? fullResult : resultText
        // 工具留痕写入会话：刷新后仍能看到「这一步做了什么、结果如何」
        conversationRepo.appendMessage({
          conversationId: conversation.id,
          role: 'tool',
          content: resultText,
          // 记下工具名、分类与入参，历史回看时才能还原成与实时一致的步骤卡片
          toolResults: [
            {
              toolCallId: call.id,
              tool: call.name,
              category: tool?.category ?? 'read',
              // 会话消息里存 JSON 字符串，历史回看时再解析成对象
              arguments: JSON.stringify(call.arguments),
              ok: status === 'success',
              summary: persistSummary
            }
          ]
        })
      }

      if (finishAnswer) {
        // 答复以正文为准：正文为空即没有实际答复，不把 answer 当作答复展示，
        // 无论 answer 写的是中文收尾语、英文单词还是其他内容都一样判定
        const bodyText = (
          mode === 'native' ? streamed : (extractStreamedFinal(reactRaw) ?? '')
        ).trim()
        if (!bodyText) {
          if (emptyFinishRetries < MAX_EMPTY_FINISH_RETRIES) {
            emptyFinishRetries += 1
            messages.push({
              role: 'user',
              content:
                '你上一条回复只调用了 task.finish，正文为空，用户看不到任何实际答复。请把完整答复直接写在正文里（会实时展示），answer 只写一句收尾；写完后再调用 task.finish。'
            })
            continue
          }
          throw new Error('模型没有在正文中返回实际答复，请重试')
        }
        messages.push({ role: 'assistant', content: bodyText })
        persistReply(bodyText)
        break
      }
    }

    agentRepo.updateTask(task.id, { status: 'done', finishedAt: new Date().toISOString() })
    emit('done', stepCount)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[agent:${task.id}] 任务失败`, err)
    agentRepo.updateTask(task.id, {
      status: 'failed',
      error: message,
      finishedAt: new Date().toISOString()
    })
    emit('failed', stepCount, message)
  } finally {
    registry.delete(task.id)
  }
}

/** ParsedToolCall -> 协议层消息里的 tool_calls 结构（arguments 序列化回 JSON 字符串） */
function toClientToolCall(call: ParsedToolCall): { id: string; name: string; arguments: string } {
  return { id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) }
}

/** 执行单个工具调用，返回给模型的摘要文本、落库用完整结果、步骤状态与执行后的信任范围 */
async function executeCall(
  taskId: string,
  projectId: string,
  trustScope: AgentTrustScope,
  tool: AgentTool<unknown> | undefined,
  stepId: string,
  signal: AbortSignal,
  call: ParsedToolCall
): Promise<{
  resultText: string
  fullResult: string | null
  status: 'success' | 'failed' | 'skipped'
  trustScope: AgentTrustScope
}> {
  const fail = (resultText: string, status: 'failed' | 'skipped' = 'failed') => ({
    resultText,
    fullResult: null,
    status,
    trustScope
  })

  if (!tool) {
    return fail(`错误：不存在工具「${call.name}」，请从可用工具列表中选择。`)
  }

  const ctx: AgentToolContext = {
    projectId,
    taskId,
    stepId,
    signal,
    recordChange: (change) => agentRepo.recordChange({ taskId, ...change })
  }
  // 只有声明 stream 的工具才注入流式输出通道，增量广播给对应步骤卡片
  if (tool.stream) {
    ctx.emitStream = (delta) => {
      if (delta) broadcast(IPC_EVENTS.agentToolStream, { taskId, stepId, delta })
    }
  }

  try {
    const input = tool.inputSchema.parse(call.arguments)

    // 风险判定：read 直接执行；write 依信任；delete 始终确认
    if (shouldConfirm(tool.risk, trustScope)) {
      const preview = tool.preview ? await tool.preview(input, ctx) : null
      agentRepo.updateTask(taskId, { status: 'waiting-confirm' })
      broadcast(IPC_EVENTS.agentConfirm, {
        taskId,
        stepId,
        tool: tool.name,
        risk: tool.risk,
        preview
      })
      // 挂起等待用户决策（agent.confirm 到达后唤醒）
      const decision = await new Promise<AgentConfirmDecision>((resolve) => {
        pendingConfirms.set(stepId, { taskId, resolve })
      })
      agentRepo.updateTask(taskId, { status: 'running' })

      if (decision === 'reject') {
        return fail('用户拒绝执行该操作，请调整方案或停止。', 'skipped')
      }
      if (decision === 'trust') {
        trustScope = 'write'
        agentRepo.updateTask(taskId, { trustScope: 'write' })
      }
      // apply / trust 均继续执行
    }

    const raw = await tool.run(input, ctx)
    return {
      resultText: truncateToolResult(raw),
      fullResult: raw === undefined ? null : JSON.stringify(raw, null, 2),
      status: 'success',
      trustScope
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail(`工具「${call.name}」执行失败：${message}`)
  }
}
