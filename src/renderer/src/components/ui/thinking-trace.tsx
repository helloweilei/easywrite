import { useState } from 'react'
import { Brain, ChevronDown } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

/**
 * 模型的思考过程：默认展开、可折叠。
 * 实时流式与历史回看共用同一组件，保证两处展示格式一致。
 */
export function ThinkingTrace({ content }: { content: string }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/30">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left"
      >
        <Brain size={14} className="shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium text-muted-foreground">深度思考</span>
        <ChevronDown
          size={14}
          className={cn(
            'ml-auto shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>
      {open && (
        <pre className="max-h-60 overflow-auto whitespace-pre-wrap border-t border-dashed border-border px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {content}
        </pre>
      )}
    </div>
  )
}
