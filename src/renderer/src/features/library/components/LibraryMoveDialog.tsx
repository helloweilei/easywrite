import { useEffect, useState } from 'react'
import { Check, Folder, Inbox } from 'lucide-react'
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
import type { LibraryFolder } from '@shared/library'
import { cn } from '@renderer/lib/utils'

interface LibraryMoveDialogProps {
  open: boolean
  count: number
  folders: LibraryFolder[]
  onOpenChange: (open: boolean) => void
  onConfirm: (folderId: string | null) => void
}

/** 移动笔记到文件夹弹窗：一次移动支持多篇，未分类作为兜底选项 */
export function LibraryMoveDialog({
  open,
  count,
  folders,
  onOpenChange,
  onConfirm
}: LibraryMoveDialogProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)

  useEffect(() => {
    if (open) setSelectedFolderId(null)
  }, [open])

  const options: { id: string | null; name: string }[] = [
    { id: null, name: '未分类' },
    ...folders.map((folder) => ({ id: folder.id, name: folder.name }))
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>移动到文件夹</DialogTitle>
          <DialogDescription>将选中的 {count} 篇笔记移动到：</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-1">
            {options.map((option) => {
              const isSelected = selectedFolderId === option.id
              return (
                <button
                  key={option.id ?? 'uncategorized'}
                  type="button"
                  onClick={() => setSelectedFolderId(option.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors',
                    isSelected
                      ? 'bg-accent text-accent-foreground'
                      : 'text-foreground hover:bg-accent/60'
                  )}
                >
                  {option.id === null ? <Inbox size={15} /> : <Folder size={15} />}
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  {isSelected && <Check size={15} className="text-primary" />}
                </button>
              )
            })}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onConfirm(selectedFolderId)
              onOpenChange(false)
            }}
          >
            移动
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
