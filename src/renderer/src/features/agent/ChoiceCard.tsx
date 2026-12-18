import { useState } from 'react'
import { Check, Loader2, Sparkles } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import { toast } from '@renderer/store/toast'
import { USER_CHOICE_INPUT_MAX, type UserChoiceAnswer, type UserChoicePrompt } from '@shared/choice'
import type { SessionChoiceStatus } from './session-item'

interface ChoiceCardProps {
  stepId: string
  prompt: UserChoicePrompt
  status: SessionChoiceStatus
  answer?: UserChoiceAnswer
  /** 确认提交选择：自由输入项带上文本；失败时抛错由卡片提示 */
  onChoose: (stepId: string, optionId: string, text?: string) => Promise<void>
  /** 取消并直接结束当前会话任务 */
  onCancel: (stepId: string) => Promise<void>
}

const STATUS_LABEL: Record<SessionChoiceStatus, string> = {
  pending: '等待你的选择',
  answered: '已选择',
  cancelled: '已取消'
}

/**
 * 选项选择卡片：把模型的 user.choice 调用渲染成可点选的选项与自由输入框。
 * 点击选项只做选中，必须再点「确认」才提交，避免误触；「取消」直接结束当前任务。
 * 历史会话回看时按已选择/已取消状态展示最终结果。
 */
export function ChoiceCard({
  stepId,
  prompt,
  status,
  answer,
  onChoose,
  onCancel
}: ChoiceCardProps) {
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const isPending = status === 'pending'
  const busy = submitting || cancelling
  const activeSelectedId = isPending ? selectedOptionId : (answer?.optionId ?? null)
  const selectedOption = prompt.options.find((option) => option.id === selectedOptionId)
  const canConfirm =
    isPending &&
    !busy &&
    Boolean(selectedOption) &&
    (!selectedOption?.isInput || inputValue.trim().length > 0)

  const confirm = async (): Promise<void> => {
    if (!selectedOption || !canConfirm) return
    setSubmitting(true)
    try {
      await onChoose(
        stepId,
        selectedOption.id,
        selectedOption.isInput ? inputValue.trim() : undefined
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const cancel = async (): Promise<void> => {
    if (!isPending || busy) return
    setCancelling(true)
    try {
      await onCancel(stepId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[92%] rounded-lg border border-border bg-card p-3 text-sm text-card-foreground shadow-sm">
        <div className="mb-2 flex items-center gap-1.5">
          <Sparkles size={14} className="shrink-0 text-primary" />
          <span className="font-medium">请选择</span>
          <span className="ml-auto text-xs text-muted-foreground">{STATUS_LABEL[status]}</span>
        </div>

        <p className="mb-3 whitespace-pre-wrap font-medium leading-relaxed">{prompt.question}</p>

        <div className="flex flex-col gap-1.5">
          {prompt.options.map((option) => {
            const isSelected = activeSelectedId === option.id

            if (option.isInput) {
              return (
                <div
                  key={option.id}
                  className={cn(
                    'rounded-md border border-border p-2',
                    isSelected && 'border-primary bg-primary/5',
                    !isPending && !isSelected && 'opacity-60'
                  )}
                >
                  <button
                    type="button"
                    disabled={!isPending || busy}
                    onClick={() => setSelectedOptionId(option.id)}
                    className={cn(
                      'flex w-full items-start gap-2 text-left',
                      isPending && !busy && 'cursor-pointer'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border',
                        isSelected && 'border-primary'
                      )}
                    >
                      {isSelected && <Check size={11} className="text-primary" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-muted-foreground">
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="block text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </button>
                  {isPending ? (
                    <Textarea
                      rows={2}
                      value={inputValue}
                      placeholder={option.placeholder}
                      maxLength={USER_CHOICE_INPUT_MAX}
                      disabled={busy}
                      onChange={(event) => {
                        setInputValue(event.target.value)
                        setSelectedOptionId(option.id)
                      }}
                      onFocus={() => setSelectedOptionId(option.id)}
                      className="mt-1.5 min-h-[60px] resize-y text-sm"
                    />
                  ) : (
                    <p
                      className={cn(
                        'mt-1.5 whitespace-pre-wrap break-words leading-relaxed',
                        !isSelected && 'text-muted-foreground'
                      )}
                    >
                      {isSelected && answer?.text ? answer.text : option.placeholder}
                    </p>
                  )}
                </div>
              )
            }

            return (
              <button
                key={option.id}
                type="button"
                disabled={!isPending || busy}
                onClick={() => setSelectedOptionId(option.id)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-md border border-border px-2.5 py-2 text-left transition-colors',
                  isPending && !busy && 'hover:border-ring hover:bg-accent/40',
                  isSelected && 'border-primary bg-primary/5',
                  !isPending && !isSelected && 'opacity-60'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border',
                    isSelected && 'border-primary'
                  )}
                >
                  {isSelected && <Check size={11} className="text-primary" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{option.label}</span>
                  {option.description && (
                    <span className="block text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>

        {isPending ? (
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void cancel()}
            >
              {cancelling && <Loader2 size={13} className="animate-spin" />}
              取消
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!canConfirm}
              onClick={() => void confirm()}
            >
              {submitting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              确认
            </Button>
          </div>
        ) : (
          status === 'cancelled' && (
            <p className="mt-2 text-xs text-muted-foreground">已取消选择，本次会话已结束。</p>
          )
        )}
      </div>
    </div>
  )
}
