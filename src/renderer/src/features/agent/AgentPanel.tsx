import { useEffect, useRef } from 'react'
import { Bot, Loader2 } from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { useLayoutStore } from '@renderer/store/layout'
import { useAppStore } from '@renderer/store/app'
import { cn } from '@renderer/lib/utils'
import { useAgentSession, type SessionItem } from './hooks/use-agent-session'
import { AgentComposer } from './AgentComposer'
import { ToolCallCard } from './ToolCallCard'

/** 面板底部提示的占位文案 */
function EmptyHint({ children }: { children: string }) {
  return <p className="px-2 text-center text-sm text-muted-foreground">{children}</p>
}

/**
 * 运行状态提示：工具执行中显示工具名，等待模型响应时显示「正在思考…」，
 * 避免用户在无流式输出（如模型生成 tool_calls 参数）期间长时间得不到反馈。
 */
function RunningHint({ items }: { items: SessionItem[] }) {
  const last = items[items.length - 1]
  // 助手正在流式输出文本时已有可见内容，不再叠加提示
  if (last?.kind === 'message' && last.role === 'assistant') return null
  const hint =
    last?.kind === 'step' && last.step.status === 'running'
      ? `正在执行 ${last.step.tool}…`
      : '正在思考…'
  return (
    <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
      <Loader2 size={14} className="animate-spin" />
      <span>{hint}</span>
    </div>
  )
}

/** 单条时间线条目：用户/助手消息或工具调用卡片 */
function SessionItemView({ item }: { item: SessionItem }) {
  if (item.kind === 'step') return <ToolCallCard step={item.step} />
  const isUser = item.role === 'user'
  return (
    <div className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm',
          isUser ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
        )}
      >
        {item.content}
      </div>
    </div>
  )
}

/** 右侧可折叠的 Agent 面板：消息流 + 工具步骤 + 可调高度输入区 */
export function AgentPanel() {
  const chatWidth = useLayoutStore((s) => s.chatWidth)
  const setChatWidth = useLayoutStore((s) => s.setChatWidth)
  const composerHeight = useLayoutStore((s) => s.composerHeight)
  const setComposerHeight = useLayoutStore((s) => s.setComposerHeight)
  const projectId = useAppStore((s) => s.projectId)
  const { items, error, sending, isRunning, send, stop } = useAgentSession()

  // 手柄位于面板左缘，面板宽度 = 视口右缘 - 鼠标 X
  const handleDrag = (clientX: number): void => setChatWidth(window.innerWidth - clientX)

  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scrollRef.current
    el?.scrollTo({ top: el.scrollHeight })
  }, [items])

  return (
    <aside
      style={{ width: chatWidth }}
      className="relative flex shrink-0 flex-col border-l border-border"
    >
      <ResizeHandle onDrag={handleDrag} />
      <div className="flex h-12 items-center gap-2 border-b border-border px-4">
        <Bot size={16} />
        <span className="text-sm font-medium">创作助手</span>
      </div>

      <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {!projectId && <EmptyHint>打开一个项目后，即可和 AI 讨论剧情、打磨文字。</EmptyHint>}
        {projectId && items.length === 0 && (
          <EmptyHint>和 AI 讨论剧情、打磨文字，或让它读取章节、设定。</EmptyHint>
        )}
        {items.map((item) => (
          <SessionItemView key={item.id} item={item} />
        ))}
        {isRunning && <RunningHint items={items} />}
        {error && <p className="px-2 text-sm text-destructive">任务执行失败：{error}</p>}
      </div>

      <AgentComposer
        disabled={!projectId || sending}
        running={isRunning}
        height={composerHeight}
        onResize={setComposerHeight}
        onSend={send}
        onStop={stop}
      />
    </aside>
  )
}
