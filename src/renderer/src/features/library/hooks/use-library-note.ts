import { useCallback, useEffect, useRef, useState } from 'react'
import type { LibraryNote } from '@shared/library'
import { unwrap } from '@renderer/lib/ipc'
import { isBlankNote } from '../model/library-view'

// 资料库编辑态：当前打开笔记的加载 / 防抖自动保存 / 切换前落盘 / 空白草稿丢弃。
// 所有可变状态同时写入 ref，保证定时器与异步保存回调拿到最新值。

const SAVE_DEBOUNCE_MS = 500

export type LibrarySaveStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface LibrarySaveState {
  status: LibrarySaveStatus
  error: string | null
}

interface UseLibraryNoteOptions {
  onNoteSaved: (note: LibraryNote) => void
  onNoteRemoved: (id: string) => void
  onError: (message: string) => void
}

export interface LibraryNoteController {
  activeNote: LibraryNote | null
  detailLoading: boolean
  saveState: LibrarySaveState
  /** 落盘当前笔记后切换到指定笔记（null 表示关闭编辑区） */
  openNote: (id: string | null) => Promise<void>
  /** 新建后的空白草稿直接进入编辑态，离开时若仍空白则自动丢弃 */
  startDraft: (note: LibraryNote) => void
  flushCurrent: () => Promise<void>
  saveNow: () => Promise<void>
  updateTitle: (value: string) => void
  updateContent: (value: string) => void
  patchActiveNote: (patch: Partial<LibraryNote>) => void
  clearActive: () => void
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useLibraryNote(options: UseLibraryNoteOptions): LibraryNoteController {
  const [activeNote, setActiveNote] = useState<LibraryNote | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saveState, setSaveState] = useState<LibrarySaveState>({ status: 'idle', error: null })

  const optionsRef = useRef(options)
  optionsRef.current = options

  const activeNoteRef = useRef<LibraryNote | null>(null)
  const dirtyRef = useRef(false)
  // 新建后就未写过内容的草稿 id：离开时自动丢弃
  const draftIdsRef = useRef<Set<string>>(new Set())
  const saveTimerRef = useRef<number | null>(null)
  const savingRef = useRef<Promise<void> | null>(null)
  const openSeqRef = useRef(0)
  // 定时器回调始终调用最新版本的保存函数
  const saveRef = useRef<() => Promise<void>>(async () => {})

  const commitActive = useCallback((note: LibraryNote | null): void => {
    activeNoteRef.current = note
    setActiveNote(note)
  }, [])

  const clearTimer = useCallback((): void => {
    if (saveTimerRef.current === null) return
    window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = null
  }, [])

  const scheduleSave = useCallback((): void => {
    clearTimer()
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      void saveRef.current()
    }, SAVE_DEBOUNCE_MS)
  }, [clearTimer])

  const saveCurrent = useCallback(async (): Promise<void> => {
    const previous = savingRef.current
    const task = (async () => {
      if (previous) await previous.catch(() => undefined)
      clearTimer()
      const note = activeNoteRef.current
      if (!note || !dirtyRef.current) return
      // 草稿仍为空白：不写库，等离开时直接丢弃
      if (draftIdsRef.current.has(note.id) && isBlankNote(note)) {
        dirtyRef.current = false
        setSaveState({ status: 'idle', error: null })
        return
      }
      const snapshot = { id: note.id, title: note.title, content: note.content }
      setSaveState({ status: 'saving', error: null })
      try {
        const saved = unwrap(await window.api.library.saveNote(snapshot))
        draftIdsRef.current.delete(snapshot.id)
        optionsRef.current.onNoteSaved(saved)
        const current = activeNoteRef.current
        if (!current || current.id !== snapshot.id) return
        // 保存期间又有新输入时不能把本地未保存内容覆盖掉，继续排一次保存
        if (current.title !== snapshot.title || current.content !== snapshot.content) {
          dirtyRef.current = true
          setSaveState({ status: 'saving', error: null })
          scheduleSave()
          return
        }
        dirtyRef.current = false
        commitActive(saved)
        setSaveState({ status: 'saved', error: null })
      } catch (error) {
        dirtyRef.current = true
        setSaveState({ status: 'error', error: toMessage(error) })
      }
    })()
    savingRef.current = task
    await task
  }, [clearTimer, commitActive, scheduleSave])

  saveRef.current = saveCurrent
  const flushCurrent = useCallback(async (): Promise<void> => {
    clearTimer()
    const note = activeNoteRef.current
    if (!note) return
    // 空白草稿在离开时直接丢弃，不产生无标题空笔记
    if (draftIdsRef.current.has(note.id) && isBlankNote(note)) {
      draftIdsRef.current.delete(note.id)
      dirtyRef.current = false
      try {
        await window.api.library.discardEmptyNote(note.id)
      } catch {
        // 丢弃空草稿失败无需打断用户，最多在列表里留下一条空笔记
      }
      optionsRef.current.onNoteRemoved(note.id)
      if (activeNoteRef.current?.id === note.id) {
        commitActive(null)
        setSaveState({ status: 'idle', error: null })
      }
      return
    }
    if (dirtyRef.current) await saveRef.current()
  }, [clearTimer])

  const flushRef = useRef(flushCurrent)
  flushRef.current = flushCurrent

  const openNote = useCallback(async (id: string | null): Promise<void> => {
    // 点击的就是当前已打开的笔记时直接返回：避免空白草稿被 flush 丢弃后又去读取它
    if (id && activeNoteRef.current?.id === id) return
    await flushRef.current()
    // 保存失败时不切换，避免未落盘的修改被覆盖丢失
    if (dirtyRef.current) return
    const seq = ++openSeqRef.current
    if (!id) {
      commitActive(null)
      setDetailLoading(false)
      setSaveState({ status: 'idle', error: null })
      return
    }
    commitActive(null)
    setDetailLoading(true)
    setSaveState({ status: 'idle', error: null })
    try {
      const note = unwrap(await window.api.library.getNote(id))
      if (seq !== openSeqRef.current) return
      dirtyRef.current = false
      commitActive(note)
    } catch (error) {
      if (seq === openSeqRef.current) optionsRef.current.onError(toMessage(error))
    } finally {
      if (seq === openSeqRef.current) setDetailLoading(false)
    }
  }, [commitActive])

  const startDraft = useCallback(
    (note: LibraryNote): void => {
      clearTimer()
      openSeqRef.current += 1
      dirtyRef.current = false
      if (isBlankNote(note)) draftIdsRef.current.add(note.id)
      commitActive(note)
      setDetailLoading(false)
      setSaveState({ status: 'idle', error: null })
    },
    [clearTimer, commitActive]
  )

  const markEdited = useCallback(
    (next: LibraryNote): void => {
      if (draftIdsRef.current.has(next.id) && !isBlankNote(next)) {
        draftIdsRef.current.delete(next.id)
      }
      dirtyRef.current = true
      commitActive(next)
      setSaveState({ status: 'saving', error: null })
      scheduleSave()
    },
    [commitActive, scheduleSave]
  )

  const updateTitle = useCallback(
    (value: string): void => {
      const note = activeNoteRef.current
      if (!note || note.deletedAt) return
      markEdited({ ...note, title: value })
    },
    [markEdited]
  )

  const updateContent = useCallback(
    (value: string): void => {
      const note = activeNoteRef.current
      if (!note || note.deletedAt) return
      markEdited({ ...note, content: value })
    },
    [markEdited]
  )

  const saveNow = useCallback(async (): Promise<void> => {
    clearTimer()
    await saveRef.current()
  }, [clearTimer])

  const patchActiveNote = useCallback(
    (patch: Partial<LibraryNote>): void => {
      const note = activeNoteRef.current
      if (!note) return
      commitActive({ ...note, ...patch })
    },
    [commitActive]
  )

  const clearActive = useCallback((): void => {
    clearTimer()
    openSeqRef.current += 1
    dirtyRef.current = false
    const note = activeNoteRef.current
    if (note) draftIdsRef.current.delete(note.id)
    commitActive(null)
    setDetailLoading(false)
    setSaveState({ status: 'idle', error: null })
  }, [clearTimer, commitActive])

  // 卸载时把未落盘的修改立即保存，避免切换视图丢失内容
  useEffect(() => {
    return () => {
      clearTimer()
      void flushRef.current()
    }
  }, [clearTimer])

  return {
    activeNote,
    detailLoading,
    saveState,
    openNote,
    startDraft,
    flushCurrent,
    saveNow,
    updateTitle,
    updateContent,
    patchActiveNote,
    clearActive
  }
}
