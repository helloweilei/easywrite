import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface PageShellProps {
  title: string
  description?: string
  /** 标题栏右侧操作区（按钮等） */
  actions?: ReactNode
  /** 内容区最大宽度类名，默认 max-w-3xl（居中阅读） */
  contentClassName?: string
  children: ReactNode
}

/**
 * 页面外壳：固定标题栏 + 可滚动内容区。
 * 标题栏不随列表滚动，列表在内容区独立滚动（满足「滚动时标题固定、只滚列表」）。
 */
export function PageShell({ title, description, actions, contentClassName, children }: PageShellProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-8 py-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn('mx-auto px-8 py-6', contentClassName ?? 'max-w-3xl')}>{children}</div>
      </div>
    </div>
  )
}
