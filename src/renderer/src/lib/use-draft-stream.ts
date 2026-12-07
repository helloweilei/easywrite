import { useCallback, useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { DraftDeltaPayload, DraftScope } from '@shared/types'

export interface DraftStreamState {
  /** targetId -> 已接收的增量文本（按到达顺序拼接） */
  streams: Record<string, string>
  /** 清空增量；不传 targetId 时全部清空（开始新任务前调用，避免上次内容残留） */
  clear: (targetId?: string) => void
}

/**
 * 订阅「整段生成」任务的流式增量（world / character / outline / chapterPlan / pipeline）。
 * 只负责展示进度，不参与落库：任务结束后主进程仍会广播对应的 *Changed 事件刷新正式数据。
 */
export function useDraftStream(scope: DraftScope): DraftStreamState {
  const [streams, setStreams] = useState<Record<string, string>>({})
  // scope 变化不应重新订阅（通道只有一个），用 ref 读取最新值做过滤
  const scopeRef = useRef(scope)
  scopeRef.current = scope

  useEffect(() => {
    const off = window.api.events.on(IPC_EVENTS.draftDelta, (payload) => {
      const { scope: incomingScope, targetId, delta } = payload as DraftDeltaPayload
      if (incomingScope !== scopeRef.current || !targetId || !delta) return
      setStreams((previous) => ({
        ...previous,
        [targetId]: (previous[targetId] ?? '') + delta
      }))
    })
    return off
  }, [])

  const clear = useCallback((targetId?: string) => {
    setStreams((previous) => {
      if (!targetId) return {}
      if (!(targetId in previous)) return previous
      const next = { ...previous }
      delete next[targetId]
      return next
    })
  }, [])

  return { streams, clear }
}
