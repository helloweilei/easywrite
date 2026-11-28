import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Tag } from '@renderer/components/ui/tag'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import type { ModelConfig } from '@shared/types'

/** 单个模型的连接测试结果（就地展示在该模型名右侧） */
interface TestResult {
  ok: boolean
  message: string
}

/** 模型与 API 设置：新增/默认模型、连接测试、删除 */
export function ModelSettings() {
  const goHome = useAppStore((s) => s.goHome)
  const [models, setModels] = useState<ModelConfig[]>([])
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com')
  const [model, setModel] = useState('deepseek-chat')
  const [apiKey, setApiKey] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})

  // preload 只在窗口创建时加载，旧窗口可能没有最新 API；给出明确提示而非未定义报错
  const ensureApi = (): boolean => {
    if (!window.api?.model) {
      setError('接口未就绪：preload 已更新但当前窗口未重新加载，请重启应用（npm run dev）')
      return false
    }
    return true
  }

  const load = async () => {
    if (!ensureApi()) return
    try {
      setModels(unwrap(await window.api.model.list()))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    setMessage(null)
    setError(null)
    if (!ensureApi()) return
    try {
      unwrap(
        await window.api.model.save({
          provider: 'deepseek',
          baseUrl,
          model,
          apiKey: apiKey || undefined,
          temperature: 0.8,
          isDefault: true
        })
      )
      setApiKey('')
      setMessage('已保存并设为默认模型')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleTest = async (id: string) => {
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

  const handleDelete = async (id: string) => {
    try {
      unwrap(await window.api.model.remove(id))
      setTestResults((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-8 py-10">
      <button
        onClick={goHome}
        className="mb-4 flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft size={16} /> 返回工作台
      </button>

      <h2 className="text-xl font-semibold">模型与 API</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        支持任何 OpenAI 兼容端点（Deepseek / OpenAI / Ollama 等）。密钥经系统密钥环加密后本地保存。
      </p>

      <form onSubmit={handleSave} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Base URL</span>
          <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">模型</span>
          <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="deepseek-chat" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">API Key</span>
          <Input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
          />
        </label>
        <div>
          <Button type="submit">保存并设为默认</Button>
        </div>
      </form>

      {message && <p className="mt-4 text-sm text-success">{message}</p>}
      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}

      <h3 className="mt-8 text-sm font-medium text-muted-foreground">已保存的模型</h3>
      <div className="mt-3 flex flex-col gap-2">
        {models.length === 0 && <p className="text-sm text-muted-foreground">尚未配置模型</p>}
        {models.map((m) => {
          const result = testResults[m.id]
          return (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <span className="truncate">{m.model}</span>
                  {m.isDefault && <span className="text-xs text-primary">默认</span>}
                  {result && (
                    <Tag variant={result.ok ? 'success' : 'danger'} title={result.message}>
                      {result.ok ? '连接成功' : '连接失败'}
                    </Tag>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{m.baseUrl}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={testingId === m.id}
                  onClick={() => void handleTest(m.id)}
                >
                  {testingId === m.id ? '测试中…' : '测试连接'}
                </Button>
                <Button variant="danger" size="sm" onClick={() => void handleDelete(m.id)}>
                  删除
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
