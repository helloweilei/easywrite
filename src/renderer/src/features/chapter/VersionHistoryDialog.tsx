import { useCallback, useEffect, useState } from 'react'
import { History, RotateCcw, Save } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { unwrap } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/utils'
import type { ChapterVersion, ChapterVersionSource } from '@shared/types'

const SOURCE_LABELS: Record<ChapterVersionSource, string> = {
  'pre-ai': 'AI 覆盖前',
  ai: 'AI 生成',
  manual: '手动存档',
  restore: '回滚前'
}

/** 版本时间展示：同年省略年份，保持列表紧凑 */
function formatTime(iso: string): string {
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  const pad = (n: number) => String(n).padStart(2, '0')
  const base = `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  return sameYear ? base : `${date.getFullYear()}-${base}`
}

interface VersionHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  chapterId: string | null
  /** 回滚成功后通知父组件重读正文 */
  onRestored: () => void
}

/** 章节版本历史：列出快照（新 -> 旧），支持手动存档与回滚 */
export function VersionHistoryDialog({
  open,
  onOpenChange,
  chapterId,
  onRestored
}: VersionHistoryDialogProps) {
  const [versions, setVersions] = useState<ChapterVersion[]>([])
  const [error, setError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<ChapterVersion | null>(null)

  const load = useCallback(async () => {
    if (!chapterId) return
    try {
      setVersions(unwrap(await window.api.chapter.versions(chapterId)))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [chapterId])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const saveSnapshot = async () => {
    if (!chapterId) return
    setError(null)
    try {
      unwrap(await window.api.chapter.saveVersion({ chapterId }))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const restore = async (version: ChapterVersion) => {
    setError(null)
    try {
      unwrap(await window.api.chapter.restoreVersion({ versionId: version.id }))
      await load()
      onRestored()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History size={16} /> 版本历史
            </DialogTitle>
            <DialogDescription>
              AI 每次覆盖正文前后都会自动快照；也可手动存档当前版本。回滚前会先保存当前内容。
            </DialogDescription>
          </DialogHeader>

          <div className="flex shrink-0 items-center justify-between px-6 pb-3">
            <span className="text-xs text-muted-foreground">
              共 {versions.length} 个版本（每章最多保留 50 个）
            </span>
            <Button size="sm" variant="outline" onClick={() => void saveSnapshot()}>
              <Save size={14} /> 存档当前版本
            </Button>
          </div>

          <DialogBody className="max-h-80">
            {error && <p className="mb-2 text-sm text-destructive">{error}</p>}
            {versions.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                暂无版本。生成或手动存档后会出现在这里。
              </p>
            )}
            {versions.map((version, index) => (
              <div
                key={version.id}
                className={cn(
                  'flex items-center gap-3 border-b border-border py-2 text-sm last:border-b-0',
                  index === 0 && 'font-medium'
                )}
              >
                <span className="w-20 shrink-0 text-xs text-muted-foreground">
                  {formatTime(version.createdAt)}
                </span>
                <span className="w-20 shrink-0">
                  <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                    {SOURCE_LABELS[version.source]}
                  </span>
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {version.wordCount} 字{index === 0 ? ' · 当前' : ''}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  title="回滚到该版本（当前内容会先自动存档）"
                  onClick={() => setRestoring(version)}
                >
                  <RotateCcw size={14} /> 回滚
                </Button>
              </div>
            ))}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(v) => !v && setRestoring(null)}
        title="回滚到该版本"
        description={`将用「${restoring ? formatTime(restoring.createdAt) : ''}」的快照覆盖当前正文（回滚前当前内容会先存档）。确定继续？`}
        confirmText="回滚"
        onConfirm={() => restoring && void restore(restoring)}
      />
    </>
  )
}
