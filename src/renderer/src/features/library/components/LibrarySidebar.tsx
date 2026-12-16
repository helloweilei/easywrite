import {
  Folder,
  FolderPlus,
  Inbox,
  MoreHorizontal,
  Pencil,
  Pin,
  StickyNote,
  Trash2
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import type { LibraryFolder } from '@shared/library'
import { cn } from '@renderer/lib/utils'
import type { LibraryScope } from '../model/library-view'

interface LibrarySidebarProps {
  folders: LibraryFolder[]
  scope: LibraryScope
  onScopeChange: (scope: LibraryScope) => void
  onCreateFolder: () => void
  onRenameFolder: (folder: LibraryFolder) => void
  onDeleteFolder: (folder: LibraryFolder) => void
}

const rowBase =
  'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors'

function isScopeActive(scope: LibraryScope, target: LibraryScope): boolean {
  if (scope.kind !== target.kind) return false
  if (scope.kind === 'folder' && target.kind === 'folder') {
    return scope.folderId === target.folderId
  }
  return true
}

/** 资料库左侧分类栏：全部 / 置顶 / 回收站 / 未分类 + 文件夹管理 */
export function LibrarySidebar({
  folders,
  scope,
  onScopeChange,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder
}: LibrarySidebarProps) {
  const smartEntries: { scope: LibraryScope; label: string; icon: typeof StickyNote }[] = [
    { scope: { kind: 'all' }, label: '全部笔记', icon: StickyNote },
    { scope: { kind: 'pinned' }, label: '置顶', icon: Pin },
    { scope: { kind: 'uncategorized' }, label: '未分类', icon: Inbox },
    { scope: { kind: 'trash' }, label: '回收站', icon: Trash2 }
  ]

  return (
    <aside className="flex h-full w-full min-w-0 flex-col border-r border-border bg-card/20">
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">资料库</h2>
      </div>

      <div className="flex flex-col gap-0.5 px-2 py-1">
        {smartEntries.map(({ scope: target, label, icon: Icon }) => (
          <button
            key={target.kind}
            type="button"
            onClick={() => onScopeChange(target)}
            className={cn(
              rowBase,
              isScopeActive(scope, target)
                ? 'bg-accent font-medium text-accent-foreground'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
          >
            <Icon size={15} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between px-3 py-1">
        <span className="text-xs font-medium text-muted-foreground">文件夹</span>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          title="新建文件夹"
          onClick={onCreateFolder}
        >
          <FolderPlus size={14} />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {folders.length === 0 ? (
          <p className="px-2.5 py-2 text-xs leading-5 text-muted-foreground">
            还没有文件夹，点击右上角 + 新建，把不同主题的灵感分类整理。
          </p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {folders.map((folder) => {
              const target: LibraryScope = { kind: 'folder', folderId: folder.id }
              const active = isScopeActive(scope, target)
              return (
                <div
                  key={folder.id}
                  className={cn(
                    'group flex items-center rounded-md transition-colors',
                    active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onScopeChange(target)}
                    className={cn(
                      rowBase,
                      'min-w-0 flex-1',
                      active ? 'font-medium' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Folder size={15} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                    {folder.noteCount > 0 && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {folder.noteCount}
                      </span>
                    )}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        title="文件夹操作"
                        className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-background/60 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => onRenameFolder(folder)}>
                        <Pencil size={13} />
                        重命名
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => onDeleteFolder(folder)}
                      >
                        <Trash2 size={13} />
                        删除文件夹
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}
