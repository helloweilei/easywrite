import { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import {
  kgAiBuildSchema,
  kgAiExpandSchema,
  kgEntityIdSchema,
  kgFileExportSchema,
  kgImportSchema,
  kgProjectInputSchema,
  saveKgEdgeSchema,
  saveKgNodeSchema
} from '@shared/knowledge-graph'
import * as graphRepo from '../db/knowledge-graph.repo'
import {
  exportGraphFile,
  importGraphFile,
  pickGraphFile,
  saveGraphFile,
  syncFromProject
} from '../services/knowledge-graph'
import { aiBuildGraph, aiExpandNode } from '../services/knowledge-graph-ai'
import { broadcast } from '../utils/events'
import { handle } from './shared'

/** 图谱写操作后广播，让知识图谱窗口（及将来其他订阅方）刷新 */
function notifyChanged(projectId: string): void {
  broadcast(IPC_EVENTS.knowledgeGraphChanged, { projectId })
}

/** 知识图谱 IPC：节点 / 关系 CRUD、作品同步、文件导入导出、AI 构建与扩展 */
export function registerKnowledgeGraphHandlers(): void {
  handle(IPC_CHANNELS.knowledgeGraph.get, kgProjectInputSchema, ({ projectId }) =>
    graphRepo.getGraph(projectId)
  )

  handle(IPC_CHANNELS.knowledgeGraph.saveNode, saveKgNodeSchema, (input) => {
    const node = graphRepo.saveNode(input)
    notifyChanged(node.projectId)
    return node
  })
  handle(IPC_CHANNELS.knowledgeGraph.removeNode, kgEntityIdSchema, (nodeId) => {
    notifyChanged(graphRepo.deleteNode(nodeId))
  })
  handle(IPC_CHANNELS.knowledgeGraph.saveEdge, saveKgEdgeSchema, (input) => {
    const edge = graphRepo.saveEdge(input)
    notifyChanged(edge.projectId)
    return edge
  })
  handle(IPC_CHANNELS.knowledgeGraph.removeEdge, kgEntityIdSchema, (edgeId) => {
    notifyChanged(graphRepo.deleteEdge(edgeId))
  })

  handle(IPC_CHANNELS.knowledgeGraph.syncFromProject, kgProjectInputSchema, ({ projectId }) => {
    const summary = syncFromProject(projectId)
    notifyChanged(projectId)
    return summary
  })
  handle(IPC_CHANNELS.knowledgeGraph.exportFile, kgProjectInputSchema, ({ projectId }) =>
    exportGraphFile(projectId)
  )
  // 通用图谱只存在渲染进程内存里，这里只负责对话框与文件读写，不触碰数据库
  handle(IPC_CHANNELS.knowledgeGraph.importStandaloneFile, z.object({}), () => pickGraphFile())
  handle(IPC_CHANNELS.knowledgeGraph.exportStandaloneFile, kgFileExportSchema, (input) =>
    saveGraphFile(input)
  )
  handle(IPC_CHANNELS.knowledgeGraph.importFile, kgImportSchema, async ({ projectId, mode }) => {
    const summary = await importGraphFile(projectId, mode)
    if (summary) notifyChanged(projectId)
    return summary
  })

  handle(IPC_CHANNELS.knowledgeGraph.aiBuild, kgAiBuildSchema, async ({ projectId, instruction }) => {
    const summary = await aiBuildGraph(projectId, instruction)
    notifyChanged(projectId)
    return summary
  })
  handle(
    IPC_CHANNELS.knowledgeGraph.aiExpand,
    kgAiExpandSchema,
    async ({ projectId, nodeId, instruction }) => {
      const summary = await aiExpandNode(projectId, nodeId, instruction)
      notifyChanged(projectId)
      return summary
    }
  )
}
