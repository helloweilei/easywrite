import type { AgentChangePreview, AgentConfirmDecision, AgentToolRisk } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'

export interface ConfirmPayload {
  taskId: string
  stepId: string
  tool: string
  risk: AgentToolRisk
  preview: AgentChangePreview | null
}

interface ConfirmDiffCardProps {
  confirm: ConfirmPayload
  onDecide: (decision: AgentConfirmDecision) => void
}

const RISK_LABEL: Record<AgentToolRisk, string> = {
  read: '读取',
  write: '写入',
  delete: '删除'
}

/** 写操作确认卡：段落级 before/after diff + [应用][放弃][本任务内信任] */
export function ConfirmDiffCard({ confirm, onDecide }: ConfirmDiffCardProps) {
  const { preview, risk, tool } = confirm

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <span className="font-medium">{tool}</span>
        <span className="text-xs text-muted-foreground">{RISK_LABEL[risk]}操作，请确认</span>
      </div>

      {preview ? (
        <>
          <p className="mb-1 text-xs text-muted-foreground">{preview.label}</p>
          <div className="max-h-64 overflow-y-auto rounded-md border border-border">
            {preview.diff.map((line, index) => (
              <div
                key={index}
                className={cn(
                  'whitespace-pre-wrap px-2 py-0.5 font-mono text-xs',
                  line.type === 'added' && 'bg-success/15 text-success',
                  line.type === 'removed' && 'bg-destructive/15 text-destructive line-through',
                  line.type === 'context' && 'text-muted-foreground'
                )}
              >
                {line.text || ' '}
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">该操作没有可预览的差异。</p>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button size="sm" variant="danger" onClick={() => onDecide('reject')}>
          放弃
        </Button>
        <Button size="sm" variant="outline" onClick={() => onDecide('trust')}>
          本任务内信任
        </Button>
        <Button size="sm" variant="primary" onClick={() => onDecide('apply')}>
          应用
        </Button>
      </div>
    </div>
  )
}
