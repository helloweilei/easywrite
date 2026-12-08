import { useMemo } from 'react'
import type {
  KgChangeSummary,
  KgImportMode,
  SaveKgEdgeInput,
  SaveKgNodeInput
} from '@shared/knowledge-graph'
import type { IpcResult } from '@shared/types'
import { unwrap } from '@renderer/lib/ipc'
import { toast } from '@renderer/store/toast'
import { useKnowledgeGraphStore } from '../store'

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
  // 等图谱广播刷新、布局把新节点放进场景后再飞过去
  if (targetId) setTimeout(() => useKnowledgeGraphStore.getState().requestFocus(targetId), 600)
}

/** 知识图谱的全部写操作入口；数据刷新由主进程广播驱动，这里不手动改本地图谱 */
export function useGraphActions() {
  const projectId = useKnowledgeGraphStore((state) => state.projectId)

  return useMemo(() => {
    const requireProject = (): string => {
      if (!projectId) throw new Error('请先选择作品')
      return projectId
    }

    return {
      saveNode: async (input: Omit<SaveKgNodeInput, 'projectId'>) => {
        const node = await run(
          () => window.api.knowledgeGraph.saveNode({ ...input, projectId: requireProject() }),
          '保存节点失败'
        )
        if (node && !input.id) setTimeout(() => useKnowledgeGraphStore.getState().requestFocus(node.id), 400)
        return node
      },
      removeNode: (nodeId: string) =>
        run(() => window.api.knowledgeGraph.removeNode(nodeId), '删除节点失败'),
      saveEdge: (input: Omit<SaveKgEdgeInput, 'projectId'>) =>
        run(
          () => window.api.knowledgeGraph.saveEdge({ ...input, projectId: requireProject() }),
          '保存关系失败'
        ),
      removeEdge: (edgeId: string) =>
        run(() => window.api.knowledgeGraph.removeEdge(edgeId), '删除关系失败'),

      syncFromProject: async () => {
        const summary = await run(
          () => window.api.knowledgeGraph.syncFromProject(requireProject()),
          '同步作品失败',
          '正在同步作品中的角色与世界观…'
        )
        if (summary) revealSummary(summary)
      },
      importFile: async (mode: KgImportMode) => {
        const summary = await run(
          () => window.api.knowledgeGraph.importFile({ projectId: requireProject(), mode }),
          '导入失败',
          '正在导入知识图谱…'
        )
        if (summary) revealSummary(summary)
        return summary
      },
      exportFile: async () => {
        const filePath = await run(
          () => window.api.knowledgeGraph.exportFile(requireProject()),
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
          () => window.api.knowledgeGraph.aiExpand({ projectId: requireProject(), nodeId, instruction }),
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
