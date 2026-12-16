import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ReactNode
} from 'react'
import MDEditor from '@uiw/react-md-editor'
import {
  Columns2,
  Copy,
  Eye,
  Folder,
  Loader2,
  MoreHorizontal,
  NotebookPen,
  PenLine,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  Upload
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import {
  LIBRARY_NOTE_TITLE_MAX,
  escapeRawHtmlForPreview,
  formatLibraryTime,
  getLibraryNoteTitle,
  type LibraryExportFormat,
  type LibraryNote
} from '@shared/library'
import { countWords } from '@renderer/lib/format'
import { cn } from '@renderer/lib/utils'
import { toast } from '@renderer/store/toast'
import { LibraryExportMenu } from './LibraryExportMenu'
import type { LibrarySaveState } from '../hooks/use-library-note'

type EditorMode = 'edit' | 'live' | 'preview'

const EDITOR_MODES: { id: EditorMode; label: string; icon: typeof PenLine }[] = [
  { id: 'edit', label: '编辑', icon: PenLine },
  { id: 'live', label: '分屏', icon: Columns2 },
  { id: 'preview', label: '预览', icon: Eye }
]

interface LibraryNoteEditorProps {
  note: LibraryNote | null
  loading: boolean
  saveState: LibrarySaveState
  onTitleChange: (value: string) => void
  onContentChange: (value: string) => void
  onRetrySave: () => void
  onTogglePin: () => void
  onMove: () => void
  onDuplicate: () => void
  onTrash: () => void
  onRestore: () => void
  onPurge: () => void
  onExport: (format: LibraryExportFormat) => void
  onSaveImage: (dataUrl: string) => Promise<string | null>
  onCreate: () => void
  onImport: () => void
}

function readFileAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

/** 右侧编辑区：标题、保存状态、编辑/分屏/预览模式、粘贴图片与单篇操作 */
export function LibraryNoteEditor({
  note,
  loading,
  saveState,
  onTitleChange,
  onContentChange,
  onRetrySave,
  onTogglePin,
  onMove,
  onDuplicate,
  onTrash,
  onRestore,
  onPurge,
  onExport,
  onSaveImage,
  onCreate,
  onImport
}: LibraryNoteEditorProps) {
  const [mode, setMode] = useState<EditorMode>('edit')
  const [uploadingImage, setUploadingImage] = useState(false)
  const noteRef = useRef(note)
  noteRef.current = note

  // Ctrl/⌘+Shift+P 在预览与编辑之间切换
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return
      if (event.key.toLowerCase() !== 'p') return
      event.preventDefault()
      setMode((prev) => (prev === 'preview' ? 'edit' : 'preview'))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const current = noteRef.current
    if (!current || current.deletedAt) return
    const items = Array.from(event.clipboardData?.items ?? [])
    const imageItem = items.find(
      (item) => item.kind === 'file' && item.type.startsWith('image/')
    )
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    const target = event.target
    if (!(target instanceof HTMLTextAreaElement)) return
    event.preventDefault()
    const start = target.selectionStart ?? current.content.length
    const end = target.selectionEnd ?? start
    const textarea = target

    void (async () => {
      setUploadingImage(true)
      try {
        const dataUrl = await readFileAsDataUrl(file)
        if (!dataUrl) {
          toast.error('读取剪贴板图片失败')
          return
        }
        const url = await onSaveImage(dataUrl)
        if (!url) return
        const latest = noteRef.current
        if (!latest || latest.id !== current.id) return
        const snippet = `![图片](${url})`
        const content = latest.content
        const insertStart = Math.min(start, content.length)
        const insertEnd = Math.min(end, content.length)
        onContentChange(`${content.slice(0, insertStart)}${snippet}${content.slice(insertEnd)}`)
        window.setTimeout(() => {
          const cursor = insertStart + snippet.length
          textarea.focus()
          textarea.setSelectionRange(cursor, cursor)
        }, 0)
      } finally {
        setUploadingImage(false)
      }
    })()
  }

  if (!note) {
    if (loading) {
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 size={16} className="mr-2 animate-spin" />
          加载笔记…
        </div>
      )
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <NotebookPen size={40} className="text-muted-foreground/50" />
        <div>
          <h2 className="text-base font-semibold">记录灵感与资料</h2>
          <p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">
            在左侧选择一篇笔记开始编辑，或新建一篇。支持 Markdown 语法、分屏预览、粘贴图片、导入与多格式导出。
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-center">
          <Button variant="primary" size="sm" onClick={onCreate}>
            <Plus size={14} />
            新建笔记
          </Button>
          <Button variant="outline" size="sm" onClick={onImport}>
            <Upload size={14} />
            导入 Markdown / 文本
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Ctrl/⌘+N 新建 · Ctrl/⌘+S 保存 · Ctrl/⌘+F 搜索 · Ctrl/⌘+Shift+P 切换预览
        </p>
      </div>
    )
  }

  if (note.deletedAt) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-6 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">{getLibraryNoteTitle(note.title)}</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              此笔记在回收站中，删除于 {formatLibraryTime(note.deletedAt)}，恢复后可继续编辑。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={onRestore}>
              <RotateCcw size={13} />
              恢复
            </Button>
            <Button variant="danger" size="sm" onClick={onPurge}>
              <Trash2 size={13} />
              彻底删除
            </Button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <div className="mx-auto max-w-3xl">
            {note.content ? (
              <MDEditor.Markdown
                source={escapeRawHtmlForPreview(note.content)}
                className="!bg-transparent"
              />
            ) : (
              <p className="text-sm text-muted-foreground">这篇笔记没有正文内容。</p>
            )}
          </div>
        </div>
      </div>
    )
  }

  const saveStatusNode: ReactNode = (() => {
    if (uploadingImage) {
      return (
        <span className="flex items-center gap-1">
          <Loader2 size={12} className="animate-spin" />
          保存图片中…
        </span>
      )
    }
    if (saveState.status === 'saving') {
      return (
        <span className="flex items-center gap-1">
          <Loader2 size={12} className="animate-spin" />
          保存中…
        </span>
      )
    }
    if (saveState.status === 'saved') return <span>已保存</span>
    if (saveState.status === 'error') {
      return (
        <button
          type="button"
          title={saveState.error ?? undefined}
          onClick={onRetrySave}
          className="text-destructive underline-offset-2 hover:underline"
        >
          保存失败，点击重试
        </button>
      )
    }
    return <span>更新于 {formatLibraryTime(note.updatedAt)}</span>
  })()

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 border-b border-border px-6 py-3">
        <div className="flex items-center gap-2">
          <input
            value={note.title}
            maxLength={LIBRARY_NOTE_TITLE_MAX}
            placeholder="无标题"
            aria-label="笔记标题"
            onChange={(event) => onTitleChange(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-xl font-semibold text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Button
            variant="ghost"
            size="icon"
            title={note.pinned ? '取消置顶' : '置顶'}
            className={cn(note.pinned && 'text-primary')}
            onClick={onTogglePin}
          >
            <Pin size={16} fill={note.pinned ? 'currentColor' : 'none'} />
          </Button>
          <LibraryExportMenu onExport={onExport} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" title="更多操作">
                <MoreHorizontal size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onMove}>
                <Folder size={13} />
                移动到文件夹…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onDuplicate}>
                <Copy size={13} />
                复制笔记
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={onTrash}
              >
                <Trash2 size={13} />
                移到回收站
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{countWords(note.content)} 字</span>
            {note.folderName && <span>· {note.folderName}</span>}
            <span>·</span>
            {saveStatusNode}
          </div>
          <div className="flex items-center gap-0.5 rounded-md border border-border p-0.5">
            {EDITOR_MODES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                title={id === 'preview' ? `${label} (Ctrl/⌘+Shift+P)` : label}
                onClick={() => setMode(id)}
                className={cn(
                  'flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors',
                  mode === id
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon size={12} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {mode === 'preview' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <div className="mx-auto max-w-3xl">
            {note.content ? (
              <MDEditor.Markdown
                source={escapeRawHtmlForPreview(note.content)}
                className="!bg-transparent"
              />
            ) : (
              <p className="text-sm text-muted-foreground">还没有内容，切回编辑模式开始记录。</p>
            )}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1" onPaste={handlePaste}>
          <MDEditor
            value={note.content}
            onChange={(value) => onContentChange(value ?? '')}
            preview={mode === 'live' ? 'live' : 'edit'}
            height="100%"
            visibleDragbar={false}
            textareaProps={{
              placeholder: '开始记录灵感、想法或摘录…（支持 Markdown，可直接粘贴图片）'
            }}
          />
        </div>
      )}
    </div>
  )
}
