import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import {
  createOutlineNodeSchema,
  moveOutlineSchema,
  outlineCreateChapterSchema,
  outlineNodeIdSchema,
  projectIdSchema,
  reorderOutlineSchema,
  saveOutlineNodeSchema
} from '@shared/ipc-schema'
import * as outlineRepo from '../db/outline.repo'
import { broadcast } from '../utils/events'
import { createChapterFromOutline } from '../services/generation'
import { generateOutlineOnly } from '../pipeline/auto'
import { linkChaptersByTitle } from '../services/outline-link'
import { handle } from './shared'

/** 大纲 IPC：树结构增删改排序、AI 生成与从节点建章 */
export function registerOutlineHandlers(): void {
  handle(IPC_CHANNELS.outline.get, projectIdSchema, (projectId) => {
    // 打开大纲前补齐「章节 ↔ 大纲节点」关联：手动/流水线建的章节不会自动写关联，
    // 缺这一步会让已有正文的章节在大纲页仍显示「创建章节」
    linkChaptersByTitle(projectId)
    return outlineRepo.getOutline(projectId)
  })
  handle(IPC_CHANNELS.outline.generate, projectIdSchema, async (projectId) => {
    await generateOutlineOnly(projectId)
  })
  handle(IPC_CHANNELS.outline.create, createOutlineNodeSchema, (input) => {
    const node = outlineRepo.createOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: input.projectId })
    return node
  })
  handle(IPC_CHANNELS.outline.save, saveOutlineNodeSchema, (input) => {
    const node = outlineRepo.saveOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
    return node
  })
  handle(IPC_CHANNELS.outline.remove, outlineNodeIdSchema, (id) => {
    const node = outlineRepo.getOutlineNode(id)
    outlineRepo.deleteOutlineNode(id)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
  })
  handle(IPC_CHANNELS.outline.reorder, reorderOutlineSchema, ({ projectId, orderedIds }) => {
    outlineRepo.reorderOutline(projectId, orderedIds)
    broadcast(IPC_EVENTS.outlineChanged, { projectId })
  })
  handle(IPC_CHANNELS.outline.createChapter, outlineCreateChapterSchema, ({ projectId, nodeId }) =>
    createChapterFromOutline(projectId, nodeId)
  )
  // 拖拽排序：移动节点到新父节点下的指定下标
  handle(IPC_CHANNELS.outline.move, moveOutlineSchema, (input) => {
    const node = outlineRepo.moveOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
    return node
  })
}
