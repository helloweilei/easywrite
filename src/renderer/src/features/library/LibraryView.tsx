import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import {
  LIBRARY_LIST_MAX_WIDTH,
  LIBRARY_LIST_MIN_WIDTH,
  LIBRARY_SIDEBAR_MAX_WIDTH,
  LIBRARY_SIDEBAR_MIN_WIDTH,
  useLayoutStore
} from '@renderer/store/layout'
import type { LibraryFolder } from '@shared/library'
import { useLibrary } from './hooks/use-library'
import type { LibraryScope } from './model/library-view'
import { LibrarySidebar } from './components/LibrarySidebar'
import { LibraryNoteList } from './components/LibraryNoteList'
import { LibraryNoteEditor } from './components/LibraryNoteEditor'
import { LibraryFolderDialog } from './components/LibraryFolderDialog'
import { LibraryMoveDialog } from './components/LibraryMoveDialog'

interface FolderDialogState {
  mode: 'create' | 'rename'
  folder: LibraryFolder | null
}

interface ConfirmState {
  title: string
  description: string
  confirmText: string
  destructive?: boolean
  onConfirm: () => void
}

/** 编辑区最小宽度：拖拽调节左两栏时至少给正文留出可用空间 */
const EDITOR_MIN_WIDTH = 280

function getScopeTitle(scope: LibraryScope, folders: LibraryFolder[]): string {
  if (scope.kind === 'folder') {
    return folders.find((folder) => folder.id === scope.folderId)?.name ?? '文件夹'
  }
  if (scope.kind === 'pinned') return '置顶'
  if (scope.kind === 'trash') return '回收站'
  if (scope.kind === 'uncategorized') return '未分类'
  return '全部笔记'
}

/** 资料库页面：分类栏 + 笔记列表 + 编辑区三栏布局，全局可用不依赖项目 */
export function LibraryView() {
  const library = useLibrary()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const controllerRef = useRef(library)
  controllerRef.current = library

  const [folderDialog, setFolderDialog] = useState<FolderDialogState | null>(null)
  const [moveDialog, setMoveDialog] = useState<{ ids: string[] } | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)

  const storedSidebarWidth = useLayoutStore((s) => s.librarySidebarWidth)
  const storedListWidth = useLayoutStore((s) => s.libraryListWidth)
  const setLibrarySidebarWidth = useLayoutStore((s) => s.setLibrarySidebarWidth)
  const setLibraryListWidth = useLayoutStore((s) => s.setLibraryListWidth)
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)

  // 容器宽度变化（窗口缩放、右侧 Agent 面板展开/收起）时收紧两栏上限，避免把编辑区挤没
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const updateWidth = (): void => setContainerWidth(element.clientWidth)
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const sidebarWidth = containerWidth
    ? Math.max(
        LIBRARY_SIDEBAR_MIN_WIDTH,
        Math.min(
          storedSidebarWidth,
          LIBRARY_SIDEBAR_MAX_WIDTH,
          containerWidth - LIBRARY_LIST_MIN_WIDTH - EDITOR_MIN_WIDTH
        )
      )
    : Math.min(storedSidebarWidth, LIBRARY_SIDEBAR_MAX_WIDTH)
  const listWidth = containerWidth
    ? Math.max(
        LIBRARY_LIST_MIN_WIDTH,
        Math.min(
          storedListWidth,
          LIBRARY_LIST_MAX_WIDTH,
          containerWidth - sidebarWidth - EDITOR_MIN_WIDTH
        )
      )
    : Math.min(storedListWidth, LIBRARY_LIST_MAX_WIDTH)

  /** 拖动分类栏与笔记列表之间的分隔线：分类栏宽度 = 鼠标 X - 容器左缘 */
  const handleResizeSidebar = (clientX: number): void => {
    const element = containerRef.current
    if (!element) return
    const maxWidth = containerWidth
      ? Math.min(
          LIBRARY_SIDEBAR_MAX_WIDTH,
          containerWidth - listWidth - EDITOR_MIN_WIDTH
        )
      : LIBRARY_SIDEBAR_MAX_WIDTH
    const nextWidth = clientX - element.getBoundingClientRect().left
    setLibrarySidebarWidth(Math.min(nextWidth, Math.max(LIBRARY_SIDEBAR_MIN_WIDTH, maxWidth)))
  }

  /** 拖动笔记列表与编辑区之间的分隔线：列表宽度 = 鼠标 X - 容器左缘 - 分类栏宽度 */
  const handleResizeList = (clientX: number): void => {
    const element = containerRef.current
    if (!element) return
    const maxWidth = containerWidth
      ? Math.min(LIBRARY_LIST_MAX_WIDTH, containerWidth - sidebarWidth - EDITOR_MIN_WIDTH)
      : LIBRARY_LIST_MAX_WIDTH
    const nextWidth = clientX - element.getBoundingClientRect().left - sidebarWidth
    setLibraryListWidth(Math.min(nextWidth, Math.max(LIBRARY_LIST_MIN_WIDTH, maxWidth)))
  }

  // 全局快捷键：新建 / 立即保存 / 聚焦搜索（仅资料库挂载期间生效）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.shiftKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'n') {
        event.preventDefault()
        void controllerRef.current.createNote()
        return
      }
      if (key === 's') {
        event.preventDefault()
        void controllerRef.current.saveNow()
        return
      }
      if (key === 'f') {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const activeNote = library.activeNote

  const requestTrash = (ids: string[]): void => {
    void library.trashNotes(ids)
  }

  const requestPurge = (ids: string[]): void => {
    setConfirm({
      title: ids.length > 1 ? `彻底删除 ${ids.length} 篇笔记？` : '彻底删除这篇笔记？',
      description: '彻底删除后无法恢复，笔记内容将被永久清除。',
      confirmText: '彻底删除',
      destructive: true,
      onConfirm: () => void library.purgeNotes(ids)
    })
  }

  const requestClearTrash = (): void => {
    setConfirm({
      title: '清空回收站？',
      description: '回收站中的所有笔记都将被彻底删除，无法恢复。',
      confirmText: '清空回收站',
      destructive: true,
      onConfirm: () => void library.clearTrash()
    })
  }

  const requestDeleteFolder = (folder: LibraryFolder): void => {
    setConfirm({
      title: `删除文件夹「${folder.name}」？`,
      description: '文件夹中的笔记会回到「未分类」，不会被删除。',
      confirmText: '删除文件夹',
      destructive: true,
      onConfirm: () => void library.deleteFolder(folder.id)
    })
  }

  return (
    <div ref={containerRef} className="flex h-full min-w-0">
      <div className="flex h-full shrink-0" style={{ width: sidebarWidth }}>
        <LibrarySidebar
          folders={library.folders}
          scope={library.scope}
          onScopeChange={library.setScope}
          onCreateFolder={() => setFolderDialog({ mode: 'create', folder: null })}
          onRenameFolder={(folder) => setFolderDialog({ mode: 'rename', folder })}
          onDeleteFolder={requestDeleteFolder}
        />
      </div>

      <div className="relative flex h-full shrink-0" style={{ width: listWidth }}>
        <ResizeHandle onDrag={handleResizeSidebar} />
        <LibraryNoteList
          title={getScopeTitle(library.scope, library.folders)}
          scope={library.scope}
          notes={library.notes}
          loading={library.listLoading}
          error={library.listError}
          activeId={activeNote?.id ?? null}
          checkedIds={library.checkedIds}
          search={library.search}
          sort={library.sort}
          searchInputRef={searchInputRef}
          onSearchChange={library.setSearch}
          onSortChange={library.setSort}
          onOpen={(id) => void library.openNote(id)}
          onToggleCheck={library.toggleCheck}
          onClearChecked={library.clearChecked}
          onRetry={() => void library.reloadList()}
          onCreate={() => void library.createNote()}
          onCreateFromClipboard={() => void library.createNoteFromClipboard()}
          onImport={() => void library.importNotes()}
          onExportNotes={(ids) => void library.exportNotes(ids)}
          onMoveNotes={(ids) => setMoveDialog({ ids })}
          onTrashNotes={requestTrash}
          onRestoreNotes={(ids) => void library.restoreNotes(ids)}
          onPurgeNotes={requestPurge}
          onClearTrash={requestClearTrash}
        />
      </div>

      <div className="relative flex min-w-40 flex-1 flex-col overflow-x-hidden">
        <ResizeHandle onDrag={handleResizeList} />
        <LibraryNoteEditor
          note={activeNote}
          loading={library.detailLoading}
          saveState={library.saveState}
          onTitleChange={library.updateTitle}
          onContentChange={library.updateContent}
          onRetrySave={() => void library.saveNow()}
          onTogglePin={() => {
            if (activeNote) void library.togglePinned(activeNote.id, !activeNote.pinned)
          }}
          onMove={() => {
            if (activeNote) setMoveDialog({ ids: [activeNote.id] })
          }}
          onDuplicate={() => {
            if (activeNote) void library.duplicateNote(activeNote)
          }}
          onTrash={() => {
            if (activeNote) void library.trashNotes([activeNote.id])
          }}
          onRestore={() => {
            if (activeNote) void library.restoreNotes([activeNote.id])
          }}
          onPurge={() => {
            if (activeNote) requestPurge([activeNote.id])
          }}
          onExport={(format) => {
            if (activeNote) void library.exportNote(activeNote, format)
          }}
          onSaveImage={library.saveImage}
          onCreate={() => void library.createNote()}
          onImport={() => void library.importNotes()}
        />
      </div>

      <LibraryFolderDialog
        open={Boolean(folderDialog)}
        mode={folderDialog?.mode ?? 'create'}
        initialName={folderDialog?.folder?.name ?? ''}
        onOpenChange={(open) => {
          if (!open) setFolderDialog(null)
        }}
        onSubmit={async (name) => {
          if (folderDialog?.mode === 'rename' && folderDialog.folder) {
            await library.saveFolder({ id: folderDialog.folder.id, name })
            return
          }
          await library.saveFolder({ name })
        }}
      />

      <LibraryMoveDialog
        open={Boolean(moveDialog)}
        count={moveDialog?.ids.length ?? 0}
        folders={library.folders}
        onOpenChange={(open) => {
          if (!open) setMoveDialog(null)
        }}
        onConfirm={(folderId) => {
          if (moveDialog) void library.moveNotes(moveDialog.ids, folderId)
        }}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmText={confirm?.confirmText}
        destructive={confirm?.destructive}
        onConfirm={() => confirm?.onConfirm()}
      />
    </div>
  )
}
