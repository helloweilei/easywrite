import { useState } from 'react'
import { ChevronDown, ChevronRight, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { PipelineLink } from '@renderer/features/pipeline/PipelineLink'
import type { Chapter } from '@shared/types'
import type { ChapterGroup } from '@shared/chapter-groups'
import type { ExportFormat } from './chapter-types'
import { NewChapterDialog } from './NewChapterDialog'

interface ChapterListProps {
  /** 按卷分组后的章节；无卷时由上层统一归入「默认卷」 */
  groups: ChapterGroup[]
  currentId: string | null
  onOpen: (id: string) => void
  /** 手动新建：提交标题（空串表示用默认名） */
  onManualCreate: (title: string) => Promise<void> | void
  /** AI 一键生成：提交标题（空串表示由 AI 拟定） */
  onAiCreate: (title?: string) => Promise<void>
  onRemove: (chapter: Chapter) => void
  onExportChapter: (format: ExportFormat) => void
  onExportBook: (format: ExportFormat) => void
  onImport: () => void
}

/**
 * 左侧章节列表：新建、切换、删除，以及导出/导入入口。
 * 「待删除章节」由本组件自持，避免把它提升成整个工作区的状态。
 */
export function ChapterList({
  groups,
  currentId,
  onOpen,
  onManualCreate,
  onAiCreate,
  onRemove,
  onExportChapter,
  onExportBook,
  onImport
}: ChapterListProps) {
  const [pendingDelete, setPendingDelete] = useState<Chapter | null>(null)
  const [newChapterOpen, setNewChapterOpen] = useState(false)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())

  const toggleGroup = (key: string) => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="flex w-60 shrink-0 flex-col border-r border-border">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-medium">章节</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" title="新建章节" onClick={() => setNewChapterOpen(true)}>
            <Plus size={14} /> 新建
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" title="导出 / 导入" className="h-8 w-8">
                <MoreHorizontal size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onExportChapter('md')}>
                导出本章（Markdown）
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onExportChapter('txt')}>
                导出本章（纯文本）
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onExportBook('md')}>
                导出全书（Markdown）
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onExportBook('txt')}>
                导出全书（纯文本）
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onImport}>导入文稿（TXT/MD 按标题拆分）</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {groups.map((group) => {
          const isCollapsed = collapsedGroups.has(group.key)
          return (
            <div key={group.key} className="pb-1">
              <button
                title={isCollapsed ? '展开该卷' : '折叠该卷'}
                className="flex w-full items-center gap-1 px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                onClick={() => toggleGroup(group.key)}
              >
                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span className="truncate">{group.title}</span>
                <span className="ml-auto shrink-0 tabular-nums">{group.items.length}</span>
              </button>

              {!isCollapsed &&
                group.items.map(({ chapter, ordinal }) => (
                  <div
                    key={chapter.id}
                    className={
                      'group flex cursor-pointer items-center justify-between gap-2 py-2 pl-6 pr-3 text-sm ' +
                      (chapter.id === currentId
                        ? 'bg-accent text-accent-foreground'
                        : 'hover:bg-accent/50')
                    }
                    onClick={() => onOpen(chapter.id)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {ordinal}
                      </span>
                      <span className="truncate">{chapter.title}</span>
                    </span>
                    <button
                      title="删除章节"
                      className="hidden shrink-0 text-destructive/80 hover:text-destructive group-hover:block"
                      onClick={(event) => {
                        event.stopPropagation()
                        setPendingDelete(chapter)
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}

              {/* 空卷仍展示出来，方便用户继续往里加章节 */}
              {!isCollapsed && group.items.length === 0 && (
                <p className="py-2 pl-6 pr-3 text-xs text-muted-foreground">暂无章节</p>
              )}
            </div>
          )
        })}
        {groups.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            暂无章节，点击「新建」或运行 <PipelineLink />
          </p>
        )}
      </div>

      <NewChapterDialog
        open={newChapterOpen}
        onOpenChange={setNewChapterOpen}
        onManualCreate={onManualCreate}
        onAiCreate={onAiCreate}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={`删除《${pendingDelete?.title ?? ''}》`}
        description="删除后本章正文将一并移除且无法恢复。若该章节关联了大纲，大纲条目会保留。"
        confirmText="删除章节"
        destructive
        onConfirm={() => pendingDelete && onRemove(pendingDelete)}
      />
    </div>
  )
}
