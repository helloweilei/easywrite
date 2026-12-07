import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Pencil, Trash2, Wand2, X } from 'lucide-react'
import { Button } from './button'
import { Input, Textarea } from './input'

interface EditableCardProps {
  title: string
  content: string
  /** 标题/内容的输入占位提示 */
  titlePlaceholder: string
  contentPlaceholder: string
  /** 保存（由外层持久化）；返回 true 表示成功并退出编辑态 */
  onSave: (title: string, content: string) => Promise<boolean>
  /** 删除（由外层弹出确认框） */
  onDelete: () => void
  /** AI 扩写（可选）；返回 true 表示成功，内容随后经事件刷新同步回来 */
  onEnhance?: () => Promise<boolean>
  /** 扩写按钮的悬浮提示与无障碍标签 */
  enhanceLabel?: string
  /** 扩写中的流式文本：非空时替代正文实时滚动展示，让等待过程可见 */
  streamText?: string
}

/**
 * 只读优先的可编辑卡片：默认只读，显式「编辑」进入、保存/取消退出。
 * 删除只负责触发回调，实际二次确认由外层 ConfirmDialog 统一处理。
 * onEnhance 为可选的 AI 扩写入口，扩写期间按钮转菊花并禁用，防重复触发。
 */
export function EditableCard({
  title,
  content,
  titlePlaceholder,
  contentPlaceholder,
  onSave,
  onDelete,
  onEnhance,
  enhanceLabel = 'AI 扩写',
  streamText
}: EditableCardProps) {
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(title)
  const [draftContent, setDraftContent] = useState(content)
  const [enhancing, setEnhancing] = useState(false)
  const streamRef = useRef<HTMLDivElement>(null)

  // 外部数据变化（保存后、AI 扩写刷新等）时同步草稿，避免展示陈旧内容
  useEffect(() => {
    setDraftTitle(title)
    setDraftContent(content)
  }, [title, content])

  // 流式文本持续追加时跟随滚动到底部，保证「正在写的那一句」始终可见
  useEffect(() => {
    const element = streamRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [streamText])

  const startEdit = () => {
    setDraftTitle(title)
    setDraftContent(content)
    setEditing(true)
  }

  const save = async () => {
    const ok = await onSave(draftTitle, draftContent)
    if (ok) setEditing(false)
  }

  const enhance = async () => {
    if (!onEnhance || enhancing) return
    setEnhancing(true)
    try {
      await onEnhance()
    } finally {
      setEnhancing(false)
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-2">
        {editing ? (
          <Input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder={titlePlaceholder}
            className="h-8 font-medium"
          />
        ) : (
          <h3 className="min-w-0 flex-1 truncate font-medium">{title}</h3>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {editing ? (
            <>
              <Button variant="ghost" size="icon" title="取消" onClick={() => setEditing(false)}>
                <X size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="保存"
                disabled={!draftTitle.trim()}
                onClick={() => void save()}
              >
                <Check size={16} className="text-success" />
              </Button>
            </>
          ) : (
            <>
              {onEnhance && (
                <Button
                  variant="ghost"
                  size="icon"
                  title={enhanceLabel}
                  disabled={enhancing}
                  onClick={() => void enhance()}
                >
                  {enhancing ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Wand2 size={16} className="text-primary" />
                  )}
                </Button>
              )}
              <Button variant="ghost" size="icon" title="编辑" onClick={startEdit}>
                <Pencil size={16} />
              </Button>
              <Button variant="ghost" size="icon" title="删除" onClick={onDelete}>
                <Trash2 size={16} className="text-destructive" />
              </Button>
            </>
          )}
        </div>
      </div>

      {editing ? (
        <Textarea
          value={draftContent}
          onChange={(e) => setDraftContent(e.target.value)}
          rows={6}
          placeholder={contentPlaceholder}
          className="mt-3 resize-none text-sm"
        />
      ) : enhancing && streamText ? (
        // 扩写进行中：实时滚动展示模型输出，末尾用光标暗示仍在生成
        <div className="mt-2">
          <div ref={streamRef} className="max-h-72 overflow-y-auto">
            <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {streamText}
              <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-primary align-middle" />
            </p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">AI 正在扩写…</p>
        </div>
      ) : (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
          {content || '暂无内容，点击「编辑」补充'}
        </p>
      )}
    </div>
  )
}
