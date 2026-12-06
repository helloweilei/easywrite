import { useCallback, useEffect, useState } from 'react'
import { Archive, Loader2, MessageSquare, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import type { ArchivedConversation } from '@shared/types'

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
 * 存储管理：集中展示所有已归档会话，支持单个彻底删除与一键清空。
 * 删除会移除会话及其消息、任务、步骤、改动快照，属于不可恢复操作，必须二次确认。
 */
export function StoragePanel() {
  const [items, setItems] = useState<ArchivedConversation[]>([])
  const [loading, setLoading] = useState(true)
  const [target, setTarget] = useState<ArchivedConversation | null>(null)
  const [clearOpen, setClearOpen] = useState(false)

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
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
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
                  onClick={() => setTarget(item)}
                  className="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10"
                >
                  <Trash2 size={14} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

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
