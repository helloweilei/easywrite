import { useCallback, useEffect, useState } from 'react'
import { Loader2, Pencil, Plug, Plus, Star, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Tag } from '@renderer/components/ui/tag'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import type { ModelConfig } from '@shared/types'
import { ModelDialog } from './ModelDialog'

/** 单个模型的连接测试结果（就地展示在该模型卡片内） */
interface TestResult {
  ok: boolean
  message: string
}

interface ModelCardProps {
  item: ModelConfig
  result?: TestResult
  isTesting: boolean
  isSettingDefault: boolean
  onEdit: () => void
  onRemove: () => void
  onSetDefault: () => void
  onTest: () => void
}

/** 已保存模型卡片：名称与状态在上，模型标识/端点在下，操作统一收进底部工具行 */
function ModelCard({
  item,
  result,
  isTesting,
  isSettingDefault,
  onEdit,
  onRemove,
  onSetDefault,
  onTest
}: ModelCardProps) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm transition-colors hover:border-ring">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium text-foreground">{item.name}</span>
            {item.isDefault && <Tag variant="info">默认</Tag>}
            {result && (
              <Tag variant={result.ok ? 'success' : 'danger'}>
                {result.ok ? '连接成功' : '连接失败'}
              </Tag>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-secondary-foreground">
              {item.model}
            </span>
            <span className="min-w-0 truncate" title={item.baseUrl}>
              {item.baseUrl}
            </span>
          </div>
          {result && !result.ok && (
            <p className="mt-2 whitespace-pre-wrap break-words text-xs text-destructive">
              {result.message}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            title="编辑"
            onClick={onEdit}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <Pencil size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="删除"
            onClick={onRemove}
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
          >
            <Trash2 size={15} />
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button variant="outline" size="sm" disabled={isTesting} onClick={onTest}>
          {isTesting ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
          {isTesting ? '测试中…' : '测试连接'}
        </Button>
        {!item.isDefault && (
          <Button variant="outline" size="sm" disabled={isSettingDefault} onClick={onSetDefault}>
            <Star size={14} />
            {isSettingDefault ? '设置中…' : '设为默认'}
          </Button>
        )}
      </div>
    </div>
  )
}

/** 模型与 API 设置面板：模型列表管理，新增与编辑通过弹窗完成 */
export function ModelPanel() {
  const [models, setModels] = useState<ModelConfig[]>([])
  const [error, setError] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})
  const [deleting, setDeleting] = useState<ModelConfig | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ModelConfig | null>(null)

  // preload 只在窗口创建时加载，旧窗口可能没有最新 API；给出明确提示而非未定义报错
  const ensureApi = (): boolean => {
    if (!window.api?.model) {
      setError('接口未就绪：preload 已更新但当前窗口未重新加载，请重启应用（npm run dev）')
      return false
    }
    return true
  }

  const load = useCallback(async () => {
    if (!ensureApi()) return
    try {
      setModels(unwrap(await window.api.model.list()))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = (): void => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (item: ModelConfig): void => {
    setEditing(item)
    setDialogOpen(true)
  }

  const handleTest = async (id: string): Promise<void> => {
    setTestingId(id)
    // 每次重新测试前先移除该模型上一次的结果 Tag
    setTestResults((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    if (!ensureApi()) {
      setTestingId(null)
      return
    }
    try {
      const result = unwrap(await window.api.model.test(id))
      setTestResults((prev) => ({ ...prev, [id]: { ok: true, message: result } }))
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: { ok: false, message: err instanceof Error ? err.message : String(err) }
      }))
    } finally {
      setTestingId(null)
    }
  }

  const handleSetDefault = async (item: ModelConfig): Promise<void> => {
    if (!ensureApi()) return
    setSettingDefaultId(item.id)
    try {
      unwrap(await window.api.model.setDefault(item.id))
      toast.success(`已将「${item.name}」设为默认模型`)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setSettingDefaultId(null)
    }
  }

  const handleDelete = async (item: ModelConfig): Promise<void> => {
    try {
      unwrap(await window.api.model.remove(item.id))
      setTestResults((prev) => {
        const next = { ...prev }
        delete next[item.id]
        return next
      })
      toast.success(`已删除模型「${item.name}」`)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-semibold">
          <Plug size={16} />
          模型与 API
          <Tag variant="neutral">{models.length}</Tag>
        </h2>
        <Button size="sm" variant="outline" className="ml-auto" onClick={openCreate}>
          <Plus size={14} /> 新增模型
        </Button>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        支持任何 OpenAI 兼容端点（Deepseek / OpenAI / Ollama 等）。密钥经系统密钥环加密后本地保存；
        每个模型可设置名称，在 AI 助手输入框下方按名称选择本次问答使用的模型。
      </p>

      {error && (
        <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {models.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-border px-4 py-10 text-center">
          <Plug size={20} className="text-muted-foreground" />
          <p className="text-sm text-muted-foreground">尚未配置模型</p>
          <p className="text-xs text-muted-foreground">
            点击右上角「新增模型」，添加一个 OpenAI 兼容端点即可开始对话。
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {models.map((item) => (
            <ModelCard
              key={item.id}
              item={item}
              result={testResults[item.id]}
              isTesting={testingId === item.id}
              isSettingDefault={settingDefaultId === item.id}
              onEdit={() => openEdit(item)}
              onRemove={() => setDeleting(item)}
              onSetDefault={() => void handleSetDefault(item)}
              onTest={() => void handleTest(item.id)}
            />
          ))}
        </div>
      )}

      <ModelDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
        onSaved={(saved) => {
          toast.success(editing ? `已更新模型「${saved.name}」` : `已新增模型「${saved.name}」`)
          void load()
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除模型「${deleting?.name ?? ''}」`}
        description="删除后 AI 助手将无法再选择该模型进行问答；如需使用请重新添加配置。确认删除吗？"
        confirmText="删除模型"
        destructive
        onConfirm={() => deleting && void handleDelete(deleting)}
      />
    </section>
  )
}
