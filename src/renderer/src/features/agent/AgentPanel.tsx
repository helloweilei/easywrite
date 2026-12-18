import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  Archive,
  Bot,
  Check,
  ChevronDown,
  Compass,
  Copy,
  History,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Settings,
  Wrench,
  X
} from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { ContextMenu, type ContextMenuItem } from '@renderer/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { COMPOSER_MIN_HEIGHT, useLayoutStore } from '@renderer/store/layout'
import { useAppStore } from '@renderer/store/app'
import { useAgentComposeStore } from '@renderer/store/agent-compose'
import { toast } from '@renderer/store/toast'
import { useProjectFormStore, type ProjectPrefill } from '@renderer/store/project-form'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Conversation } from '@shared/types'
import { useAgentTabs, type AgentTab } from './hooks/use-agent-tabs'
import type { SessionItem, SessionReferenceText } from './session-item'
import { AgentComposer } from './AgentComposer'
import { GuideCard } from './GuideCard'
import { MarkdownContent } from '@renderer/components/ui/markdown-content'
import { ThinkingTrace } from '@renderer/components/ui/thinking-trace'
import { ConfirmDiffCard } from './ConfirmDiffCard'
import { ChoiceCard } from './ChoiceCard'
import { ProposalCard } from './ProposalCard'
import { ToolCallCard } from './ToolCallCard'
import { splitAgentReferenceText } from '@shared/agent-reference-token'
import { loadAgentReferenceGroups, type AgentReferenceGroup } from './agent-references'

/** 面板空态提示 */
function EmptyHint({ children }: { children: string }) {
  return <p className="px-2 text-center text-sm text-muted-foreground">{children}</p>
}

/** 方案卡「换一批」的预置指令：沿用会话上下文，不必重走问卷（B6） */
const PROPOSAL_REFRESH_PROMPT =
  '刚才那版方案再换一批：书名给 3 个新候选，简介与开篇钩子也各换一版。'

/**
 * 运行状态提示：工具执行中显示工具名，等待模型响应时显示「正在思考…」，
 * 避免用户在无流式输出（如模型生成 tool_calls 参数）期间长时间得不到反馈。
 */
function RunningHint({ items }: { items: SessionItem[] }) {
  const last = items[items.length - 1]
  // 助手正在流式输出文本时已有可见内容，不再叠加提示
  if (last?.kind === 'message' && last.role === 'assistant') return null
  if (last?.kind === 'choice' && last.status === 'pending') {
    return (
      <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
        <Loader2 size={14} className="animate-spin" />
        <span>等待你的选择…</span>
      </div>
    )
  }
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

/** 悬停卡宽度与最大高度：够放一个完整段落，超长内容在卡片内滚动 */
const REFERENCE_CARD_WIDTH = 320
const REFERENCE_CARD_MAX_HEIGHT = 256

/**
 * 引用 chip：气泡里只显示标签，悬停时浮出引用原文。
 * 原文随用户消息落库，历史会话打开后同样可以查看。
 */
function ReferenceChip({
  label,
  text,
  onPrimary
}: {
  label: string
  text: string | null
  onPrimary?: boolean
}) {
  const [anchor, setAnchor] = useState<{ left: number; top: number; above: boolean } | null>(null)
  const closeTimer = useRef<number | null>(null)

  const cancelClose = (): void => {
    if (closeTimer.current === null) return
    window.clearTimeout(closeTimer.current)
    closeTimer.current = null
  }

  // 指针从 chip 移到卡片时留一点缓冲，避免卡片因 mouseleave 立刻消失
  const scheduleClose = (): void => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => setAnchor(null), 120)
  }

  useEffect(() => cancelClose, [])

  const show = (element: HTMLElement): void => {
    if (!text) return
    cancelClose()
    const rect = element.getBoundingClientRect()
    const above = rect.top > REFERENCE_CARD_MAX_HEIGHT + 24
    setAnchor({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - REFERENCE_CARD_WIDTH - 8)),
      top: above ? rect.top - 6 : rect.bottom + 6,
      above
    })
  }

  return (
    <>
      <span
        onMouseEnter={(event) => show(event.currentTarget)}
        onMouseLeave={scheduleClose}
        className={cn(
          'mx-0.5 whitespace-nowrap rounded px-1 py-0.5 text-[11px] font-medium',
          onPrimary
            ? 'bg-primary-foreground/20 text-primary-foreground'
            : 'bg-accent text-accent-foreground',
          text && 'cursor-help'
        )}
      >
        {label}
      </span>
      {anchor &&
        text &&
        createPortal(
          <div
            style={{
              left: anchor.left,
              top: anchor.top,
              width: REFERENCE_CARD_WIDTH,
              maxHeight: REFERENCE_CARD_MAX_HEIGHT,
              transform: anchor.above ? 'translateY(-100%)' : undefined
            }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            className="fixed z-50 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-popover px-2.5 py-2 text-xs leading-relaxed text-popover-foreground shadow-lg"
          >
            {text}
          </div>,
          document.body
        )}
    </>
  )
}

/** 消息正文：@ 引用渲染成 chip，有原文时悬停展示完整引用内容 */
function MessageText({
  content,
  references,
  onPrimary
}: {
  content: string
  references?: SessionReferenceText[] | null
  onPrimary?: boolean
}) {
  // 同一 token 可能重复出现，Map 查找即可
  const referenceTexts = useMemo(
    () => new Map((references ?? []).map((item) => [item.token, item.text])),
    [references]
  )

  return (
    <>
      {splitAgentReferenceText(content).map((segment, index) =>
        segment.isReference ? (
          <ReferenceChip
            key={index}
            label={segment.label}
            text={referenceTexts.get(segment.text) ?? null}
            onPrimary={onPrimary}
          />
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  )
}

/** 用户消息：右对齐气泡，悬停显示「重新编辑 / 复制」操作 */
function UserMessage({
  content,
  references,
  onEdit
}: {
  content: string
  references?: SessionReferenceText[] | null
  onEdit: (content: string, references?: SessionReferenceText[] | null) => void
}) {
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
        <MessageText content={content} references={references} onPrimary />
      </div>
      <div className="absolute top-[50%] translate-y-[-50%] right-1 z-10 flex gap-0.5 rounded-md border border-border bg-popover p-0.5 opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <Button
          variant="ghost"
          size="icon"
          title="重新编辑"
          onClick={() => onEdit(content, references)}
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

/** 单条时间线条目：用户/助手消息、工具调用卡片、历史工具留痕或方案卡 */
function SessionItemView({
  item,
  onEdit,
  onCreateProject,
  onRefreshProposal,
  onChoose,
  onCancelChoice
}: {
  item: SessionItem
  onEdit: (content: string, references?: SessionReferenceText[] | null) => void
  onCreateProject: (prefill: ProjectPrefill) => void
  onRefreshProposal: () => void
  onChoose: (stepId: string, optionId: string, text?: string) => Promise<void>
  onCancelChoice: (stepId: string) => Promise<void>
}) {
  if (item.kind === 'choice') {
    return (
      <ChoiceCard
        stepId={item.stepId}
        prompt={item.prompt}
        status={item.status}
        answer={item.answer}
        onChoose={onChoose}
        onCancel={onCancelChoice}
      />
    )
  }
  if (item.kind === 'proposal') {
    return (
      <ProposalCard
        card={item.card}
        onCreate={onCreateProject}
        onRefresh={onRefreshProposal}
      />
    )
  }
  if (item.kind === 'thinking') {
    return (
      <div className="flex justify-start">
        <div className="w-full max-w-[92%]">
          <ThinkingTrace content={item.content} />
        </div>
      </div>
    )
  }
  if (item.kind === 'step') return <ToolCallCard step={item.step} stream={item.stream} />
  if (item.kind === 'tool') return <ToolTrace item={item} />
  if (item.role === 'user') {
    return <UserMessage content={item.content} references={item.references} onEdit={onEdit} />
  }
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

/**
 * 会话 tab：激活项用主色下划线标识，运行中显示呼吸点，悬停露出关闭按钮。
 * 重命名时就地切换成输入框，回车/失焦提交，Esc 取消（不改变标题）。
 */
function ConversationTab({
  tab,
  active,
  running,
  renaming,
  onActivate,
  onClose,
  onContextMenu,
  onRename,
  onRenameCancel
}: {
  tab: AgentTab
  active: boolean
  running: boolean
  renaming: boolean
  onActivate: () => void
  onClose: () => void
  onContextMenu: (event: MouseEvent<HTMLDivElement>) => void
  onRename: (title: string) => void
  onRenameCancel: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [draftTitle, setDraftTitle] = useState(tab.title)
  // 提交/取消只需生效一次：Enter 或 Esc 之后组件卸载可能再触发 blur
  const finishedRef = useRef(false)

  useEffect(() => {
    if (!renaming) return
    finishedRef.current = false
    setDraftTitle(tab.title)
    // 全选旧标题，用户可直接输入新名字覆盖
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [renaming, tab.title])

  const commit = (): void => {
    if (finishedRef.current) return
    finishedRef.current = true
    onRename(draftTitle)
  }

  const cancel = (): void => {
    if (finishedRef.current) return
    finishedRef.current = true
    onRenameCancel()
  }

  return (
    <div
      onContextMenu={onContextMenu}
      className={cn(
        'group flex max-w-[11rem] min-w-0 shrink-0 items-center gap-1 border-b-2 px-2.5 py-1.5 transition-colors',
        active
          ? 'border-primary bg-card text-foreground'
          : 'border-transparent text-muted-foreground hover:bg-accent/40'
      )}
    >
      {renaming ? (
        <input
          ref={inputRef}
          value={draftTitle}
          maxLength={24}
          onChange={(event) => setDraftTitle(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commit()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              cancel()
            }
          }}
          className="min-w-0 flex-1 rounded bg-background px-1 py-0.5 text-xs text-foreground outline-none ring-1 ring-ring"
        />
      ) : (
        <button
          type="button"
          title={tab.title}
          onClick={onActivate}
          className="min-w-0 flex-1 truncate text-left text-xs"
        >
          {tab.title}
        </button>
      )}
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

/**
 * 历史会话分组：有作品时「本项目 / 全局」分段展示，无作品时只展示全局。
 * suppressRef 用于抑制「点归档按钮时顺带打开会话」的菜单项选中行为。
 */
function HistorySection({
  label,
  conversations,
  suppressRef,
  onOpen,
  onArchive
}: {
  label: string
  conversations: Conversation[]
  suppressRef: { current: boolean }
  onOpen: (conversation: Conversation) => void
  onArchive: (conversation: Conversation) => void
}) {
  if (conversations.length === 0) return null
  return (
    <>
      <p className="px-2 pb-0.5 pt-1.5 text-[11px] font-medium text-muted-foreground">{label}</p>
      {conversations.map((conversation) => (
        <DropdownMenuItem
          key={conversation.id}
          className="gap-2"
          onSelect={() => {
            if (suppressRef.current) {
              suppressRef.current = false
              return
            }
            onOpen(conversation)
          }}
        >
          <MessageSquare size={13} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
          {conversation.scope === 'global' && (
            <span className="shrink-0 rounded bg-accent px-1 text-[10px] text-accent-foreground">
              全局
            </span>
          )}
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
              suppressRef.current = true
            }}
            onClick={(event) => {
              event.stopPropagation()
              onArchive(conversation)
            }}
            className="h-5 w-5 shrink-0 rounded text-muted-foreground"
          >
            <Archive size={12} />
          </Button>
        </DropdownMenuItem>
      ))}
    </>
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
  const setView = useAppStore((s) => s.setView)
  // 正文右键「添加到对话」的待并入引用：面板挂载/更新时取走
  const pendingReferences = useAgentComposeStore((s) => s.pendingReferences)
  const takeReferences = useAgentComposeStore((s) => s.takeReferences)
  // 向导的「直接新建作品 / 用此方案新建」复用首页的新建作品弹窗
  const openCreateProject = useProjectFormStore((s) => s.openCreate)
  const {
    tabs,
    activeKey,
    activeTab,
    domain,
    history,
    sending,
    hasModel,
    models,
    isRunning,
    setActiveKey,
    openConversation,
    renameTab,
    archiveConversation,
    closeTab,
    startNewConversation,
    refreshHistory,
    refreshModels,
    setMode,
    setModelId,
    setDraft,
    rememberReferences,
    send,
    retry,
    stop,
    decide,
    choose,
    cancelChoice
  } = useAgentTabs()
  // 当前是否处于「无作品」的向导域：决定徽标、输入占位与可引用的作品数据
  const isGlobal = domain === 'global'

  // @ 引用候选：全局域只加载资料库（作品无关），项目域再加章节/卷；资料库或作品结构变化后刷新
  const [referenceGroups, setReferenceGroups] = useState<AgentReferenceGroup[]>([])
  useEffect(() => {
    const scopedProjectId = isGlobal ? null : projectId
    let cancelled = false
    let reloadTimer: number | null = null
    const load = async (): Promise<void> => {
      const groups = await loadAgentReferenceGroups(scopedProjectId)
      if (!cancelled) setReferenceGroups(groups)
    }
    void load()
    const offs: (() => void)[] = []
    if (scopedProjectId) {
      offs.push(window.api.events.on(IPC_EVENTS.chapterChanged, () => void load()))
      offs.push(window.api.events.on(IPC_EVENTS.outlineChanged, () => void load()))
    }
    // 资料库自动保存会连续广播，稍作合并避免频繁重载候选列表
    offs.push(
      window.api.events.on(IPC_EVENTS.libraryChanged, () => {
        if (reloadTimer !== null) window.clearTimeout(reloadTimer)
        reloadTimer = window.setTimeout(() => {
          reloadTimer = null
          void load()
        }, 400)
      })
    )
    return () => {
      cancelled = true
      if (reloadTimer !== null) window.clearTimeout(reloadTimer)
      for (const off of offs) off()
    }
  }, [isGlobal, projectId])

  /** 方案卡点「用此方案新建作品」：预填表单，创建成功后自动进入作品 */
  const createFromProposal = (prefill: ProjectPrefill): void => {
    openCreateProject({ prefill, autoOpen: true })
  }

  // 手柄位于面板左缘，面板宽度 = 视口右缘 - 鼠标 X
  const handleDrag = (clientX: number): void => setChatWidth(window.innerWidth - clientX)

  // 待归档会话：二次确认后再真正归档，避免误点隐藏会话。
  // 只保留 id 与标题，会话 tab 右键菜单没有完整的 Conversation 对象
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; title: string } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  // 点击归档按钮时抑制菜单项的「打开会话」选中行为
  const suppressHistorySelectRef = useRef(false)

  // 会话 tab 的右键菜单状态：记录菜单位置与目标 tab；renamingKey 指向正在就地编辑标题的 tab
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabKey: string } | null>(null)
  const [renamingKey, setRenamingKey] = useState<string | null>(null)

  const submitRename = (tabKey: string, title: string): void => {
    setRenamingKey(null)
    const trimmed = title.trim()
    if (!trimmed) return
    void renameTab(tabKey, trimmed)
  }

  /** tab 右键菜单项：重命名 / 新建会话 / 关闭会话，已落库的会话可归档 */
  const tabMenuItems: ContextMenuItem[] = (() => {
    if (!tabMenu) return []
    const tab = tabs.find((item) => item.key === tabMenu.tabKey)
    if (!tab) return []
    const items: ContextMenuItem[] = [
      {
        id: 'rename',
        label: '重命名',
        icon: <Pencil size={13} />,
        onSelect: () => setRenamingKey(tab.key)
      },
      {
        id: 'new',
        label: '新建会话',
        icon: <MessageSquarePlus size={13} />,
        onSelect: startNewConversation
      },
      {
        id: 'close',
        label: '关闭会话',
        icon: <X size={13} />,
        onSelect: () => closeTab(tab.key)
      }
    ]
    if (tab.conversationId) {
      items.push({
        id: 'archive',
        label: '归档会话',
        icon: <Archive size={13} />,
        onSelect: () => setArchiveTarget({ id: tab.conversationId as string, title: tab.title })
      })
    }
    return items
  })()

  // 重新编辑：把历史消息回填到当前会话输入框并聚焦；引用原文一并带回，chip 仍可悬停
  const inputRef = useRef<HTMLDivElement>(null)
  const editMessage = (content: string, references?: SessionReferenceText[] | null): void => {
    if (references?.length) {
      rememberReferences(Object.fromEntries(references.map((item) => [item.token, item.text])))
    }
    setDraft(content)
    // 草稿写回后输入区会重建 DOM，聚焦放到下一帧，避免刚设好的标签立即失焦
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  /**
   * 并入正文区加入的引用：已在草稿里的同一片段直接丢弃，
   * 同时记下原文供 chip 悬停展示；追加后把光标放到末尾，方便接着描述要求。
   */
  useEffect(() => {
    if (pendingReferences.length === 0 || !activeTab) return
    const additions = takeReferences().filter((item) => !activeTab.draft.includes(item.token))
    if (additions.length === 0) return

    const draft = activeTab.draft.trimEnd()
    setDraft([draft, ...additions.map((item) => item.token)].filter(Boolean).join(' ') + ' ')
    rememberReferences(Object.fromEntries(additions.map((item) => [item.token, item.text])))
    toast.success('已添加到对话引用')

    requestAnimationFrame(() => {
      const editor = inputRef.current
      if (!editor) return
      editor.focus()
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
  }, [pendingReferences, activeTab, setDraft, rememberReferences, takeReferences])

  const scrollRef = useRef<HTMLDivElement>(null)
  const items = activeTab?.items ?? []
  // 流式输出时每条增量都会刷新 items：只有用户本来就贴在底部才跟随滚动，
  // 否则向上翻阅历史会被不断拉回底部
  const stickToBottomRef = useRef(true)
  useEffect(() => {
    if (!stickToBottomRef.current) return
    const el = scrollRef.current
    el?.scrollTo({ top: el.scrollHeight })
  }, [items])

  const handleScroll = (): void => {
    const el = scrollRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  // 用户刚发出消息时必须跟到底部，否则上一轮的「翻阅历史」状态会挡住新回复
  useEffect(() => {
    const last = items[items.length - 1]
    if (last?.kind === 'message' && last.role === 'user') stickToBottomRef.current = true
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
        {/* 顶部模式标识：全局域明确告诉用户「当前不针对任何作品」 */}
        {isGlobal && (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-0.5 text-[11px] text-accent-foreground">
            <Compass size={11} />
            创作向导
          </span>
        )}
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
                className="h-7 w-7 text-muted-foreground"
              >
                <History size={15} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
              {history.project.length === 0 && history.global.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">暂无历史会话</p>
              )}
              {/* 有作品时两段分开：本项目会话 / 全局向导会话（E2） */}
              <HistorySection
                label="本项目"
                conversations={history.project}
                suppressRef={suppressHistorySelectRef}
                onOpen={(conversation) => {
                  setHistoryOpen(false)
                  void openConversation(conversation)
                }}
                onArchive={(conversation) => {
                  // 只记录目标，由二次确认弹窗真正执行归档
                  setHistoryOpen(false)
                  setArchiveTarget(conversation)
                }}
              />
              <HistorySection
                label={projectId ? '全局' : '全局会话'}
                conversations={history.global}
                suppressRef={suppressHistorySelectRef}
                onOpen={(conversation) => {
                  setHistoryOpen(false)
                  void openConversation(conversation)
                }}
                onArchive={(conversation) => {
                  setHistoryOpen(false)
                  setArchiveTarget(conversation)
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon"
            title="新建会话"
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
            renaming={renamingKey === tab.key}
            onActivate={() => setActiveKey(tab.key)}
            onClose={() => closeTab(tab.key)}
            onContextMenu={(event) => {
              event.preventDefault()
              setTabMenu({ x: event.clientX, y: event.clientY, tabKey: tab.key })
            }}
            onRename={(title) => submitRename(tab.key, title)}
            onRenameCancel={() => setRenamingKey(null)}
          />
        ))}
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3"
      >
        {activeTab?.loading && (
          <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Loader2 size={14} className="animate-spin" />
            <span>正在加载会话…</span>
          </div>
        )}
        {/* 无项目且当前会话为空：展示创作引导卡（B1） */}
        {isGlobal && !activeTab?.loading && items.length === 0 && (
          <GuideCard onPickPrompt={editMessage} onCreateProject={() => openCreateProject()} />
        )}
        {!isGlobal && !activeTab?.loading && items.length === 0 && (
          <EmptyHint>和 AI 讨论剧情、打磨文字，或让它读取章节、设定。</EmptyHint>
        )}
        {items.map((item) => (
          <SessionItemView
            key={item.id}
            item={item}
            onEdit={editMessage}
            onCreateProject={createFromProposal}
            onRefreshProposal={() => editMessage(PROPOSAL_REFRESH_PROMPT)}
            onChoose={choose}
            onCancelChoice={cancelChoice}
          />
        ))}
        {activeTab?.confirm && (
          <ConfirmDiffCard confirm={activeTab.confirm} onDecide={decide} />
        )}
        {isRunning && <RunningHint items={items} />}
        {activeTab?.error && (
          <div className="flex items-center gap-2 px-2">
            <p className="min-w-0 flex-1 text-sm text-destructive">{activeTab.error}</p>
            {/* 失败后原地重试：复用上一条用户消息，消息不丢（D7） */}
            <Button
              variant="outline"
              size="sm"
              className="h-6 shrink-0 px-2 text-xs"
              onClick={() => void retry()}
            >
              重试
            </Button>
          </div>
        )}
      </div>

      {/* 未配置模型：提示并引导去设置，发送也会被拦截（A4） */}
      {hasModel === false && (
        <div className="mx-3 mb-1 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-xs text-destructive">
          <span className="min-w-0 flex-1">尚未配置模型，先去设置里添加一个模型再对话。</span>
          <Button
            variant="outline"
            size="sm"
            className="h-6 shrink-0 px-2 text-xs"
            onClick={() => setView('settings')}
          >
            <Settings size={12} /> 去设置
          </Button>
        </div>
      )}

      <AgentComposer
        disabled={sending}
        running={isRunning}
        height={Math.max(composerHeight, COMPOSER_MIN_HEIGHT)}
        onResize={setComposerHeight}
        value={activeTab?.draft ?? ''}
        onChange={setDraft}
        inputRef={inputRef}
        onSend={send}
        onStop={stop}
        referenceGroups={referenceGroups}
        referenceTexts={activeTab?.referenceTexts ?? {}}
        onReferenceInsert={(reference) => {
          if (reference.referenceText) {
            rememberReferences({ [reference.insert]: reference.referenceText })
          }
        }}
        // 有可引用项时才启用 @：项目域为章节/卷/资料库，全局域为资料库笔记
        referencesEnabled={referenceGroups.some((group) => group.items.length > 0)}
        placeholder={
          isGlobal ? '说说你想写的故事，或让我帮你起个点子' : "提问或输入'/'快捷命令"
        }
        mode={activeTab?.mode ?? 'craft'}
        onModeChange={setMode}
        models={models}
        selectedModelId={activeTab?.modelId ?? null}
        onModelChange={setModelId}
        onModelsOpen={() => void refreshModels()}
      />

      {/* 会话 tab 右键菜单：渲染侧实现，定位在鼠标处 */}
      {tabMenu && (
        <ContextMenu
          x={tabMenu.x}
          y={tabMenu.y}
          items={tabMenuItems}
          onClose={() => setTabMenu(null)}
        />
      )}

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
