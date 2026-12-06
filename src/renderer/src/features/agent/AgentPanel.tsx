import { useEffect, useRef, useState } from 'react'
import { Bot, Check, Copy, Loader2, MessageSquarePlus, Pencil, Wrench } from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { Button } from '@renderer/components/ui/button'
import { COMPOSER_MIN_HEIGHT, useLayoutStore } from '@renderer/store/layout'
import { useAppStore } from '@renderer/store/app'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { useAgentSession, type SessionItem } from './hooks/use-agent-session'
import { AgentComposer } from './AgentComposer'
import { ConfirmDiffCard } from './ConfirmDiffCard'
import { ToolCallCard } from './ToolCallCard'
import {
  loadAgentReferenceGroups,
  splitAgentReferenceText,
  type AgentReferenceGroup
} from './agent-references'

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

/** 消息正文：@ 引用（@第3章 / @卷1）渲染成 chip，与普通文字区分 */
function MessageText({ content, onPrimary }: { content: string; onPrimary?: boolean }) {
  return (
    <>
      {splitAgentReferenceText(content).map((segment, index) =>
        segment.isReference ? (
          <span
            key={index}
            className={cn(
              'mx-0.5 whitespace-nowrap rounded px-1 py-0.5 text-[11px] font-medium',
              onPrimary
                ? 'bg-primary-foreground/20 text-primary-foreground'
                : 'bg-accent text-accent-foreground'
            )}
          >
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  )
}

/** 用户消息：右对齐气泡，悬停显示「重新编辑 / 复制」操作 */
function UserMessage({ content, onEdit }: { content: string; onEdit: (content: string) => void }) {
  const [copied, setCopied] = useState(false)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板不可用时静默失败
    }
  }

  return (
    // 工具条骑跨气泡上缘：自带不透明底板与描边，不与气泡文字混叠，悬停时才出现
    <div className="group relative flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">
        <MessageText content={content} onPrimary />
      </div>
      <div className="absolute top-[50%] translate-y-[-50%] right-1 z-10 flex gap-0.5 rounded-md border border-border bg-popover p-0.5 opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <Button
          variant="ghost"
          size="icon"
          title="重新编辑"
          onClick={() => onEdit(content)}
          className="h-5 w-5 rounded"
        >
          <Pencil size={12} />
        </Button>
        <Button variant="ghost" size="icon" title="复制" onClick={copy} className="h-5 w-5 rounded">
          {copied ? <Check size={12} /> : <Copy size={12} />}
        </Button>
      </div>
    </div>
  )
}

/** 历史工具留痕：只有工具名与结果摘要，压成一行，避免回看历史时刷屏 */
function ToolTrace({ item }: { item: Extract<SessionItem, { kind: 'tool' }> }) {
  return (
    <div className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground">
      <Wrench size={12} className={cn('mt-0.5 shrink-0', item.ok ? '' : 'text-destructive')} />
      <span className="min-w-0 flex-1 break-all">
        {item.tool ? `${item.tool}：` : ''}
        {item.content}
      </span>
    </div>
  )
}

/** 单条时间线条目：用户/助手消息、工具调用卡片或历史工具留痕 */
function SessionItemView({
  item,
  onEdit
}: {
  item: SessionItem
  onEdit: (content: string) => void
}) {
  if (item.kind === 'step') return <ToolCallCard step={item.step} />
  if (item.kind === 'tool') return <ToolTrace item={item} />
  if (item.role === 'user') return <UserMessage content={item.content} onEdit={onEdit} />
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
        <MessageText content={item.content} />
      </div>
    </div>
  )
}

/** 右侧可折叠的 Agent 面板：消息流 + 工具步骤 + 可调高度输入区 */
export function AgentPanel() {
  const chatWidth = useLayoutStore((s) => s.chatWidth)
  const setChatWidth = useLayoutStore((s) => s.setChatWidth)
  // 旧版本可能持久化过更矮的高度，用最小值兜底，保证新卡片三行内容放得下
  const composerHeight = useLayoutStore((s) => s.composerHeight)
  const setComposerHeight = useLayoutStore((s) => s.setComposerHeight)
  const projectId = useAppStore((s) => s.projectId)
  const {
    items,
    error,
    sending,
    isRunning,
    pendingConfirm,
    draft,
    setDraft,
    send,
    stop,
    decide,
    startNewConversation
  } = useAgentSession()

  // @ 引用候选：按类型分组（章节/卷），章节增删或大纲变化后刷新，保证候选与数据一致
  const [referenceGroups, setReferenceGroups] = useState<AgentReferenceGroup[]>([])
  useEffect(() => {
    if (!projectId) {
      setReferenceGroups([])
      return
    }
    let cancelled = false
    const load = async (): Promise<void> => {
      const groups = await loadAgentReferenceGroups(projectId)
      if (!cancelled) setReferenceGroups(groups)
    }
    void load()
    const offChapter = window.api.events.on(IPC_EVENTS.chapterChanged, () => void load())
    const offOutline = window.api.events.on(IPC_EVENTS.outlineChanged, () => void load())
    return () => {
      cancelled = true
      offChapter()
      offOutline()
    }
  }, [projectId])

  // 手柄位于面板左缘，面板宽度 = 视口右缘 - 鼠标 X
  const handleDrag = (clientX: number): void => setChatWidth(window.innerWidth - clientX)

  // 重新编辑：把历史消息回填到输入框并聚焦
  const inputRef = useRef<HTMLDivElement>(null)
  const editMessage = (content: string): void => {
    setDraft(content)
    inputRef.current?.focus()
  }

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
        <button
          type="button"
          title="新建会话"
          disabled={!projectId || isRunning}
          onClick={startNewConversation}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
        >
          <MessageSquarePlus size={15} />
        </button>
      </div>

      <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {!projectId && <EmptyHint>打开一个项目后，即可和 AI 讨论剧情、打磨文字。</EmptyHint>}
        {projectId && items.length === 0 && (
          <EmptyHint>和 AI 讨论剧情、打磨文字，或让它读取章节、设定。</EmptyHint>
        )}
        {items.map((item) => (
          <SessionItemView key={item.id} item={item} onEdit={editMessage} />
        ))}
        {pendingConfirm && <ConfirmDiffCard confirm={pendingConfirm} onDecide={decide} />}
        {isRunning && <RunningHint items={items} />}
        {error && <p className="px-2 text-sm text-destructive">任务执行失败：{error}</p>}
      </div>

      <AgentComposer
        disabled={!projectId || sending}
        running={isRunning}
        height={Math.max(composerHeight, COMPOSER_MIN_HEIGHT)}
        onResize={setComposerHeight}
        value={draft}
        onChange={setDraft}
        inputRef={inputRef}
        onSend={send}
        onStop={stop}
        referenceGroups={referenceGroups}
      />
    </aside>
  )
}
