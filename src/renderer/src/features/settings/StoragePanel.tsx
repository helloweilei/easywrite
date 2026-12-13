import { useCallback, useEffect, useState } from 'react'
import { Archive, Loader2, MessageSquare, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { MarkdownContent } from '@renderer/components/ui/markdown-content'
import { ThinkingTrace } from '@renderer/components/ui/thinking-trace'
import { splitAgentReferenceText } from '@shared/agent-reference-token'
import { cn } from '@renderer/lib/utils'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import type { ArchivedConversation, ConversationMessage } from '@shared/types'

/** 归档时间展示：本地化到分钟 */
function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/**
 * 归档会话的单条消息：用户与助手按角色分栏，工具留痕压缩成来源说明。
 * 归档后消息只用于回看，不再参与续聊，因此不渲染确认卡等交互元素。
 */
function ArchivedMessage({ message }: { message: ConversationMessage }) {
  if (message.role === 'thinking') {
    // 与对话面板一致：历史思考过程仍以折叠块呈现，而不是普通气泡
    return <ThinkingTrace content={message.content} />
  }

  if (message.role === 'tool') {
    const tool = message.toolResults?.[0]?.tool ?? message.toolCalls?.[0]?.name ?? '工具'
    return (
      <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
        <p className="text-xs font-medium text-muted-foreground">{tool}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
          {message.content}
        </p>
      </div>
    )
  }

  const isUser = message.role === 'user'
  // 用户消息里的引用 token 渲染成 chip，悬停显示随消息保存的原文
  const referenceTexts = new Map((message.references ?? []).map((item) => [item.token, item.text]))
  return (
    <div className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-lg px-3 py-2 text-sm',
          isUser ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
        )}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap break-words">
            {splitAgentReferenceText(message.content).map((segment, index) =>
              segment.isReference ? (
                <span
                  key={index}
                  title={referenceTexts.get(segment.text)}
                  className="mx-0.5 whitespace-nowrap rounded bg-primary-foreground/20 px-1 py-0.5 text-[11px] font-medium"
                >
                  {segment.label}
                </span>
              ) : (
                <span key={index}>{segment.text}</span>
              )
            )}
          </p>
        ) : (
          <MarkdownContent content={message.content} />
        )}
      </div>
    </div>
  )
}

/**
 * 存储管理：集中展示所有已归档会话，支持回看详情、单个彻底删除与一键清空。
 * 删除会移除会话及其消息、任务、步骤、改动快照，属于不可恢复操作，必须二次确认。
 */
export function StoragePanel() {
  const [items, setItems] = useState<ArchivedConversation[]>([])
  const [loading, setLoading] = useState(true)
  const [target, setTarget] = useState<ArchivedConversation | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [viewing, setViewing] = useState<ArchivedConversation | null>(null)
  const [messages, setMessages] = useState<ConversationMessage[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      setItems(unwrap(await window.api.agent.archivedConversations()))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** 打开归档会话详情：消息仍在库中，直接按会话 id 读取 */
  const openDetail = useCallback(async (item: ArchivedConversation): Promise<void> => {
    setViewing(item)
    setMessages([])
    setMessagesLoading(true)
    try {
      setMessages(unwrap(await window.api.agent.messages(item.id)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setMessagesLoading(false)
    }
  }, [])

  const removeOne = async (): Promise<void> => {
    if (!target) return
    try {
      unwrap(await window.api.agent.removeConversation(target.id))
      setItems((prev) => prev.filter((item) => item.id !== target.id))
      toast.success('会话已从数据库彻底删除')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setTarget(null)
    }
  }

  const removeAll = async (): Promise<void> => {
    try {
      const count = unwrap(await window.api.agent.clearArchivedConversations())
      setItems([])
      toast.success(`已删除 ${count} 个归档会话`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-border">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Archive size={15} className="shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-medium">已归档会话</h2>
            <p className="text-xs text-muted-foreground">
              归档的会话不会出现在历史列表；删除会移除会话及其消息与任务记录，无法恢复。
            </p>
          </div>
          <Button
            variant="destructive"
            size="sm"
            disabled={items.length === 0}
            onClick={() => setClearOpen(true)}
          >
            <Trash2 size={14} /> 一键删除全部
          </Button>
        </header>

        {loading ? (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <Loader2 size={14} className="animate-spin" />
            <span>正在读取归档会话…</span>
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">暂无已归档会话。</p>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.id}>
                <div
                  role="button"
                  tabIndex={0}
                  title="查看详情"
                  onClick={() => void openDetail(item)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    void openDetail(item)
                  }}
                  className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/40 focus-visible:bg-accent/40 focus-visible:outline-none"
                >
                  <MessageSquare size={14} className="shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{item.title}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                      {/* 来源标注：全局会话不属于任何作品，单独标出来以免误删 */}
                      {item.scope === 'global' && (
                        <span className="shrink-0 rounded bg-accent px-1 text-[10px] text-accent-foreground">
                          全局
                        </span>
                      )}
                      <span className="truncate">
                        {item.projectName} · 归档于 {formatTime(item.archivedAt ?? item.updatedAt)}
                      </span>
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="彻底删除"
                    onClick={(event) => {
                      // 行本身可点击查看详情，删除按钮不能触发行点击
                      event.stopPropagation()
                      setTarget(item)
                    }}
                    className="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={viewing !== null}
        onOpenChange={(open) => {
          if (!open) setViewing(null)
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="pr-2">{viewing?.title ?? '会话详情'}</DialogTitle>
            <DialogDescription>
              {viewing
                ? `${viewing.projectName} · 归档于 ${formatTime(viewing.archivedAt ?? viewing.updatedAt)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {messagesLoading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 size={14} className="animate-spin" />
                <span>正在读取消息…</span>
              </div>
            ) : messages.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">该会话没有消息记录。</p>
            ) : (
              <div className="flex flex-col gap-3">
                {messages.map((message) => (
                  <ArchivedMessage key={message.id} message={message} />
                ))}
              </div>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null)
        }}
        destructive
        title="彻底删除该会话？"
        description={`「${target?.title ?? ''}」的消息、工具调用记录与任务步骤将一并从数据库删除，操作不可恢复。`}
        confirmText="彻底删除"
        onConfirm={() => void removeOne()}
      />

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        destructive
        title={`删除全部 ${items.length} 个归档会话？`}
        description="所有已归档会话及其消息、工具调用记录与任务步骤都将从数据库永久删除，操作不可恢复。"
        confirmText="全部删除"
        onConfirm={() => void removeAll()}
      />
    </div>
  )
}
