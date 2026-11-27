// 跨进程共享的领域类型：主进程与渲染进程共用，保证单一事实来源。

/** 起步偏好：一键托管 / 自建大纲 / 空白起步 */
export type StartingPoint = 'auto' | 'outline' | 'blank'

export type ProjectStatus = 'draft' | 'serializing' | 'completed'

export interface Project {
  id: string
  name: string
  synopsis: string
  genre: string[]
  startingPoint: StartingPoint
  status: ProjectStatus
  createdAt: string
  updatedAt: string
}

/** 列表页使用的精简字段，避免整行传输 */
export type ProjectSummary = Pick<Project, 'id' | 'name' | 'synopsis' | 'updatedAt'>

/**
 * 所有 IPC 的统一返回结构：渲染进程只面对该结构，失败信息可读、可提示。
 */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }
