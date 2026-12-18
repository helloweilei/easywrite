import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { getActiveModel, getModelById } from '../db/model.repo'
import * as agentRepo from '../db/agent.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'
import * as conversationRepo from '../db/conversation.repo'
import * as libraryRepo from '../db/library.repo'
import {
  collectLibraryReferences,
  describeLibraryReferences,
  type LibraryReferenceNote
} from './library-reference'
import { extractLibraryReferenceIds } from '@shared/agent-reference-token'
import {
  collectReferencedChapterOrders,
  collectSelectionReferences,
  describeAgentTargets,
  parseAgentTargets,
  selectChapterContent,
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
  buildProtocolInstruction,
  buildProtocolToolDefinitions,
  extractJsonStringField,
  FINISH_TOOL_NAME,
  isProtocolTextTool,
  isToolsUnsupportedError,
  looksLikeToolCallLeak,
  nativeTurn,
  normalizeTurn,
  reactTurn,
  stripProtocolMarkup,
  TEXT_OUTPUT_TOOL_NAME,
  tryParseDsmlToolCalls,
  tryParseJsonToolCall,
  tryParseXmlToolCalls,
  type AgentModelTurn,
  type ParsedToolCall
} from './protocol'
import type { AgentMessage, ToolArgsDelta } from '../llm/client'
import { PROPOSAL_TOOL_NAME } from '@shared/types'
import { CHOICE_TOOL_NAME } from '@shared/choice'
import { cancelPendingChoices } from './tools/choice-tool'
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
// 「只输出文本、既没调用工具也没结束」的提醒次数：模型常先说明再行动，
// 一次就判失败会让任务停在计划阶段；给两次机会，仍未调用 finish 则任务失败
const MAX_MISSING_FINISH_RETRIES = 2
// finish 未携带文本时补在正文末尾的固定收尾语
const FINISH_NOTICE = '当前任务已完成。'

/** 进行中的任务：taskId -> AbortController，供 agent.stop 中止 */
const registry = new Map<string, AbortController>()

/** 挂起等待确认的步骤：stepId -> 所属任务与唤醒函数 */
const pendingConfirms = new Map<
  string,
  { taskId: string; resolve: (decision: AgentConfirmDecision) => void }
>()

/** 中止指定任务：触发 fetch abort，并唤醒其挂起的确认（按拒绝处理）与选项等待（按取消处理）避免任务卡死 */
export function stopAgentTask(taskId: string): void {
  cancelPendingChoices(taskId)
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
  /** 指定本次任务使用的模型配置；缺省使用当前默认模型 */
  modelId?: string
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
 * 章节序号按展示口径（1 起）匹配，正文读取失败的章节继续按无正文处理。
 */
function buildBookSnapshot(projectId: string, goal: string): BookSnapshot {
  const orders = new Set(collectReferencedChapterOrders(goal))
  const chapters = selectChapterContent(chapterRepo.listChapters(projectId), orders, (chapterId) => {
    try {
      return chapterRepo.getChapter(chapterId).content
    } catch (err) {
      console.warn('[agent] 读取章节正文失败，按无正文继续', chapterId, err)
      return undefined
    }
  })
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
  book: BookSnapshot | null,
  goal: string,
  provided?: AgentTarget[]
): { targets: AgentTarget[]; lines: string[] } {
  if (!book) return { targets: [], lines: [] }
  try {
    const targets = provided?.length ? provided : parseAgentTargets(goal, book)
    return { targets, lines: describeAgentTargets(targets, book) }
  } catch (err) {
    console.warn('[agent] 解析 @ 引用失败，按无引用继续', err)
    return { targets: [], lines: [] }
  }
}

/** 构建书籍快照：读取失败时降级为空（引用解析与原文采集都不阻塞任务） */
function loadBookSnapshot(projectId: string, goal: string): BookSnapshot | null {
  try {
    return buildBookSnapshot(projectId, goal)
  } catch (err) {
    console.warn('[agent] 读取书籍快照失败，按无引用继续', err)
    return null
  }
}

/**
 * 读取用户通过 @资料:<id> 引用的资料库笔记（全局域与项目域都可用）。
 * 单篇读取失败或已在回收站时跳过，避免一条失效引用阻塞任务。
 */
function loadLibraryReferences(goal: string): LibraryReferenceNote[] {
  const notes: LibraryReferenceNote[] = []
  for (const noteId of extractLibraryReferenceIds(goal)) {
    try {
      const note = libraryRepo.getNote(noteId)
      if (note.deletedAt) continue
      notes.push({ id: note.id, title: note.title, content: note.content })
    } catch {
      // 笔记不存在或已被彻底删除：忽略该引用
    }
  }
  return notes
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

  // 先确认模型可用：未配置模型时不建会话、不建任务，避免留下空任务与空会话；
  // 用户在输入框下方选择了模型时按所选配置执行，否则回退默认模型
  const model = input.modelId ? getModelById(input.modelId) : getActiveModel()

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
  // 引用解析与原文采集共用一份书籍快照：@选段 的正文同时用于提示词与消息留档；
  // 资料库引用独立于作品，全局向导与项目会话都支持
  const book = scope === 'project' && projectId ? loadBookSnapshot(projectId, goal) : null
  const libraryNotes = loadLibraryReferences(goal)
  const references = [
    ...(book ? collectSelectionReferences(goal, book) : []),
    ...collectLibraryReferences(goal, libraryNotes)
  ]
  conversationRepo.appendMessage({
    conversationId: conversation.id,
    role: 'user',
    content: goal,
    references
  })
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
  // 协议工具（text_output / finish）两种模式同源：native 追加进 tools，react 写进协议说明
  const toolsWithProtocol = [...tools, ...buildProtocolToolDefinitions()]
  const { lines: targetLines } =
    scope === 'project' && projectId
      ? resolveTargets(book, goal, input.targets)
      : { lines: [] }
  const libraryLines = describeLibraryReferences(libraryNotes)
  const businessPrompt =
    scope === 'global' || !projectId
      ? buildGlobalWizardPrompt(libraryLines)
      : // 任务涉及角色（点名角色、人设/起名类需求）时自动追加「角色起名」技巧
        appendAutoNamingGuidance(
          buildAgentSystemPrompt(projectId, targetLines, libraryLines),
          projectId,
          goal
        )

  /**
   * 系统提示按模式注入协议说明：业务提示只讲业务规则，
   * 降级时整体重建，避免同一上下文里同时存在 native 与 react 两套输出约定。
   */
  const buildSystemMessage = (currentMode: 'native' | 'react'): AgentMessage => ({
    role: 'system',
    content: [
      readOnly ? `${businessPrompt}\n\n${ASK_MODE_GUARD}` : businessPrompt,
      buildProtocolInstruction(currentMode, tools)
    ].join('\n\n')
  })
  const messages: AgentMessage[] = [
    buildSystemMessage('native'),
    // 上下文顺序：系统提示 -> 历史轮次 -> 本轮输入
    ...historyMessages,
    { role: 'user', content: goal }
  ]

  // 全局域预算更小：只有方案卡一个工具，多轮循环没有收益
  const maxSteps = scope === 'global' ? GLOBAL_MAX_STEPS : MAX_STEPS

  // 首次采用原生工具调用；端点不支持时降级为文本 ReAct，并回写任务 mode
  let mode: 'native' | 'react' = 'native'
  let stepCount = 0
  /** 未知工具回喂上限：避免模型反复调用不存在的工具 */
  let invalidToolRetries = 0
  /** 有输出但未结束的提醒上限：结构性判断，不看措辞 */
  let missingFinishRetries = 0
  /** 空轮重试上限：端点偶发空响应不应直接判失败 */
  let emptyRetries = 0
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

      // 流式阶段的文本分流：
      // - native：content 是决策说明（走思考区）；text_output / finish 的 arguments 分片
      //   边到边增量解析 text 字段，走正文区
      // - react：整段 JSON 里抽取 thought（说明）与 text（正文），工具调用参数不展示
      const STREAM_TAIL_HOLD = 16
      let thoughtBuffer = ''
      let thoughtBroadcast = 0
      // 推理模型的 reasoning_content 单独累积：它与决策说明一起构成历史里的思考过程
      let reasoningBuffer = ''
      let reactRaw = ''
      let answerBroadcast = 0
      let leakSuppressed = false
      // native 下每个 tool_call 已广播的正文长度，按 index 记录避免重复
      const nativeAnswerLengths = new Map<number, number>()

      /** 正文增量：react 单序列可直接按总长度切片 */
      const broadcastAnswer = (text: string): void => {
        if (text.length <= answerBroadcast) return
        broadcast(IPC_EVENTS.agentDelta, {
          taskId: task.id,
          delta: text.slice(answerBroadcast)
        })
        answerBroadcast = text.length
      }

      /** 决策说明增量：与正文分区展示，避免两类文本混在一起 */
      const pushThought = (text: string): void => {
        if (text.length <= thoughtBroadcast) return
        broadcast(IPC_EVENTS.agentThinking, {
          taskId: task.id,
          delta: text.slice(thoughtBroadcast)
        })
        thoughtBroadcast = text.length
      }
      const onDelta = (delta: string): void => {
        if (!delta) return
        if (mode === 'native') {
          // 说明文本同样做泄漏抑制，避免把伪标记当过程说明展示
          thoughtBuffer += delta
          if (looksLikeToolCallLeak(thoughtBuffer)) {
            leakSuppressed = true
            return
          }
          pushThought(thoughtBuffer.slice(0, Math.max(0, thoughtBuffer.length - STREAM_TAIL_HOLD)))
          return
        }

        reactRaw += delta
        // 只有协议工具的 text 参数才算正文，业务工具参数里的 text 不能播出去
        if (isProtocolTextTool(reactRaw)) {
          const text = extractJsonStringField(reactRaw, 'text')
          if (text !== null) {
            broadcastAnswer(text.slice(0, Math.max(0, text.length - STREAM_TAIL_HOLD)))
          }
        }
        const thought = extractJsonStringField(reactRaw, 'thought')
        if (thought !== null) pushThought(thought)
      }

      // native：工具参数分片到达即解析 text 字段，做到正文逐字展示
      const onToolArgsDelta = (delta: ToolArgsDelta): void => {
        if (delta.name !== TEXT_OUTPUT_TOOL_NAME && delta.name !== FINISH_TOOL_NAME) return
        const text = extractJsonStringField(delta.arguments, 'text')
        if (text === null) return
        const shown = nativeAnswerLengths.get(delta.index) ?? 0
        if (text.length <= shown) return
        broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: text.slice(shown) })
        nativeAnswerLengths.set(delta.index, text.length)
      }

      // 推理模型的思考过程单独广播，和正文/工具输出分开渲染
      const onReasoning = (delta: string): void => {
        if (!delta) return
        reasoningBuffer += delta
        broadcast(IPC_EVENTS.agentThinking, { taskId: task.id, delta })
      }

      let modelTurn: AgentModelTurn
      try {
        modelTurn =
          mode === 'native'
            ? await nativeTurn(
                model,
                messages,
                toolsWithProtocol,
                controller.signal,
                onDelta,
                onReasoning,
                onToolArgsDelta
              )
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
          // 整体重建系统提示：只保留业务规则与 react 协议，不再叠加第二套输出约定
          messages[0] = buildSystemMessage('react')
          continue
        }
        throw err
      }

      // 补齐被暂缓的尾部：说明与正文各自补到完整长度
      if (mode === 'native') {
        if (!leakSuppressed && thoughtBuffer.length > thoughtBroadcast) pushThought(thoughtBuffer)
      } else {
        if (isProtocolTextTool(reactRaw)) {
          const text = extractJsonStringField(reactRaw, 'text')
          if (text !== null) broadcastAnswer(text)
        }
        const thought = extractJsonStringField(reactRaw, 'thought')
        if (thought !== null) pushThought(thought)
      }

      // 异常格式的最后一道防线：部分模型把调用写成文本（JSON / XML / DSML 伪标记）而非走协议。
      // 只在完全没有工具调用时尝试还原，避免把正常答复误判成调用
      if (modelTurn.toolCalls.length === 0) {
        const recovered =
          tryParseJsonToolCall(modelTurn.content) ??
          tryParseDsmlToolCalls(modelTurn.content) ??
          tryParseXmlToolCalls(modelTurn.content)
        if (recovered) modelTurn = recovered
      }

      // 一轮输出归一化：协议工具被剥离，未知工具既不执行也不结束
      const turn = normalizeTurn(
        modelTurn,
        (name) => getTool(name, scope, { readOnly }) !== undefined
      )

      // 思考过程与决策说明合并落库（thinking 角色）：刷新/切换会话后按统一格式回看。
      // 说明被兜底提升为正文时只记 reasoning，避免同一段话在历史里出现两次。
      const thought = stripProtocolMarkup(turn.thought).trim()
      const thoughtPromoted = !turn.text && Boolean(thought) && turn.finished
      const thinking = [reasoningBuffer.trim(), leakSuppressed || thoughtPromoted ? '' : thought]
        .filter(Boolean)
        .join('\n\n')
      if (thinking) {
        conversationRepo.appendMessage({
          conversationId: conversation.id,
          role: 'thinking',
          content: thinking
        })
      }

      // 本轮通过 text_output / finish 产出的正文统一落库：流式已展示，这里保证刷新后可回看
      if (turn.text) persistReply(turn.text)

      // 未知工具：既不执行也不结束，回喂可用工具列表；同一任务只纠正一次
      if (turn.invalidTools.length > 0 && !turn.finished) {
        if (invalidToolRetries >= 1) {
          throw new Error(`模型反复调用不存在的工具（${turn.invalidTools.join('、')}），请重试`)
        }
        invalidToolRetries += 1
        messages.push({
          role: 'assistant',
          // 没有说明时给空串而非 null：不带 tool_calls 的 assistant 消息 content 不能为 null
          content: stripProtocolMarkup(turn.thought) || ''
        })
        messages.push({
          role: 'user',
          content: `不存在工具「${turn.invalidTools.join('、')}」。请只使用可用工具列表中的工具；任务完成时先用 ${TEXT_OUTPUT_TOOL_NAME} 输出一两句收尾总结，再调用 ${FINISH_TOOL_NAME} 结束。`
        })
        continue
      }

      // 本轮既没有业务工具也没有 finish：模型只输出了文本（常见于「先说明、下一步再调用」）。
      // 不按措辞判断是否完成，只按结构提醒调用 finish；finish 是任务唯一的正常终点，
      // 连续提醒仍未调用就判失败，不会在没有 finish 的情况下把任务标记为完成。
      if (turn.toolCalls.length === 0 && !turn.finished) {
        const visible = (turn.text || turn.thought).trim()
        if (!visible) {
          // 端点偶发空响应不应直接判失败：重试一次，仍空才明确报错
          if (emptyRetries >= 1) throw new Error('模型没有返回任何内容，请重试')
          emptyRetries += 1
          messages.push({
            role: 'user',
            content: `请继续：需要数据就调用相应工具；任务已完成就先用 ${TEXT_OUTPUT_TOOL_NAME} 输出一两句收尾总结（完成了什么、结果在哪里），再调用 ${FINISH_TOOL_NAME} 结束。`
          })
          continue
        }
        if (missingFinishRetries >= MAX_MISSING_FINISH_RETRIES) {
          throw new Error(
            `模型连续 ${MAX_MISSING_FINISH_RETRIES} 次没有调用 ${FINISH_TOOL_NAME} 结束任务，请重试`
          )
        }
        missingFinishRetries += 1
        messages.push({
          role: 'assistant',
          content: stripProtocolMarkup(visible) || ''
        })
        messages.push({
          role: 'user',
          content: turn.text
            ? `如果已经通过 ${TEXT_OUTPUT_TOOL_NAME} 完成了结论的输出，可直接调用 ${FINISH_TOOL_NAME} 结束（${FINISH_TOOL_NAME} 的 text 参数始终可选）；如需继续，先调用相应工具。`
            : `请调用 ${TEXT_OUTPUT_TOOL_NAME} 输出给用户的完整答复，再调用 ${FINISH_TOOL_NAME} 结束（${FINISH_TOOL_NAME} 的 text 参数始终可选）；如需数据，先调用相应工具。`
        })
        continue
      }

      if (turn.toolCalls.length > 0) {
        // 有实际工具动作即视为进展：重置「连续只说不做」的计数
        missingFinishRetries = 0
        emptyRetries = 0
        // 记录本轮 assistant 消息（native 带 tool_calls 供协议层回传；协议工具不在这里，不回传）
        messages.push({
          role: 'assistant',
          // 原生消息只回传工具调用，不回传说明文本：模型看到自己写过「接下来做 X」，
          // 容易认为 X 已经做过而停下；说明已通过思考区展示并单独落库
          content: mode === 'native' ? null : turn.thought || null,
          ...(mode === 'native'
            ? {
                tool_calls: turn.toolCalls.map(toClientToolCall)
              }
            : {})
        })
      }

      // 逐个执行工具调用
      for (const call of turn.toolCalls) {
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
        // 方案卡与选项卡要原样存档才能还原成卡片：摘要化会截断长字段，导致历史里的卡片缺内容
        const persistSummary =
          (call.name === PROPOSAL_TOOL_NAME || call.name === CHOICE_TOOL_NAME) && fullResult
            ? fullResult
            : resultText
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

      // finish 调用即结束，与是否携带参数无关：正文已在上方统一落库；
      // 模型把答复写在说明里、没走 text_output 时补播到正文区，避免用户只看到思考过程
      if (turn.finished) {
        if (!turn.text && turn.thought) {
          broadcast(IPC_EVENTS.agentDelta, { taskId: task.id, delta: turn.thought })
          persistReply(turn.thought)
        }
        // finish 没有携带文本时固定补一句完成提示：正文区不会在收尾处戛然而止
        if (!turn.finishText) {
          broadcast(IPC_EVENTS.agentDelta, {
            taskId: task.id,
            delta: turn.text ? `\n\n${FINISH_NOTICE}` : FINISH_NOTICE
          })
          persistReply(FINISH_NOTICE)
        }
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
