import { z } from 'zod'
import { IPC_CHANNELS } from '@shared/ipc-channels'
import { modelIdSchema, saveModelSchema } from '@shared/ipc-schema'
import * as modelRepo from '../db/model.repo'
import { testConnection } from '../llm/client'
import { handle } from './shared'

/** 模型配置 IPC：增删改、设默认与连接测试 */
export function registerModelHandlers(): void {
  handle(IPC_CHANNELS.model.list, z.undefined(), () => modelRepo.listModels())
  handle(IPC_CHANNELS.model.save, saveModelSchema, (input) => modelRepo.saveModel(input))
  handle(IPC_CHANNELS.model.setDefault, modelIdSchema, (id) => modelRepo.setDefaultModel(id))
  handle(IPC_CHANNELS.model.remove, modelIdSchema, (id) => modelRepo.deleteModel(id))
  handle(IPC_CHANNELS.model.test, modelIdSchema, (id) => testConnection(modelRepo.getModelForTest(id)))
}
