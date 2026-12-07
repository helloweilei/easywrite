import { useEffect, useState } from 'react'
import { PenLine, Sparkles, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { cn } from '@renderer/lib/utils'
import { useDraftStream } from '@renderer/lib/use-draft-stream'
import { useAppStore } from '@renderer/store/app'

type CreateMode = 'manual' | 'ai'

interface NewChapterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 手动创建：提交标题（空串表示用默认名） */
  onManualCreate: (title: string) => Promise<void> | void
  /** AI 一键生成：提交标题（空串表示由 AI 拟定），返回后代表大纲已入库 */
  onAiCreate: (title?: string) => Promise<void>
}

const MODES: { value: CreateMode; label: string; description: string; icon: typeof PenLine }[] = [
  {
    value: 'manual',
    label: '手动创建',
    description: '自己起标题，从空白正文开始写',
    icon: PenLine
  },
  {
    value: 'ai',
    label: 'AI 一键生成',
    description: 'AI 规划本章大纲并直接创作正文',
    icon: Sparkles
  }
]

/**
 * 新建章节弹框：在「手动创建」与「AI 一键生成」之间二选一。
 * AI 模式会先生成本章细纲写入大纲树，再据此生成正文，因此提交后需要等待大纲返回。
 */
export function NewChapterDialog({
  open,
  onOpenChange,
  onManualCreate,
  onAiCreate
}: NewChapterDialogProps) {
  const [mode, setMode] = useState<CreateMode>('manual')
  const [title, setTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // AI 规划细纲的实时字数：JSON 不便直接展示，用字数证明模型在持续产出
  const projectId = useAppStore((s) => s.projectId)
  const { streams, clear } = useDraftStream('chapterPlan')
  const planChars = projectId ? (streams[projectId]?.length ?? 0) : 0

  // 每次关闭都复位，避免上次的标题/模式残留到下一次新建
  useEffect(() => {
    if (open) return
    setMode('manual')
    setTitle('')
    setSubmitting(false)
  }, [open])

  const isAi = mode === 'ai'

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    if (isAi && projectId) clear(projectId)
    try {
      if (isAi) await onAiCreate(title.trim() || undefined)
      else await onManualCreate(title.trim())
      onOpenChange(false)
    } finally {
      setSubmitting(false)
      // 完成后清空，避免下次打开看到上一次的残留字数
      if (projectId) clear(projectId)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新建章节</DialogTitle>
          <DialogDescription>
            {isAi
              ? 'AI 会先结合已有设定与章节规划本章大纲并保存到大纲树，再据此创作正文。'
              : '选择创建方式并填写章节标题。'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            {MODES.map((item) => {
              const Icon = item.icon
              const active = mode === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  disabled={submitting}
                  onClick={() => setMode(item.value)}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors',
                    active
                      ? 'border-primary bg-accent text-accent-foreground'
                      : 'border-border hover:bg-accent/50',
                    submitting && 'cursor-not-allowed opacity-60'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Icon size={14} /> {item.label}
                  </span>
                  <span className="text-xs leading-5 text-muted-foreground">{item.description}</span>
                </button>
              )
            })}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground" htmlFor="new-chapter-title">
              {isAi ? '章节标题（可选，留空由 AI 拟定）' : '章节标题'}
            </label>
            <Input
              id="new-chapter-title"
              autoFocus
              value={title}
              disabled={submitting}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={isAi ? '例如：夜探藏书阁' : '未命名章节'}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleSubmit()
              }}
            />
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" disabled={submitting} onClick={() => onOpenChange(false)}>
            <X size={16} /> 取消
          </Button>
          <Button disabled={submitting} onClick={() => void handleSubmit()}>
            {isAi ? <Sparkles size={16} /> : <PenLine size={16} />}
            {submitting
              ? isAi
                ? planChars > 0
                  ? `正在生成大纲… ${planChars} 字`
                  : '正在生成大纲…'
                : '创建中…'
              : isAi
                ? '开始创作'
                : '创建'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
