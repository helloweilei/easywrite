import { useMemo, type RefObject } from 'react'
import {
  ChevronDown,
  ClipboardPaste,
  Download,
  Eraser,
  Folder,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Input } from '@renderer/components/ui/input'
import {
  LIBRARY_SORT_LABELS,
  LIBRARY_SORTS,
  formatLibraryTime,
  getLibraryNoteTitle,
  type LibraryNoteSummary,
  type LibrarySort
} from '@shared/library'
import { cn } from '@renderer/lib/utils'
import type { LibraryScope } from '../model/library-view'

interface LibraryNoteListProps {
  title: string
  scope: LibraryScope
  notes: LibraryNoteSummary[]
  loading: boolean
  error: string | null
  activeId: string | null
  checkedIds: ReadonlySet<string>
  search: string
  sort: LibrarySort
  searchInputRef: RefObject<HTMLInputElement>
  onSearchChange: (value: string) => void
  onSortChange: (sort: LibrarySort) => void
  onOpen: (id: string) => void
  onToggleCheck: (id: string) => void
  onClearChecked: () => void
  onRetry: () => void
  onCreate: () => void
  onCreateFromClipboard: () => void
  onImport: () => void
  onExportNotes: (ids: string[]) => void
  onMoveNotes: (ids: string[]) => void
  onTrashNotes: (ids: string[]) => void
  onRestoreNotes: (ids: string[]) => void
  onPurgeNotes: (ids: string[]) => void
  onClearTrash: () => void
}

const iconAction = 'h-8 w-8'

/** 中间笔记列表栏：搜索、排序、批量操作与卡片列表 */
export function LibraryNoteList({
  title,
  scope,
  notes,
  loading,
  error,
  activeId,
  checkedIds,
  search,
  sort,
  searchInputRef,
  onSearchChange,
  onSortChange,
  onOpen,
  onToggleCheck,
  onClearChecked,
  onRetry,
  onCreate,
  onCreateFromClipboard,
  onImport,
  onExportNotes,
  onMoveNotes,
  onTrashNotes,
  onRestoreNotes,
  onPurgeNotes,
  onClearTrash
}: LibraryNoteListProps) {
  const isTrash = scope.kind === 'trash'
  const checkedList = useMemo(() => [...checkedIds], [checkedIds])
  const showFolderName = scope.kind === 'all'
  const trimmedSearch = search.trim()

  const emptyText = trimmedSearch
    ? `没有找到匹配「${trimmedSearch}」的笔记`
    : scope.kind === 'trash'
      ? '回收站是空的'
      : scope.kind === 'pinned'
        ? '还没有置顶的笔记，可在编辑区右上角置顶常用笔记'
        : scope.kind === 'folder'
          ? '这个文件夹里还没有笔记'
          : '还没有笔记，点击右上角 + 新建，记录灵感和想法'

  return (
    <section className="flex h-full min-w-0 flex-1 flex-col border-r border-border">
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold">{title}</span>
            {!loading && <span className="text-xs text-muted-foreground">{notes.length}</span>}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className={iconAction}
              title="新建笔记 (Ctrl/⌘+N)"
              disabled={isTrash}
              onClick={onCreate}
            >
              <Plus size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={iconAction}
              title="从剪贴板新建"
              disabled={isTrash}
              onClick={onCreateFromClipboard}
            >
              <ClipboardPaste size={15} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={iconAction}
              title="导入 Markdown / 文本"
              disabled={isTrash}
              onClick={onImport}
            >
              <Upload size={15} />
            </Button>
          </div>
        </div>

        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            value={search}
            placeholder="搜索标题和正文… (Ctrl/⌘+F)"
            className="h-8 pl-8 pr-7 text-xs"
            onChange={(event) => onSearchChange(event.target.value)}
          />
          {search && (
            <button
              type="button"
              title="清空搜索"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                {LIBRARY_SORT_LABELS[sort]}
                <ChevronDown size={12} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {LIBRARY_SORTS.map((option) => (
                <DropdownMenuItem key={option} onSelect={() => onSortChange(option)}>
                  {LIBRARY_SORT_LABELS[option]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {isTrash && notes.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={onClearTrash}
            >
              <Eraser size={13} />
              清空回收站
            </Button>
          )}
        </div>
      </div>

      {checkedIds.size > 0 && (
        <div className="flex flex-col gap-1.5 border-b border-border bg-accent/40 px-3 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">已选 {checkedIds.size} 项</span>
            <button
              type="button"
              onClick={onClearChecked}
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              取消选择
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {isTrash ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onRestoreNotes(checkedList)}
                >
                  <RotateCcw size={12} />
                  恢复
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onPurgeNotes(checkedList)}
                >
                  <Trash2 size={12} />
                  彻底删除
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onExportNotes(checkedList)}
                >
                  <Download size={12} />
                  导出
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onMoveNotes(checkedList)}
                >
                  <Folder size={12} />
                  移动
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onTrashNotes(checkedList)}
                >
                  <Trash2 size={12} />
                  删除
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && notes.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
            <Loader2 size={14} className="mr-2 animate-spin" />
            加载中…
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground">
            <p className="text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              重试
            </Button>
          </div>
        ) : notes.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs leading-6 text-muted-foreground">{emptyText}</p>
        ) : (
          notes.map((note) => {
            const active = note.id === activeId
            const checked = checkedIds.has(note.id)
            return (
              <div
                key={note.id}
                className={cn(
                  'group flex cursor-pointer items-start gap-2 border-b border-border/60 px-3 py-2.5 transition-colors',
                  active ? 'bg-accent' : 'hover:bg-accent/50'
                )}
                onClick={() => onOpen(note.id)}
              >
                <input
                  type="checkbox"
                  aria-label="选择笔记"
                  checked={checked}
                  className={cn(
                    'mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary',
                    checked ? 'opacity-100' : 'opacity-0 transition-opacity group-hover:opacity-100'
                  )}
                  onClick={(event) => event.stopPropagation()}
                  onChange={() => onToggleCheck(note.id)}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {note.pinned && <Pin size={12} className="shrink-0 text-primary" />}
                    <span className="truncate text-sm font-medium">
                      {getLibraryNoteTitle(note.title)}
                    </span>
                  </div>
                  {note.excerpt && (
                    <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {note.excerpt}
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="shrink-0">
                      {formatLibraryTime(note.deletedAt ?? note.updatedAt)}
                    </span>
                    {showFolderName && note.folderName && (
                      <span className="truncate">· {note.folderName}</span>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
