import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type {
  AgentConfirmDecision,
  AgentStep,
  AgentTaskStatus,
  Conversation,
  ConversationMessage
} from '@shared/types'
import { useAppStore } from '@renderer/store/app'
import { toast } from '@renderer/store/toast'
import { unwrap } from '@renderer/lib/ipc'
import type { ConfirmPayload } from '../ConfirmDiffCard'

// Agent 多会话状态：每个 tab 拥有独立的时间线、草稿、任务与确认卡。
// 主进程事件带 taskId（部分带 conversationId），据此把增量路由到对应 tab，
// 因此多个会话可以同时运行、来回切换而不串消息。

export type SessionItem =
  | { kind: 'message'; id: string; role: 'user' | 'assistant'; content: string }
  | { kind: 'step'; id: string; step: AgentStep }
  /** 历史里的工具留痕：只有工具名与结果摘要，没有实时步骤的完整入参 */
  | { kind: 'tool'; id: string; tool: string | null; ok: boolean; content: string }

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

const DEFAULT_TITLE = '新对话'
const TITLE_MAX = 24
/** 同时打开的会话上限：超出时挤掉最早的非活动 tab */
const MAX_TABS = 8

/** 由首条用户输入生成 tab 标题，与主进程的会话标题口径一致 */
function titleFromGoal(goal: string): string {
  const text = goal.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, TITLE_MAX) : DEFAULT_TITLE
}

/**
 * tool 消息 -> 步骤卡片数据。
 * 新记录带有工具名、分类与入参，直接还原成与实时一致的 ToolCallCard；
 * 旧记录（缺参数）退化成一行留痕，避免历史里出现空白卡片。
 */
function toToolItem(message: ConversationMessage, seq: number): SessionItem {
  const result = message.toolResults?.[0]
  const call = message.toolCalls?.[0]
  const tool = result?.tool ?? call?.name
  const rawArguments = result?.arguments ?? call?.arguments
  if (!tool || !rawArguments) {
    return {
      kind: 'tool',
      id: message.id,
      tool: tool ?? null,
      ok: result?.ok ?? true,
      content: result?.summary ?? message.content
    }
  }

  let args: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(rawArguments)
    args = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { raw: parsed }
  } catch {
    args = { raw: rawArguments }
  }

  const step: AgentStep = {
    id: message.id,
    // 历史步骤不参与任务级操作，taskId/seq 只用于满足卡片结构
    taskId: '',
    seq,
    tool,
    category: result?.category ?? 'read',
    arguments: args,
    result: result?.summary ?? message.content,
    status: result?.ok === false ? 'failed' : 'success',
    startedAt: message.createdAt,
    finishedAt: message.createdAt
  }
  return { kind: 'step', id: message.id, step }
}

/** 持久化消息 -> 面板时间线条目 */
function toSessionItems(messages: ConversationMessage[]): SessionItem[] {
  return messages.map((message, index) => {
    if (message.role === 'tool') return toToolItem(message, index)
    return { kind: 'message', id: message.id, role: message.role, content: message.content }
  })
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
    loading: false
  }
}

export function useAgentTabs() {
  const projectId = useAppStore((s) => s.projectId)
  const [tabs, setTabs] = useState<AgentTab[]>(() => [createBlankTab()])
  const [activeKey, setActiveKey] = useState<string>(() => tabs[0]?.key ?? '')
  /** 历史会话列表（按最近活跃排序），供「历史会话」菜单展示 */
  const [history, setHistory] = useState<Conversation[]>([])
  const [sending, setSending] = useState(false)

  // 事件回调运行在订阅闭包里，统一通过 ref 读取最新状态
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const activeKeyRef = useRef(activeKey)
  activeKeyRef.current = activeKey
  /** taskId -> tab.key：未带 conversationId 的 delta/step 事件靠它路由 */
  const taskKeyRef = useRef(new Map<string, string>())
  /** 刚发出、尚未拿到会话 id 的 tab：新会话的首个任务事件据此认领，避免被切到别的 tab */
  const pendingTabKeyRef = useRef<string | null>(null)

  const updateTab = useCallback((key: string, updater: (tab: AgentTab) => AgentTab): void => {
    setTabs((prev) => prev.map((tab) => (tab.key === key ? updater(tab) : tab)))
  }, [])

  const refreshHistory = useCallback(async (): Promise<void> => {
    const current = projectIdRef.current
    if (!current) return
    try {
      setHistory(unwrap(await window.api.agent.conversations(current)))
    } catch {
      // 历史列表读取失败不影响对话本身
    }
  }, [])

  // 切换项目：重置为单个空白 tab，并自动打开最近一次会话
  useEffect(() => {
    const blank = createBlankTab()
    setTabs([blank])
    setActiveKey(blank.key)
    setHistory([])
    taskKeyRef.current.clear()
    pendingTabKeyRef.current = null
    if (!projectId) return

    let cancelled = false
    void (async () => {
      try {
        const list = unwrap(await window.api.agent.conversations(projectId))
        if (cancelled) return
        setHistory(list)
        const latest = list[0]
        if (!latest) return
        const messages = unwrap(await window.api.agent.messages(latest.id))
        if (cancelled) return
        updateTab(blank.key, (tab) =>
          tab.conversationId || tab.items.length > 0
            ? tab
            : {
                ...tab,
                conversationId: latest.id,
                title: latest.title,
                items: toSessionItems(messages)
              }
        )
      } catch {
        // 历史回填失败时保持空白会话，用户仍可主动打开历史
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectId, updateTab])

  /**
   * 把事件路由到对应 tab：taskId 映射 -> conversationId 匹配 -> 刚发送的 tab -> 当前 tab。
   * 新会话首轮任务的 conversationId 只有主进程才知道，靠 pending 认领最稳妥。
   */
  const locateKey = useCallback((taskId: string, conversationId?: string): string => {
    const mapped = taskKeyRef.current.get(taskId)
    if (mapped && tabsRef.current.some((tab) => tab.key === mapped)) return mapped
    if (conversationId) {
      const matched = tabsRef.current.find((tab) => tab.conversationId === conversationId)
      if (matched) return matched.key
    }
    const pending = pendingTabKeyRef.current
    if (pending && tabsRef.current.some((tab) => tab.key === pending)) return pending
    return activeKeyRef.current
  }, [])

  useEffect(() => {
    const offDelta = window.api.events.on(IPC_EVENTS.agentDelta, (payload) => {
      const { taskId, delta } = payload as AgentDeltaEvent
      if (!delta) return
      const key = locateKey(taskId)
      updateTab(key, (tab) => {
        const last = tab.items[tab.items.length - 1]
        // 增量追加到最后的 assistant 消息；若无则新建一条
        if (last && last.kind === 'message' && last.role === 'assistant') {
          const rest = tab.items.slice(0, -1)
          return { ...tab, items: [...rest, { ...last, content: last.content + delta }] }
        }
        return {
          ...tab,
          items: [
            ...tab.items,
            { kind: 'message', id: crypto.randomUUID(), role: 'assistant', content: delta }
          ]
        }
      })
    })

    const offStep = window.api.events.on(IPC_EVENTS.agentStep, (payload) => {
      const { taskId, step } = payload as AgentStepEvent
      const key = locateKey(taskId)
      updateTab(key, (tab) => {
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
      const event = payload as AgentTaskEvent
      const key = locateKey(event.taskId, event.conversationId)
      taskKeyRef.current.set(event.taskId, key)
      // 会话 id 已认领，后续事件走映射即可
      if (pendingTabKeyRef.current === key) pendingTabKeyRef.current = null
      updateTab(key, (tab) => ({
        ...tab,
        // 首次发送由主进程建会话，会话 id 从这里回填，后续消息才能续接
        conversationId: event.conversationId || tab.conversationId,
        taskId: event.taskId,
        status: event.status,
        error: event.status === 'failed' && event.error ? event.error : tab.error
      }))
      if (event.status === 'done' || event.status === 'failed' || event.status === 'cancelled') {
        void refreshHistory()
      }
    })

    const offConfirm = window.api.events.on(IPC_EVENTS.agentConfirm, (payload) => {
      const confirm = payload as ConfirmPayload
      const key = locateKey(confirm.taskId)
      updateTab(key, (tab) => ({ ...tab, confirm }))
    })

    return () => {
      offDelta()
      offStep()
      offTask()
      offConfirm()
    }
  }, [locateKey, updateTab, refreshHistory])

  const send = useCallback(
    async (goal: string): Promise<void> => {
      const currentProject = projectIdRef.current
      const tab = tabsRef.current.find((item) => item.key === activeKeyRef.current)
      if (!currentProject || !tab) return
      const key = tab.key
      pendingTabKeyRef.current = key
      updateTab(key, (current) => ({
        ...current,
        items: [
          ...current.items,
          { kind: 'message', id: crypto.randomUUID(), role: 'user', content: goal }
        ],
        error: null,
        title: current.title === DEFAULT_TITLE ? titleFromGoal(goal) : current.title
      }))
      setSending(true)
      try {
        unwrap(
          await window.api.agent.send({
            projectId: currentProject,
            goal,
            conversationId: tab.conversationId ?? undefined
          })
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(key, (current) => ({ ...current, error: message }))
      } finally {
        setSending(false)
      }
    },
    [updateTab]
  )

  const setDraft = useCallback(
    (value: string): void => {
      updateTab(activeKeyRef.current, (tab) => ({ ...tab, draft: value }))
    },
    [updateTab]
  )

  const stop = useCallback(async (): Promise<void> => {
    const tab = tabsRef.current.find((item) => item.key === activeKeyRef.current)
    if (!tab?.taskId) return
    try {
      unwrap(await window.api.agent.stop({ taskId: tab.taskId }))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      updateTab(tab.key, (current) => ({ ...current, error: message }))
    }
  }, [updateTab])

  const decide = useCallback(
    async (decision: AgentConfirmDecision): Promise<void> => {
      const tab = tabsRef.current.find((item) => item.key === activeKeyRef.current)
      const confirm = tab?.confirm
      if (!tab || !confirm) return
      updateTab(tab.key, (current) => ({ ...current, confirm: null }))
      try {
        unwrap(
          await window.api.agent.confirm({ taskId: confirm.taskId, stepId: confirm.stepId, decision })
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(tab.key, (current) => ({ ...current, error: message }))
      }
    },
    [updateTab]
  )

  /** 打开历史会话：已打开则切过去，否则复用空白 tab 或新增 tab */
  const openConversation = useCallback(
    async (conversation: Conversation): Promise<void> => {
      const opened = tabsRef.current.find((tab) => tab.conversationId === conversation.id)
      if (opened) {
        setActiveKey(opened.key)
        return
      }

      const blank = tabsRef.current.find((tab) => !tab.conversationId && tab.items.length === 0)
      let key: string
      if (blank) {
        key = blank.key
        updateTab(key, (tab) => ({
          ...tab,
          conversationId: conversation.id,
          title: conversation.title,
          loading: true,
          items: [],
          error: null
        }))
      } else {
        // 超出上限时先挤掉最早的非活动 tab
        if (tabsRef.current.length >= MAX_TABS) {
          const victim = tabsRef.current.find((tab) => tab.key !== activeKeyRef.current)
          if (victim) setTabs(tabsRef.current.filter((tab) => tab.key !== victim.key))
        }
        const tab: AgentTab = {
          ...createBlankTab(),
          conversationId: conversation.id,
          title: conversation.title,
          loading: true
        }
        key = tab.key
        setTabs((prev) => [...prev, tab])
      }
      setActiveKey(key)

      try {
        const messages = unwrap(await window.api.agent.messages(conversation.id))
        updateTab(key, (tab) => ({ ...tab, items: toSessionItems(messages), loading: false }))
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        updateTab(key, (tab) => ({ ...tab, loading: false, error: message }))
      }
    },
    [updateTab]
  )

  const closeTab = useCallback((key: string): void => {
    const prev = tabsRef.current
    const index = prev.findIndex((tab) => tab.key === key)
    if (index === -1) return
    const next = prev.filter((tab) => tab.key !== key)
    // 关掉最后一个会话时补一个空白 tab，面板不会进入无会话状态
    if (next.length === 0) {
      const blank = createBlankTab()
      setTabs([blank])
      setActiveKey(blank.key)
      return
    }
    setTabs(next)
    if (key === activeKeyRef.current) setActiveKey(next[Math.min(index, next.length - 1)].key)
  }, [])

  /** 新建会话：复用已有空白 tab，避免堆叠多个「新对话」 */
  const startNewConversation = useCallback((): void => {
    const blank = tabsRef.current.find(
      (tab) => !tab.conversationId && tab.items.length === 0 && !tab.loading
    )
    if (blank) {
      setActiveKey(blank.key)
      return
    }
    const tab = createBlankTab()
    setTabs((prev) => [...prev, tab])
    setActiveKey(tab.key)
  }, [])

  /** 归档会话：关闭对应 tab 并移出历史列表（归档后不可继续查看） */
  const archiveConversation = useCallback(
    async (conversationId: string): Promise<void> => {
      try {
        unwrap(await window.api.agent.archiveConversation(conversationId))
        const tab = tabsRef.current.find((item) => item.conversationId === conversationId)
        if (tab) closeTab(tab.key)
        await refreshHistory()
        toast.success('会话已归档，可在设置 → 存储管理中删除')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
      }
    },
    [closeTab, refreshHistory]
  )

  const activeTab = tabs.find((tab) => tab.key === activeKey) ?? tabs[0]
  const isRunning =
    activeTab?.status === 'pending' ||
    activeTab?.status === 'running' ||
    activeTab?.status === 'waiting-confirm'

  return {
    tabs,
    activeKey,
    activeTab,
    history,
    sending,
    isRunning,
    setActiveKey,
    openConversation,
    archiveConversation,
    closeTab,
    startNewConversation,
    refreshHistory,
    setDraft,
    send,
    stop,
    decide
  }
}
