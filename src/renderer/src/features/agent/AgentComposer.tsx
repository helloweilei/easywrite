import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import {
  ArrowUp,
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  FileText,
  Library,
  Sparkles,
  Square
} from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { cn } from '@renderer/lib/utils'
import type { AgentMode, ModelConfig } from '@shared/types'
import {
  libraryReferenceLabel,
  selectionReferenceLabel,
  splitAgentReferenceText
} from '@shared/agent-reference-token'
import type { AgentReference, AgentReferenceGroup, AgentReferenceKindId } from './agent-references'

interface AgentComposerProps {
  /** 无可用项目或正在提交时禁用输入 */
  disabled: boolean
  /** 任务运行中：主按钮切换为「停止」 */
  running: boolean
  /** 输入区高度（px），由顶部手柄拖拽调整并持久化 */
  height: number
  onResize: (height: number) => void
  /** 受控草稿：正文纯文本，引用以 @ 语法内联在文本里 */
  value: string
  onChange: (value: string) => void
  onSend: (goal: string) => void
  onStop: () => void
  /** 供外部聚焦输入区（重新编辑后自动聚焦） */
  inputRef?: RefObject<HTMLDivElement>
  /** 两级 @ 引用候选：先选类型（章节/卷/资料库），再选具体条目 */
  referenceGroups: AgentReferenceGroup[]
  /** 引用 token -> 原文：选区 chip 悬停时展示完整内容 */
  referenceTexts: Record<string, string>
  /** 插入引用后通知上层记录引用原文（如资料库笔记摘要），供消息 chip 悬停与发送 */
  onReferenceInsert?: (reference: AgentReference) => void
  /**
   * @ 引用是否可用：全局向导没有作品可引用，
   * 关闭时按钮置灰、手打 @ 也不弹候选（否则用户点了只会得到空列表）。
   */
  referencesEnabled?: boolean
  /** 输入区占位文案：全局模式换成向导引导语 */
  placeholder?: string
  /** 运行模式：craft 可修改作品；ask 只读问答，禁止任何修改 */
  mode: AgentMode
  onModeChange: (mode: AgentMode) => void
  /** 可选的模型配置列表：底部选择器按名称展示，按 id 切换 */
  models: ModelConfig[]
  /** 当前会话选中的模型配置 id；null 表示跟随默认模型 */
  selectedModelId: string | null
  onModelChange: (modelId: string) => void
  /** 展开模型选择器前刷新配置（设置页可能刚改名或新增模型） */
  onModelsOpen?: () => void
}

/** 模式菜单项：Ask 为只读问答，主进程不会注册任何写/删除工具 */
const MODE_OPTIONS: { value: AgentMode; label: string; hint: string }[] = [
  { value: 'craft', label: 'Craft', hint: '可读写作品，修改前需确认' },
  { value: 'ask', label: 'Ask', hint: '只回答与检索，不修改任何内容' }
]

/** 引用弹层的两级状态：类型选择 -> 具体条目 */
interface MentionState {
  stage: 'kind' | 'item'
  kind: AgentReferenceKindId | null
  query: string
  /** 由手动输入 @ 触发：插入引用时需要把 @query 一起删掉 */
  viaTyping: boolean
}

/** 引用 chip 的样式（动态创建 DOM，类名需在源码中出现以被 Tailwind 收集） */
const CHIP_CLASS =
  'inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 align-baseline text-xs text-accent-foreground'
const CHIP_REMOVE_CLASS =
  'cursor-pointer rounded px-0.5 text-muted-foreground transition-colors hover:text-foreground'

/** 引用类型图标：新增类型时在这里补一个即可 */
const KIND_ICON: Record<AgentReferenceKindId, typeof FileText> = {
  chapter: FileText,
  volume: BookOpen,
  library: Library
}

/** 候选弹层最多展示条数 */
const MAX_VISIBLE_CANDIDATES = 8

/**
 * contentEditable 的序列化：chip 输出其引用 token（@第3章），文本原样保留。
 * includeRefs=false 时跳过 chip，用于计算「光标前的文本」以判断 @ 查询词。
 */
function serializeNode(node: Node, includeRefs = true): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''
  if (node.dataset.ref) return includeRefs ? node.dataset.ref : ''
  if (node.tagName === 'BR') return '\n'
  const inner = [...node.childNodes].map((child) => serializeNode(child, includeRefs)).join('')
  // plaintext-only 下回车可能生成 div，块级元素末尾补换行
  return node.tagName === 'DIV' || node.tagName === 'P' ? `${inner}\n` : inner
}

/** 读取编辑区完整文本（去掉尾部多余换行，避免空行被当作真实内容） */
function readContent(root: HTMLElement | null): string {
  if (!root) return ''
  return [...root.childNodes]
    .map((node) => serializeNode(node))
    .join('')
    .replace(/\n+$/, '')
}

/** 读取光标之前的文本（chip 视为空），用于识别「@ + 查询词」 */
function readTextBeforeCaret(root: HTMLElement): string {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return ''
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer)) return ''
  const pre = range.cloneRange()
  pre.selectNodeContents(root)
  pre.setEnd(range.startContainer, range.startOffset)
  return [...pre.cloneContents().childNodes]
    .map((node) => serializeNode(node, false))
    .join('')
}

/** 创建一个内联引用 chip：contenteditable=false，内部带删除热区 */
function createChip(reference: AgentReference, text?: string): HTMLElement {
  const chip = document.createElement('span')
  chip.dataset.ref = reference.insert
  chip.contentEditable = 'false'
  chip.className = CHIP_CLASS
  chip.textContent = reference.label
  // 选区引用带原文时，悬停展示完整内容（原生 title 在可编辑区内稳定可用）
  if (text) chip.title = text
  const remove = document.createElement('span')
  remove.dataset.refRemove = 'true'
  remove.className = CHIP_REMOVE_CLASS
  remove.textContent = '×'
  chip.appendChild(remove)
  return chip
}

/** 输入区：富文本编辑，@ 引用以 chip 形式内联在正文里 */
export function AgentComposer({
  disabled,
  running,
  height,
  onResize,
  value,
  onChange,
  onSend,
  onStop,
  inputRef,
  referenceGroups,
  referenceTexts,
  onReferenceInsert,
  referencesEnabled = true,
  placeholder = "提问或输入'/'快捷命令",
  mode,
  onModeChange,
  models,
  selectedModelId,
  onModelChange,
  onModelsOpen
}: AgentComposerProps) {
  const localRef = useRef<HTMLDivElement>(null)
  const editorRef = inputRef ?? localRef
  const [mention, setMention] = useState<MentionState | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  // 记录最近一次由编辑器自身产生的文本，避免受控回写在输入时重建 DOM 打断光标；
  // 初值留空，保证挂载时能把已有草稿（含 chip）渲染出来
  const lastSerialized = useRef('')
  const groupsRef = useRef(referenceGroups)
  groupsRef.current = referenceGroups

  // 手柄位于输入区上缘，输入区高度 = 视口底缘 - 鼠标 Y
  const handleDrag = (clientY: number): void => onResize(window.innerHeight - clientY)

  /** 把当前 DOM 同步给上层，并按光标位置刷新 @ 查询状态 */
  const syncFromEditor = (): void => {
    const editor = editorRef.current
    if (!editor) return
    const text = readContent(editor)
    lastSerialized.current = text
    onChange(text)

    // 引用不可用时（全局向导）不解析 @，避免弹出空候选
    if (!referencesEnabled) {
      setMention(null)
      return
    }

    const before = readTextBeforeCaret(editor)
    const at = before.lastIndexOf('@')
    const query = at === -1 ? '' : before.slice(at + 1)
    if (at === -1 || /[\s\n]/.test(query)) {
      setMention(null)
      return
    }
    setMention((current) =>
      current
        ? { ...current, query, viaTyping: true }
        : { stage: 'kind', kind: null, query, viaTyping: true }
    )
    setActiveIndex(0)
  }

  // 外部值变化（发送后清空、历史消息回填）时才重建 DOM
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    if (value === lastSerialized.current) return
    lastSerialized.current = value

    const items = groupsRef.current.flatMap((group) => group.items)
    editor.innerHTML = ''
    for (const segment of splitAgentReferenceText(value)) {
      if (!segment.isReference) {
        editor.appendChild(document.createTextNode(segment.text))
        continue
      }
      const label =
        items.find((item) => item.insert === segment.text)?.label ??
        selectionReferenceLabel(segment.text) ??
        libraryReferenceLabel(segment.text) ??
        segment.text.slice(1)
      editor.appendChild(
        createChip({ label, insert: segment.text }, referenceTexts[segment.text])
      )
    }
    setMention(null)
  }, [value, editorRef, referenceTexts])

  const activeKind =
    mention?.stage === 'item' && mention.kind
      ? referenceGroups.find((group) => group.id === mention.kind)
      : undefined

  // 候选：类型阶段列类型；条目阶段列该类型的条目；直接输入章节名时跨类型兜底匹配
  const candidates = useMemo(() => {
    if (!mention) return []
    const keyword = mention.query.trim().toLowerCase()
    const match = (text: string): boolean => !keyword || text.toLowerCase().includes(keyword)

    if (mention.stage === 'kind') {
      const kinds = referenceGroups
        .filter((group) => match(group.label) || match(group.hint))
        .map((group) => ({ type: 'kind' as const, group }))
      if (kinds.length > 0) return kinds
      return referenceGroups
        .flatMap((group) =>
          group.items
            .filter((item) => match(item.label) || match(item.insert))
            .map((item) => ({ type: 'item' as const, group, item }))
        )
        .slice(0, MAX_VISIBLE_CANDIDATES)
    }

    if (!activeKind) return []
    return activeKind.items
      .filter((item) => match(item.label) || match(item.insert))
      .slice(0, 12)
      .map((item) => ({ type: 'item' as const, group: activeKind, item }))
  }, [mention, referenceGroups, activeKind])

  const popupOpen = mention !== null && candidates.length > 0
  const isEmpty = value.trim().length === 0
  // 未显式选择（或所选模型已被删除）时回退到默认模型，与实际发送使用的模型一致
  const selectedModel =
    models.find((item) => item.id === selectedModelId) ??
    models.find((item) => item.isDefault) ??
    models[0]

  const submit = (): void => {
    const goal = value.trim()
    if (!goal || disabled || running) return
    onSend(goal)
    onChange('')
    lastSerialized.current = ''
    if (editorRef.current) editorRef.current.innerHTML = ''
    setMention(null)
  }

  /** 把手打出来的 @ + 查询词删除，准备替换成 chip */
  const deleteTypedMention = (query: string): void => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return
    for (let index = 0; index < query.length + 1; index += 1) {
      selection.modify('extend', 'backward', 'character')
    }
    selection.deleteFromDocument()
  }

  /** 在光标处插入引用 chip（手打 @ 时先吃掉 @query），随后补一个空格 */
  const insertReference = (reference: AgentReference): void => {
    const editor = editorRef.current
    if (!editor) return
    editor.focus()
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return

    if (mention?.viaTyping) deleteTypedMention(mention.query)

    let range = selection.getRangeAt(0)
    if (!editor.contains(range.startContainer)) {
      const end = document.createRange()
      end.selectNodeContents(editor)
      end.collapse(false)
      selection.removeAllRanges()
      selection.addRange(end)
      range = end
    }
    range.deleteContents()

    const chip = createChip(reference, reference.referenceText ?? referenceTexts[reference.insert])
    range.insertNode(chip)
    const space = document.createTextNode(' ')
    chip.after(space)

    const caret = document.createRange()
    caret.setStartAfter(space)
    caret.collapse(true)
    selection.removeAllRanges()
    selection.addRange(caret)

    setMention(null)
    syncFromEditor()
    onReferenceInsert?.(reference)
  }

  const selectCandidate = (candidate: (typeof candidates)[number]): void => {
    if (!mention) return
    if (candidate.type === 'kind') {
      // 保留已输入的查询词：一是继续过滤条目，二是插入时据它整段吃掉「@query」
      setMention({ ...mention, stage: 'item', kind: candidate.group.id })
      setActiveIndex(0)
      return
    }
    insertReference(candidate.item)
  }

  /** 顶栏 @ 按钮：把光标放到末尾并直接打开类型选择 */
  const openReferences = (): void => {
    const editor = editorRef.current
    if (!editor) return
    editor.focus()
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    setMention({ stage: 'kind', kind: null, query: '', viaTyping: false })
    setActiveIndex(0)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (popupOpen && mention) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((index) => (index + 1) % candidates.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((index) => (index - 1 + candidates.length) % candidates.length)
        return
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        selectCandidate(candidates[Math.min(activeIndex, candidates.length - 1)])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setMention(null)
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className="relative shrink-0 px-3 pb-2.5 pt-1" style={{ height }}>
      <ResizeHandle orientation="horizontal" onDrag={handleDrag} />
      {/* 不用 overflow-hidden：否则会裁掉上方的引用弹层；顶部条自带圆角与卡片对齐 */}
      <div className="relative flex h-full flex-col rounded-xl border border-border bg-card shadow-sm focus-within:border-ring">
        {popupOpen && mention && (
          <div className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
            {mention.stage === 'item' && (
              <Button
                variant="ghost"
                onMouseDown={(event) => {
                  event.preventDefault()
                  // 返回类型时保留查询词，避免已输入的 @ 文本无法被整体替换
                  setMention({ ...mention, stage: 'kind', kind: null })
                  setActiveIndex(0)
                }}
                className="mb-1 h-auto w-full justify-start gap-1.5 px-2 py-1.5 text-xs font-normal text-muted-foreground"
              >
                <ChevronLeft size={12} /> 返回类型
              </Button>
            )}
            {mention.stage === 'kind' && (
              <p className="px-2 py-1 text-xs text-muted-foreground">选择引用类型</p>
            )}
            {candidates.map((candidate, index) => {
              const Icon = KIND_ICON[candidate.group.id]
              const label = candidate.type === 'kind' ? candidate.group.label : candidate.item.label
              const hint = candidate.type === 'kind' ? candidate.group.hint : candidate.group.label
              return (
                <Button
                  key={candidate.type === 'kind' ? candidate.group.id : candidate.item.insert}
                  variant="ghost"
                  // 用 mousedown 阻止默认行为，避免点击时编辑区失焦导致候选提前关闭
                  onMouseDown={(event) => {
                    event.preventDefault()
                    selectCandidate(candidate)
                  }}
                  className={cn(
                    'h-auto w-full justify-start gap-2 px-2 py-1.5 text-left text-sm font-normal',
                    index === activeIndex && 'bg-accent text-accent-foreground'
                  )}
                >
                  <Icon size={14} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {candidate.type === 'kind' && (
                    <span className="shrink-0 text-xs text-muted-foreground">{hint}</span>
                  )}
                </Button>
              )
            })}
          </div>
        )}

        {/* 顶部工具条：用边框色作底衬与输入区区分，图标与内边距压到最小 */}
        <div className="flex items-center gap-0.5 rounded-t-[11px] border-b border-border bg-border px-1 py-0.5">
          <Button
            variant="ghost"
            size="icon"
            title={
              referencesEnabled ? '引用章节、卷或资料库' : '打开作品或添加资料库笔记后可引用'
            }
            disabled={disabled || !referencesEnabled}
            onClick={openReferences}
            className="h-6 w-6 rounded text-muted-foreground"
          >
            <AtSign size={13} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="写作技巧（即将支持）"
            disabled={disabled}
            className="h-6 w-6 rounded text-muted-foreground"
          >
            <Sparkles size={13} />
          </Button>
        </div>

        {/* 富文本编辑区：引用 chip 与正文内联混排，整体是一段可编辑内容 */}
        <div
          ref={editorRef}
          role="textbox"
          aria-multiline="true"
          aria-label="给创作助手的指令"
          // plaintext-only 避免粘贴/回车引入富文本结构，chip 由我们手动插入
          contentEditable={disabled ? false : 'plaintext-only'}
          suppressContentEditableWarning
          data-placeholder={placeholder}
          onInput={syncFromEditor}
          onKeyDown={handleKeyDown}
          onClick={(event) => {
            const target = event.target as HTMLElement
            if (!target.dataset.refRemove) return
            event.preventDefault()
            target.closest('[data-ref]')?.remove()
            syncFromEditor()
          }}
          onBlur={() => setMention(null)}
          className={cn(
            'min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words px-2.5 py-1.5 text-sm text-foreground outline-none',
            isEmpty && 'before:pointer-events-none before:text-muted-foreground before:content-[attr(data-placeholder)]'
          )}
        />

        {/* 底部工具条：模式选择（Craft 可写 / Ask 只读），技巧入口仍为占位 */}
        <div className="flex items-center gap-0.5 px-1.5 pb-1 text-xs text-muted-foreground">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                title={
                  mode === 'ask' ? 'Ask：只回答与检索，不修改任何内容' : 'Craft：可读写作品，修改前需确认'
                }
                className="h-6 gap-0.5 px-1 text-xs font-normal text-muted-foreground"
              >
                {mode === 'ask' ? 'Ask' : 'Craft'} <ChevronDown size={11} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-56">
              {MODE_OPTIONS.map((option) => (
                <DropdownMenuItem key={option.value} onSelect={() => onModeChange(option.value)}>
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {mode === option.value && <Check size={14} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium">{option.label}</span>
                    <span className="block text-[11px] text-muted-foreground">{option.hint}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="sm"
            title="Skills（即将支持）"
            className="h-6 gap-0.5 px-1 text-xs font-normal text-muted-foreground"
          >
            <Sparkles size={11} /> Skills
          </Button>
          <DropdownMenu
            onOpenChange={(open) => {
              if (open) onModelsOpen?.()
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={models.length === 0}
                title={
                  selectedModel
                    ? `当前模型：${selectedModel.name}（${selectedModel.model}）`
                    : '请先在设置中配置模型'
                }
                className="h-6 min-w-0 gap-0.5 px-1 text-xs font-normal text-foreground"
              >
                <span className="min-w-0 truncate">{selectedModel?.name ?? '选择模型'}</span>
                <ChevronDown size={11} className="shrink-0 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="max-h-64 w-60 overflow-y-auto">
              {models.map((item) => {
                const active = item.id === selectedModel?.id
                return (
                  <DropdownMenuItem key={item.id} onSelect={() => onModelChange(item.id)}>
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {active && <Check size={14} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">{item.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {item.model}
                      </span>
                    </span>
                    {item.isDefault && (
                      <span className="shrink-0 rounded bg-accent px-1 text-[10px] text-accent-foreground">
                        默认
                      </span>
                    )}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant={running ? 'danger' : 'primary'}
            size="icon"
            title={running ? '停止' : '发送'}
            disabled={!running && (disabled || !value.trim())}
            onClick={running ? onStop : submit}
            className={cn(
              'ml-auto h-6 w-6 rounded-full',
              running && 'bg-destructive/10 hover:bg-destructive/20'
            )}
          >
            {running ? <Square size={11} /> : <ArrowUp size={13} />}
          </Button>
        </div>
      </div>
    </div>
  )
}
