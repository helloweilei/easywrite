import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  Bot,
  Check,
  ChevronDown,
  Copy,
  History,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Wrench,
  X
} from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { COMPOSER_MIN_HEIGHT, useLayoutStore } from '@renderer/store/layout'
import { useAppStore } from '@renderer/store/app'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Conversation } from '@shared/types'
import { useAgentTabs, type AgentTab, type SessionItem } from './hooks/use-agent-tabs'
import { AgentComposer } from './AgentComposer'
import { MarkdownContent } from './MarkdownContent'
import { ConfirmDiffCard } from './ConfirmDiffCard'
import { ToolCallCard } from './ToolCallCard'
import {
  loadAgentReferenceGroups,
  splitAgentReferenceText,
  type AgentReferenceGroup
} from './agent-references'

/** 面板空态提示 */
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

/**
 * 折叠的大段数据（历史工具留痕 / 模型误输出的原始 JSON）：
 * 头部只显示工具名与一行摘要，点击展开完整内容，避免长 JSON 占满消息区。
 */
function CollapsedPayload({
  title,
  content,
  ok = true
}: {
  title: string
  content: string
  ok?: boolean
}) {
  const [open, setOpen] = useState(false)
  const summary = content.replace(/\s+/g, ' ').trim()
  // JSON 类内容的首行没有可读信息，用体积提示代替，避免折叠态仍然是一串花括号
  const hint = /^[{\[]/.test(summary)
    ? `已折叠 ${(content.length / 1024).toFixed(1)} KB 数据，点击展开`
    : summary

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <Wrench size={14} className={cn('shrink-0', ok ? 'text-muted-foreground' : 'text-destructive')} />
        <span className="shrink-0 font-medium">{title}</span>
        {!open && (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{hint}</span>
        )}
        <ChevronDown
          size={14}
          className={cn(
            'ml-auto shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>
      {open && (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {content}
        </pre>
      )}
    </div>
  )
}

/** 历史工具留痕：默认折叠成卡片，展开才显示完整结果 */
function ToolTrace({ item }: { item: Extract<SessionItem, { kind: 'tool' }> }) {
  return (
    <CollapsedPayload
      title={item.tool ?? '工具调用'}
      content={item.content}
      ok={item.ok}
    />
  )
}

/**
 * 判断正文是否是「原始工具数据」：整体为 JSON 对象/数组，
 * 或形如 `chapter.read: {...}`。这类内容折叠展示，不铺满消息区。
 */
function isRawToolPayload(content: string): boolean {
  const trimmed = content.trim()
  if (trimmed.length < 200) return false
  return /^(?:[A-Za-z][\w.]*[:：]\s*)?[{\[]/.test(trimmed)
}

/** 从 `chapter.read: {...}` 形式里取出工具名，取不到时用通用标题 */
function rawPayloadTitle(content: string): string {
  return /^\s*([A-Za-z][\w.]*)\s*[:：]\s*[{\[]/.exec(content)?.[1] ?? '工具数据'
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
  // 模型偶尔把工具参数/结果当正文输出，这类原始 JSON 折叠成卡片而不是铺满消息区
  if (isRawToolPayload(item.content)) {
    return (
      <div className="flex justify-start">
        <div className="w-full max-w-[92%]">
          <CollapsedPayload title={rawPayloadTitle(item.content)} content={item.content} />
        </div>
      </div>
    )
  }
  // 助手回复按 Markdown 渲染（标题、列表、代码块、表格等），不再按纯文本换行展示
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] min-w-0 rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
        <MarkdownContent content={item.content} />
      </div>
    </div>
  )
}

/** 会话 tab：激活项用主色下划线标识，运行中显示呼吸点，悬停露出关闭按钮 */
function ConversationTab({
  tab,
  active,
  running,
  onActivate,
  onClose
}: {
  tab: AgentTab
  active: boolean
  running: boolean
  onActivate: () => void
  onClose: () => void
}) {
  return (
    <div
      className={cn(
        'group flex max-w-[11rem] min-w-0 shrink-0 items-center gap-1 border-b-2 px-2.5 py-1.5 transition-colors',
        active
          ? 'border-primary bg-card text-foreground'
          : 'border-transparent text-muted-foreground hover:bg-accent/40'
      )}
    >
      <button
        type="button"
        title={tab.title}
        onClick={onActivate}
        className="min-w-0 flex-1 truncate text-left text-xs"
      >
        {tab.title}
      </button>
      {running && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />}
      <Button
        variant="ghost"
        size="icon"
        title="关闭会话"
        onClick={onClose}
        className={cn(
          'h-4 w-4 shrink-0 rounded',
          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        )}
      >
        <X size={11} />
      </Button>
    </div>
  )
}

/** 历史会话时间：今天显示时分，更早显示月日 */
function formatConversationTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : `${date.getMonth() + 1}-${date.getDate()}`
}

function isTabRunning(tab: AgentTab): boolean {
  return (
    tab.status === 'pending' || tab.status === 'running' || tab.status === 'waiting-confirm'
  )
}

/** 右侧可折叠的 Agent 面板：多会话 tab + 消息流 + 工具步骤 + 可调高度输入区 */
export function AgentPanel() {
  const chatWidth = useLayoutStore((s) => s.chatWidth)
  const setChatWidth = useLayoutStore((s) => s.setChatWidth)
  // 旧版本可能持久化过更矮的高度，用最小值兜底，保证新卡片三行内容放得下
  const composerHeight = useLayoutStore((s) => s.composerHeight)
  const setComposerHeight = useLayoutStore((s) => s.setComposerHeight)
  const projectId = useAppStore((s) => s.projectId)
  const {
    tabs,
    activeKey,
    activeTab,
    history,
    sending,
    isRunning,
    setActiveKey,
    openConversation,
    archiveConversation,
    closeTab,
    startNewConversation,
    refreshHistory,
    setDraft,
    send,
    stop,
    decide
  } = useAgentTabs()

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

  // 待归档会话：二次确认后再真正归档，避免误点隐藏会话
  const [archiveTarget, setArchiveTarget] = useState<Conversation | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  // 点击归档按钮时抑制菜单项的「打开会话」选中行为
  const suppressHistorySelectRef = useRef(false)

  // 重新编辑：把历史消息回填到当前会话输入框并聚焦
  const inputRef = useRef<HTMLDivElement>(null)
  const editMessage = (content: string): void => {
    setDraft(content)
    inputRef.current?.focus()
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  const items = activeTab?.items ?? []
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
      <div className="flex h-12 items-center gap-2 border-b border-border px-3">
        <Bot size={16} />
        <span className="text-sm font-medium">创作助手</span>
        <div className="ml-auto flex items-center gap-0.5">
          <DropdownMenu
            open={historyOpen}
            onOpenChange={(open) => {
              setHistoryOpen(open)
              if (open) {
                // 每次打开重置抑制标记，避免上一次的归档点击影响正常的「打开会话」
                suppressHistorySelectRef.current = false
                void refreshHistory()
              }
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                title="历史会话"
                disabled={!projectId}
                className="h-7 w-7 text-muted-foreground"
              >
                <History size={15} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
              <p className="px-2 py-1 text-xs text-muted-foreground">历史会话</p>
              {history.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">暂无历史会话</p>
              )}
              {history.map((conversation: Conversation) => (
                <DropdownMenuItem
                  key={conversation.id}
                  className="gap-2"
                  onSelect={() => {
                    // 归档按钮的点击不应同时触发「打开会话」
                    if (suppressHistorySelectRef.current) {
                      suppressHistorySelectRef.current = false
                      return
                    }
                    setHistoryOpen(false)
                    void openConversation(conversation)
                  }}
                >
                  <MessageSquare size={13} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {formatConversationTime(conversation.updatedAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="归档会话"
                    // 阻止触发菜单项的「打开会话」，只执行归档
                    onPointerDown={(event) => {
                      event.preventDefault()
                      suppressHistorySelectRef.current = true
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      // 只记录目标，由二次确认弹窗真正执行归档
                      setHistoryOpen(false)
                      setArchiveTarget(conversation)
                    }}
                    className="h-5 w-5 shrink-0 rounded text-muted-foreground"
                  >
                    <Archive size={12} />
                  </Button>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon"
            title="新建会话"
            disabled={!projectId}
            onClick={startNewConversation}
            className="h-7 w-7 text-muted-foreground"
          >
            <MessageSquarePlus size={15} />
          </Button>
        </div>
      </div>

      {/* 会话 tab：可横向滚动，支持并行查看多个历史会话 */}
      <div className="flex shrink-0 items-stretch overflow-x-auto border-b border-border">
        {tabs.map((tab) => (
          <ConversationTab
            key={tab.key}
            tab={tab}
            active={tab.key === activeKey}
            running={isTabRunning(tab)}
            onActivate={() => setActiveKey(tab.key)}
            onClose={() => closeTab(tab.key)}
          />
        ))}
      </div>

      <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {!projectId && <EmptyHint>打开一个项目后，即可和 AI 讨论剧情、打磨文字。</EmptyHint>}
        {projectId && activeTab?.loading && (
          <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Loader2 size={14} className="animate-spin" />
            <span>正在加载会话…</span>
          </div>
        )}
        {projectId && !activeTab?.loading && items.length === 0 && (
          <EmptyHint>和 AI 讨论剧情、打磨文字，或让它读取章节、设定。</EmptyHint>
        )}
        {items.map((item) => (
          <SessionItemView key={item.id} item={item} onEdit={editMessage} />
        ))}
        {activeTab?.confirm && (
          <ConfirmDiffCard confirm={activeTab.confirm} onDecide={decide} />
        )}
        {isRunning && <RunningHint items={items} />}
        {activeTab?.error && (
          <p className="px-2 text-sm text-destructive">任务执行失败：{activeTab.error}</p>
        )}
      </div>

      <AgentComposer
        disabled={!projectId || sending}
        running={isRunning}
        height={Math.max(composerHeight, COMPOSER_MIN_HEIGHT)}
        onResize={setComposerHeight}
        value={activeTab?.draft ?? ''}
        onChange={setDraft}
        inputRef={inputRef}
        onSend={send}
        onStop={stop}
        referenceGroups={referenceGroups}
      />

      <ConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null)
        }}
        title="归档该会话？"
        description={`「${archiveTarget?.title ?? ''}」归档后将不再出现在历史列表，也不能继续查看；如需彻底清除，可稍后在设置 → 存储管理中删除。`}
        confirmText="归档"
        onConfirm={() => {
          if (archiveTarget) void archiveConversation(archiveTarget.id)
        }}
      />
    </aside>
  )
}
