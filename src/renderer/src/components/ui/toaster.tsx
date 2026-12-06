import { CircleAlert, CircleCheck, Info, Nut, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToastStore, type ToastTone } from '@renderer/store/toast'
import { Button } from './button'

const TONE_ICON: Record<ToastTone, typeof Info> = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info
}

const TONE_ICON_CLASS: Record<ToastTone, string> = {
  success: 'text-success',
  error: 'text-destructive',
  info: 'text-primary'
}

/**
 * 全局轻提示容器：固定浮在右下角，浮层展示、自动消失，不参与布局。
 * 内容允许换行（导出路径通常较长），并且可以选中复制。
 */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts)
  const dismiss = useToastStore((state) => state.dismiss)
  const focus = useToastStore((state) => state.focus)
  const unfocus = useToastStore((state) => state.unfocus)

  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((item) => {
        const Icon = TONE_ICON[item.tone]
        return (
          <div
            key={item.id}
            role="status"
            className="pointer-events-auto flex animate-in animate-out items-start gap-2 rounded-lg border border-border bg-popover px-3 py-2.5 text-sm text-popover-foreground shadow-lg fade-in fade-out slide-in-from-bottom-2 slide-out-to-top-2"
            onMouseEnter={() => focus(item.id)}
            onMouseLeave={() => unfocus(item.id)}
          >
            <Icon size={16} className={cn('mt-0.5 shrink-0', TONE_ICON_CLASS[item.tone])} />
            <p className="min-w-0 flex-1 select-text whitespace-pre-wrap break-all leading-relaxed">
              {item.message}
            </p>
            <Button
              variant="ghost"
              aria-label="关闭提示"
              className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => dismiss(item.id)}
            >
              <X size={14} />
            </Button>
          </div>
        )
      })}
    </div>
  )
}
