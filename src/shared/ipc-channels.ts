/**
 * IPC 通道名：主进程、preload、渲染进程共用，避免字符串硬编码导致拼写不一致。
 * - IPC_CHANNELS：请求/响应型（ipcRenderer.invoke <-> ipcMain.handle）
 * - IPC_EVENTS：主进程 -> 渲染进程的广播（webContents.send <-> ipcRenderer.on）
 */
export const IPC_CHANNELS = {
  project: {
    list: 'project:list',
    get: 'project:get',
    create: 'project:create',
    delete: 'project:delete'
  }
} as const

export const IPC_EVENTS = {
  projectChanged: 'project:changed'
} as const

/** 所有请求/响应型通道名的联合类型 */
export type IpcChannel = (typeof IPC_CHANNELS.project)[keyof typeof IPC_CHANNELS.project]

/** 所有广播事件通道名的联合类型 */
export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]
