import { useCallback, useEffect, useRef, useState } from 'react'
import {
  LIBRARY_NOTE_CONTENT_MAX,
  LIBRARY_NOTE_TITLE_MAX,
  buildLibraryNoteExcerpt,
  buildMarkdownExport,
  buildPlainTextExport,
  deriveLibraryNoteTitleFromContent,
  getLibraryNoteTitle,
  type LibraryExportFormat,
  type LibraryFolder,
  type LibraryNote,
  type LibraryNoteSummary,
  type LibrarySort,
  type SaveLibraryFolderInput
} from '@shared/library'
import { buildLibraryHtmlExport } from '@shared/library-html'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import {
  buildExportFileName,
  buildListInput,
  isBlankNote,
  resolveCreateFolderId,
  sortNoteSummaries,
  toNoteSummary,
  type LibraryScope
} from '../model/library-view'
import { useLibraryNote, type LibraryNoteController } from './use-library-note'

// 资料库页面状态编排：分类/搜索/排序、列表与文件夹加载、笔记增删改与导入导出。
// 编辑态的加载与自动保存委托给 useLibraryNote，本 hook 负责列表同步与各类业务动作。

const SEARCH_DEBOUNCE_MS = 250

interface LibraryQuery {
  scope: LibraryScope
  keyword: string
  sort: LibrarySort
}

export interface LibraryController extends LibraryNoteController {
  folders: LibraryFolder[]
  scope: LibraryScope
  search: string
  sort: LibrarySort
  notes: LibraryNoteSummary[]
  listLoading: boolean
  listError: string | null
  checkedIds: ReadonlySet<string>
  setScope: (scope: LibraryScope) => void
  setSearch: (value: string) => void
  setSort: (sort: LibrarySort) => void
  toggleCheck: (id: string) => void
  clearChecked: () => void
  reloadList: () => Promise<void>
  createNote: () => Promise<void>
  createNoteFromClipboard: () => Promise<void>
  importNotes: () => Promise<void>
  duplicateNote: (note: LibraryNote) => Promise<void>
  trashNotes: (ids: string[]) => Promise<void>
  restoreNotes: (ids: string[]) => Promise<void>
  purgeNotes: (ids: string[]) => Promise<void>
  clearTrash: () => Promise<void>
  togglePinned: (id: string, pinned: boolean) => Promise<void>
  moveNotes: (ids: string[], folderId: string | null) => Promise<void>
  saveFolder: (input: SaveLibraryFolderInput) => Promise<void>
  deleteFolder: (id: string) => Promise<void>
  exportNotes: (ids: string[]) => Promise<void>
  exportNote: (note: LibraryNote, format: LibraryExportFormat) => Promise<void>
  saveImage: (dataUrl: string) => Promise<string | null>
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function notifyError(error: unknown): void {
  toast.error(toMessage(error))
}

export function useLibrary(): LibraryController {
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [scope, setScopeState] = useState<LibraryScope>({ kind: 'all' })
  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
  const [sort, setSortState] = useState<LibrarySort>('updated')
  const [notes, setNotes] = useState<LibraryNoteSummary[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())
  const listSeqRef = useRef(0)

  const queryRef = useRef<LibraryQuery>({ scope, keyword, sort })
  queryRef.current = { scope, keyword, sort }

  const refreshFolders = useCallback(async (): Promise<void> => {
    try {
      setFolders(unwrap(await window.api.library.listFolders()))
    } catch (error) {
      notifyError(error)
    }
  }, [])

  const loadNotes = useCallback(async (query: LibraryQuery): Promise<void> => {
    const seq = ++listSeqRef.current
    setListLoading(true)
    setListError(null)
    try {
      const next = unwrap(
        await window.api.library.listNotes(buildListInput(query.scope, query.keyword, query.sort))
      )
      if (seq !== listSeqRef.current) return
      setNotes(next)
      setCheckedIds((prev) => {
        if (prev.size === 0) return prev
        const valid = new Set(next.map((item) => item.id))
        const filtered = new Set([...prev].filter((id) => valid.has(id)))
        return filtered.size === prev.size ? prev : filtered
      })
    } catch (error) {
      if (seq !== listSeqRef.current) return
      setListError(toMessage(error))
    } finally {
      if (seq === listSeqRef.current) setListLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshFolders()
  }, [refreshFolders])

  // 搜索输入防抖：停止输入后再查询，避免逐字符打 IPC
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(search.trim()), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    void loadNotes({ scope, keyword, sort })
  }, [scope, keyword, sort, loadNotes])

  const reloadList = async (): Promise<void> => {
    await loadNotes(queryRef.current)
  }

  /** 把最新笔记同步到列表摘要（按当前关键词重算摘要位置） */
  function upsertSummary(note: LibraryNote): void {
    const query = queryRef.current
    const summary: LibraryNoteSummary = {
      ...toNoteSummary(note),
      excerpt: buildLibraryNoteExcerpt(note.content, query.keyword)
    }
    setNotes((prev) => {
      const exists = prev.some((item) => item.id === summary.id)
      const base = exists
        ? prev.map((item) => (item.id === summary.id ? summary : item))
        : [summary, ...prev]
      return sortNoteSummaries(base, query.sort)
    })
  }

  const noteApi = useLibraryNote({
    onNoteSaved: upsertSummary,
    onNoteRemoved: (id) => {
      setNotes((prev) => prev.filter((item) => item.id !== id))
      setCheckedIds((prev) => {
        if (!prev.has(id)) return prev
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    },
    onError: notifyError
  })

  function setScope(next: LibraryScope): void {
    setScopeState(next)
    setCheckedIds(new Set())
    // 离开当前分类前先落盘未保存内容；空白草稿会被自动丢弃并关闭
    void noteApi.flushCurrent()
    const active = noteApi.activeNote
    if (next.kind === 'trash' && active && !active.deletedAt) void noteApi.openNote(null)
    if (next.kind !== 'trash' && active?.deletedAt) void noteApi.openNote(null)
  }

  function setSort(next: LibrarySort): void {
    setSortState(next)
  }

  function toggleCheck(id: string): void {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function clearChecked(): void {
    setCheckedIds(new Set())
  }

  /** 新建/导入后若当前视图看不到结果（置顶、回收站），先切回全部笔记 */
  function ensureVisibleScope(): LibraryScope {
    if (scope.kind === 'pinned' || scope.kind === 'trash') {
      const next: LibraryScope = { kind: 'all' }
      setScopeState(next)
      setCheckedIds(new Set())
      return next
    }
    return scope
  }

  async function createNote(): Promise<void> {
    await noteApi.flushCurrent()
    const targetScope = ensureVisibleScope()
    try {
      const created = unwrap(
        await window.api.library.createNote({ folderId: resolveCreateFolderId(targetScope) })
      )
      upsertSummary(created)
      noteApi.startDraft(created)
      void refreshFolders()
    } catch (error) {
      notifyError(error)
    }
  }

  async function createNoteFromClipboard(): Promise<void> {
    let text = ''
    try {
      text = await navigator.clipboard.readText()
    } catch {
      toast.error('无法读取剪贴板内容，请检查系统剪贴板权限')
      return
    }
    if (!text.trim()) {
      toast.info('剪贴板中没有可用的文本内容')
      return
    }
    await noteApi.flushCurrent()
    const targetScope = ensureVisibleScope()
    try {
      const created = unwrap(
        await window.api.library.createNote({ folderId: resolveCreateFolderId(targetScope) })
      )
      const saved = unwrap(
        await window.api.library.saveNote({
          id: created.id,
          title: deriveLibraryNoteTitleFromContent(text).slice(0, LIBRARY_NOTE_TITLE_MAX),
          content: text.slice(0, LIBRARY_NOTE_CONTENT_MAX)
        })
      )
      upsertSummary(saved)
      noteApi.startDraft(saved)
      toast.success('已从剪贴板新建笔记')
      void refreshFolders()
    } catch (error) {
      notifyError(error)
    }
  }

  async function importNotes(): Promise<void> {
    if (scope.kind === 'trash') return
    await noteApi.flushCurrent()
    const targetScope = ensureVisibleScope()
    try {
      const count = unwrap(
        await window.api.library.importFiles({ folderId: resolveCreateFolderId(targetScope) })
      )
      if (count === null) return
      if (count === 0) {
        toast.info('没有导入任何笔记')
        return
      }
      toast.success(`已导入 ${count} 篇笔记`)
      await Promise.all([
        refreshFolders(),
        loadNotes({
          scope: targetScope,
          keyword: queryRef.current.keyword,
          sort: queryRef.current.sort
        })
      ])
    } catch (error) {
      notifyError(error)
    }
  }

  async function duplicateNote(source: LibraryNote): Promise<void> {
    await noteApi.flushCurrent()
    const targetScope = ensureVisibleScope()
    try {
      const created = unwrap(
        await window.api.library.createNote({ folderId: source.folderId })
      )
      const saved = unwrap(
        await window.api.library.saveNote({
          id: created.id,
          title: `${getLibraryNoteTitle(source.title)} 副本`.slice(0, LIBRARY_NOTE_TITLE_MAX),
          content: source.content
        })
      )
      upsertSummary(saved)
      noteApi.startDraft(saved)
      toast.success('已复制笔记')
      void refreshFolders()
      if (targetScope !== scope) {
        await loadNotes({
          scope: targetScope,
          keyword: queryRef.current.keyword,
          sort: queryRef.current.sort
        })
      }
    } catch (error) {
      notifyError(error)
    }
  }

  async function trashNotes(ids: string[]): Promise<void> {
    if (!ids.length) return
    const activeBefore = noteApi.activeNote
    const blankDraftId = activeBefore && isBlankNote(activeBefore) ? activeBefore.id : null
    await noteApi.flushCurrent()
    // 空白草稿已在 flush 时丢弃，不再进入回收站
    const effectiveIds = ids.filter((id) => id !== blankDraftId)
    if (!effectiveIds.length) return
    try {
      for (const id of effectiveIds) {
        unwrap(await window.api.library.trashNote(id))
      }
      if (activeBefore && effectiveIds.includes(activeBefore.id)) noteApi.clearActive()
      setNotes((prev) => prev.filter((item) => !effectiveIds.includes(item.id)))
      setCheckedIds(new Set())
      toast.success(
        effectiveIds.length > 1 ? `已将 ${effectiveIds.length} 篇笔记移到回收站` : '已移到回收站'
      )
      void refreshFolders()
    } catch (error) {
      notifyError(error)
      await reloadList()
    }
  }

  async function restoreNotes(ids: string[]): Promise<void> {
    if (!ids.length) return
    try {
      for (const id of ids) {
        unwrap(await window.api.library.restoreNote(id))
      }
      if (noteApi.activeNote && ids.includes(noteApi.activeNote.id)) noteApi.clearActive()
      setNotes((prev) => prev.filter((item) => !ids.includes(item.id)))
      setCheckedIds(new Set())
      toast.success(ids.length > 1 ? `已恢复 ${ids.length} 篇笔记` : '已恢复笔记')
      void refreshFolders()
    } catch (error) {
      notifyError(error)
      await reloadList()
    }
  }

  async function purgeNotes(ids: string[]): Promise<void> {
    if (!ids.length) return
    try {
      for (const id of ids) {
        unwrap(await window.api.library.purgeNote(id))
      }
      if (noteApi.activeNote && ids.includes(noteApi.activeNote.id)) noteApi.clearActive()
      setNotes((prev) => prev.filter((item) => !ids.includes(item.id)))
      setCheckedIds(new Set())
      toast.success(ids.length > 1 ? `已彻底删除 ${ids.length} 篇笔记` : '已彻底删除笔记')
    } catch (error) {
      notifyError(error)
      await reloadList()
    }
  }

  async function clearTrash(): Promise<void> {
    try {
      const removed = unwrap(await window.api.library.clearTrash())
      if (noteApi.activeNote?.deletedAt) noteApi.clearActive()
      setNotes([])
      setCheckedIds(new Set())
      toast.success(removed > 0 ? `已清空回收站（${removed} 篇）` : '回收站已是空的')
    } catch (error) {
      notifyError(error)
    }
  }

  async function togglePinned(id: string, pinned: boolean): Promise<void> {
    await noteApi.flushCurrent()
    try {
      const updated = unwrap(await window.api.library.setNotePinned({ id, pinned }))
      if (noteApi.activeNote?.id === id) noteApi.patchActiveNote({ pinned: updated.pinned })
      if (scope.kind === 'pinned' && !pinned) {
        setNotes((prev) => prev.filter((item) => item.id !== id))
      } else {
        upsertSummary(updated)
      }
      toast.success(pinned ? '已置顶' : '已取消置顶')
    } catch (error) {
      notifyError(error)
    }
  }

  async function moveNotes(ids: string[], folderId: string | null): Promise<void> {
    if (!ids.length) return
    await noteApi.flushCurrent()
    try {
      let moved = 0
      for (const id of ids) {
        const updated = unwrap(await window.api.library.moveNote({ id, folderId }))
        if (noteApi.activeNote?.id === id) {
          noteApi.patchActiveNote({ folderId: updated.folderId, folderName: updated.folderName })
        }
        moved += 1
      }
      setCheckedIds(new Set())
      toast.success(`已移动 ${moved} 篇笔记`)
      await Promise.all([refreshFolders(), reloadList()])
    } catch (error) {
      notifyError(error)
      await Promise.all([refreshFolders(), reloadList()])
    }
  }

  async function saveFolder(input: SaveLibraryFolderInput): Promise<void> {
    const folder = unwrap(await window.api.library.saveFolder(input))
    if (input.id && noteApi.activeNote?.folderId === input.id) {
      noteApi.patchActiveNote({ folderName: folder.name })
    }
    await Promise.all([refreshFolders(), reloadList()])
  }

  async function deleteFolder(id: string): Promise<void> {
    try {
      unwrap(await window.api.library.deleteFolder(id))
      if (noteApi.activeNote?.folderId === id) {
        noteApi.patchActiveNote({ folderId: null, folderName: null })
      }
      const targetScope: LibraryScope =
        scope.kind === 'folder' && scope.folderId === id ? { kind: 'all' } : scope
      if (targetScope !== scope) {
        setScopeState(targetScope)
        setCheckedIds(new Set())
      }
      await refreshFolders()
      await loadNotes({
        scope: targetScope,
        keyword: queryRef.current.keyword,
        sort: queryRef.current.sort
      })
      toast.success('文件夹已删除，其中笔记已回到未分类')
    } catch (error) {
      notifyError(error)
    }
  }

  async function exportNotes(ids: string[]): Promise<void> {
    if (!ids.length) return
    await noteApi.flushCurrent()
    try {
      const result = unwrap(await window.api.library.exportNotes({ noteIds: ids }))
      if (!result) return
      toast.success(`已导出 ${result.count} 篇笔记到 ${result.directory}`)
    } catch (error) {
      notifyError(error)
    }
  }

  async function exportNote(note: LibraryNote, format: LibraryExportFormat): Promise<void> {
    await noteApi.flushCurrent()
    const content =
      format === 'md'
        ? buildMarkdownExport(note.title, note.content)
        : format === 'txt'
          ? buildPlainTextExport(note.title, note.content)
          : buildLibraryHtmlExport(note.title, note.content)
    try {
      const filePath = unwrap(
        await window.api.library.saveExportFile({
          fileName: buildExportFileName(note.title, format),
          content
        })
      )
      if (filePath) toast.success(`已导出到 ${filePath}`)
    } catch (error) {
      notifyError(error)
    }
  }

  async function saveImage(dataUrl: string): Promise<string | null> {
    try {
      return unwrap(await window.api.library.saveImage({ dataUrl }))
    } catch (error) {
      notifyError(error)
      return null
    }
  }

  return {
    ...noteApi,
    folders,
    scope,
    search,
    sort,
    notes,
    listLoading,
    listError,
    checkedIds,
    setScope,
    setSearch,
    setSort,
    toggleCheck,
    clearChecked,
    reloadList,
    createNote,
    createNoteFromClipboard,
    importNotes,
    duplicateNote,
    trashNotes,
    restoreNotes,
    purgeNotes,
    clearTrash,
    togglePinned,
    moveNotes,
    saveFolder,
    deleteFolder,
    exportNotes,
    exportNote,
    saveImage
  }
}
