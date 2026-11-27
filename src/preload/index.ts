import { contextBridge, ipcRenderer } from 'electron'
import type { Project, ProjectSummary, IpcResult } from '@shared/types'
import type { CreateProjectInput } from '@shared/ipc-schema'

/** 渲染进程只通过这里的白名单 API 与主进程通信，绝不直接暴露 ipcRenderer */
function invoke<T>(channel: string, payload?: unknown): Promise<IpcResult<T>> {
  return ipcRenderer.invoke(channel, payload)
}

const api = {
  project: {
    list: () => invoke<ProjectSummary[]>('project:list'),
    get: (id: string) => invoke<Project>('project:get', id),
    create: (input: CreateProjectInput) => invoke<Project>('project:create', input),
    remove: (id: string) => invoke<void>('project:delete', id)
  },
  events: {
    /** 订阅主进程事件，返回取消订阅函数；组件卸载时务必调用以避免泄漏 */
    on(channel: string, listener: () => void): () => void {
      const subscription = () => listener()
      ipcRenderer.on(channel, subscription)
      return () => ipcRenderer.removeListener(channel, subscription)
    }
  }
}

export type Api = typeof api

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('api', api)
} else {
  // 非隔离环境的降级路径（正常不会进入），保证开发期可调试；用 globalThis 兼容无 DOM 的类型环境
  Object.assign(globalThis, { api })
}
