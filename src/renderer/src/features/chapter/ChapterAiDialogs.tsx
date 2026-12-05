import { Wand2, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/input'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'

interface GenerateChapterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** 生成整章前的确认：会覆盖现有正文，必须显式确认 */
export function GenerateChapterDialog({ open, onOpenChange, onConfirm }: GenerateChapterDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="生成整章正文"
      description="AI 将根据大纲与上下文重新生成本章正文，当前内容（含未保存的修改）会被覆盖。确定继续？"
      confirmText="生成正文"
      destructive
      onConfirm={onConfirm}
    />
  )
}

interface ContinueChapterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** 续写前的确认：不覆盖已有内容，仅追加 */
export function ContinueChapterDialog({ open, onOpenChange, onConfirm }: ContinueChapterDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="续写本章"
      description="AI 将在本章正文末尾接着创作，不覆盖已有内容。确定开始续写？"
      confirmText="开始续写"
      onConfirm={onConfirm}
    />
  )
}

interface RewriteChapterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 改写要求，为空时禁用提交 */
  instruction: string
  onInstructionChange: (instruction: string) => void
  /** 已选中的正文片段（用于预览与文案） */
  selectedText: string
  hasSelection: boolean
  onConfirm: () => void
}

/** 改写要求输入：有选区时只改选中段落，无选区时为整章改写 */
export function RewriteChapterDialog({
  open,
  onOpenChange,
  instruction,
  onInstructionChange,
  selectedText,
  hasSelection,
  onConfirm
}: RewriteChapterDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{hasSelection ? '改写选中段落' : '改写整章'}</DialogTitle>
          <DialogDescription>
            {hasSelection
              ? `AI 只会重写你选中的 ${selectedText.length} 字，其余正文保持不变。`
              : '描述你的改写要求，AI 将按此重写本章正文（会覆盖当前内容）。若只改某段，请先在编辑器中选中它。'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-2">
          {hasSelection && (
            <div className="max-h-28 overflow-y-auto rounded-md border border-border bg-muted/40 p-2 text-xs leading-5 text-muted-foreground">
              {selectedText}
            </div>
          )}
          <Textarea
            autoFocus
            rows={3}
            value={instruction}
            onChange={(event) => onInstructionChange(event.target.value)}
            placeholder="例如：润色文字，增强画面感与节奏"
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            <X size={16} /> 取消
          </Button>
          <Button onClick={onConfirm} disabled={!instruction.trim()}>
            <Wand2 size={16} /> {hasSelection ? '改写选中段落' : '开始改写'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
