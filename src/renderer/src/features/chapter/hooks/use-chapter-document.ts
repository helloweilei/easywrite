import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { unwrap } from '@renderer/lib/ipc'
import { useAppStore } from '@renderer/store/app'
import { groupChaptersByVolume, type ChapterGroup } from '@shared/chapter-groups'
import type { Chapter, ChapterWithOutlineResult, OutlineNode } from '@shared/types'
import type { ExportFormat } from '../chapter-types'
import { useChapterFeedback } from './use-chapter-feedback'
import { useChapterIo } from './use-chapter-io'

const UNTITLED_CHAPTER = '未命名章节'

export interface ChapterDocumentController {
  list: Chapter[]
  /** 按大纲的卷/章结构分组后的列表（无卷时全部归入「默认卷」） */
  groups: ChapterGroup[]
  currentId: string | null
  currentNumber: number
  title: string
  content: string
  editing: boolean
  saved: boolean
  notice: string | null
  error: string | null
  setTitle: (title: string) => void
  setContent: Dispatch<SetStateAction<string>>
  setError: (message: string | null) => void
  /** 统一错误上报：把异常转成可读信息 */
  reportError: (cause: unknown) => void
  /** 把当前标题与正文落库，返回是否成功（AI 操作必须以最新正文为准） */
  persistContent: () => Promise<boolean>
  open: (id: string, keepEditing?: boolean) => Promise<void>
  /** 重新读取磁盘上的章节正文，保留编辑态 */
  reload: (id: string) => Promise<void>
  /** 手动新建章节：标题留空时使用「未命名章节」 */
  create: (title: string) => Promise<void>
  /** AI 建章：同时生成本章大纲并建立关联；失败返回 null（错误已上报） */
  createWithOutline: (title?: string) => Promise<ChapterWithOutlineResult | null>
  /** 就地提示（非错误类信息，如大纲生成失败） */
  notify: (message: string) => void
  remove: (chapter: Chapter) => Promise<void>
  startEdit: () => void
  cancelEdit: () => void
  save: () => Promise<void>
  exportChapter: (format: ExportFormat) => Promise<void>
  exportBook: (format: ExportFormat) => Promise<void>
  importChapters: () => Promise<void>
}

/**
 * 章节文档状态：列表、当前章节正文、编辑态与落库动作。
 * 只关心「数据与持久化」，不涉及正文选区和 AI 生成，便于独立演进。
 */
export function useChapterDocument(projectId: string | null): ChapterDocumentController {
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 事件回调需要读取最新 currentId / editing，用 ref 避免 effect 反复重建订阅
  const currentIdRef = useRef(currentId)
  currentIdRef.current = currentId
  const editingRef = useRef(editing)
  editingRef.current = editing
  // 大纲节点只用于把章节按卷分组；读不到时退化为「默认卷」，不阻塞章节浏览
  const [outlineNodes, setOutlineNodes] = useState<OutlineNode[]>([])

  const { saved, notice, flashSaved, flashNotice } = useChapterFeedback()

  const reportError = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause))
  }, [])

  const chapterIo = useChapterIo({ projectId, currentId, onNotice: flashNotice, onError: reportError })

  const loadChapters = useCallback(async () => {
    if (!projectId) return [] as Chapter[]
    const list = unwrap(await window.api.chapter.list(projectId))
    setChapters(list)
    return list
  }, [projectId])

  const loadOutline = useCallback(async () => {
    if (!projectId) return
    try {
      setOutlineNodes(unwrap(await window.api.outline.get(projectId)))
    } catch {
      setOutlineNodes([])
    }
  }, [projectId])

  // 大纲变化（增删卷、关联章节）会影响分组结构，需同步刷新
  useEffect(() => {
    void loadOutline()
    const offOutline = window.api.events.on(IPC_EVENTS.outlineChanged, () => void loadOutline())
    return offOutline
  }, [loadOutline])

  const groups = useMemo(
    () => groupChaptersByVolume(chapters, outlineNodes),
    [chapters, outlineNodes]
  )

  const open = useCallback(async (id: string, keepEditing = false) => {
    const chapter = unwrap(await window.api.chapter.get(id))
    setCurrentId(id)
    setTitle(chapter.title)
    setContent(chapter.content)
    if (!keepEditing) setEditing(false)
  }, [])

  const reload = useCallback((id: string) => open(id, true), [open])

  // 初始化：加载章节并打开待跳转章节（若有），否则打开第一章
  useEffect(() => {
    void (async () => {
      const list = await loadChapters()
      // 用 getState() 一次性读取并清空待跳转章节，避免其作为依赖导致清空后重复触发
      const { pendingChapterId, clearPendingChapter } = useAppStore.getState()
      const target =
        pendingChapterId && list.some((chapter) => chapter.id === pendingChapterId)
          ? pendingChapterId
          : list[0]?.id ?? null
      if (target) await open(target)
      else {
        setCurrentId(null)
        setTitle('')
        setContent('')
      }
      clearPendingChapter()
    })()
  }, [loadChapters, open])

  // 章节被其他入口改动（导入、一键托管、Agent 写工具等）时刷新列表；
  // 若改动的正是当前打开的章节且未在手动编辑，则重载正文，避免停留在旧内容
  useEffect(() => {
    const offChanged = window.api.events.on(IPC_EVENTS.chapterChanged, (payload) => {
      void loadChapters()
      const { chapterId } = (payload ?? {}) as { chapterId?: string }
      // 手动编辑中不覆盖：编辑器里的未保存草稿优先，且写锁/fingerprint 已保证外部写入基于磁盘版本
      if (chapterId && chapterId === currentIdRef.current && !editingRef.current) {
        void open(currentIdRef.current, true)
      }
    })
    return offChanged
  }, [loadChapters, open])

  const persistContent = useCallback(async (): Promise<boolean> => {
    if (!currentId) return false
    try {
      await window.api.chapter.save({
        id: currentId,
        title: title.trim() || UNTITLED_CHAPTER,
        content
      })
      return true
    } catch (cause) {
      reportError(cause)
      return false
    }
  }, [currentId, title, content, reportError])

  const save = useCallback(async () => {
    if (!currentId) return
    try {
      const savedChapter = unwrap(
        await window.api.chapter.save({
          id: currentId,
          title: title.trim() || UNTITLED_CHAPTER,
          content
        })
      )
      setTitle(savedChapter.title)
      setEditing(false)
      flashSaved()
    } catch (cause) {
      reportError(cause)
    }
  }, [currentId, title, content, flashSaved, reportError])

  const startEdit = useCallback(() => setEditing(true), [])

  const cancelEdit = useCallback(() => {
    // 取消 = 放弃未保存修改，重新读取磁盘版本
    if (currentId) void open(currentId)
    else setEditing(false)
  }, [currentId, open])

  const create = useCallback(
    async (title: string) => {
      if (!projectId) return
      const created = unwrap(
        await window.api.chapter.create({ projectId, title: title.trim() || UNTITLED_CHAPTER })
      )
      await loadChapters()
      await open(created.id)
    },
    [projectId, loadChapters, open]
  )

  const createWithOutline = useCallback(
    async (title?: string): Promise<ChapterWithOutlineResult | null> => {
      if (!projectId) return null
      try {
        const created = unwrap(
          await window.api.chapter.createWithOutline({
            projectId,
            title: title?.trim() || undefined
          })
        )
        await loadChapters()
        await open(created.chapterId)
        return created
      } catch (cause) {
        reportError(cause)
        return null
      }
    },
    [projectId, loadChapters, open, reportError]
  )

  const remove = useCallback(
    async (chapter: Chapter) => {
      unwrap(await window.api.chapter.remove(chapter.id))
      const list = await loadChapters()
      if (chapter.id !== currentId) return
      if (list.length > 0) {
        await open(list[0].id)
        return
      }
      setCurrentId(null)
      setTitle('')
      setContent('')
      setEditing(false)
    },
    [currentId, loadChapters, open]
  )

  return {
    list: chapters,
    groups,
    currentId,
    currentNumber: currentId ? chapters.findIndex((item) => item.id === currentId) + 1 : 0,
    title,
    content,
    editing,
    saved,
    notice,
    error,
    setTitle,
    setContent,
    setError,
    reportError,
    persistContent,
    open,
    reload,
    create,
    createWithOutline,
    notify: flashNotice,
    remove,
    startEdit,
    cancelEdit,
    save,
    exportChapter: chapterIo.exportChapter,
    exportBook: chapterIo.exportBook,
    importChapters: chapterIo.importChapters
  }
}
