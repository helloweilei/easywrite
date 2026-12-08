import { create } from 'zustand'
import type { KgEdge, KgNode, KgNodeType, KnowledgeGraph } from '@shared/knowledge-graph'
import { EXPLORE_MAX_DEPTH, EXPLORE_MIN_DEPTH, type ExploreState } from './graph-visibility'

// 知识图谱窗口的界面状态：数据、选中、筛选、探索、弹窗与镜头指令。
// 镜头操作（定位 / 重置）用递增 nonce 表达「命令」，同一节点连续定位也能再次触发。

export type GraphDialog =
  | { kind: 'node'; node?: KgNode }
  | { kind: 'edge'; sourceId: string; edge?: KgEdge }
  | { kind: 'ai-build' }
  | { kind: 'ai-expand'; nodeId: string }
  | { kind: 'import' }
  | { kind: 'delete-node'; nodeId: string }

interface FocusRequest {
  nodeId: string
  nonce: number
}

interface KnowledgeGraphState {
  projectId: string | null
  graph: KnowledgeGraph
  isLoading: boolean
  /** 正在执行的耗时操作文案（AI 构建等），非空时画布显示扫描遮罩 */
  pendingTask: string | null
  selectedNodeId: string | null
  hiddenTypes: KgNodeType[]
  explore: ExploreState | null
  focusRequest: FocusRequest | null
  resetViewNonce: number
  isAutoRotate: boolean
  dialog: GraphDialog | null

  setProjectId: (projectId: string | null) => void
  setGraph: (graph: KnowledgeGraph) => void
  setLoading: (isLoading: boolean) => void
  setPendingTask: (task: string | null) => void
  select: (nodeId: string | null) => void
  toggleType: (type: KgNodeType) => void
  showAllTypes: () => void
  startExplore: (rootId: string) => void
  changeExploreDepth: (delta: number) => void
  stopExplore: () => void
  requestFocus: (nodeId: string) => void
  requestResetView: () => void
  toggleAutoRotate: () => void
  openDialog: (dialog: GraphDialog) => void
  closeDialog: () => void
}

const EMPTY_GRAPH: KnowledgeGraph = { nodes: [], edges: [] }

export const useKnowledgeGraphStore = create<KnowledgeGraphState>((set, get) => ({
  projectId: null,
  graph: EMPTY_GRAPH,
  isLoading: false,
  pendingTask: null,
  selectedNodeId: null,
  hiddenTypes: [],
  explore: null,
  focusRequest: null,
  resetViewNonce: 0,
  isAutoRotate: true,
  dialog: null,

  setProjectId: (projectId) => {
    if (projectId === get().projectId) return
    // 切换作品时清空与旧图谱绑定的状态，避免选中 / 探索指向不存在的节点
    set({ projectId, graph: EMPTY_GRAPH, selectedNodeId: null, explore: null, dialog: null })
  },

  setGraph: (graph) => {
    const nodeIds = new Set(graph.nodes.map((node) => node.id))
    const { selectedNodeId, explore } = get()
    set({
      graph,
      selectedNodeId: selectedNodeId && nodeIds.has(selectedNodeId) ? selectedNodeId : null,
      explore: explore && nodeIds.has(explore.rootId) ? explore : null
    })
  },

  setLoading: (isLoading) => set({ isLoading }),
  setPendingTask: (pendingTask) => set({ pendingTask }),
  select: (selectedNodeId) => set({ selectedNodeId }),

  toggleType: (type) =>
    set((state) => ({
      hiddenTypes: state.hiddenTypes.includes(type)
        ? state.hiddenTypes.filter((hidden) => hidden !== type)
        : [...state.hiddenTypes, type]
    })),
  showAllTypes: () => set({ hiddenTypes: [] }),

  startExplore: (rootId) => set({ explore: { rootId, depth: EXPLORE_MIN_DEPTH }, selectedNodeId: rootId }),
  changeExploreDepth: (delta) =>
    set((state) => {
      if (!state.explore) return {}
      const depth = Math.min(
        EXPLORE_MAX_DEPTH,
        Math.max(EXPLORE_MIN_DEPTH, state.explore.depth + delta)
      )
      return { explore: { ...state.explore, depth } }
    }),
  stopExplore: () => set({ explore: null }),

  requestFocus: (nodeId) =>
    set((state) => ({
      selectedNodeId: nodeId,
      focusRequest: { nodeId, nonce: (state.focusRequest?.nonce ?? 0) + 1 }
    })),
  requestResetView: () => set((state) => ({ resetViewNonce: state.resetViewNonce + 1 })),
  toggleAutoRotate: () => set((state) => ({ isAutoRotate: !state.isAutoRotate })),

  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null })
}))
