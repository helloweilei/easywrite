import { contextBridge, ipcRenderer } from 'electron'
import type { Project, ProjectSummary, IpcResult } from '@shared/types'
import type { CreateProjectInput } from '@shared/ipc-schema'
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  type IpcChannel,
  type IpcEventChannel
} from '@shared/ipc-channels'

/** 渲染进程只通过这里的白名单 API 与主进程通信，绝不直接暴露 ipcRenderer */
function invoke<T>(channel: IpcChannel, payload?: unknown): Promise<IpcResult<T>> {
  return ipcRenderer.invoke(channel, payload)
}

/** 订阅指定广播事件，返回取消订阅函数（组件卸载时务必调用以避免泄漏） */
function subscribe(channel: IpcEventChannel, listener: () => void): () => void {
  const subscription = () => listener()
  ipcRenderer.on(channel, subscription)
  return () => ipcRenderer.removeListener(channel, subscription)
}

const api = {
  project: {
    list: () => invoke<ProjectSummary[]>(IPC_CHANNELS.project.list),
    get: (id: string) => invoke<Project>(IPC_CHANNELS.project.get, id),
    create: (input: CreateProjectInput) => invoke<Project>(IPC_CHANNELS.project.create, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.project.delete, id)
  },
  events: {
    /** 订阅任意广播事件（通道受 IpcEventChannel 约束） */
    on: subscribe,
    /** 项目数据变更（新建 / 删除 / 其它窗口或 Agent 的改动） */
    onProjectChanged: (listener: () => void) => subscribe(IPC_EVENTS.projectChanged, listener)
  }
}

export type Api = typeof api

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('api', api)
} else {
  // 非隔离环境的降级路径（正常不会进入），保证开发期可调试；用 globalThis 兼容无 DOM 的类型环境
  Object.assign(globalThis, { api })
}
