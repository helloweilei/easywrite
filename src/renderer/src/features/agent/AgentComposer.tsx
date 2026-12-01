import type { KeyboardEvent, RefObject } from 'react'
import { Send, Square } from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { cn } from '@renderer/lib/utils'

interface AgentComposerProps {
  /** 无可用项目或正在提交时禁用输入 */
  disabled: boolean
  /** 任务运行中：主按钮切换为「停止」 */
  running: boolean
  /** 输入区高度（px），由顶部手柄拖拽调整并持久化 */
  height: number
  onResize: (height: number) => void
  /** 受控草稿：由上层维护，便于「重新编辑」回填 */
  value: string
  onChange: (value: string) => void
  onSend: (goal: string) => void
  onStop: () => void
  /** 供外部聚焦输入框（重新编辑后自动聚焦） */
  inputRef?: RefObject<HTMLTextAreaElement>
}

/** 输入区：高度可通过顶部手柄上下拖拽调整；Enter 发送、Shift+Enter 换行；运行中按钮变为「停止」 */
export function AgentComposer({
  disabled,
  running,
  height,
  onResize,
  value,
  onChange,
  onSend,
  onStop,
  inputRef
}: AgentComposerProps) {
  // 手柄位于输入区上缘，输入区高度 = 视口底缘 - 鼠标 Y
  const handleDrag = (clientY: number): void => onResize(window.innerHeight - clientY)

  const submit = (): void => {
    const goal = value.trim()
    if (!goal || disabled || running) return
    onSend(goal)
    onChange('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className="relative shrink-0 border-t border-border" style={{ height }}>
      <ResizeHandle orientation="horizontal" onDrag={handleDrag} />
      <div className="h-full p-3">
        <div className="flex h-full items-stretch gap-2 rounded-lg border border-input bg-transparent px-2 py-2 focus-within:ring-1 focus-within:ring-ring">
          <textarea
            ref={inputRef}
            value={value}
            disabled={disabled}
            placeholder="输入你的想法，如「第 3 章讲了什么」"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="h-full min-h-0 flex-1 resize-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          />
          <button
            title={running ? '停止' : '发送'}
            disabled={!running && (disabled || !value.trim())}
            onClick={running ? onStop : submit}
            className={cn(
              'flex h-8 w-8 shrink-0 self-center items-center justify-center rounded-md transition-colors',
              running
                ? 'text-destructive hover:bg-destructive/10'
                : 'text-primary hover:bg-accent disabled:text-muted-foreground'
            )}
          >
            {running ? <Square size={16} /> : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  )
}
