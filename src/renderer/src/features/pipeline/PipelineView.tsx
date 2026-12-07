import { useCallback, useEffect, useRef, useState } from 'react'
import { Sparkles, Square, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/input'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { GenerationSettings } from '@renderer/features/chapter/GenerationSettings'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { useDraftStream } from '@renderer/lib/use-draft-stream'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { PipelineProgress, Skill } from '@shared/types'

const STAGE_LABEL: Record<string, string> = {
  world: '世界观设定',
  characters: '角色设计',
  outline: '大纲规划',
  chapters: '章节创作',
  done: '完成'
}

interface ScopeCheckboxProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

/** 普通复选框：控制某阶段是否重新生成，关闭表示沿用项目已有数据 */
function ScopeCheckbox({ label, checked, onChange }: ScopeCheckboxProps) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-input accent-primary"
      />
      {label}
    </label>
  )
}

/**
 * 一键托管：基于作品信息（简介/书名 + 可选补充描述）自动串联
 * 世界观 → 角色 → 大纲 → 逐章正文，实时展示进度并支持中途停止。
 * 三个阶段均可按需跳过（沿用已有数据）；写作技巧多选并展示已选列表，文风沿用项目统一设置。
 */
export function PipelineView() {
  const projectId = useAppStore((s) => s.projectId)
  const projectName = useAppStore((s) => s.projectName)
  const [note, setNote] = useState('')
  const [skillIds, setSkillIds] = useState<string[]>([])
  const [skills, setSkills] = useState<Skill[]>([])
  const [generateWorld, setGenerateWorld] = useState(true)
  const [generateCharacters, setGenerateCharacters] = useState(true)
  const [generateOutline, setGenerateOutline] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [progress, setProgress] = useState<PipelineProgress | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 前三个阶段（世界观/角色/大纲）的实时文本：只展示末尾一段，表示模型正在写什么
  const { streams, clear } = useDraftStream('pipeline')
  const stageRef = useRef<string | null>(null)
  const rawDraft = projectId ? (streams[projectId] ?? '') : ''
  const draftTail = rawDraft.slice(-600)

  useEffect(() => {
    const offProgress = window.api.events.on(IPC_EVENTS.pipelineProgress, (payload) => {
      const next = payload as PipelineProgress
      // 阶段切换时清空上一阶段的增量，避免把世界观的内容接到角色阶段上
      if (stageRef.current !== next.stage) {
        stageRef.current = next.stage
        clear()
      }
      setProgress(next)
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
  }, [clear])

  // 已选技巧需要展示名称，因此此处独立加载技巧列表并在变更时刷新
  useEffect(() => {
    const loadSkills = async (): Promise<void> => {
      try {
        setSkills(unwrap(await window.api.skill.list()))
      } catch {
        // 列表加载失败不阻塞托管配置，已选 id 仍会正常下发
      }
    }
    void loadSkills()
    return window.api.events.on(IPC_EVENTS.skillChanged, () => void loadSkills())
  }, [])

  const toggleSkill = useCallback((id: string) => {
    setSkillIds((previous) =>
      previous.includes(id) ? previous.filter((skillId) => skillId !== id) : [...previous, id]
    )
  }, [])

  const start = async () => {
    if (!projectId) {
      setError('请先打开一个项目')
      return
    }
    setConfirmOpen(false)
    setError(null)
    setProgress(null)
    // 新一轮托管从干净状态开始，避免上一次的流式残留
    stageRef.current = null
    clear()
    try {
      unwrap(
        await window.api.pipeline.run({
          projectId,
          note: note.trim() || undefined,
          skillIds,
          generateWorld,
          generateCharacters,
          generateOutline
        })
      )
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

  // 按选择顺序展示已选技巧名称，便于确认实际生效组合
  const selectedSkills = skillIds
    .map((id) => skills.find((skill) => skill.id === id))
    .filter((skill): skill is Skill => Boolean(skill))

  // 二次确认里展示实际执行顺序，让用户明确哪些阶段被跳过
  const scopeText = [
    generateWorld ? '世界观设定' : '跳过世界观（沿用已有设定）',
    generateCharacters ? '角色设定' : '跳过角色（沿用已有角色）',
    generateOutline ? '大纲规划' : '跳过大纲（沿用已有大纲）',
    '逐章正文'
  ].join(' → ')

  return (
    <PageShell
      title="一键托管创作"
      description={`基于《${projectName}》的作品信息自动生成世界观、角色、大纲并逐章成文；过程中可随时停止并接管。`}
      contentClassName="max-w-2xl"
    >
      <fieldset
        disabled={running}
        className={cn('m-0 flex flex-col gap-6 border-0 p-0', running && 'opacity-60')}
      >
        {/* 生成范围：原生复选框，关闭即沿用已有数据 */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">生成范围</span>
            <span className="text-xs text-muted-foreground">取消勾选将沿用项目已有数据</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <ScopeCheckbox label="生成世界观" checked={generateWorld} onChange={setGenerateWorld} />
            <ScopeCheckbox
              label="生成角色"
              checked={generateCharacters}
              onChange={setGenerateCharacters}
            />
            <ScopeCheckbox label="生成大纲" checked={generateOutline} onChange={setGenerateOutline} />
          </div>
        </div>

        {/* 写作技巧：选择入口 + 已选列表 */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">写作技巧</span>
          <GenerationSettings skillIds={skillIds} onSkillToggle={toggleSkill} />
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedSkills.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                未选择技巧：将按模型默认方式写作
              </span>
            ) : (
              selectedSkills.map((skill) => (
                <span
                  key={skill.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-accent px-2 py-0.5 text-xs text-accent-foreground"
                >
                  {skill.name}
                  <button
                    type="button"
                    title="移除该技巧"
                    onClick={() => toggleSkill(skill.id)}
                    className="text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            选中的技巧会注入每一次章节生成；文风沿用「项目信息」中的统一设置。
          </p>
        </div>

        {/* 补充描述 */}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">补充描述（可选）</span>
          <Textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="在作品简介之外补充要求，例如：侧重权谋斗争与群像描写，节奏偏快。"
          />
          <span className="text-xs text-muted-foreground">
            作品简介已足够时可留空，AI 会以简介与书名作为创作依据。
          </span>
        </label>
      </fieldset>

      <div className="mt-6 flex gap-2">
        <Button onClick={() => setConfirmOpen(true)} disabled={running || !projectId}>
          <Sparkles size={16} /> 开始一键托管
        </Button>
        {running && (
          <Button variant="danger" onClick={stop}>
            <Square size={16} /> 停止生成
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
          {/* 实时输出末尾：让用户看到模型确实在写，而不是卡住 */}
          {draftTail && progress.stage !== 'done' && (
            <pre className="mt-3 max-h-32 overflow-hidden whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-[11px] leading-5 text-muted-foreground">
              {draftTail}
            </pre>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="开始一键托管创作"
        description={`将按以下顺序执行：${scopeText}。生成过程中会实时写入项目，可随时点击「停止生成」中断。`}
        confirmText="开始生成"
        onConfirm={() => void start()}
      />
    </PageShell>
  )
}
