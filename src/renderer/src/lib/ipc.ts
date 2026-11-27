import type { IpcResult } from '@shared/types'

/**
 * 解包 IPC 统一返回结构：成功返回数据，失败抛出带可读信息的错误。
 * 调用方在 store/组件层统一 catch 并提示。
 */
export function unwrap<T>(result: IpcResult<T>): T {
  if (result.ok) return result.data
  throw new Error(result.error)
}
