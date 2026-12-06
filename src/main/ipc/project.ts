import { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import { createProjectSchema, projectIdSchema, updateProjectSchema } from '@shared/ipc-schema'
import * as projectRepo from '../db/project.repo'
import { broadcast } from '../utils/events'
import { pickCoverImage } from '../services/cover'
import { handle } from './shared'

/** 项目相关 IPC：列表/详情/增删改与封面选择 */
export function registerProjectHandlers(): void {
  handle(IPC_CHANNELS.project.list, z.undefined(), () => projectRepo.listProjects())
  handle(IPC_CHANNELS.project.get, projectIdSchema, (id) => projectRepo.getProject(id))
  handle(IPC_CHANNELS.project.create, createProjectSchema, (input) => {
    const project = projectRepo.createProject(input)
    broadcast(IPC_EVENTS.projectChanged)
    // 方案卡种子写入后通知已打开的相关视图刷新（新建作品通常紧接着进入作品，属于兜底）
    if (input.characterSeeds?.length) {
      broadcast(IPC_EVENTS.charactersChanged, { projectId: project.id })
    }
    if (input.worldSeeds?.length) {
      broadcast(IPC_EVENTS.worldChanged, { projectId: project.id })
    }
    return project
  })
  handle(IPC_CHANNELS.project.update, updateProjectSchema, (input) => {
    const project = projectRepo.updateProject(input)
    broadcast(IPC_EVENTS.projectChanged)
    return project
  })
  handle(IPC_CHANNELS.project.pickCover, z.undefined(), () => pickCoverImage())
  handle(IPC_CHANNELS.project.delete, projectIdSchema, (id) => {
    projectRepo.deleteProject(id)
    broadcast(IPC_EVENTS.projectChanged)
  })
}
