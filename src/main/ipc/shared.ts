import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z, type ZodTypeAny } from 'zod'
import type { IpcChannel } from '@shared/ipc-channels'
import type { IpcResult } from '@shared/types'
import { toUserMessage } from '../utils/errors'

/**
 * 统一 IPC 注册封装：zod 校验入参 + 统一返回 IpcResult。
 * 任何异常都在这里转为可读错误，渲染进程不会拿到未处理的异常堆栈。
 * 各领域 handler 文件只负责自己的通道与业务逻辑，校验/错误转换集中在此处。
 */
export function handle<TSchema extends ZodTypeAny>(
  channel: IpcChannel,
  schema: TSchema,
  handler: (input: z.infer<TSchema>, event?: IpcMainInvokeEvent) => unknown | Promise<unknown>
): void {
  ipcMain.handle(channel, async (_event, raw): Promise<IpcResult<unknown>> => {
    try {
      const input = schema.parse(raw)
      const data = await handler(input, _event)
      return { ok: true, data }
    } catch (err) {
      // 原始错误（含堆栈 / SQLite 错误码）落日志，返回给渲染进程的是可读中文文案
      console.error(`[ipc:${channel}] 执行失败`, err)
      return { ok: false, error: toUserMessage(err) }
    }
  })
}
