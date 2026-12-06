import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type {
  AgentConfirmDecision,
  AgentStep,
  AgentTaskStatus,
  ConversationMessage
} from '@shared/types'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import type { ConfirmPayload } from '../ConfirmDiffCard'

// Agent 会话状态：订阅主进程广播的 agent:delta / agent:step / agent:task / agent:confirm，
// 以时间线形式维护「消息 + 工具调用步骤」，供面板顺序渲染。
// 会话与消息持久化在主进程，切换项目时按最近会话回填，刷新后不丢历史。

export type SessionItem =
  | { kind: 'message'; id: string; role: 'user' | 'assistant'; content: string }
  | { kind: 'step'; id: string; step: AgentStep }
  /** 历史里的工具留痕：只有工具名与结果摘要，没有实时步骤的完整入参 */
  | { kind: 'tool'; id: string; tool: string | null; ok: boolean; content: string }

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

/** 持久化消息 -> 面板时间线条目 */
function toSessionItems(messages: ConversationMessage[]): SessionItem[] {
  return messages.map((message) => {
    if (message.role === 'tool') {
      const result = message.toolResults?.[0]
      return {
        kind: 'tool',
        id: message.id,
        tool: result?.tool ?? null,
        ok: result?.ok ?? true,
        content: result?.summary ?? message.content
      }
    }
    return { kind: 'message', id: message.id, role: message.role, content: message.content }
  })
}

export function useAgentSession() {
  const projectId = useAppStore((s) => s.projectId)
  const [items, setItems] = useState<SessionItem[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [status, setStatus] = useState<AgentTaskStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmPayload | null>(null)
  // 输入框草稿：受控，供「重新编辑已发送消息」回填
  const [draft, setDraft] = useState('')
  // 用 ref 持有最新 projectId / conversationId，避免订阅闭包与回调拿到旧值
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId
  const conversationIdRef = useRef(conversationId)
  conversationIdRef.current = conversationId

  // 切换项目：回填该项目最近一次会话；没有会话时保持空白面板
  useEffect(() => {
    let cancelled = false
    if (!projectId) {
      setItems([])
      setConversationId(null)
      setStatus(null)
      setError(null)
      return
    }
    void (async () => {
      try {
        const conversations = unwrap(await window.api.agent.conversations(projectId))
        if (cancelled) return
        const latest = conversations[0]
        if (!latest) {
          setItems([])
          setConversationId(null)
          return
        }
        const messages = unwrap(await window.api.agent.messages(latest.id))
        if (cancelled) return
        setConversationId(latest.id)
        setItems(toSessionItems(messages))
        setStatus(null)
        setError(null)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectId])

  useEffect(() => {
    const offDelta = window.api.events.on(IPC_EVENTS.agentDelta, (payload) => {
      const { delta } = payload as AgentDeltaEvent
      if (!delta) return
      setItems((prev) => {
        const last = prev[prev.length - 1]
        // 增量追加到最后的 assistant 消息；若无则新建一条
        if (last && last.kind === 'message' && last.role === 'assistant') {
          const rest = prev.slice(0, -1)
          return [...rest, { ...last, content: last.content + delta }]
        }
        return [
          ...prev,
          { kind: 'message', id: crypto.randomUUID(), role: 'assistant', content: delta }
        ]
      })
    })

    const offStep = window.api.events.on(IPC_EVENTS.agentStep, (payload) => {
      const { step } = payload as AgentStepEvent
      setItems((prev) => {
        const exists = prev.some((item) => item.kind === 'step' && item.id === step.id)
        if (exists) {
          return prev.map((item) =>
            item.kind === 'step' && item.id === step.id ? { ...item, step } : item
          )
        }
        return [...prev, { kind: 'step', id: step.id, step }]
      })
    })

    const offTask = window.api.events.on(IPC_EVENTS.agentTask, (payload) => {
      const event = payload as AgentTaskEvent
      setTaskId(event.taskId)
      // 首次发送时主进程会新建会话，这里同步下来供后续消息续接
      if (event.conversationId) setConversationId(event.conversationId)
      setStatus(event.status)
      if (event.status === 'failed' && event.error) setError(event.error)
    })

    const offConfirm = window.api.events.on(IPC_EVENTS.agentConfirm, (payload) => {
      setPendingConfirm(payload as ConfirmPayload)
    })

    return () => {
      offDelta()
      offStep()
      offTask()
      offConfirm()
    }
  }, [])

  const send = useCallback(async (goal: string) => {
    const currentProject = projectIdRef.current
    if (!currentProject) {
      setError('请先打开一个项目')
      return
    }
    setSending(true)
    setError(null)
    setItems((prev) => [
      ...prev,
      { kind: 'message', id: crypto.randomUUID(), role: 'user', content: goal }
    ])
    try {
      unwrap(
        await window.api.agent.send({
          projectId: currentProject,
          goal,
          conversationId: conversationIdRef.current ?? undefined
        })
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }, [])

  /** 新建会话：清空面板，下一次发送由主进程建新会话 */
  const startNewConversation = useCallback(() => {
    setItems([])
    setConversationId(null)
    setTaskId(null)
    setStatus(null)
    setError(null)
    setPendingConfirm(null)
  }, [])

  const stop = useCallback(async () => {
    if (!taskId) return
    try {
      unwrap(await window.api.agent.stop({ taskId }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [taskId])

  const decide = useCallback(
    async (decision: AgentConfirmDecision) => {
      if (!pendingConfirm) return
      const { taskId: currentTask, stepId } = pendingConfirm
      setPendingConfirm(null)
      try {
        unwrap(await window.api.agent.confirm({ taskId: currentTask, stepId, decision }))
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    },
    [pendingConfirm]
  )

  const isRunning = status === 'pending' || status === 'running' || status === 'waiting-confirm'

  return {
    items,
    conversationId,
    taskId,
    status,
    error,
    sending,
    isRunning,
    pendingConfirm,
    draft,
    setDraft,
    send,
    stop,
    decide,
    startNewConversation
  }
}
