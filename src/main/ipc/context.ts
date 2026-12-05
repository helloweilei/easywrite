import { IPC_CHANNELS } from '@shared/ipc-channels'
import { contextPreviewSchema } from '@shared/ipc-schema'
import { getContextPreview } from '../services/context'
import { handle } from './shared'

/** 上下文预览 IPC：供生成/改写前查看将注入的片段 */
export function registerContextHandlers(): void {
  handle(IPC_CHANNELS.context.preview, contextPreviewSchema, ({ projectId, chapterId }) =>
    getContextPreview(projectId, chapterId)
  )
}
