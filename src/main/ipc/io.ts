import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import { exportBookSchema, exportChapterSchema, importChaptersSchema } from '@shared/ipc-schema'
import { broadcast } from '../utils/events'
import { exportBook, exportChapter, importChapters } from '../services/bookio'
import { handle } from './shared'

/** 导入导出 IPC：章节/全书导出与批量导入（导入后广播 chapterChanged 刷新列表） */
export function registerIoHandlers(): void {
  handle(IPC_CHANNELS.export.book, exportBookSchema, ({ projectId, format }) =>
    exportBook(projectId, format)
  )
  handle(IPC_CHANNELS.export.chapter, exportChapterSchema, ({ chapterId, format }) =>
    exportChapter(chapterId, format)
  )
  handle(IPC_CHANNELS.import.chapters, importChaptersSchema, async ({ projectId }) => {
    const created = await importChapters(projectId)
    if (created && created.length > 0) broadcast(IPC_EVENTS.chapterChanged, {})
    return created
  })
}
