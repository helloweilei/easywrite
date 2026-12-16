import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { LIBRARY_FOLDER_NAME_MAX } from '@shared/library'

interface LibraryFolderDialogProps {
  open: boolean
  mode: 'create' | 'rename'
  initialName?: string
  onOpenChange: (open: boolean) => void
  /** 提交失败时抛错，弹窗内直接展示错误信息并保持打开 */
  onSubmit: (name: string) => Promise<void>
}

/** 新建 / 重命名资料库文件夹弹窗 */
export function LibraryFolderDialog({
  open,
  mode,
  initialName = '',
  onOpenChange,
  onSubmit
}: LibraryFolderDialogProps) {
  const [name, setName] = useState(initialName)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setError(null)
    setSubmitting(false)
  }, [open, initialName])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError('请输入文件夹名称')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(trimmed)
      onOpenChange(false)
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>{mode === 'create' ? '新建文件夹' : '重命名文件夹'}</DialogTitle>
            <DialogDescription>用文件夹整理不同主题的灵感与资料。</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Input
              autoFocus
              value={name}
              maxLength={LIBRARY_FOLDER_NAME_MAX}
              placeholder="文件夹名称"
              onChange={(event) => setName(event.target.value)}
            />
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
