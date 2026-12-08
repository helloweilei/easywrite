import type { NodeEmphasis, SceneEdge } from './scene-types'

// 强调规则（纯函数）：筛选 / 探索决定可见集合；焦点（悬停优先于选中）及其一跳邻居高亮，其余变暗。

export interface EmphasisInput {
  edges: Pick<SceneEdge, 'sourceId' | 'targetId'>[]
  /** null 表示全部可见 */
  visibleIds: ReadonlySet<string> | null
  /** 当前焦点节点：悬停优先，其次选中；null 表示无焦点 */
  focusId: string | null
}

export interface EmphasisResult {
  node: (nodeId: string) => NodeEmphasis
  edge: (edge: Pick<SceneEdge, 'sourceId' | 'targetId'>) => NodeEmphasis
}

export function computeEmphasis({ edges, visibleIds, focusId }: EmphasisInput): EmphasisResult {
  const isVisible = (id: string): boolean => !visibleIds || visibleIds.has(id)
  const activeFocusId = focusId && isVisible(focusId) ? focusId : null

  const activeIds = new Set<string>()
  if (activeFocusId) {
    activeIds.add(activeFocusId)
    for (const edge of edges) {
      if (edge.sourceId === activeFocusId && isVisible(edge.targetId)) activeIds.add(edge.targetId)
      if (edge.targetId === activeFocusId && isVisible(edge.sourceId)) activeIds.add(edge.sourceId)
    }
  }

  return {
    node: (nodeId) => {
      if (!isVisible(nodeId)) return 'hidden'
      if (!activeFocusId) return 'normal'
      return activeIds.has(nodeId) ? 'active' : 'dim'
    },
    edge: (edge) => {
      if (!isVisible(edge.sourceId) || !isVisible(edge.targetId)) return 'hidden'
      if (!activeFocusId) return 'normal'
      const touchesFocus = edge.sourceId === activeFocusId || edge.targetId === activeFocusId
      return touchesFocus ? 'active' : 'dim'
    }
  }
}
