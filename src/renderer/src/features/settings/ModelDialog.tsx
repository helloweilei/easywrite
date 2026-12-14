import { useEffect, useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { unwrap } from '@renderer/lib/ipc'
import type { ModelConfig } from '@shared/types'

interface ModelDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 编辑目标；null 表示新增 */
  initial: ModelConfig | null
  /** 保存成功后回调（父组件刷新列表并提示） */
  onSaved: (saved: ModelConfig) => void
}

/** 新建 / 编辑模型配置的弹窗：统一表单校验与保存，密钥留空表示沿用已保存值 */
export function ModelDialog({ open, onOpenChange, initial, onSaved }: ModelDialogProps) {
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com')
  const [model, setModel] = useState('deepseek-chat')
  const [apiKey, setApiKey] = useState('')
  const [isDefault, setIsDefault] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // 打开时按编辑目标重置表单；未命名配置回填空串，保持「留空使用模型名」的语义
  useEffect(() => {
    if (!open) return
    setName(initial ? (initial.name === initial.model ? '' : initial.name) : '')
    setBaseUrl(initial?.baseUrl ?? 'https://api.deepseek.com')
    setModel(initial?.model ?? 'deepseek-chat')
    setApiKey('')
    setIsDefault(initial ? initial.isDefault : true)
    setError(null)
    setSaving(false)
  }, [open, initial])

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setError(null)
    const trimmedModel = model.trim()
    const trimmedBaseUrl = baseUrl.trim()
    if (!trimmedModel) {
      setError('请填写模型名称')
      return
    }
    if (!trimmedBaseUrl) {
      setError('请填写 Base URL')
      return
    }
    try {
      new URL(trimmedBaseUrl)
    } catch {
      setError('Base URL 格式不正确，请输入完整的 http(s) 地址')
      return
    }

    setSaving(true)
    try {
      const saved = unwrap(
        await window.api.model.save({
          ...(initial ? { id: initial.id } : {}),
          provider: initial?.provider ?? 'deepseek',
          name: name.trim(),
          baseUrl: trimmedBaseUrl,
          model: trimmedModel,
          apiKey: apiKey || undefined,
          temperature: initial?.temperature ?? 0.8,
          isDefault
        })
      )
      onSaved(saved)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? '编辑模型配置' : '新增模型配置'}</DialogTitle>
          <DialogDescription>
            支持任何 OpenAI 兼容端点（Deepseek / OpenAI / Ollama 等），密钥加密后仅保存在本机。
          </DialogDescription>
        </DialogHeader>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => void handleSubmit(event)}>
          <DialogBody className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">名称</span>
              <Input
                autoFocus
                value={name}
                maxLength={50}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：日常写作、便宜模型（留空则使用模型名）"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">模型</span>
                <Input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="deepseek-chat"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">API Key</span>
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={initial ? '留空表示不修改' : 'sk-...'}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">Base URL</span>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.deepseek.com"
              />
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-muted/30 px-3 py-2.5">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[hsl(var(--primary))]"
              />
              <span className="min-w-0">
                <span className="block text-sm text-foreground">设为默认模型</span>
                <span className="block text-xs text-muted-foreground">
                  AI 助手未单独选择模型时默认使用它
                </span>
              </span>
            </label>

            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </DialogBody>

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              <Save size={16} /> {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
