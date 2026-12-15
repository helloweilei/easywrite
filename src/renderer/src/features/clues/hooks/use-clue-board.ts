import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createEmptyClueBoard,
  type ClueBoard,
  type ClueViewport
} from '@shared/clues'
import { unwrap } from '@renderer/lib/ipc'
import { setViewport } from '../model/board-ops'

/** 自动保存防抖：拖拽/编辑停止后再落库，避免每个 pointermove 都写 SQLite */
const SAVE_DEBOUNCE_MS = 600
const HISTORY_LIMIT = 60

export type ClueSaveStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface ClueBoardController {
  board: ClueBoard
  loading: boolean
  error: string | null
  saveStatus: ClueSaveStatus
  saveError: string | null
  canUndo: boolean
  canRedo: boolean
  /** 记录历史的常规变更（卡片增删改、连线等） */
  mutate: (updater: (board: ClueBoard) => ClueBoard) => void
  /** 不记历史的即时更新（拖拽过程、视口平移缩放），拖拽结束用 commitPreview 提交历史 */
  previewSet: (next: ClueBoard) => void
  /** 把 previewSet 的起点补进撤销栈（结束一次连续拖拽） */
  commitPreview: (before: ClueBoard) => void
  undo: () => void
  redo: () => void
  updateViewport: (viewport: ClueViewport) => void
}

function serializeBoard(board: ClueBoard): string {
  return JSON.stringify(board)
}

/**
 * 线索板状态管理：加载 / 历史撤销 / 防抖自动保存。
 * 画布交互的连续变换走 previewSet，结束时才提交历史，保证撤销粒度是一次完整拖拽。
 */
export function useClueBoard(projectId: string): ClueBoardController {
  const [board, setBoard] = useState<ClueBoard>(createEmptyClueBoard)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<ClueSaveStatus>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [, setHistoryTick] = useState(0)

  const boardRef = useRef(board)
  const loadedRef = useRef(false)
  const loadedProjectRef = useRef<string | null>(null)
  const lastSavedRef = useRef('')
  const pastRef = useRef<ClueBoard[]>([])
  const futureRef = useRef<ClueBoard[]>([])
  const saveTimerRef = useRef<number | null>(null)
  const saveSeqRef = useRef(0)
  const appliedSaveSeqRef = useRef(0)

  /** 把当前 board 同步到 state 与 ref，二者保持一致供事件回调用最新值 */
  const commitBoard = useCallback((next: ClueBoard): void => {
    boardRef.current = next
    setBoard(next)
  }, [])

  const pushHistory = useCallback((previous: ClueBoard): void => {
    pastRef.current = [...pastRef.current, previous].slice(-HISTORY_LIMIT)
    futureRef.current = []
    setHistoryTick((tick) => tick + 1)
  }, [])

  const mutate = useCallback(
    (updater: (current: ClueBoard) => ClueBoard): void => {
      const before = boardRef.current
      const next = updater(before)
      if (next === before) return
      commitBoard(next)
      pushHistory(before)
    },
    [commitBoard, pushHistory]
  )

  const previewSet = useCallback(
    (next: ClueBoard): void => {
      if (next === boardRef.current) return
      commitBoard(next)
    },
    [commitBoard]
  )

  const commitPreview = useCallback(
    (before: ClueBoard): void => {
      if (boardRef.current === before) return
      pushHistory(before)
    },
    [pushHistory]
  )

  const undo = useCallback((): void => {
    const past = pastRef.current
    if (past.length === 0) return
    const previous = past[past.length - 1]
    pastRef.current = past.slice(0, -1)
    futureRef.current = [boardRef.current, ...futureRef.current].slice(0, HISTORY_LIMIT)
    // 撤销/重做只恢复内容，保留当前视口，避免画面突然跳回旧位置
    commitBoard({ ...previous, viewport: boardRef.current.viewport })
    setHistoryTick((tick) => tick + 1)
  }, [commitBoard])

  const redo = useCallback((): void => {
    const future = futureRef.current
    if (future.length === 0) return
    const next = future[0]
    futureRef.current = future.slice(1)
    pastRef.current = [...pastRef.current, boardRef.current].slice(-HISTORY_LIMIT)
    commitBoard({ ...next, viewport: boardRef.current.viewport })
    setHistoryTick((tick) => tick + 1)
  }, [commitBoard])

  const updateViewport = useCallback(
    (viewport: ClueViewport): void => {
      const next = setViewport(boardRef.current, viewport)
      if (next === boardRef.current) return
      commitBoard(next)
    },
    [commitBoard]
  )

  // 切换项目时加载对应线索板并重置历史；effect 顺序保证加载完成前不会触发自动保存
  useEffect(() => {
    let cancelled = false
    // 若上一个项目还有未落库的改动，先尽力保存再切换，避免静默丢失
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const previousProject = loadedProjectRef.current
    if (
      loadedRef.current &&
      previousProject &&
      previousProject !== projectId &&
      serializeBoard(boardRef.current) !== lastSavedRef.current
    ) {
      void window.api.clue
        .save({ projectId: previousProject, board: boardRef.current })
        .catch(() => undefined)
    }
    loadedRef.current = false
    loadedProjectRef.current = projectId
    pastRef.current = []
    futureRef.current = []
    setHistoryTick((tick) => tick + 1)
    setLoading(true)
    setError(null)
    setSaveError(null)
    setSaveStatus('idle')
    commitBoard(createEmptyClueBoard())

    void (async () => {
      try {
        const data = unwrap(await window.api.clue.get(projectId))
        if (cancelled) return
        lastSavedRef.current = serializeBoard(data)
        commitBoard(data)
        loadedRef.current = true
        setSaveStatus('saved')
      } catch (err) {
        if (cancelled) return
        const message = err instanceof Error ? err.message : String(err)
        const empty = createEmptyClueBoard()
        lastSavedRef.current = serializeBoard(empty)
        commitBoard(empty)
        loadedRef.current = true
        setError(message)
        setSaveStatus('idle')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectId, commitBoard])

  // 防抖自动保存：board 变化后延迟落库；保存期间的后续变化由下一轮防抖继续保存
  useEffect(() => {
    if (!loadedRef.current) return
    const serialized = serializeBoard(board)
    if (serialized === lastSavedRef.current) return
    setSaveStatus('saving')
    setSaveError(null)

    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    const targetProject = projectId
    const boardToSave = board
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      const seq = ++saveSeqRef.current
      void (async () => {
        try {
          const saved = unwrap(
            await window.api.clue.save({ projectId: targetProject, board: boardToSave })
          )
          if (seq < appliedSaveSeqRef.current) return
          appliedSaveSeqRef.current = seq
          lastSavedRef.current = serializeBoard(saved)
          const current = serializeBoard(boardRef.current)
          setSaveStatus(current === lastSavedRef.current ? 'saved' : 'saving')
        } catch (err) {
          if (seq < appliedSaveSeqRef.current) return
          appliedSaveSeqRef.current = seq
          setSaveStatus('error')
          setSaveError(err instanceof Error ? err.message : String(err))
        }
      })()
    }, SAVE_DEBOUNCE_MS)
  }, [board, projectId])

  // 卸载时把尚未落库的改动立即保存，避免切换视图丢失最后几百毫秒的编辑
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (!loadedRef.current) return
      const targetProject = loadedProjectRef.current
      if (!targetProject) return
      const serialized = serializeBoard(boardRef.current)
      if (serialized === lastSavedRef.current) return
      void window.api.clue.save({ projectId: targetProject, board: boardRef.current }).catch(() => {
        // 卸载阶段的兜底保存失败无法再提示，下次进入时仍会从上次成功保存的版本恢复
      })
    }
  }, [])

  return {
    board,
    loading,
    error,
    saveStatus,
    saveError,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    mutate,
    previewSet,
    commitPreview,
    undo,
    redo,
    updateViewport
  }
}
