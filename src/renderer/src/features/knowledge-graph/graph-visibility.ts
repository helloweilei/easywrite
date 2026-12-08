import type { KgNodeType, KnowledgeGraph } from '@shared/knowledge-graph'
import { collectNeighborhood } from '@shared/knowledge-graph-ops'

/** 探索模式：以 rootId 为中心只展示 depth 跳以内的子图 */
export interface ExploreState {
  rootId: string
  depth: number
}

export const EXPLORE_MIN_DEPTH = 1
export const EXPLORE_MAX_DEPTH = 4

/**
 * 计算可见节点集合（纯函数）：类型筛选与探索模式叠加生效；
 * 两者都未启用时返回 null，表示全部可见（场景据此跳过逐个判断）。
 */
export function computeVisibleIds(
  graph: KnowledgeGraph,
  hiddenTypes: readonly KgNodeType[],
  explore: ExploreState | null
): Set<string> | null {
  if (hiddenTypes.length === 0 && !explore) return null

  const hidden = new Set(hiddenTypes)
  const typeVisible = graph.nodes.filter((node) => !hidden.has(node.type)).map((node) => node.id)
  if (!explore) return new Set(typeVisible)

  // 探索按「类型筛选后的子图」计算邻域，被筛掉的节点不充当中转
  const allowed = new Set(typeVisible)
  allowed.add(explore.rootId)
  const edges = graph.edges.filter((edge) => allowed.has(edge.sourceId) && allowed.has(edge.targetId))
  return collectNeighborhood(edges, explore.rootId, explore.depth)
}
