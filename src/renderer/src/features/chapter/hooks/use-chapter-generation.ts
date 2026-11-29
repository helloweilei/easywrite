import { useEffect, useRef, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { StreamMode } from '../chapter-types'
import type { ChapterDocumentController } from './use-chapter-document'
import type { ChapterSelection } from './use-chapter-selection'
import type { GenerationSettingsController } from './use-generation-settings'

const DEFAULT_REWRITE_INSTRUCTION = '润色文字，增强画面感与节奏'

interface ChapterGenerationOptions {
  projectId: string | null
  document: ChapterDocumentController
  selection: ChapterSelection
  settings: GenerationSettingsController
}

export interface ChapterGeneration {
  mode: StreamMode
  streaming: boolean
  partialRewrite: boolean
  settings: GenerationSettingsController
  generateOpen: boolean
  continueOpen: boolean
  rewriteOpen: boolean
  rewriteInstruction: string
  setGenerateOpen: (open: boolean) => void
  setContinueOpen: (open: boolean) => void
  setRewriteOpen: (open: boolean) => void
  setRewriteInstruction: (instruction: string) => void
  confirmGenerate: () => void
  confirmContinue: () => void
  confirmRewrite: () => void
  stop: () => void
  /** 为一章新建的空章节直接生成正文（无需先落库） */
  generateNewChapter: (chapterId: string) => void
}

/**
 * AI 生成：生成/续写/改写三种流式操作的模式状态、确认对话框与停止入口。
 * 正文的落库与重载由章节文档 Hook 负责，这里只编排调用顺序。
 */
export function useChapterGeneration({
  projectId,
  document,
  selection,
  settings
}: ChapterGenerationOptions): ChapterGeneration {
  const [mode, setMode] = useState<StreamMode>(null)
  const [partialRewrite, setPartialRewrite] = useState(false)
  // 局部改写期间忽略流式增量：整段替换无法安全增量拼接，结束后整体重载正文
  const ignoreDeltaRef = useRef(false)

  const [generateOpen, setGenerateOpen] = useState(false)
  const [continueOpen, setContinueOpen] = useState(false)
  const [rewriteOpen, setRewriteOpen] = useState(false)
  const [rewriteInstruction, setRewriteInstruction] = useState(DEFAULT_REWRITE_INSTRUCTION)

  const { currentId, setContent, setError, reload, persistContent } = document
  // 事件回调里读取最新章节，避免为了它重复绑定 IPC 监听
  const currentIdRef = useRef<string | null>(currentId)
  currentIdRef.current = currentId

  useEffect(() => {
    /** 结束流式：复位模式，后续增量不再写入正文 */
    const settle = () => {
      setMode(null)
      setPartialRewrite(false)
      ignoreDeltaRef.current = false
    }

    const offDelta = window.api.events.on(IPC_EVENTS.chapterDelta, (payload) => {
      const { chapterId, delta } = payload as { chapterId: string; delta: string }
      if (chapterId !== currentIdRef.current || ignoreDeltaRef.current) return
      setContent((previous) => previous + delta)
    })
    const offDone = window.api.events.on(IPC_EVENTS.chapterDone, (payload) => {
      const { chapterId } = payload as { chapterId: string }
      if (chapterId !== currentIdRef.current) return
      settle()
      // 生成完成后重新读取正文，保留编辑态以便用户继续编辑或保存
      void reload(chapterId)
    })
    const offError = window.api.events.on(IPC_EVENTS.chapterError, (payload) => {
      const { chapterId, error: message } = payload as { chapterId: string; error: string }
      if (chapterId !== currentIdRef.current) return
      setError(message)
      settle()
      void reload(chapterId)
    })

    return () => {
      offDelta()
      offDone()
      offError()
    }
  }, [setContent, setError, reload])

  /**
   * AI 操作统一入口：先把当前正文落库（AI 以最新内容为准），再流式执行。
   * partial=true 表示只改写选中区间：不清空正文、忽略流式增量，结束后整体重载。
   */
  const run = async (
    nextMode: Exclude<StreamMode, null>,
    invoke: () => Promise<unknown>,
    options?: { partial?: boolean }
  ) => {
    if (!projectId || !currentId) return
    setError(null)
    if (!(await persistContent())) return
    const partial = options?.partial ?? false
    ignoreDeltaRef.current = partial
    setPartialRewrite(partial)
    // 整章生成/改写为新文本，先清空；续写与局部改写保留原文
    if (nextMode !== 'continue' && !partial) setContent('')
    setMode(nextMode)
    void invoke().catch(() => {})
  }

  const confirmGenerate = () => {
    setGenerateOpen(false)
    if (!projectId || !currentId) return
    const target = { projectId, chapterId: currentId }
    void run('generate', () => window.api.chapter.generate({ ...target, options: settings.buildOptions() }))
  }

  const confirmContinue = () => {
    setContinueOpen(false)
    if (!projectId || !currentId) return
    const target = { projectId, chapterId: currentId }
    void run('continue', () => window.api.chapter.continue({ ...target, options: settings.buildOptions() }))
  }

  const confirmRewrite = () => {
    const instruction = rewriteInstruction.trim()
    if (!instruction) return
    setRewriteOpen(false)
    if (!projectId || !currentId) return
    const target = { projectId, chapterId: currentId }
    // 有选区时只改写选中区间；无选区则整章改写
    const range =
      selection.hasSelection && selection.selectionRange
        ? { start: selection.selectionRange.start, end: selection.selectionRange.end }
        : undefined
    void run(
      'rewrite',
      () =>
        window.api.chapter.rewrite({
          ...target,
          instruction,
          selectionRange: range,
          options: settings.buildOptions()
        }),
      { partial: Boolean(range) }
    )
  }

  const stop = () => {
    if (currentId) void window.api.chapter.stop(currentId).catch(() => {})
    setMode(null)
    setPartialRewrite(false)
    ignoreDeltaRef.current = false
  }

  /**
   * 新建章节后直接开始生成正文：新章节正文为空，无需落库当前编辑内容，
   * 因此不走 run 的「先保存再生成」流程。调用方需保证编辑器已切到该章节，
   * 否则流式增量会写入旧章节的正文。
   */
  const generateNewChapter = (chapterId: string) => {
    if (!projectId) return
    setError(null)
    ignoreDeltaRef.current = false
    setPartialRewrite(false)
    setContent('')
    setMode('generate')
    void window.api.chapter
      .generate({ projectId, chapterId, options: settings.buildOptions() })
      .catch(() => {})
  }

  return {
    mode,
    streaming: mode !== null,
    partialRewrite,
    settings,
    generateOpen,
    continueOpen,
    rewriteOpen,
    rewriteInstruction,
    setGenerateOpen,
    setContinueOpen,
    setRewriteOpen,
    setRewriteInstruction,
    confirmGenerate,
    confirmContinue,
    confirmRewrite,
    stop,
    generateNewChapter
  }
}
