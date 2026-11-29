import { useCallback, useEffect, useRef, useState } from 'react'
import MDEditor from '@uiw/react-md-editor'
import {
  Check,
  ChevronDown,
  History,
  MoreHorizontal,
  PanelRight,
  Pencil,
  PenLine,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { GenerationSettings } from './GenerationSettings'
import { ContextPanel, type ContextSelection } from './ContextPanel'
import { VersionHistoryDialog } from './VersionHistoryDialog'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { countWords } from '@renderer/lib/format'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Chapter, GenerationOptions } from '@shared/types'

type StreamMode = 'generate' | 'continue' | 'rewrite' | null

/**
 * 章节工作区：左侧章节列表 + 右侧阅读/编辑。
 * 默认只读；显式「编辑」进入编辑模式（第三方 Markdown 编辑器），
 * AI 生成/续写/改写等修改操作仅在编辑模式下出现，且带说明与确认。
 */
export function ChapterWorkspace() {
  const projectId = useAppStore((s) => s.projectId)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [mode, setMode] = useState<StreamMode>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Chapter | null>(null)
  const [rewriteOpen, setRewriteOpen] = useState(false)
  const [rewriteInstruction, setRewriteInstruction] = useState('润色文字，增强画面感与节奏')
  const [generateOpen, setGenerateOpen] = useState(false)
  const [continueOpen, setContinueOpen] = useState(false)
  // 阶段 2：生成精细控制（文风/技能持久化到本地，上下文勾选为会话级）
  const [stylePresetId, setStylePresetId] = useState<string | null>(null)
  const [skillIds, setSkillIds] = useState<string[]>([])
  const [contextSelection, setContextSelection] = useState<ContextSelection | null>(null)
  const [contextOpen, setContextOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // 编辑态：默认只读，避免随时编辑造成误操作；显式「编辑」进入、「保存/取消」退出
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 用 ref 跟踪当前章节与流式模式，供事件回调读取最新值而不重复绑定监听
  const modeRef = useRef<StreamMode>(null)
  modeRef.current = mode
  const currentIdRef = useRef<string | null>(null)
  currentIdRef.current = currentId

  // 当前章节在列表中的序号（第 N 章），用于对用户友好展示
  const currentNumber = currentId ? chapters.findIndex((c) => c.id === currentId) + 1 : 0

  const loadChapters = useCallback(async () => {
    if (!projectId) return [] as Chapter[]
    const list = unwrap(await window.api.chapter.list(projectId))
    setChapters(list)
    return list
  }, [projectId])

  const openChapter = useCallback(async (id: string, keepEditing = false) => {
    const ch = unwrap(await window.api.chapter.get(id))
    setCurrentId(id)
    setTitle(ch.title)
    setContent(ch.content)
    if (!keepEditing) setEditing(false)
  }, [])

  // 初始化：加载章节并打开待跳转章节（若有），否则打开第一章
  useEffect(() => {
    void (async () => {
      const list = await loadChapters()
      // 用 getState() 一次性读取并清空待跳转章节，避免其作为依赖导致清空后重复触发
      const { pendingChapterId, clearPendingChapter } = useAppStore.getState()
      const target =
        pendingChapterId && list.some((c) => c.id === pendingChapterId)
          ? pendingChapterId
          : list[0]?.id ?? null
      if (target) await openChapter(target)
      else {
        setCurrentId(null)
        setTitle('')
        setContent('')
      }
      clearPendingChapter()
    })()
  }, [loadChapters, openChapter])

  // 订阅流式与变更事件
  useEffect(() => {
    const offDelta = window.api.events.on(IPC_EVENTS.chapterDelta, (payload) => {
      const { chapterId, delta } = payload as { chapterId: string; delta: string }
      if (chapterId === currentIdRef.current) setContent((prev) => prev + delta)
    })
    const finish = (chapterId: string) => {
      setMode(null)
      // 生成完成后重新读取正文，保留编辑态以便用户继续编辑或保存
      if (chapterId === currentIdRef.current) void openChapter(chapterId, true)
    }
    const offDone = window.api.events.on(IPC_EVENTS.chapterDone, (payload) => {
      const { chapterId } = payload as { chapterId: string }
      if (chapterId === currentIdRef.current) finish(chapterId)
    })
    const offError = window.api.events.on(IPC_EVENTS.chapterError, (payload) => {
      const { chapterId, error } = payload as { chapterId: string; error: string }
      if (chapterId === currentIdRef.current) {
        setError(error)
        finish(chapterId)
      }
    })
    const offChanged = window.api.events.on(IPC_EVENTS.chapterChanged, () => void loadChapters())
    return () => {
      offDelta()
      offDone()
      offError()
      offChanged()
    }
  }, [loadChapters, openChapter])

  const flashSaved = () => {
    setSaved(true)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), 2000)
  }

  /** 就地提示（导出路径等），数秒后自动消失 */
  const flashNotice = (message: string) => {
    setNotice(message)
    setTimeout(() => setNotice(null), 6000)
  }

  // 文风/技能选择按项目持久化到本地：上下文勾选不持久化，避免设定删除后留下失效选择
  useEffect(() => {
    if (!projectId) return
    try {
      const raw = localStorage.getItem(`easywrite:gen:${projectId}`)
      if (raw) {
        const saved = JSON.parse(raw) as { stylePresetId: string | null; skillIds: string[] }
        setStylePresetId(saved.stylePresetId ?? null)
        setSkillIds(Array.isArray(saved.skillIds) ? saved.skillIds : [])
      } else {
        setStylePresetId(null)
        setSkillIds([])
      }
    } catch {
      // 本地缓存损坏时静默回到默认，不阻塞写作
      setStylePresetId(null)
      setSkillIds([])
    }
    setContextSelection(null)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    localStorage.setItem(`easywrite:gen:${projectId}`, JSON.stringify({ stylePresetId, skillIds }))
  }, [projectId, stylePresetId, skillIds])

  /** 组装生成选项：勾选态转成主进程的 ContextConfig（null 语义 = 全部注入） */
  const buildOptions = (): GenerationOptions => ({
    stylePresetId,
    skillIds,
    context: contextSelection
      ? {
          worldSectionIds: [...contextSelection.worldIds],
          characterIds: [...contextSelection.characterIds],
          includePrevSummary: contextSelection.includeSummary
        }
      : undefined
  })

  const toggleSkill = (id: string) => {
    setSkillIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]))
  }

  const startEdit = () => setEditing(true)

  const cancelEdit = () => {
    // 取消 = 放弃未保存修改，重新读取磁盘版本
    if (currentId) void openChapter(currentId)
    else setEditing(false)
  }

  const saveEdit = async () => {
    if (!currentId) return
    try {
      const ch = unwrap(
        await window.api.chapter.save({
          id: currentId,
          title: title.trim() || '未命名章节',
          content
        })
      )
      setTitle(ch.title)
      setEditing(false)
      flashSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  /** AI 操作统一入口：先把当前正文落库（AI 以最新内容为准），再流式执行 */
  const run = async (nextMode: Exclude<StreamMode, null>, invoke: () => Promise<unknown>) => {
    if (!projectId || !currentId) return
    setError(null)
    try {
      await window.api.chapter.save({
        id: currentId,
        title: title.trim() || '未命名章节',
        content
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }
    // 生成/改写为新文本，先清空；续写保留原文
    if (nextMode !== 'continue') setContent('')
    setMode(nextMode)
    void invoke().catch(() => {})
  }

  const confirmContinue = () => {
    setContinueOpen(false)
    void run('continue', () =>
      window.api.chapter.continue({ projectId: projectId!, chapterId: currentId!, options: buildOptions() })
    )
  }

  const confirmGenerate = () => {
    setGenerateOpen(false)
    void run('generate', () =>
      window.api.chapter.generate({ projectId: projectId!, chapterId: currentId!, options: buildOptions() })
    )
  }

  const confirmRewrite = () => {
    const instruction = rewriteInstruction.trim()
    if (!instruction) return
    setRewriteOpen(false)
    void run('rewrite', () =>
      window.api.chapter.rewrite({ projectId: projectId!, chapterId: currentId!, instruction, options: buildOptions() })
    )
  }

  const stop = () => {
    if (currentId) void window.api.chapter.stop(currentId).catch(() => {})
    setMode(null)
  }

  const createChapter = async () => {
    if (!projectId) return
    const ch = unwrap(await window.api.chapter.create({ projectId, title: '未命名章节' }))
    await loadChapters()
    await openChapter(ch.id)
  }

  const removeChapter = async (chapter: Chapter) => {
    unwrap(await window.api.chapter.remove(chapter.id))
    const list = await loadChapters()
    if (chapter.id === currentId) {
      if (list.length > 0) await openChapter(list[0].id)
      else {
        setCurrentId(null)
        setTitle('')
        setContent('')
        setEditing(false)
      }
    }
  }

  // ---------- 导出 / 导入 / 版本 ----------

  const exportCurrent = async (format: 'md' | 'txt') => {
    if (!currentId) return
    setError(null)
    try {
      const path = unwrap(await window.api.export.chapter({ chapterId: currentId, format }))
      if (path) flashNotice(`已导出本章：${path}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const exportBook = async (format: 'md' | 'txt') => {
    if (!projectId) return
    setError(null)
    try {
      const path = unwrap(await window.api.export.book({ projectId, format }))
      if (path) flashNotice(`已导出全书：${path}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  /** 导入 TXT/MD 并按标题拆分为多章；成功后章节列表经 chapterChanged 事件刷新 */
  const importFromFile = async () => {
    if (!projectId) return
    setError(null)
    try {
      const created = unwrap(await window.api.import.chapters({ projectId }))
      if (created && created.length > 0) flashNotice(`已导入 ${created.length} 章`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const streaming = mode !== null

  return (
    <div className="flex h-full">
      {/* 章节列表 */}
      <div className="flex w-60 shrink-0 flex-col border-r border-border">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-medium">章节</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" title="新建空白章节" onClick={() => void createChapter()}>
              <Plus size={14} /> 新建
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" title="导出 / 导入" className="h-8 w-8">
                  <MoreHorizontal size={16} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void exportCurrent('md')}>
                  导出本章（Markdown）
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportCurrent('txt')}>
                  导出本章（纯文本）
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void exportBook('md')}>
                  导出全书（Markdown）
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportBook('txt')}>
                  导出全书（纯文本）
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void importFromFile()}>
                  导入文稿（TXT/MD 按标题拆分）
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {chapters.map((c, index) => (
            <div
              key={c.id}
              className={
                'group flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ' +
                (c.id === currentId ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50')
              }
              onClick={() => void openChapter(c.id)}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {index + 1}
                </span>
                <span className="truncate">{c.title}</span>
              </span>
              <button
                title="删除章节"
                className="hidden shrink-0 text-destructive/80 hover:text-destructive group-hover:block"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleting(c)
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {chapters.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              暂无章节，点击「新建」或运行一键托管
            </p>
          )}
        </div>
      </div>

      {/* 阅读 / 编辑区 + 可选上下文面板 */}
      <div className="flex min-w-0 flex-1">
        {/* overflow-hidden 兜底：任何子元素意外超出列宽时被裁切，而不是画到右侧面板上；
            最小宽度保证工具栏仍有可用空间，空间不足时由右侧面板收缩让位 */}
        <div className="flex min-w-[280px] flex-1 flex-col overflow-hidden">
        {currentId ? (
          <>
            {/* 第一层：章节序号 / 标题 / 状态与主操作。空间不足时在本行内折行，不溢出列宽 */}
            <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2">
              <span className="shrink-0 text-sm font-medium text-muted-foreground">
                第 {currentNumber} 章
              </span>
              {editing ? (
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="章节标题"
                  className="h-8 min-w-0 max-w-[180px] flex-1"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate font-medium">{title || '未命名章节'}</span>
              )}
              {/* 不设 shrink-0：窄列时整组折到下一行，避免横向溢出压到上下文面板 */}
              <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                {saved && <span className="text-xs text-success">已保存</span>}
                {notice && (
                  <span className="max-w-[240px] truncate text-xs text-success" title={notice}>
                    {notice}
                  </span>
                )}
                <span className="text-xs tabular-nums text-muted-foreground">
                  {countWords(content)} 字
                </span>
                {streaming ? (
                  <Button size="sm" variant="danger" title="停止当前 AI 生成" onClick={stop}>
                    <Square size={14} /> 停止
                  </Button>
                ) : editing ? (
                  <>
                    <Button size="sm" variant="ghost" title="放弃未保存的修改" onClick={cancelEdit}>
                      <X size={14} /> 取消
                    </Button>
                    <Button size="sm" title="保存标题与正文" onClick={() => void saveEdit()}>
                      <Check size={14} /> 保存
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant={contextOpen ? 'secondary' : 'ghost'}
                      title="查看并裁剪 AI 生成时注入的上下文"
                      onClick={() => setContextOpen((v) => !v)}
                    >
                      <PanelRight size={14} /> 上下文
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="版本历史与回滚"
                      onClick={() => setHistoryOpen(true)}
                    >
                      <History size={14} /> 历史
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      title="手动编辑标题与正文"
                      onClick={startEdit}
                    >
                      <Pencil size={14} /> 编辑
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* 第二层：AI 生成工具条，仅编辑态出现；分组用分隔线区隔，避免与主操作混在一行 */}
            {editing && !streaming && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
                <span className="text-xs text-muted-foreground">AI 生成</span>
                <span className="h-4 w-px bg-border" />
                <Button
                  size="sm"
                  variant={contextOpen ? 'secondary' : 'ghost'}
                  title="查看并裁剪 AI 生成时注入的上下文"
                  onClick={() => setContextOpen((v) => !v)}
                >
                  <PanelRight size={14} /> 上下文
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="版本历史与回滚"
                  onClick={() => setHistoryOpen(true)}
                >
                  <History size={14} /> 历史
                </Button>
                <span className="h-4 w-px bg-border" />
                <GenerationSettings
                  stylePresetId={stylePresetId}
                  onStyleChange={setStylePresetId}
                  skillIds={skillIds}
                  onSkillToggle={toggleSkill}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" title="AI 生成 / 续写 / 改写">
                      <Sparkles size={14} /> 扩展工具
                      <ChevronDown size={12} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={() => setGenerateOpen(true)}>
                      <Sparkles size={14} /> 生成整章
                      <span className="ml-auto text-xs text-muted-foreground">覆盖正文</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setContinueOpen(true)}>
                      <PenLine size={14} /> 续写
                      <span className="ml-auto text-xs text-muted-foreground">末尾接着写</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setRewriteOpen(true)}>
                      <RefreshCw size={14} /> 改写
                      <span className="ml-auto text-xs text-muted-foreground">按要求重写</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            {error && <p className="px-4 py-2 text-sm text-destructive">{error}</p>}
            {streaming && (
              <p className="px-4 py-1 text-xs text-muted-foreground">
                AI 正在{mode === 'continue' ? '续写' : mode === 'rewrite' ? '改写' : '生成'}…
              </p>
            )}
            {editing ? (
              <div className="min-h-0 flex-1">
                <MDEditor
                  value={content}
                  onChange={(value) => setContent(value ?? '')}
                  preview="edit"
                  height="100%"
                  visibleDragbar={false}
                  textareaProps={{
                    placeholder: '开始写作…（支持 Markdown）',
                    readOnly: streaming
                  }}
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
                <div className="mx-auto max-w-3xl">
                  {content ? (
                    <MDEditor.Markdown source={content} className="!bg-transparent" />
                  ) : (
                    <p className="text-base leading-8 text-muted-foreground">
                      开始写作，或点击「编辑」开始创作本章…
                    </p>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            新建一个章节，或到「一键托管」让 AI 自动成书
          </div>
        )}
        </div>

        {contextOpen && projectId && currentId && (
          <ContextPanel
            projectId={projectId}
            chapterId={currentId}
            selection={contextSelection}
            onChange={setContextSelection}
          />
        )}
      </div>

      <VersionHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        chapterId={currentId}
        onRestored={() => currentId && void openChapter(currentId, true)}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除《${deleting?.title ?? ''}》`}
        description="删除后本章正文将一并移除且无法恢复。若该章节关联了大纲，大纲条目会保留。"
        confirmText="删除章节"
        destructive
        onConfirm={() => deleting && void removeChapter(deleting)}
      />

      <ConfirmDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        title="生成整章正文"
        description="AI 将根据大纲与上下文重新生成本章正文，当前内容（含未保存的修改）会被覆盖。确定继续？"
        confirmText="生成正文"
        destructive
        onConfirm={() => void confirmGenerate()}
      />

      <ConfirmDialog
        open={continueOpen}
        onOpenChange={setContinueOpen}
        title="续写本章"
        description="AI 将在本章正文末尾接着创作，不覆盖已有内容。确定开始续写？"
        confirmText="开始续写"
        onConfirm={() => void confirmContinue()}
      />

      <Dialog open={rewriteOpen} onOpenChange={setRewriteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>改写整章</DialogTitle>
            <DialogDescription>
              描述你的改写要求，AI 将按此重写本章正文（会覆盖当前内容）。
            </DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            rows={3}
            value={rewriteInstruction}
            onChange={(e) => setRewriteInstruction(e.target.value)}
            placeholder="例如：润色文字，增强画面感与节奏"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRewriteOpen(false)}>
              <X size={16} /> 取消
            </Button>
            <Button onClick={confirmRewrite} disabled={!rewriteInstruction.trim()}>
              <Wand2 size={16} /> 开始改写
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
