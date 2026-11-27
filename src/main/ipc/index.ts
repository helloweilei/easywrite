import { ipcMain } from 'electron'
import { z, type ZodTypeAny } from 'zod'
import { broadcast } from '../events'
import * as projectRepo from '../db/project.repo'
import { createProjectSchema, projectIdSchema } from '@shared/ipc-schema'
import type { IpcResult } from '@shared/types'

/**
 * 统一 IPC 注册封装：zod 校验入参 + 统一返回 IpcResult。
 * 任何异常都在这里转为可读错误，渲染进程不会拿到未处理的异常堆栈。
 */
function handle<TSchema extends ZodTypeAny>(
  channel: string,
  schema: TSchema,
  handler: (input: z.infer<TSchema>) => unknown | Promise<unknown>
): void {
  ipcMain.handle(channel, async (_event, raw): Promise<IpcResult<unknown>> => {
    try {
      const input = schema.parse(raw)
      const data = await handler(input)
      return { ok: true, data }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}

export function registerIpcHandlers(): void {
  handle('project:list', z.undefined(), () => projectRepo.listProjects())

  handle('project:get', projectIdSchema, (id) => projectRepo.getProject(id))

  handle('project:create', createProjectSchema, (input) => {
    const project = projectRepo.createProject(input)
    broadcast('project:changed')
    return project
  })

  handle('project:delete', projectIdSchema, (id) => {
    projectRepo.deleteProject(id)
    broadcast('project:changed')
  })
}
