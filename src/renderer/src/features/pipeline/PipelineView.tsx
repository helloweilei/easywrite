import { useEffect, useState } from 'react'
import { Sparkles, Square } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/input'
import { PageShell } from '@renderer/components/ui/page-shell'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { PipelineProgress } from '@shared/types'

const STAGE_LABEL: Record<string, string> = {
  world: '世界观设定',
  characters: '角色设计',
  outline: '大纲规划',
  chapters: '章节创作',
  done: '完成'
}

/** 一键托管：输入创意，自动串联 世界观 → 角色 → 大纲 → 逐章正文，实时进度 */
export function PipelineView() {
  const projectId = useAppStore((s) => s.projectId)
  const projectName = useAppStore((s) => s.projectName)
  const [idea, setIdea] = useState('')
  const [progress, setProgress] = useState<PipelineProgress | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const offProgress = window.api.events.on(IPC_EVENTS.pipelineProgress, (payload) => {
      setProgress(payload as PipelineProgress)
      setRunning(true)
    })
    const offDone = window.api.events.on(IPC_EVENTS.pipelineDone, () => setRunning(false))
    const offError = window.api.events.on(IPC_EVENTS.pipelineError, (payload) => {
      setRunning(false)
      setError((payload as { error: string }).error)
    })
    return () => {
      offProgress()
      offDone()
      offError()
    }
  }, [])

  const start = async () => {
    if (!projectId || !idea.trim()) {
      setError('请先描述你的创意')
      return
    }
    setError(null)
    setProgress(null)
    try {
      unwrap(await window.api.pipeline.run({ projectId, idea: idea.trim() }))
      setRunning(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const stop = () => {
    if (projectId) void window.api.pipeline.stop(projectId).catch(() => {})
    setRunning(false)
  }

  const percent =
    progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0

  return (
    <PageShell
      title="一键托管创作"
      description={`为《${projectName}》自动生成世界观、角色、大纲，并逐章写出正文。过程中可随时停止并接管。`}
      contentClassName="max-w-2xl"
    >
      <Textarea
        rows={4}
        value={idea}
        onChange={(e) => setIdea(e.target.value)}
        placeholder="用一句话描述你的创意，例如：一个落魄少年在赛博都市觉醒上古血脉，卷入巨型企业与修真门派的争斗。"
        disabled={running}
      />

      <div className="mt-4 flex gap-2">
        <Button onClick={() => void start()} disabled={running}>
          <Sparkles size={16} />
          {running ? '创作中…' : '开始一键托管'}
        </Button>
        {running && (
          <Button variant="danger" onClick={stop}>
            <Square size={16} /> 停止
          </Button>
        )}
      </div>

      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}

      {progress && (
        <div className="mt-8 rounded-xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{STAGE_LABEL[progress.stage] ?? progress.stage}</span>
            <span className="text-muted-foreground">
              {progress.stage === 'chapters' ? `${progress.current}/${progress.total}` : ''}
            </span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${progress.stage === 'done' ? 100 : percent}%` }}
            />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{progress.message}</p>
        </div>
      )}
    </PageShell>
  )
}
