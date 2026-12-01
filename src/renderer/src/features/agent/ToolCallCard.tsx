import { useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Globe,
  ListTree,
  Loader2,
  Search,
  Users,
  Wrench,
  XCircle,
  type LucideIcon
} from 'lucide-react'
import type { AgentStep, AgentToolCategory } from '@shared/types'
import { Tag } from '@renderer/components/ui/tag'
import { cn } from '@renderer/lib/utils'

/** 步骤状态的图标与配色：成功/失败/运行中/跳过（沿用语义令牌，不引入散落色值） */
const STATUS_ICON = {
  success: { icon: CheckCircle2, className: 'text-foreground' },
  failed: { icon: XCircle, className: 'text-destructive' },
  running: { icon: Loader2, className: 'animate-spin text-muted-foreground' },
  skipped: { icon: ChevronRight, className: 'text-muted-foreground' }
} as const

/** 按工具名前缀映射领域图标，未匹配的工具用通用扳手；迭代 2 起写/删除工具可在此追加区分 */
const TOOL_ICONS: [RegExp, LucideIcon][] = [
  [/^book\./, BookOpen],
  [/^chapter\.search/, Search],
  [/^chapter\./, BookOpen],
  [/^outline\./, ListTree],
  [/^world\./, Globe],
  [/^character\./, Users]
]

function getToolIcon(tool: string): LucideIcon {
  return TOOL_ICONS.find(([pattern]) => pattern.test(tool))?.[1] ?? Wrench
}

/** 业务分类 -> 小标签的文案与配色（复用通用 Tag 组件的语义变体） */
const CATEGORY_TAG: Record<AgentToolCategory, { label: string; variant: 'neutral' | 'info' | 'warning' | 'danger' }> = {
  read: { label: '读', variant: 'neutral' },
  write: { label: '写', variant: 'info' },
  config: { label: '配置', variant: 'warning' },
  delete: { label: '删除', variant: 'danger' }
}

/** 参数完整文本（tooltip 与展开视图共用） */
function prettyArgs(args: Record<string, unknown>): string {
  return JSON.stringify(args, null, 2)
}

/** 参数摘要：取 JSON 后截断，避免整段参数撑爆卡片 */
function summarizeArgs(args: Record<string, unknown>): string {
  const text = JSON.stringify(args)
  return text.length > 80 ? `${text.slice(0, 80)}…` : text
}

/** 一次工具调用的展示卡片：领域图标 + 工具名 + 参数摘要（悬停看完整参数）+ 状态，可展开查看参数与结果 */
export function ToolCallCard({ step }: { step: AgentStep }) {
  const [open, setOpen] = useState(false)
  const status = STATUS_ICON[step.status]
  const StatusIcon = status.icon
  const ToolIcon = getToolIcon(step.tool)
  const argsText = prettyArgs(step.arguments)

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        onClick={() => setOpen((v) => !v)}
        title={argsText}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <ToolIcon size={14} className="shrink-0 text-muted-foreground" />
        <span className="font-medium">{step.tool}</span>
        <Tag
          variant={CATEGORY_TAG[step.category].variant}
          className="shrink-0 px-1.5 py-0 text-[10px]"
        >
          {CATEGORY_TAG[step.category].label}
        </Tag>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {summarizeArgs(step.arguments)}
        </span>
        <StatusIcon size={15} className={cn('ml-auto shrink-0', status.className)} />
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2">
          <p className="mb-1 text-xs font-medium text-muted-foreground">参数</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">
            {argsText}
          </pre>
          {step.result && (
            <>
              <p className="mb-1 mt-2 text-xs font-medium text-muted-foreground">结果</p>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">
                {step.result}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  )
}
