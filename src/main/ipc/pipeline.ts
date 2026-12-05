import { IPC_CHANNELS } from '@shared/ipc-channels'
import { pipelineRunSchema, projectIdSchema } from '@shared/ipc-schema'
import { runPipeline, stopPipeline } from '../pipeline/auto'
import { handle } from './shared'

/** 一键托管流水线 IPC：后台执行，立即返回 */
export function registerPipelineHandlers(): void {
  handle(IPC_CHANNELS.pipeline.run, pipelineRunSchema, ({ projectId, idea }) => {
    void runPipeline(projectId, idea).catch(() => {})
  })
  handle(IPC_CHANNELS.pipeline.stop, projectIdSchema, (projectId) => stopPipeline(projectId))
}
