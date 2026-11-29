import { Check, History, PanelRight, Pencil, Square, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'

interface ChapterHeaderProps {
  chapterNumber: number
  title: string
  editing: boolean
  saved: boolean
  notice: string | null
  wordCount: number
  streaming: boolean
  contextOpen: boolean
  onTitleChange: (title: string) => void
  onStartEdit: () => void
  onCancelEdit: () => void
  onSave: () => void
  onStop: () => void
  onToggleContext: () => void
  onOpenHistory: () => void
}

/**
 * 章节顶栏：序号、标题、字数与状态，以及随编辑/生成状态切换的主操作。
 * 空间不足时整组操作折行，不横向溢出压到右侧面板。
 */
export function ChapterHeader({
  chapterNumber,
  title,
  editing,
  saved,
  notice,
  wordCount,
  streaming,
  contextOpen,
  onTitleChange,
  onStartEdit,
  onCancelEdit,
  onSave,
  onStop,
  onToggleContext,
  onOpenHistory
}: ChapterHeaderProps) {
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2">
      <span className="shrink-0 text-sm font-medium text-muted-foreground">第 {chapterNumber} 章</span>
      {editing ? (
        <Input
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder="章节标题"
          className="h-8 min-w-0 max-w-[180px] flex-1"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate font-medium">{title || '未命名章节'}</span>
      )}
      {/* 不设 shrink-0：窄列时整组折到下一行，避免横向溢出压到上下文面板 */}
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {saved && <span className="text-xs text-success">已保存</span>}
        {notice && (
          <span className="max-w-[240px] truncate text-xs text-success" title={notice}>
            {notice}
          </span>
        )}
        <span className="text-xs tabular-nums text-muted-foreground">{wordCount} 字</span>
        {streaming ? (
          <Button size="sm" variant="danger" title="停止当前 AI 生成" onClick={onStop}>
            <Square size={14} /> 停止
          </Button>
        ) : editing ? (
          <>
            <Button size="sm" variant="ghost" title="放弃未保存的修改" onClick={onCancelEdit}>
              <X size={14} /> 取消
            </Button>
            <Button size="sm" title="保存标题与正文" onClick={onSave}>
              <Check size={14} /> 保存
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant={contextOpen ? 'secondary' : 'ghost'}
              title="查看并裁剪 AI 生成时注入的上下文"
              onClick={onToggleContext}
            >
              <PanelRight size={14} /> 上下文
            </Button>
            <Button size="sm" variant="ghost" title="版本历史与回滚" onClick={onOpenHistory}>
              <History size={14} /> 历史
            </Button>
            <Button size="sm" variant="outline" title="手动编辑标题与正文" onClick={onStartEdit}>
              <Pencil size={14} /> 编辑
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
