import { useMemo } from 'react'
import type {
  KgChangeSummary,
  KgImportMode,
  KnowledgeGraph,
  SaveKgEdgeInput,
  SaveKgNodeInput
} from '@shared/knowledge-graph'
import { fileToGraphDraft, toKnowledgeGraphFile } from '@shared/knowledge-graph-ops'
import type { IpcResult } from '@shared/types'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import {
  mergeLocalGraph,
  removeLocalEdge,
  removeLocalNode,
  upsertLocalEdge,
  upsertLocalNode
} from '../local-graph'
import { useKnowledgeGraphStore } from '../store'

/** 无作品图谱：导出文件名与文件内保留的作品名都用固定值 */
const STANDALONE_GRAPH_NAME = '知识图谱'
const STANDALONE_FILE_NAME = '知识图谱.json'

const EMPTY_GRAPH: KnowledgeGraph = { nodes: [], edges: [] }

/** 变更摘要 → 提示文案 */
function describeSummary(summary: KgChangeSummary): string {
  const parts = [`新增 ${summary.addedNodeIds.length} 个节点`, `${summary.addedEdgeCount} 条关系`]
  if (summary.updatedNodeCount > 0) parts.push(`补全 ${summary.updatedNodeCount} 个节点描述`)
  return parts.join('，')
}

/**
 * 执行一次 IPC 调用：统一解包、失败提示；pendingTask 非空时在画布上显示扫描遮罩。
 * 失败返回 undefined，调用方据此决定是否继续后续操作（如关闭弹窗）。
 */
async function run<T>(
  request: () => Promise<IpcResult<T>>,
  errorPrefix: string,
  pendingTask?: string
): Promise<T | undefined> {
  const { setPendingTask } = useKnowledgeGraphStore.getState()
  if (pendingTask) setPendingTask(pendingTask)
  try {
    return unwrap(await request())
  } catch (error) {
    toast.error(`${errorPrefix}：${(error as Error).message}`)
    return undefined
  } finally {
    if (pendingTask) setPendingTask(null)
  }
}

/** 批量变更完成后：提示数量，并把镜头带到第一个新节点，让用户立刻看到结果 */
function revealSummary(summary: KgChangeSummary, focusNodeId?: string): void {
  toast.success(describeSummary(summary))
  const targetId = focusNodeId ?? summary.addedNodeIds[0]
  // 等布局把新节点放进场景后再飞过去
  if (targetId) setTimeout(() => useKnowledgeGraphStore.getState().requestFocus(targetId), 600)
}

/**
 * 知识图谱的全部写操作入口。
 * 关联作品时走 IPC、由主进程广播驱动刷新；不关联作品时只改内存 store，不入库，
 * 持久化完全依赖顶栏的导入 / 导出。
 */
export function useGraphActions() {
  const projectId = useKnowledgeGraphStore((state) => state.projectId)

  return useMemo(() => {
    /** 依赖作品资料的操作（同步 / AI）必须先关联作品 */
    const requireProject = (): string => {
      if (!projectId) throw new Error('该操作需要关联作品，请从作品页打开知识图谱')
      return projectId
    }

    /** 内存图谱的写操作失败时统一提示（校验规则来自 shared schema） */
    const reportLocalError = (prefix: string, error: unknown): void => {
      toast.error(`${prefix}：${(error as Error).message}`)
    }

    return {
      saveNode: async (input: Omit<SaveKgNodeInput, 'projectId'>) => {
        if (!projectId) {
          try {
            const state = useKnowledgeGraphStore.getState()
            const { graph, node } = upsertLocalNode(state.graph, input, () => crypto.randomUUID())
            state.setGraph(graph)
            if (!input.id) {
              setTimeout(() => useKnowledgeGraphStore.getState().requestFocus(node.id), 400)
            }
            return node
          } catch (error) {
            reportLocalError('保存节点失败', error)
            return undefined
          }
        }
        const node = await run(
          () => window.api.knowledgeGraph.saveNode({ ...input, projectId }),
          '保存节点失败'
        )
        if (node && !input.id) {
          setTimeout(() => useKnowledgeGraphStore.getState().requestFocus(node.id), 400)
        }
        return node
      },

      removeNode: async (nodeId: string) => {
        if (!projectId) {
          const { graph, setGraph } = useKnowledgeGraphStore.getState()
          setGraph(removeLocalNode(graph, nodeId))
          return
        }
        return run(() => window.api.knowledgeGraph.removeNode(nodeId), '删除节点失败')
      },

      saveEdge: async (input: Omit<SaveKgEdgeInput, 'projectId'>) => {
        if (!projectId) {
          try {
            const state = useKnowledgeGraphStore.getState()
            const { graph, edge } = upsertLocalEdge(state.graph, input, () => crypto.randomUUID())
            state.setGraph(graph)
            return edge
          } catch (error) {
            reportLocalError('保存关系失败', error)
            return undefined
          }
        }
        return run(
          () => window.api.knowledgeGraph.saveEdge({ ...input, projectId }),
          '保存关系失败'
        )
      },

      removeEdge: async (edgeId: string) => {
        if (!projectId) {
          const { graph, setGraph } = useKnowledgeGraphStore.getState()
          setGraph(removeLocalEdge(graph, edgeId))
          return
        }
        return run(() => window.api.knowledgeGraph.removeEdge(edgeId), '删除关系失败')
      },

      syncFromProject: async () => {
        const summary = await run(
          () => window.api.knowledgeGraph.syncFromProject(requireProject()),
          '同步作品失败',
          '正在同步作品中的角色与世界观…'
        )
        if (summary) revealSummary(summary)
      },

      importFile: async (mode: KgImportMode) => {
        if (!projectId) {
          const picked = await run(
            () => window.api.knowledgeGraph.importStandaloneFile(),
            '导入失败',
            '正在导入知识图谱…'
          )
          if (!picked) return undefined
          try {
            const state = useKnowledgeGraphStore.getState()
            const base = mode === 'replace' ? EMPTY_GRAPH : state.graph
            const { graph, summary } = mergeLocalGraph(base, fileToGraphDraft(picked.file), () =>
              crypto.randomUUID()
            )
            state.setGraph(graph)
            state.setSourceFileName(picked.fileName)
            revealSummary(summary)
            return summary
          } catch (error) {
            reportLocalError('导入失败', error)
            return undefined
          }
        }
        const summary = await run(
          () => window.api.knowledgeGraph.importFile({ projectId, mode }),
          '导入失败',
          '正在导入知识图谱…'
        )
        if (summary) revealSummary(summary)
        return summary
      },

      exportFile: async () => {
        if (!projectId) {
          const graph = useKnowledgeGraphStore.getState().graph
          const file = toKnowledgeGraphFile(graph, {
            projectName: STANDALONE_GRAPH_NAME,
            exportedAt: new Date().toISOString()
          })
          const filePath = await run(
            () =>
              window.api.knowledgeGraph.exportStandaloneFile({
                file,
                defaultName: STANDALONE_FILE_NAME
              }),
            '导出失败'
          )
          if (filePath) toast.success(`已导出到：${filePath}`)
          return
        }
        const filePath = await run(
          () => window.api.knowledgeGraph.exportFile(projectId),
          '导出失败'
        )
        if (filePath) toast.success(`已导出到：${filePath}`)
      },

      aiBuild: async (instruction?: string) => {
        const summary = await run(
          () => window.api.knowledgeGraph.aiBuild({ projectId: requireProject(), instruction }),
          'AI 构建失败',
          'AI 正在梳理人物、世界观与线索…'
        )
        if (summary) revealSummary(summary)
      },

      aiExpand: async (nodeId: string, instruction?: string) => {
        const summary = await run(
          () =>
            window.api.knowledgeGraph.aiExpand({
              projectId: requireProject(),
              nodeId,
              instruction
            }),
          'AI 扩展失败',
          'AI 正在推演关联实体…'
        )
        if (!summary) return
        revealSummary(summary, nodeId)
        // 扩展后自动进入以该节点为中心的探索，新长出的节点一目了然
        useKnowledgeGraphStore.getState().startExplore(nodeId)
      }
    }
  }, [projectId])
}

export type GraphActions = ReturnType<typeof useGraphActions>
