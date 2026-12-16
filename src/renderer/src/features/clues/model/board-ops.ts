import type {
  ClueBoard,
  ClueCardType,
  ClueEdge,
  ClueEdgeStyle,
  ClueNode,
  ClueStatus,
  ClueViewport
} from '@shared/clues'
import { CLUE_TYPE_STATUSES } from '@shared/clues'

// 线索板纯函数操作：所有函数返回新 board（无变化时返回原引用），便于撤销/重做与单元测试。
// 不依赖 DOM / Electron，渲染层与测试均可直接使用。

/** id 生成器注入：测试可传确定性序列，运行期默认使用 crypto.randomUUID */
export type IdGenerator = () => string

/** 复制卡片时的位移量，避免副本完全盖住原卡片 */
export const DUPLICATE_OFFSET = 28

/** 卡片类型允许的状态；非法状态统一收敛为空串 */
export function sanitizeStatus(type: ClueCardType, status: string): ClueStatus | '' {
  const allowed = CLUE_TYPE_STATUSES[type]
  return (allowed as readonly string[]).includes(status) ? (status as ClueStatus) : ''
}

/** 新建卡片应携带的默认状态（线索卡/伏笔卡有初始状态，其余为空） */
export function defaultStatusForType(type: ClueCardType): ClueStatus | '' {
  return CLUE_TYPE_STATUSES[type][0] ?? ''
}

export function addNode(board: ClueBoard, node: ClueNode): ClueBoard {
  return { ...board, nodes: [...board.nodes, node] }
}

/** 更新卡片字段：切换类型时状态若不属于新类型则自动对齐；无实际改动返回原 board */
export function updateNode(
  board: ClueBoard,
  nodeId: string,
  patch: Partial<Omit<ClueNode, 'id'>>
): ClueBoard {
  let changed = false
  const nodes = board.nodes.map((node) => {
    if (node.id !== nodeId) return node
    const type = patch.type ?? node.type
    const rawStatus = patch.status ?? node.status
    const status = sanitizeStatus(type, rawStatus) || (patch.type ? defaultStatusForType(type) : '')
    const next: ClueNode = { ...node, ...patch, type, status }
    if (
      next.title === node.title &&
      next.content === node.content &&
      next.type === node.type &&
      next.status === node.status &&
      next.x === node.x &&
      next.y === node.y &&
      next.locked === node.locked
    ) {
      return node
    }
    changed = true
    return next
  })
  return changed ? { ...board, nodes } : board
}

/** 批量移动卡片；skipLocked=true 时跳过锁定卡片（画布拖拽使用） */
export function moveNodes(
  board: ClueBoard,
  ids: readonly string[],
  dx: number,
  dy: number,
  options?: { skipLocked?: boolean }
): ClueBoard {
  if (dx === 0 && dy === 0) return board
  const idSet = new Set(ids)
  const skipLocked = options?.skipLocked ?? false
  let changed = false
  const nodes = board.nodes.map((node) => {
    if (!idSet.has(node.id)) return node
    if (skipLocked && node.locked) return node
    changed = true
    return { ...node, x: node.x + dx, y: node.y + dy }
  })
  return changed ? { ...board, nodes } : board
}

/** 删除卡片并级联清理相连的连线 */
export function removeNodes(board: ClueBoard, ids: readonly string[]): ClueBoard {
  const idSet = new Set(ids)
  if (idSet.size === 0) return board
  const nodes = board.nodes.filter((node) => !idSet.has(node.id))
  if (nodes.length === board.nodes.length) return board
  const edges = board.edges.filter(
    (edge) => !idSet.has(edge.sourceId) && !idSet.has(edge.targetId)
  )
  return { ...board, nodes, edges }
}

/** 复制选中卡片（含它们之间的连线），副本整体偏移并生成新 id */
export function duplicateNodes(
  board: ClueBoard,
  ids: readonly string[],
  nextId: IdGenerator,
  offset = DUPLICATE_OFFSET
): { board: ClueBoard; newIds: string[] } {
  const idSet = new Set(ids)
  const originals = board.nodes.filter((node) => idSet.has(node.id))
  if (originals.length === 0) return { board, newIds: [] }

  const idMap = new Map<string, string>()
  const copies: ClueNode[] = originals.map((node) => {
    const id = nextId()
    idMap.set(node.id, id)
    return { ...node, id, x: node.x + offset, y: node.y + offset, locked: false }
  })

  const copiedEdges: ClueEdge[] = board.edges
    .filter((edge) => idMap.has(edge.sourceId) && idMap.has(edge.targetId))
    .map((edge) => ({
      ...edge,
      id: nextId(),
      sourceId: idMap.get(edge.sourceId) as string,
      targetId: idMap.get(edge.targetId) as string
    }))

  return {
    board: {
      ...board,
      nodes: [...board.nodes, ...copies],
      edges: [...board.edges, ...copiedEdges]
    },
    newIds: copies.map((node) => node.id)
  }
}

/**
 * 新建有向连线：拒绝自连、端点缺失或重复的「同向同端点」连线。
 * 返回 null 表示未创建（调用方据此不记入历史）。
 */
export function connectNodes(
  board: ClueBoard,
  sourceId: string,
  targetId: string,
  nextId: IdGenerator,
  style: ClueEdgeStyle = 'solid'
): { board: ClueBoard; edge: ClueEdge } | null {
  if (sourceId === targetId) return null
  const nodeIds = new Set(board.nodes.map((node) => node.id))
  if (!nodeIds.has(sourceId) || !nodeIds.has(targetId)) return null
  const duplicated = board.edges.some(
    (edge) => edge.sourceId === sourceId && edge.targetId === targetId
  )
  if (duplicated) return null
  const edge: ClueEdge = { id: nextId(), sourceId, targetId, label: '', style, arrow: true }
  return { board: { ...board, edges: [...board.edges, edge] }, edge }
}

export function updateEdge(
  board: ClueBoard,
  edgeId: string,
  patch: Partial<Pick<ClueEdge, 'label' | 'style' | 'arrow'>>
): ClueBoard {
  let changed = false
  const edges = board.edges.map((edge) => {
    if (edge.id !== edgeId) return edge
    const next = { ...edge, ...patch }
    if (
      next.label === edge.label &&
      next.style === edge.style &&
      next.arrow === edge.arrow
    ) {
      return edge
    }
    changed = true
    return next
  })
  return changed ? { ...board, edges } : board
}

/** 设置连线线型：无变化时返回原引用，避免误记撤销历史 */
export function setEdgeStyle(board: ClueBoard, edgeId: string, style: ClueEdgeStyle): ClueBoard {
  return updateEdge(board, edgeId, { style })
}

/** 设置连线是否带箭头：无变化时返回原引用，避免误记撤销历史 */
export function setEdgeArrow(board: ClueBoard, edgeId: string, arrow: boolean): ClueBoard {
  return updateEdge(board, edgeId, { arrow })
}

export function removeEdge(board: ClueBoard, edgeId: string): ClueBoard {
  const edges = board.edges.filter((edge) => edge.id !== edgeId)
  return edges.length === board.edges.length ? board : { ...board, edges }
}

/** 卡片状态按类型允许的序列循环切换（点击状态徽标使用） */
export function cycleNodeStatus(board: ClueBoard, nodeId: string): ClueBoard {
  const node = board.nodes.find((item) => item.id === nodeId)
  if (!node) return board
  const options = CLUE_TYPE_STATUSES[node.type]
  if (options.length === 0) return board
  const index = options.indexOf(node.status as ClueStatus)
  const next = options[(index + 1) % options.length]
  return updateNode(board, nodeId, { status: next })
}

/** 仅更新视口（平移/缩放不进入撤销栈） */
export function setViewport(board: ClueBoard, viewport: ClueViewport): ClueBoard {
  if (
    board.viewport.x === viewport.x &&
    board.viewport.y === viewport.y &&
    board.viewport.zoom === viewport.zoom
  ) {
    return board
  }
  return { ...board, viewport }
}
