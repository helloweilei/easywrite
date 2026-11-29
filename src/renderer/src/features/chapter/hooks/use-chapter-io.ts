import { useCallback } from 'react'
import { unwrap } from '@renderer/lib/ipc'
import type { ExportFormat } from '../chapter-types'

interface ChapterIoOptions {
  projectId: string | null
  currentId: string | null
  /** 成功后的就地提示（导出路径等） */
  onNotice: (message: string) => void
  /** 失败统一上报给工作区展示 */
  onError: (error: unknown) => void
}

export interface ChapterIo {
  exportChapter: (format: ExportFormat) => Promise<void>
  exportBook: (format: ExportFormat) => Promise<void>
  importChapters: () => Promise<void>
}

/**
 * 章节/全书的导出与导入：只做 IPC 调用与结果提示，不持有 UI 状态。
 * 导入成功后章节列表经 chapterChanged 事件刷新，这里不主动重载。
 */
export function useChapterIo({ projectId, currentId, onNotice, onError }: ChapterIoOptions): ChapterIo {
  const exportChapter = useCallback(
    async (format: ExportFormat) => {
      if (!currentId) return
      try {
        const path = unwrap(await window.api.export.chapter({ chapterId: currentId, format }))
        if (path) onNotice(`已导出本章：${path}`)
      } catch (error) {
        onError(error)
      }
    },
    [currentId, onNotice, onError]
  )

  const exportBook = useCallback(
    async (format: ExportFormat) => {
      if (!projectId) return
      try {
        const path = unwrap(await window.api.export.book({ projectId, format }))
        if (path) onNotice(`已导出全书：${path}`)
      } catch (error) {
        onError(error)
      }
    },
    [projectId, onNotice, onError]
  )

  const importChapters = useCallback(async () => {
    if (!projectId) return
    try {
      const created = unwrap(await window.api.import.chapters({ projectId }))
      if (created && created.length > 0) onNotice(`已导入 ${created.length} 章`)
    } catch (error) {
      onError(error)
    }
  }, [projectId, onNotice, onError])

  return { exportChapter, exportBook, importChapters }
}
