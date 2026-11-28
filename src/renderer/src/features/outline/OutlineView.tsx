import { useEffect, useState } from 'react'
import { Button } from '@renderer/components/ui/button'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { OutlineNode } from '@shared/types'

/** 大纲视图：章节级细纲列表 + AI 生成 */
export function OutlineView() {
  const projectId = useAppStore((s) => s.projectId)
  const [nodes, setNodes] = useState<OutlineNode[]>([])
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    if (!projectId) return
    try {
      setNodes(unwrap(await window.api.outline.get(projectId)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void load()
    // 流水线或「AI 生成」完成后会广播大纲变更
    const off = window.api.events.on(IPC_EVENTS.outlineChanged, () => void load())
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const generate = async () => {
    if (!projectId) return
    setGenerating(true)
    setError(null)
    try {
      unwrap(await window.api.outline.generate(projectId))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-8 py-10">
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-xl font-semibold">章节大纲</h2>
        <Button onClick={() => void generate()} disabled={generating}>
          {generating ? '生成中…' : nodes.length > 0 ? '重新生成大纲' : 'AI 生成大纲'}
        </Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {nodes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有大纲。点击「AI 生成大纲」，或先运行「一键托管」自动规划。
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {nodes.map((node, index) => (
            <li key={node.id} className="rounded-lg border border-border bg-card p-4">
              <p className="font-medium">
                第 {index + 1} 章 · {node.title}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{node.content}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
