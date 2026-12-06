import { useCallback, useRef, useState, type RefObject } from 'react'
import { toast } from '@renderer/store/toast'
import { useChapterDocument, type ChapterDocumentController } from './use-chapter-document'
import { useChapterGeneration, type ChapterGeneration } from './use-chapter-generation'
import { useChapterSelection, type ChapterSelection } from './use-chapter-selection'
import { useGenerationSettings } from './use-generation-settings'

/** 正文编辑器句柄与选区状态 */
export interface ChapterEditorHandle extends ChapterSelection {
  containerRef: RefObject<HTMLDivElement>
}

/** 侧栏与弹窗开关 */
export interface ChapterPanels {
  contextOpen: boolean
  toggleContext: () => void
  historyOpen: boolean
  setHistoryOpen: (open: boolean) => void
}

/** 工作区对外的章节分组：在文档能力之上补充跨模块编排的「AI 建章」 */
export interface ChapterWorkspaceDocument extends ChapterDocumentController {
  /** AI 一键生成：建章 + 生成大纲 + 触发正文流式生成 */
  createWithAi: (title?: string) => Promise<void>
}

export interface ChapterWorkspaceController {
  chapter: ChapterWorkspaceDocument
  editor: ChapterEditorHandle
  generation: ChapterGeneration
  panels: ChapterPanels
}

/** 等下一帧：新建章节后需先让编辑器切到新章节，再开始流式写入 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/**
 * 章节工作区的组合入口：把「章节文档 / 正文选区 / AI 生成 / 面板开关」连接起来。
 * 各块职责由独立 Hook 承担，本 Hook 不做业务判断，组件层也无需感知内部拆分。
 */
export function useChapterWorkspace(projectId: string | null): ChapterWorkspaceController {
  const document = useChapterDocument(projectId)
  const settings = useGenerationSettings(projectId)

  // 编辑器容器：用于找回 MDEditor 内部的 textarea，恢复被重渲染重置的选区
  const editorAreaRef = useRef<HTMLDivElement | null>(null)
  const selection = useChapterSelection({ content: document.content, containerRef: editorAreaRef })
  const generation = useChapterGeneration({ projectId, document, selection, settings })

  const [contextOpen, setContextOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const toggleContext = useCallback(() => setContextOpen((open) => !open), [])

  const openDocument = document.open
  const clearSelection = selection.clearSelection
  // 换章后旧选区偏移失效：立刻清掉，避免短暂用旧偏移指向新正文
  const openChapter = useCallback(
    async (id: string, keepEditing = false) => {
      await openDocument(id, keepEditing)
      clearSelection()
    },
    [openDocument, clearSelection]
  )

  const { createWithOutline } = document
  const { generateNewChapter } = generation
  /**
   * AI 建章：主进程先建章 + 生成细纲并落库，再由渲染进程拿到 chapterId 后启动正文生成。
   * 分两步返回是为了让渲染层能先把编辑器切到新章节，避免流式增量写进旧章节。
   */
  const createWithAi = useCallback(
    async (title?: string) => {
      const created = await createWithOutline(title)
      if (!created) return
      if (created.warning) toast.error(created.warning)
      // 丢了细纲说明大纲没生成成功（多为模型不可用），此时再发起正文生成只会立刻失败
      if (!created.nodeId) return
      await nextFrame()
      generateNewChapter(created.chapterId)
    },
    [createWithOutline, generateNewChapter]
  )

  return {
    chapter: { ...document, open: openChapter, createWithAi },
    editor: { containerRef: editorAreaRef, ...selection },
    generation,
    panels: { contextOpen, toggleContext, historyOpen, setHistoryOpen }
  }
}
