import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { AgentConfirmDecision, AgentStep, AgentTaskStatus } from '@shared/types'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import type { ConfirmPayload } from '../ConfirmDiffCard'

// Agent 会话状态：订阅主进程广播的 agent:delta / agent:step / agent:task / agent:confirm，
// 以时间线形式维护「消息 + 工具调用步骤」，供面板顺序渲染。

export type SessionItem =
  | { kind: 'message'; id: string; role: 'user' | 'assistant'; content: string }
  | { kind: 'step'; id: string; step: AgentStep }

interface AgentTaskEvent {
  taskId: string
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

export function useAgentSession() {
  const projectId = useAppStore((s) => s.projectId)
  const [items, setItems] = useState<SessionItem[]>([])
  const [taskId, setTaskId] = useState<string | null>(null)
  const [status, setStatus] = useState<AgentTaskStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmPayload | null>(null)
  // 输入框草稿：受控，供「重新编辑已发送消息」回填
  const [draft, setDraft] = useState('')
  // 用 ref 持有最新 projectId，避免订阅闭包拿到旧值（面板常驻，项目会切换）
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId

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
      unwrap(await window.api.agent.send({ projectId: currentProject, goal }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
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
    decide
  }
}
