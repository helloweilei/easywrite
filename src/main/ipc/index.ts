import { ipcMain } from 'electron'
import { z, type ZodTypeAny } from 'zod'
import { broadcast } from '../events'
import * as projectRepo from '../db/project.repo'
import { createProjectSchema, projectIdSchema } from '@shared/ipc-schema'
import { IPC_CHANNELS, IPC_EVENTS, type IpcChannel } from '@shared/ipc-channels'
import { toUserMessage } from '../utils/errors'
import type { IpcResult } from '@shared/types'

/**
 * 统一 IPC 注册封装：zod 校验入参 + 统一返回 IpcResult。
 * 任何异常都在这里转为可读错误，渲染进程不会拿到未处理的异常堆栈。
 */
function handle<TSchema extends ZodTypeAny>(
  channel: IpcChannel,
  schema: TSchema,
  handler: (input: z.infer<TSchema>) => unknown | Promise<unknown>
): void {
  ipcMain.handle(channel, async (_event, raw): Promise<IpcResult<unknown>> => {
    try {
      const input = schema.parse(raw)
      const data = await handler(input)
      return { ok: true, data }
    } catch (err) {
      // 原始错误（含堆栈 / SQLite 错误码）落日志，返回给渲染进程的是可读中文文案
      console.error(`[ipc:${channel}] 执行失败`, err)
      return { ok: false, error: toUserMessage(err) }
    }
  })
}

export function registerIpcHandlers(): void {
  handle(IPC_CHANNELS.project.list, z.undefined(), () => projectRepo.listProjects())

  handle(IPC_CHANNELS.project.get, projectIdSchema, (id) => projectRepo.getProject(id))

  handle(IPC_CHANNELS.project.create, createProjectSchema, (input) => {
    const project = projectRepo.createProject(input)
    broadcast(IPC_EVENTS.projectChanged)
    return project
  })

  handle(IPC_CHANNELS.project.delete, projectIdSchema, (id) => {
    projectRepo.deleteProject(id)
    broadcast(IPC_EVENTS.projectChanged)
  })
}
