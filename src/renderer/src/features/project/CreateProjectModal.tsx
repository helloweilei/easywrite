import { useState, type FormEvent } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import { useProjectStore } from '@renderer/store/project'
import { cn } from '@renderer/lib/utils'
import type { StartingPoint } from '@shared/types'

const STARTING_POINTS: { value: StartingPoint; label: string }[] = [
  { value: 'auto', label: '一键托管' },
  { value: 'outline', label: '自建大纲' },
  { value: 'blank', label: '空白起步' }
]

interface CreateProjectModalProps {
  open: boolean
  onClose: () => void
}

export function CreateProjectModal({ open, onClose }: CreateProjectModalProps) {
  const create = useProjectStore((s) => s.create)
  const [name, setName] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [startingPoint, setStartingPoint] = useState<StartingPoint>('blank')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reset = () => {
    setName('')
    setSynopsis('')
    setStartingPoint('blank')
    setError(null)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError('请填写书名')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await create({ name: name.trim(), synopsis: synopsis.trim() || undefined, startingPoint })
      reset()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新建作品</DialogTitle>
          <DialogDescription>选择一种起步方式，之后可随时调整创作自由度。</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">书名</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="给作品起个名字"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">简介（可选）</span>
            <Textarea
              rows={3}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="一句话介绍这个故事"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">起步方式</span>
            <div className="flex gap-2">
              {STARTING_POINTS.map((item) => {
                const active = startingPoint === item.value
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setStartingPoint(item.value)}
                    className={cn(
                      'flex-1 rounded-md border px-3 py-2 text-sm transition-colors',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input text-foreground hover:bg-accent hover:text-accent-foreground'
                    )}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              <X size={16} /> 取消
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" /> 创建中…
                </>
              ) : (
                <>
                  <Check size={16} /> 创建
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
