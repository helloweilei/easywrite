import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Check, ChevronDown, ImagePlus, Loader2, Palette, Plus, Trash2, X } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { Input, Textarea } from '@renderer/components/ui/input'
import { useProjectStore } from '@renderer/store/project'
import { useAppStore } from '@renderer/store/app'
import { toast } from '@renderer/store/toast'
import type { ProjectPrefill } from '@renderer/store/project-form'
import { unwrap } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { ProjectStatus, ProjectSummary, StylePreset } from '@shared/types'
import { GENRE_PRESETS, MAX_GENRE_COUNT, PROJECT_STATUS_OPTIONS } from './project-meta'

interface ProjectFormModalProps {
  open: boolean
  /** 传入作品时为编辑模式，否则为新建模式 */
  project: ProjectSummary | null
  /** 新建模式的预填值（来自全局向导的方案卡） */
  prefill?: ProjectPrefill | null
  /** 创建成功后是否直接打开该作品（向导流程） */
  autoOpen?: boolean
  onClose: () => void
}

/** 新建 / 编辑作品弹窗：支持书名、简介、封面、类型、写作状态与目标字数设置 */
export function ProjectFormModal({
  open,
  project,
  prefill = null,
  autoOpen = false,
  onClose
}: ProjectFormModalProps) {
  const create = useProjectStore((state) => state.create)
  const update = useProjectStore((state) => state.update)
  const openProject = useAppStore((state) => state.openProject)
  const isEdit = project !== null

  const [name, setName] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [cover, setCover] = useState('')
  const [genre, setGenre] = useState<string[]>([])
  const [customGenre, setCustomGenre] = useState('')
  const [status, setStatus] = useState<ProjectStatus>('draft')
  const [targetWordsText, setTargetWordsText] = useState('')
  // 项目统一文风：空串表示未指定（默认作家口吻）
  const [stylePresetId, setStylePresetId] = useState('')
  const [styles, setStyles] = useState<StylePreset[]>([])
  const [pickingCover, setPickingCover] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    if (project) {
      setName(project.name)
      setSynopsis(project.synopsis)
      setCover(project.cover)
      setGenre(project.genre)
      setStatus(project.status)
      setTargetWordsText(project.targetWords > 0 ? String(project.targetWords) : '')
      setStylePresetId(project.stylePresetId)
    } else {
      // 新建：优先用向导方案卡的预填值，用户仍可在提交前逐项修改
      setName(prefill?.name ?? '')
      setSynopsis(prefill?.synopsis ?? '')
      setCover('')
      setGenre(prefill?.genre ?? [])
      setStatus('draft')
      setTargetWordsText(prefill?.targetWords ? String(prefill.targetWords) : '')
      setStylePresetId('')
    }
    setCustomGenre('')
    setError(null)
  }, [open, project, prefill])

  // 文风列表：打开弹窗时加载；设置页新增/编辑文风后也会广播事件刷新
  useEffect(() => {
    if (!open) return
    let cancelled = false
    const loadStyles = async () => {
      try {
        const list = unwrap(await window.api.style.list())
        if (!cancelled) setStyles(list)
      } catch {
        // 文风列表加载失败不阻塞项目编辑，保持当前选择即可
      }
    }
    void loadStyles()
    const offStyle = window.api.events.on(IPC_EVENTS.styleChanged, () => void loadStyles())
    return () => {
      cancelled = true
      offStyle()
    }
  }, [open])

  // 向导只给「建议文风名称」，文风列表加载完成后按名称匹配到具体预设；匹配不到则保持不指定
  useEffect(() => {
    if (!open || project || !prefill?.styleName || styles.length === 0) return
    const matched = styles.find((style) => style.name === prefill.styleName)
    if (matched) setStylePresetId((current) => current || matched.id)
  }, [open, project, prefill, styles])

  const handlePickCover = async () => {
    setPickingCover(true)
    setError(null)
    try {
      const dataUrl = unwrap(await window.api.project.pickCover())
      if (dataUrl) setCover(dataUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setPickingCover(false)
    }
  }

  const toggleGenre = (tag: string) => {
    setError(null)
    setGenre((prev) => {
      if (prev.includes(tag)) return prev.filter((item) => item !== tag)
      if (prev.length >= MAX_GENRE_COUNT) {
        setError(`最多选择 ${MAX_GENRE_COUNT} 个类型标签`)
        return prev
      }
      return [...prev, tag]
    })
  }

  const addCustomGenre = () => {
    const trimmed = customGenre.trim()
    if (!trimmed) return
    if (trimmed.length > 20) {
      setError('单个类型标签不能超过 20 个字')
      return
    }
    if (genre.includes(trimmed)) {
      setCustomGenre('')
      return
    }
    if (genre.length >= MAX_GENRE_COUNT) {
      setError(`最多选择 ${MAX_GENRE_COUNT} 个类型标签`)
      return
    }
    setError(null)
    setGenre((prev) => [...prev, trimmed])
    setCustomGenre('')
  }

  const handleCustomGenreKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    addCustomGenre()
  }

  const parseTargetWords = (): number | null => {
    const trimmed = targetWordsText.trim()
    if (!trimmed) return 0
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100_000_000) {
      return null
    }
    return parsed
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('请填写书名')
      return
    }
    const targetWords = parseTargetWords()
    if (targetWords === null) {
      setError('目标字数请填写 0 到 1 亿之间的整数')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      if (project) {
        await update({
          id: project.id,
          name: name.trim(),
          synopsis: synopsis.trim(),
          genre,
          cover,
          targetWords,
          stylePresetId,
          status
        })
      } else {
        const created = await create({
          name: name.trim(),
          synopsis: synopsis.trim() || undefined,
          genre,
          cover: cover || undefined,
          targetWords,
          stylePresetId,
          status,
          // 方案卡带出的角色/世界观种子随创建请求一起落库，避免新建后再手工补录
          characterSeeds: prefill?.characterSeeds?.length ? prefill.characterSeeds : undefined,
          worldSeeds: prefill?.worldSeeds?.length ? prefill.worldSeeds : undefined
        })
        onClose()
        // 向导流程：创建后直接进入作品，面板随之切到该项目的会话
        if (autoOpen) {
          const hasSeeds =
            (prefill?.characterSeeds?.length ?? 0) > 0 || (prefill?.worldSeeds?.length ?? 0) > 0
          openProject(created.id, created.name)
          toast.success(hasSeeds ? '已创建作品，角色与世界观已一并导入' : '已创建，开始第一章吧')
        }
        return
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  // 自定义添加的类型单独展示在已选区，预设类型则直接在选项条上高亮，避免重复混乱
  const customSelectedGenres = genre.filter(
    (tag) => !(GENRE_PRESETS as readonly string[]).includes(tag)
  )

  const currentStyleLabel = styles.find((s) => s.id === stylePresetId)?.name ?? '默认（不指定）'

  // 向导预填的种子摘要（编辑模式不写入种子，因此不展示）
  const seedSummary = [
    prefill?.characterSeeds?.length ? `${prefill.characterSeeds.length} 个角色` : '',
    prefill?.worldSeeds?.length ? `${prefill.worldSeeds.length} 条世界观设定` : ''
  ]
    .filter(Boolean)
    .join('、')

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? '编辑作品信息' : '新建作品'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? '调整作品封面、类型、写作状态与简介，随时同步到作品列表。'
              : '设置作品基本信息，创建后可在作品卡片上随时修改。'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <DialogBody className="flex flex-col gap-4">
            <div className="flex gap-4">
            {/* 封面预览与操作 */}
            <div className="flex shrink-0 flex-col items-center gap-2">
              <div className="relative flex h-32 w-24 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted/40">
                {cover ? (
                  <img src={cover} alt={name || '作品封面'} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex flex-col items-center gap-1 px-2 text-center text-xs text-muted-foreground">
                    <ImagePlus size={18} />
                    <span>暂无封面</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pickingCover}
                  onClick={() => void handlePickCover()}
                  className="h-7 px-2 text-xs"
                >
                  {pickingCover ? '读取中…' : cover ? '更换' : '设封面'}
                </Button>
                {cover && (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="移除封面"
                    onClick={() => setCover('')}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 size={13} />
                  </Button>
                )}
              </div>
            </div>

            {/* 右侧基础字段：书名 + 写作状态 + 目标字数 */}
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">书名</span>
                <Input
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="给作品起个名字"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">写作状态</span>
                <div className="flex gap-2">
                  {PROJECT_STATUS_OPTIONS.map((option) => {
                    const active = status === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setStatus(option.value)}
                        className={cn(
                          'flex-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-input text-foreground hover:bg-accent hover:text-accent-foreground'
                        )}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted-foreground">目标字数（可选）</span>
                <Input
                  type="number"
                  min={0}
                  step={10000}
                  value={targetWordsText}
                  onChange={(event) => setTargetWordsText(event.target.value)}
                  placeholder="例如 500000，留空表示不限"
                />
              </label>
            </div>
          </div>

          {/* 作品类型：预设多选 + 自定义标签 */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">作品类型</span>
              <span className="text-xs text-muted-foreground">
                已选 {genre.length}/{MAX_GENRE_COUNT}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {GENRE_PRESETS.map((tag) => {
                const active = genre.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleGenre(tag)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs transition-colors',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                    )}
                  >
                    {tag}
                  </button>
                )
              })}
              {customSelectedGenres.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleGenre(tag)}
                  title="点击移除该类型"
                  className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary px-2.5 py-1 text-xs text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <span>{tag}</span>
                  <X size={12} />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={customGenre}
                onChange={(event) => setCustomGenre(event.target.value)}
                onKeyDown={handleCustomGenreKeyDown}
                placeholder="输入自定义类型（如：群像、克苏鲁），回车添加"
                className="h-8 text-xs"
              />
              <Button variant="outline" size="sm" onClick={addCustomGenre} className="h-8 shrink-0">
                <Plus size={14} /> 添加
              </Button>
            </div>
          </div>

          {/* 文风为项目属性：整本书统一使用，生成时自动注入，无需每章选择 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">文风</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full justify-between text-xs font-normal"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Palette size={14} className="shrink-0" />
                    <span className="truncate">{currentStyleLabel}</span>
                  </span>
                  <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60">
                <p className="px-2 py-1 text-xs text-muted-foreground">单选 · 整本书统一使用</p>
                <DropdownMenuItem onClick={() => setStylePresetId('')}>
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {!stylePresetId && <Check size={14} />}
                  </span>
                  <span className="truncate">默认（不指定）</span>
                </DropdownMenuItem>
                {styles.map((style) => (
                  <DropdownMenuItem key={style.id} onClick={() => setStylePresetId(style.id)}>
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {style.id === stylePresetId && <Check size={14} />}
                    </span>
                    <span className="truncate">{style.name}</span>
                    {style.isBuiltin && (
                      <span className="ml-auto text-xs text-muted-foreground">内置</span>
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <p className="text-xs text-muted-foreground">
              生成时自动注入该文风；可在「设置 → 文风预设」中新增或调整。
            </p>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">简介（可选）</span>
            <Textarea
              rows={3}
              value={synopsis}
              onChange={(event) => setSynopsis(event.target.value)}
              placeholder="一句话介绍这个故事"
            />
          </label>

          {/* 向导预填时明确告知会连带导入的角色与世界观数量，避免用户以为只是改了书名 */}
          {!isEdit && seedSummary && (
            <p className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
              将一并导入：{seedSummary}。创建后可在「角色」「世界观」页面继续修改。
            </p>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </DialogBody>

          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              <X size={16} /> 取消
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" /> {isEdit ? '保存中…' : '创建中…'}
                </>
              ) : (
                <>
                  <Check size={16} /> {isEdit ? '保存修改' : '创建'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
