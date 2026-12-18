import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { PROPOSAL_TOOL_NAME } from '@shared/types'
import {
  CHOICE_TOOL_NAME,
  normalizeUserChoice,
  parseUserChoiceResult,
  userChoiceInputSchema,
  type UserChoiceAnswer,
  type UserChoicePrompt,
  type UserChoiceResult
} from '@shared/choice'
import type {
  AgentConfirmDecision,
  AgentMode,
  AgentStep,
  AgentTaskStatus,
  Conversation,
  ConversationMessage,
  ConversationScope,
  ModelConfig,
  ProposalCard
} from '@shared/types'
import { useAppStore } from '@renderer/store/app'
import { toast } from '@renderer/store/toast'
import { unwrap } from '@renderer/lib/ipc'
import type { ConfirmPayload } from '../ConfirmDiffCard'
import { parseProposalCard } from '../proposal'
import type { SessionChoiceStatus, SessionItem } from '../session-item'
import { appendStreamText, appendToolStream } from '../stream-items'

// Agent 多会话状态：按「域」分组（全局向导 / 每个项目各一组），
// 每组内部是多 tab 时间线，互不覆盖；主进程事件带 taskId 路由到对应 tab，
// 因此多个会话（甚至跨域）可以同时运行、来回切换而不串消息。

/** 一个会话 tab 的完整状态 */
export interface AgentTab {
  /** 本地唯一 key；新建未落库的会话 conversationId 为空 */
  key: string
  conversationId: string | null
  title: string
  items: SessionItem[]
  draft: string
  taskId: string | null
  status: AgentTaskStatus | null
  error: string | null
  /** 确认卡：同一时刻一个 tab 最多一个待确认步骤 */
  confirm: ConfirmPayload | null
  /** 正在从主进程读取历史消息 */
  loading: boolean
  /** 运行模式：craft 可修改作品，ask 只读问答（禁止任何修改） */
  mode: AgentMode
  /** 本会话选择的模型配置 id；null 表示跟随默认模型 */
  modelId: string | null
  /** 输入区引用 token -> 原文：仅在本次会话内使用，供 chip 悬停展示 */
  referenceTexts: Record<string, string>
}

/** 一个域下的会话组：全局域与每个项目各一套，切换域只换显示 */
interface ScopeGroup {
  tabs: AgentTab[]
  activeKey: string
}

/** 历史会话列表：按域分段展示（E2） */
export interface ConversationHistory {
  project: Conversation[]
  global: Conversation[]
}

interface AgentTaskEvent {
  taskId: string
  conversationId: string
  status: AgentTaskStatus
  steps: number
  error: string | null
}

interface AgentStepEvent {
  taskId: string
  step: AgentStep
}

interface AgentDeltaEvent {
  taskId: string
  delta: string
}

interface AgentThinkingEvent {
  taskId: string
  delta: string
}

interface AgentToolStreamEvent {
  taskId: string
  stepId: string
  delta: string
}

/** 待渲染的流式片段：正文 / 思考按 tab 聚合，工具输出按步骤聚合 */
type BufferedStream =
  | { kind: 'answer' | 'thinking'; scopeKey: string; tabKey: string; text: string }
  | { kind: 'tool'; scopeKey: string; tabKey: string; stepId: string; text: string }

const DEFAULT_TITLE = '新对话'
const TITLE_MAX = 24
/** 同时打开的会话上限：超出时挤掉最早的非活动 tab */
const MAX_TABS = 8
/** 全局域在分组表里的键；项目域用 `project:<id>`，保证切换作品时不互相覆盖 */
const GLOBAL_SCOPE_KEY = 'global'

function projectScopeKey(projectId: string): string {
  return `project:${projectId}`
}

/** 由首条用户输入生成 tab 标题，与主进程的会话标题口径一致 */
function titleFromGoal(goal: string): string {
  const text = goal.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, TITLE_MAX) : DEFAULT_TITLE
}

/** 宽容解析工具入参 JSON：历史留痕与实时步骤共用，解析失败时保留原文便于排查 */
function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { raw: parsed }
  } catch {
    return { raw }
  }
}

/** 把 user.choice 参数还原成界面可渲染的问题与选项；不合法时返回 null（按普通步骤展示） */
function parseChoicePrompt(args: Record<string, unknown>): UserChoicePrompt | null {
  const parsed = userChoiceInputSchema.safeParse(args)
  return parsed.success ? normalizeUserChoice(parsed.data) : null
}

/** 工具结果 -> 选项卡片最终状态（未作答/null 都视为已取消） */
function toChoiceOutcome(result: UserChoiceResult | null): {
  status: SessionChoiceStatus
  answer?: UserChoiceAnswer
} {
  if (!result?.answered) return { status: 'cancelled' }
  return {
    status: 'answered',
    answer: {
      optionId: result.optionId,
      label: result.label,
      ...(result.text ? { text: result.text } : {})
    }
  }
}

export function createBlankTab(): AgentTab {
  return {
    key: crypto.randomUUID(),
    conversationId: null,
    title: DEFAULT_TITLE,
    items: [],
    draft: '',
    taskId: null,
    status: null,
    error: null,
    confirm: null,
    loading: false,
    // 默认 Craft：与旧行为一致，用户可切到 Ask 只读问答
    mode: 'craft',
    modelId: null,
    referenceTexts: {}
  }
}

function createGroup(): ScopeGroup {
  const tab = createBlankTab()
  return { tabs: [tab], activeKey: tab.key }
}

/**
 * tool 消息 -> 步骤卡片数据。
 * 新记录带有工具名、分类与入参，直接还原成与实时一致的 ToolCallCard；
 * 旧记录（缺参数）退化成一行留痕，避免历史里出现空白卡片。
 * 全局向导的方案卡转成卡片项，回看时仍然是可操作的方案卡。
 */
function toToolItem(message: ConversationMessage, seq: number): SessionItem {
  const result = message.toolResults?.[0]
  const call = message.toolCalls?.[0]
  const tool = result?.tool ?? call?.name
  const rawArguments = result?.arguments ?? call?.arguments
  const summary = result?.summary ?? message.content

  if (tool === PROPOSAL_TOOL_NAME) {
    const card = parseProposalCard(summary)
    if (card) return { kind: 'proposal', id: message.id, card }
  }

  // 选项卡片：历史里只有工具名、入参与结果，用同一套 schema 还原问题与最终选择
  if (tool === CHOICE_TOOL_NAME && rawArguments) {
    const prompt = parseChoicePrompt(parseToolArguments(rawArguments))
    if (prompt) {
      return {
        kind: 'choice',
        id: message.id,
        stepId: message.id,
        taskId: '',
        prompt,
        ...toChoiceOutcome(parseUserChoiceResult(summary))
      }
    }
  }

  if (!tool || !rawArguments) {
    return {
      kind: 'tool',
      id: message.id,
      tool: tool ?? null,
      ok: result?.ok ?? true,
      content: summary
    }
  }

  const args = parseToolArguments(rawArguments)

  const step: AgentStep = {
    id: message.id,
    // 历史步骤不参与任务级操作，taskId/seq 只用于满足卡片结构
    taskId: '',
    seq,
    tool,
    category: result?.category ?? 'read',
    arguments: args,
    result: summary,
    status: result?.ok === false ? 'failed' : 'success',
    startedAt: message.createdAt,
    finishedAt: message.createdAt
  }
  return { kind: 'step', id: message.id, step }
}

/** 持久化消息 -> 面板时间线条目 */
function toSessionItems(messages: ConversationMessage[]): SessionItem[] {
  const items: SessionItem[] = []
  messages.forEach((message, index) => {
    if (message.role === 'tool') {
      items.push(toToolItem(message, index))
      return
    }
    if (message.role === 'thinking') {
      // 连续思考与实时流一致合并成一个块，避免重试轮次在历史里散成多个折叠框
      const previous = items[items.length - 1]
      if (previous?.kind === 'thinking') {
        items[items.length - 1] = {
          ...previous,
          content: `${previous.content}\n\n${message.content}`
        }
        return
      }
      items.push({ kind: 'thinking', id: message.id, content: message.content })
      return
    }
    items.push({
      kind: 'message',
      id: message.id,
      role: message.role,
      content: message.content,
      references: message.references
    })
  })
  return items
}

export function useAgentTabs() {
  const projectId = useAppStore((s) => s.projectId)
  // 面板当前展示的域：默认跟随是否有作品，也可由用户在历史菜单里主动切到全局
  const [domain, setDomain] = useState<ConversationScope>(projectId ? 'project' : 'global')
  const [groups, setGroups] = useState<Record<string, ScopeGroup>>({})
  const [history, setHistory] = useState<ConversationHistory>({ project: [], global: [] })
  const [sending, setSending] = useState(false)
  /** 是否已配置模型：null 表示尚未探测（不显示提示，避免闪烁） */
  const [hasModel, setHasModel] = useState<boolean | null>(null)
  /** 已配置的模型列表：供输入框下方的模型选择器使用 */
  const [models, setModels] = useState<ModelConfig[]>([])

  const scopeKey = domain === 'global' || !projectId ? GLOBAL_SCOPE_KEY : projectScopeKey(projectId)
  const group = groups[scopeKey]
  const tabs = group?.tabs ?? []
  const activeKey = group?.activeKey ?? ''
  const activeTab = tabs.find((tab) => tab.key === activeKey) ?? tabs[0]

  // 事件回调运行在订阅闭包里，统一通过 ref 读取最新状态
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId
  const domainRef = useRef(domain)
  domainRef.current = domain
  const scopeKeyRef = useRef(scopeKey)
  scopeKeyRef.current = scopeKey
  const groupsRef = useRef(groups)
  groupsRef.current = groups
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  /** taskId -> 所属 tab：未带 conversationId 的 delta/step 事件靠它路由 */
  const taskRef = useRef(new Map<string, { scopeKey: string; tabKey: string }>())
  /** 刚发出、尚未拿到会话 id 的 tab：新会话的首个任务事件据此认领 */
  const pendingRef = useRef<{ scopeKey: string; tabKey: string } | null>(null)

  const updateGroup = useCallback(
    (key: string, updater: (group: ScopeGroup) => ScopeGroup): void => {
      setGroups((prev) => {
        const current = prev[key]
        if (!current) return prev
        return { ...prev, [key]: updater(current) }
      })
    },
    []
  )

  const updateTab = useCallback(
    (key: string, tabKey: string, updater: (tab: AgentTab) => AgentTab): void => {
      updateGroup(key, (current) => ({
        ...current,
        tabs: current.tabs.map((tab) => (tab.key === tabKey ? updater(tab) : tab))
      }))
    },
    [updateGroup]
  )

  const setActiveKey = useCallback((tabKey: string): void => {
    const key = scopeKeyRef.current
    updateGroup(key, (current) => ({ ...current, activeKey: tabKey }))
  }, [updateGroup])

  /** 同时刷新两段历史（有项目时历史菜单要分组展示「本项目 / 全局」） */
  const refreshHistory = useCallback(async (): Promise<void> => {
    const currentProject = projectIdRef.current
    const [projectList, globalList] = await Promise.all([
      currentProject
        ? window.api.agent
            .conversations({ scope: 'project', projectId: currentProject })
            .then(unwrap)
            .catch(() => [] as Conversation[])
        : Promise.resolve([] as Conversation[]),
      window.api.agent
        .conversations({ scope: 'global' })
        .then(unwrap)
        .catch(() => [] as Conversation[])
    ])
    setHistory({ project: projectList, global: globalList })
  }, [])

  /** 重新读取模型配置：设置页修改模型名称/增删后，回到面板或展开选择器时刷新 */
  const refreshModels = useCallback(async (): Promise<ModelConfig[]> => {
    try {
      const list = unwrap(await window.api.model.list())
      setModels(list)
      setHasModel(list.length > 0)
      return list
    } catch {
      // 探测失败按「有模型」处理，让主进程给出真实报错
      return []
    }
  }, [])

  // 探测模型配置：未配置时输入框上方提示并拦截发送（A4）；窗口重新获得焦点时刷新
  useEffect(() => {
    void refreshModels()
    const onFocus = (): void => void refreshModels()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshModels])

  // 切换域（含切换作品）：确保该域有一套 tab，并在首次进入时回填最近一次会话
  useEffect(() => {
    const key = scopeKey
    const currentProject = projectId
    setGroups((prev) => (prev[key] ? prev : { ...prev, [key]: createGroup() }))

    let cancelled = false
    void (async () => {
      try {
        const [projectList, globalList] = await Promise.all([
          currentProject
            ? window.api.agent
                .conversations({ scope: 'project', projectId: currentProject })
                .then(unwrap)
                .catch(() => [] as Conversation[])
            : Promise.resolve([] as Conversation[]),
          window.api.agent
            .conversations({ scope: 'global' })
            .then(unwrap)
            .catch(() => [] as Conversation[])
        ])
        if (cancelled) return
        setHistory({ project: projectList, global: globalList })

        const latest = (key === GLOBAL_SCOPE_KEY ? globalList : projectList)[0]
        if (!latest) return
        const messages = unwrap(await window.api.agent.messages(latest.id))
        if (cancelled) return
        // 仅当该组还是空白 tab 时回填，避免覆盖用户已打开的会话
        setGroups((prev) => {
          const current = prev[key]
          if (!current) return prev
          const blank = current.tabs.find((tab) => !tab.conversationId && tab.items.length === 0)
          if (!blank) return prev
          return {
            ...prev,
            [key]: {
              ...current,
              tabs: current.tabs.map((tab) =>
                tab.key === blank.key
                  ? {
                      ...tab,
                      conversationId: latest.id,
                      title: latest.title,
                      items: toSessionItems(messages),
                      error: null
                    }
                  : tab
              )
            }
          }
        })
      } catch {
        // 历史回填失败时保持空白会话，用户仍可主动打开历史
      }
    })()
    return () => {
      cancelled = true
    }
  }, [scopeKey, projectId])

  // 切换作品：面板自动切到该项目的会话；返回首页则回到全局域（A5）
  useEffect(() => {
    setDomain(projectId ? 'project' : 'global')
    taskRef.current.clear()
    pendingRef.current = null
  }, [projectId])

  /**
   * 把事件路由到对应 tab：taskId 映射 -> conversationId 匹配 -> 刚发送的 tab -> 当前 tab。
   * 跨域事件也走同一套映射，保证后台任务不会把内容塞进当前正在看的会话。
   */
  const locate = useCallback(
    (taskId: string, conversationId?: string): { scopeKey: string; tabKey: string } => {
      const mapped = taskRef.current.get(taskId)
      if (mapped) {
        const group = groupsRef.current[mapped.scopeKey]
        if (group?.tabs.some((tab) => tab.key === mapped.tabKey)) return mapped
      }
      if (conversationId) {
        for (const [key, current] of Object.entries(groupsRef.current)) {
          const matched = current.tabs.find((tab) => tab.conversationId === conversationId)
          if (matched) return { scopeKey: key, tabKey: matched.key }
        }
      }
      const pending = pendingRef.current
      if (pending) {
        const current = groupsRef.current[pending.scopeKey]
        if (current?.tabs.some((tab) => tab.key === pending.tabKey)) return pending
      }
      return { scopeKey: scopeKeyRef.current, tabKey: activeTabRef.current?.key ?? '' }
    },
    []
  )

  /**
   * 流式缓冲：模型每几十毫秒就推一段增量，逐段 setState 会让 Markdown 反复整段重排。
   * 这里按 ~50ms 合并同一 tab 的正文 / 思考 / 工具输出再一次性渲染，流式观感更顺滑；
   * step/task/confirm 事件到达前先 flush，保证「正文 → 步骤卡片」的顺序不变。
   */
  const streamBufferRef = useRef(new Map<string, BufferedStream>())
  const deltaTimerRef = useRef<number | null>(null)

  const flushDeltas = useCallback((): void => {
    if (deltaTimerRef.current !== null) {
      window.clearTimeout(deltaTimerRef.current)
      deltaTimerRef.current = null
    }
    const buffered = streamBufferRef.current
    if (buffered.size === 0) return
    streamBufferRef.current = new Map()
    for (const entry of buffered.values()) {
      updateTab(entry.scopeKey, entry.tabKey, (tab) =>
        entry.kind === 'tool'
          ? { ...tab, items: appendToolStream(tab.items, entry.stepId, entry.text) }
          : { ...tab, items: appendStreamText(tab.items, entry.kind, entry.text) }
      )
    }
  }, [updateTab])

  const scheduleFlush = useCallback((): void => {
    if (deltaTimerRef.current !== null) return
    deltaTimerRef.current = window.setTimeout(flushDeltas, 50)
  }, [flushDeltas])

  const queueStream = useCallback(
    (
      target: { scopeKey: string; tabKey: string },
      kind: 'answer' | 'thinking',
      text: string
    ): void => {
      const key = `${target.scopeKey}|${target.tabKey}|${kind}`
      const existing = streamBufferRef.current.get(key)
      streamBufferRef.current.set(key, {
        kind,
        scopeKey: target.scopeKey,
        tabKey: target.tabKey,
        text: (existing?.text ?? '') + text
      })
      scheduleFlush()
    },
    [scheduleFlush]
  )

  const queueToolStream = useCallback(
    (target: { scopeKey: string; tabKey: string }, stepId: string, text: string): void => {
      const key = `${target.scopeKey}|${target.tabKey}|tool:${stepId}`
      const existing = streamBufferRef.current.get(key)
      streamBufferRef.current.set(key, {
        kind: 'tool',
        scopeKey: target.scopeKey,
        tabKey: target.tabKey,
        stepId,
        text: (existing?.text ?? '') + text
      })
      scheduleFlush()
    },
    [scheduleFlush]
  )

  useEffect(() => {
    const offDelta = window.api.events.on(IPC_EVENTS.agentDelta, (payload) => {
      const { taskId, delta } = payload as AgentDeltaEvent
      if (!delta) return
      const target = locate(taskId)
      if (!target.tabKey) return
      queueStream(target, 'answer', delta)
    })

    const offThinking = window.api.events.on(IPC_EVENTS.agentThinking, (payload) => {
      const { taskId, delta } = payload as AgentThinkingEvent
      if (!delta) return
      const target = locate(taskId)
      if (!target.tabKey) return
      queueStream(target, 'thinking', delta)
    })

    const offToolStream = window.api.events.on(IPC_EVENTS.agentToolStream, (payload) => {
      const { taskId, stepId, delta } = payload as AgentToolStreamEvent
      if (!delta) return
      const target = locate(taskId)
      if (!target.tabKey) return
      queueToolStream(target, stepId, delta)
    })

    const offStep = window.api.events.on(IPC_EVENTS.agentStep, (payload) => {
      // 先落盘已缓冲的正文，避免步骤卡片插到刚流式出来的文字前面
      flushDeltas()
      const { taskId, step } = payload as AgentStepEvent
      const target = locate(taskId)
      if (!target.tabKey) return
      // 方案卡：完成后转成卡片项，避免把结构化 JSON 当工具结果铺在消息区
      const proposal =
        step.tool === PROPOSAL_TOOL_NAME && step.status === 'success'
          ? parseProposalCard(step.result)
          : null
      updateTab(target.scopeKey, target.tabKey, (tab) => {
        // 选项卡片：开始执行时用入参还原问题与选项占位，完成后按工具结果更新为已作答/已取消
        if (step.tool === CHOICE_TOOL_NAME) {
          const prompt = parseChoicePrompt(step.arguments)
          if (prompt) {
            const isRunning = step.status === 'running'
            const existing = tab.items.find(
              (item) => item.kind === 'choice' && item.stepId === step.id
            )
            const withoutStep = tab.items.filter(
              (item) => !(item.kind === 'step' && item.id === step.id)
            )
            if (isRunning) {
              if (existing) return { ...tab, items: withoutStep }
              return {
                ...tab,
                items: [
                  ...withoutStep,
                  {
                    kind: 'choice',
                    id: step.id,
                    stepId: step.id,
                    taskId: step.taskId,
                    prompt,
                    status: 'pending'
                  }
                ]
              }
            }
            const outcome = toChoiceOutcome(parseUserChoiceResult(step.result))
            if (existing) {
              return {
                ...tab,
                items: withoutStep.map((item) =>
                  item.kind === 'choice' && item.stepId === step.id
                    ? { ...item, prompt, taskId: step.taskId, ...outcome }
                    : item
                )
              }
            }
            return {
              ...tab,
              items: [
                ...withoutStep,
                {
                  kind: 'choice',
                  id: step.id,
                  stepId: step.id,
                  taskId: step.taskId,
                  prompt,
                  ...outcome
                }
              ]
            }
          }
        }
        if (proposal) {
          const withoutStep = tab.items.filter(
            (item) => !(item.kind === 'step' && item.id === step.id)
          )
          return {
            ...tab,
            items: [...withoutStep, { kind: 'proposal', id: step.id, card: proposal }]
          }
        }
        const exists = tab.items.some((item) => item.kind === 'step' && item.id === step.id)
        return {
          ...tab,
          items: exists
            ? tab.items.map((item) =>
                item.kind === 'step' && item.id === step.id ? { ...item, step } : item
              )
            : [...tab.items, { kind: 'step', id: step.id, step }]
        }
      })
    })

    const offTask = window.api.events.on(IPC_EVENTS.agentTask, (payload) => {
      // 任务状态变化（尤其 done）前先把缓冲正文刷出去，避免最后一段文字丢失
      flushDeltas()
      const event = payload as AgentTaskEvent
      const target = locate(event.taskId, event.conversationId)
      if (!target.tabKey) return
      taskRef.current.set(event.taskId, target)
      // 会话 id 已认领，后续事件走映射即可
      if (pendingRef.current?.tabKey === target.tabKey) pendingRef.current = null
      updateTab(target.scopeKey, target.tabKey, (tab) => ({
        ...tab,
        // 首次发送由主进程建会话，会话 id 从这里回填，后续消息才能续接
        conversationId: event.conversationId || tab.conversationId,
        taskId: event.taskId,
        status: event.status,
        // 新一轮任务开始（pending/running）即隐藏上一轮残留的错误提示
        error:
          event.status === 'failed' && event.error
            ? event.error
            : event.status === 'pending' || event.status === 'running'
              ? null
              : tab.error
      }))
      if (event.status === 'done' || event.status === 'failed' || event.status === 'cancelled') {
        void refreshHistory()
      }
    })

    const offConfirm = window.api.events.on(IPC_EVENTS.agentConfirm, (payload) => {
      flushDeltas()
      const confirm = payload as ConfirmPayload
      const target = locate(confirm.taskId)
      if (!target.tabKey) return
      updateTab(target.scopeKey, target.tabKey, (tab) => ({ ...tab, confirm }))
    })

    return () => {
      offDelta()
      offThinking()
      offToolStream()
      offStep()
      offTask()
      offConfirm()
      if (deltaTimerRef.current !== null) window.clearTimeout(deltaTimerRef.current)
    }
  }, [locate, updateTab, refreshHistory, flushDeltas, queueStream, queueToolStream])

  /**
   * 发送：按当前域派生 scope。
   * 全局域不传 projectId、不解析 @ 引用；未配置模型时原地报错并拦截，不产生空会话。
   * appendUser=false 用于「重试」：复用上一条用户消息，不再追加重复气泡。
   */
  const send = useCallback(
    async (goal: string, options?: { appendUser?: boolean }): Promise<void> => {
      const tab = activeTabRef.current
      const key = scopeKeyRef.current
      if (!tab) return

      // 重新发送/重试立即隐藏上一轮的错误提示，不必等模型列表加载完成
      updateTab(key, tab.key, (current) => (current.error ? { ...current, error: null } : current))

      // 发送前刷新模型列表：既校验是否已配置，也据最新列表解析本次要用的模型
      let listedModels: ModelConfig[] | null = null
      try {
        listedModels = unwrap(await window.api.model.list())
        setModels(listedModels)
        setHasModel(listedModels.length > 0)
      } catch {
        // 模型列表读取失败按「已配置」处理，由主进程给出具体报错
      }
      if (listedModels && listedModels.length === 0) {
        updateTab(key, tab.key, (current) => ({
          ...current,
          error: '尚未配置模型，请先在「设置」中添加模型'
        }))
        return
      }

      // 所选模型已被删除时回退默认模型（不传 modelId 由主进程取默认配置）；
      // 列表读取失败时保留所选 id，由主进程校验
      const hasSelectedModel =
        Boolean(tab.modelId) &&
        (listedModels === null || listedModels.some((item) => item.id === tab.modelId))
      const selectedModelId = hasSelectedModel ? (tab.modelId ?? undefined) : undefined

      const appendUser = options?.appendUser ?? true
      // 本次输入里仍在使用的引用原文：先挂到本地消息上，发送后还能悬停查看
      const references = Object.entries(tab.referenceTexts)
        .filter(([token]) => goal.includes(token))
        .map(([token, text]) => ({ token, text }))
      pendingRef.current = { scopeKey: key, tabKey: tab.key }
      updateTab(key, tab.key, (current) => ({
        ...current,
        items:
          appendUser || current.items.length === 0
            ? [
                ...current.items,
                {
                  kind: 'message',
                  id: crypto.randomUUID(),
                  role: 'user',
                  content: goal,
                  references
                }
              ]
            : current.items,
        error: null,
        title: current.title === DEFAULT_TITLE ? titleFromGoal(goal) : current.title
      }))

      // 未打开作品时一律走全局域，避免把任务挂到不存在的项目上
      const currentProject = projectIdRef.current
      const scope: ConversationScope =
        domainRef.current === 'project' && currentProject ? 'project' : 'global'

      setSending(true)
      try {
        unwrap(
          await window.api.agent.send({
            scope,
            ...(scope === 'project' && currentProject ? { projectId: currentProject } : {}),
            goal,
            conversationId: tab.conversationId ?? undefined,
            // 模式随会话保存：Ask 只读任务由主进程过滤掉全部写/删除工具
            mode: tab.mode,
            // 按输入框下方选择的模型执行；未选择时省略，由主进程使用默认模型
            ...(selectedModelId ? { modelId: selectedModelId } : {})
          })
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(key, tab.key, (current) => ({ ...current, error: message }))
      } finally {
        setSending(false)
      }
    },
    [updateTab]
  )

  /** 重试上一条用户消息：失败后原地重发，不追加重复气泡（D7） */
  const retry = useCallback(async (): Promise<void> => {
    const tab = activeTabRef.current
    if (!tab) return
    const lastUser = [...tab.items].reverse().find((item) => item.kind === 'message' && item.role === 'user')
    if (!lastUser || lastUser.kind !== 'message') return
    await send(lastUser.content, { appendUser: false })
  }, [send])

  /** 切换当前会话的运行模式：Ask 只读问答 / Craft 可修改（写操作仍需确认） */
  const setMode = useCallback(
    (mode: AgentMode): void => {
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      updateTab(key, tab.key, (current) => ({ ...current, mode }))
    },
    [updateTab]
  )

  /** 切换当前会话使用的模型配置：随 tab 保存，发送时带上 modelId */
  const setModelId = useCallback(
    (modelId: string): void => {
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      updateTab(key, tab.key, (current) => ({ ...current, modelId }))
    },
    [updateTab]
  )

  const setDraft = useCallback(
    (value: string): void => {
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      updateTab(key, tab.key, (current) => ({ ...current, draft: value }))
    },
    [updateTab]
  )

  /** 记录引用 token 对应的原文：输入区 chip 悬停时展示，不写入消息（消息的原文由主进程落库） */
  const rememberReferences = useCallback(
    (texts: Record<string, string>): void => {
      if (Object.keys(texts).length === 0) return
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      updateTab(key, tab.key, (current) => ({
        ...current,
        referenceTexts: { ...current.referenceTexts, ...texts }
      }))
    },
    [updateTab]
  )

  const stop = useCallback(async (): Promise<void> => {
    const tab = activeTabRef.current
    if (!tab?.taskId) return
    try {
      unwrap(await window.api.agent.stop({ taskId: tab.taskId }))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      updateTab(scopeKeyRef.current, tab.key, (current) => ({ ...current, error: message }))
    }
  }, [updateTab])

  const decide = useCallback(
    async (decision: AgentConfirmDecision): Promise<void> => {
      const tab = activeTabRef.current
      const confirm = tab?.confirm
      if (!tab || !confirm) return
      const key = scopeKeyRef.current
      updateTab(key, tab.key, (current) => ({ ...current, confirm: null }))
      try {
        unwrap(
          await window.api.agent.confirm({ taskId: confirm.taskId, stepId: confirm.stepId, decision })
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(key, tab.key, (current) => ({ ...current, error: message }))
      }
    },
    [updateTab]
  )

  /**
   * 提交选项卡片的选择：成功后立即把卡片标成已选（步骤完成事件随后会再确认一次）。
   * 历史会话里的卡片没有 taskId，不可作答；失败抛错交给卡片提示。
   */
  /**
   * 取消选项卡片：直接停止当前任务（与停止按钮同一路径），卡片置为已取消。
   * 历史会话里的卡片没有 taskId，不可操作。
   */
  const cancelChoice = useCallback(
    async (stepId: string): Promise<void> => {
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      const item = tab.items.find((entry) => entry.kind === 'choice' && entry.stepId === stepId)
      if (!item || item.kind !== 'choice' || !item.taskId) return
      unwrap(await window.api.agent.stop({ taskId: item.taskId }))
      updateTab(key, tab.key, (current) => ({
        ...current,
        items: current.items.map((entry) =>
          entry.kind === 'choice' && entry.stepId === stepId && entry.status === 'pending'
            ? { ...entry, status: 'cancelled' }
            : entry
        )
      }))
    },
    [updateTab]
  )

  const choose = useCallback(
    async (stepId: string, optionId: string, text?: string): Promise<void> => {
      const key = scopeKeyRef.current
      const tab = activeTabRef.current
      if (!tab) return
      const item = tab.items.find((entry) => entry.kind === 'choice' && entry.stepId === stepId)
      if (!item || item.kind !== 'choice') return
      if (!item.taskId) throw new Error('该选项来自历史会话，无法再作答')
      const answer = unwrap(
        await window.api.agent.choose({ taskId: item.taskId, stepId, optionId, text })
      )
      updateTab(key, tab.key, (current) => ({
        ...current,
        items: current.items.map((entry) =>
          entry.kind === 'choice' && entry.stepId === stepId
            ? { ...entry, status: 'answered', answer }
            : entry
        )
      }))
    },
    [updateTab]
  )

  /**
   * 打开历史会话：已打开则切过去，否则复用该域的空白 tab 或新增 tab。
   * 全局会话可以在打开作品的情况下回看，此时面板切到全局域（仍是向导模式）。
   */
  const openConversation = useCallback(
    async (conversation: Conversation): Promise<void> => {
      if (conversation.scope === 'project' && !conversation.projectId) return
      const targetKey =
        conversation.scope === 'global'
          ? GLOBAL_SCOPE_KEY
          : projectScopeKey(conversation.projectId as string)

      setDomain(conversation.scope)

      // 目标组可能尚未创建：先在本地算出目标组（UUID 只生成一次）再整体写回，
      // 避免在 setState 的 updater 里产生副作用，导致 tabKey 与实际写入的状态不一致
      const current = groupsRef.current[targetKey] ?? createGroup()
      const opened = current.tabs.find((tab) => tab.conversationId === conversation.id)
      const blank = opened
        ? undefined
        : current.tabs.find((tab) => !tab.conversationId && tab.items.length === 0)

      let tabKey: string
      let nextGroup: ScopeGroup
      if (opened) {
        tabKey = opened.key
        nextGroup = {
          ...current,
          activeKey: opened.key,
          // 从历史重新打开会话时隐藏上次残留的错误提示
          tabs: current.tabs.map((tab) => (tab.key === opened.key ? { ...tab, error: null } : tab))
        }
      } else if (blank) {
        tabKey = blank.key
        nextGroup = {
          ...current,
          activeKey: blank.key,
          tabs: current.tabs.map((tab) =>
            tab.key === blank.key
              ? {
                  ...tab,
                  conversationId: conversation.id,
                  title: conversation.title,
                  loading: true,
                  items: [],
                  error: null
                }
              : tab
          )
        }
      } else {
        const tab: AgentTab = {
          ...createBlankTab(),
          conversationId: conversation.id,
          title: conversation.title,
          loading: true
        }
        tabKey = tab.key
        // 超出上限时先挤掉最早的非活动 tab
        const kept =
          current.tabs.length >= MAX_TABS
            ? current.tabs.filter((item) => item.key !== current.activeKey)
            : current.tabs
        nextGroup = { tabs: [...kept, tab], activeKey: tab.key }
      }
      setGroups((prev) => ({ ...prev, [targetKey]: nextGroup }))

      try {
        const messages = unwrap(await window.api.agent.messages(conversation.id))
        updateTab(targetKey, tabKey, (tab) => ({
          ...tab,
          items: toSessionItems(messages),
          loading: false,
          error: null
        }))
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(targetKey, tabKey, (tab) => ({ ...tab, loading: false, error: message }))
      }
    },
    [updateGroup, updateTab]
  )

  const closeTab = useCallback(
    (tabKey: string): void => {
      const key = scopeKeyRef.current
      updateGroup(key, (group) => {
        const index = group.tabs.findIndex((tab) => tab.key === tabKey)
        if (index === -1) return group
        const next = group.tabs.filter((tab) => tab.key !== tabKey)
        // 关掉最后一个会话时补一个空白 tab，面板不会进入无会话状态
        if (next.length === 0) return createGroup()
        return {
          tabs: next,
          activeKey:
            tabKey === group.activeKey ? next[Math.min(index, next.length - 1)].key : group.activeKey
        }
      })
    },
    [updateGroup]
  )

  /** 新建会话：复用当前域已有的空白 tab，避免堆叠多个「新对话」 */
  const startNewConversation = useCallback((): void => {
    const key = scopeKeyRef.current
    updateGroup(key, (group) => {
      const blank = group.tabs.find(
        (tab) => !tab.conversationId && tab.items.length === 0 && !tab.loading
      )
      if (blank) {
        return {
          ...group,
          activeKey: blank.key,
          // 复用的空白 tab 可能残留「尚未配置模型」等错误，进入新会话时一并清掉
          tabs: group.tabs.map((tab) =>
            tab.key === blank.key && tab.error ? { ...tab, error: null } : tab
          )
        }
      }
      const tab = createBlankTab()
      return { tabs: [...group.tabs, tab], activeKey: tab.key }
    })
  }, [updateGroup])

  /**
   * 重命名会话：先就地更新标题，已落库的会话再同步写库并刷新历史列表。
   * 未落库的空白 tab 只改本地标题——首次发送时会由主进程按首条输入生成标题。
   */
  const renameTab = useCallback(
    async (tabKey: string, rawTitle: string): Promise<void> => {
      const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
      if (!title) return
      const key = scopeKeyRef.current
      const tab = groupsRef.current[key]?.tabs.find((item) => item.key === tabKey)
      if (!tab) return

      updateTab(key, tabKey, (current) => ({ ...current, title }))
      if (!tab.conversationId) return

      try {
        const updated = unwrap(
          await window.api.agent.renameConversation({ conversationId: tab.conversationId, title })
        )
        updateTab(key, tabKey, (current) => ({ ...current, title: updated.title }))
        await refreshHistory()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
      }
    },
    [refreshHistory, updateTab]
  )

  /** 归档会话：关闭对应 tab 并移出历史列表（归档后不可继续查看） */
  const archiveConversation = useCallback(
    async (conversationId: string): Promise<void> => {
      try {
        unwrap(await window.api.agent.archiveConversation(conversationId))
        // 会话可能属于任一域，逐个分组查找对应 tab
        setGroups((prev) => {
          const next: Record<string, ScopeGroup> = {}
          for (const [key, group] of Object.entries(prev)) {
            const target = group.tabs.find((tab) => tab.conversationId === conversationId)
            if (!target) {
              next[key] = group
              continue
            }
            const remaining = group.tabs.filter((tab) => tab.key !== target.key)
            next[key] =
              remaining.length === 0
                ? createGroup()
                : {
                    tabs: remaining,
                    activeKey:
                      group.activeKey === target.key ? remaining[0].key : group.activeKey
                  }
          }
          return next
        })
        await refreshHistory()
        toast.success('会话已归档，可在设置 → 存储管理中删除')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
      }
    },
    [refreshHistory]
  )

  const isRunning =
    activeTab?.status === 'pending' ||
    activeTab?.status === 'running' ||
    activeTab?.status === 'waiting-confirm'

  return {
    tabs,
    activeKey,
    activeTab,
    domain,
    history,
    sending,
    hasModel,
    models,
    isRunning,
    setActiveKey,
    openConversation,
    renameTab,
    archiveConversation,
    closeTab,
    startNewConversation,
    refreshHistory,
    refreshModels,
    setMode,
    setModelId,
    setDraft,
    rememberReferences,
    send,
    retry,
    stop,
    decide,
    choose,
    cancelChoice
  }
}
