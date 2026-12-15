import { IPC_CHANNELS } from '@shared/ipc-channels'
import { clueProjectSchema, saveClueBoardSchema } from '@shared/clues'
import * as clueRepo from '../db/clue.repo'
import { handle } from './shared'

/** 线索板 IPC：按项目读取与整份保存画布文档 */
export function registerClueHandlers(): void {
  handle(IPC_CHANNELS.clue.get, clueProjectSchema, ({ projectId }) =>
    clueRepo.getClueBoard(projectId)
  )
  handle(IPC_CHANNELS.clue.save, saveClueBoardSchema, ({ projectId, board }) =>
    clueRepo.saveClueBoard(projectId, board)
  )
}
