import {
  CLUE_ZOOM_MAX,
  CLUE_ZOOM_MIN,
  type ClueEdge,
  type ClueNode,
  type ClueViewport
} from '@shared/clues'

// 画布几何纯函数：世界坐标 / 屏幕坐标互转、连线路径与卡片命中矩形。
// 卡片宽度固定，高度由 DOM 实测（未测量时使用回退值），保证连线端点贴合卡片边缘中点。

export const CARD_WIDTH = 248
export const CARD_FALLBACK_HEIGHT = 116
/** 各卡片高度表：nodeId -> 实测高度（px） */
export type NodeHeights = Readonly<Record<string, number>>

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface EdgeGeometry {
  path: string
  start: Point
  end: Point
  /** 标签定位点：三次贝塞尔曲线中点恰好是两端点的平均位置 */
  mid: Point
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function clampZoom(zoom: number): number {
  return clamp(zoom, CLUE_ZOOM_MIN, CLUE_ZOOM_MAX)
}

/** 屏幕坐标（相对画布容器左上角）-> 世界坐标 */
export function screenToWorld(point: Point, viewport: ClueViewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.zoom,
    y: (point.y - viewport.y) / viewport.zoom
  }
}

/** 世界坐标 -> 屏幕坐标（相对画布容器左上角） */
export function worldToScreen(point: Point, viewport: ClueViewport): Point {
  return {
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y
  }
}

export function nodeHeight(nodeId: string, heights: NodeHeights): number {
  return heights[nodeId] ?? CARD_FALLBACK_HEIGHT
}

export function nodeWorldRect(node: ClueNode, height: number): Rect {
  return { x: node.x, y: node.y, width: CARD_WIDTH, height }
}

export function nodeScreenRect(node: ClueNode, height: number, viewport: ClueViewport): Rect {
  return {
    x: node.x * viewport.zoom + viewport.x,
    y: node.y * viewport.zoom + viewport.y,
    width: CARD_WIDTH * viewport.zoom,
    height: height * viewport.zoom
  }
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

/** 根据两点归一化出矩形（框选 / 小地图视口用） */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  }
}

/** 计算连线路径：始终从源卡片右侧中点连向目标卡片左侧中点 */
export function getEdgeGeometry(
  edge: ClueEdge,
  nodesById: ReadonlyMap<string, ClueNode>,
  heights: NodeHeights
): EdgeGeometry | null {
  const source = nodesById.get(edge.sourceId)
  const target = nodesById.get(edge.targetId)
  if (!source || !target) return null
  const start: Point = {
    x: source.x + CARD_WIDTH,
    y: source.y + nodeHeight(source.id, heights) / 2
  }
  const end: Point = {
    x: target.x,
    y: target.y + nodeHeight(target.id, heights) / 2
  }
  const bend = Math.max(48, Math.abs(end.x - start.x) * 0.5)
  const path = `M ${start.x} ${start.y} C ${start.x + bend} ${start.y}, ${end.x - bend} ${end.y}, ${end.x} ${end.y}`
  return {
    path,
    start,
    end,
    mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  }
}

/** 视口居中到指定卡片 */
export function centerViewportOnNode(
  viewport: ClueViewport,
  node: ClueNode,
  height: number,
  size: { width: number; height: number }
): ClueViewport {
  const zoom = viewport.zoom
  return {
    zoom,
    x: size.width / 2 - (node.x + CARD_WIDTH / 2) * zoom,
    y: size.height / 2 - (node.y + height / 2) * zoom
  }
}

/** 缩放以屏幕某点为锚：保证锚点下的世界坐标在缩放前后不变 */
export function zoomViewportAt(
  viewport: ClueViewport,
  anchor: Point,
  nextZoom: number
): ClueViewport {
  const zoom = clampZoom(nextZoom)
  if (zoom === viewport.zoom) return viewport
  const world = screenToWorld(anchor, viewport)
  return {
    zoom,
    x: anchor.x - world.x * zoom,
    y: anchor.y - world.y * zoom
  }
}

/** 适应全部卡片：根据内容包围盒计算缩放与偏移，空画布回到原点 100% */
export function fitViewport(
  nodes: readonly ClueNode[],
  heights: NodeHeights,
  size: { width: number; height: number },
  padding = 56
): ClueViewport {
  if (nodes.length === 0 || size.width <= 0 || size.height <= 0) {
    return { x: 0, y: 0, zoom: 1 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of nodes) {
    const height = nodeHeight(node.id, heights)
    minX = Math.min(minX, node.x)
    minY = Math.min(minY, node.y)
    maxX = Math.max(maxX, node.x + CARD_WIDTH)
    maxY = Math.max(maxY, node.y + height)
  }
  const contentWidth = Math.max(1, maxX - minX)
  const contentHeight = Math.max(1, maxY - minY)
  const zoom = clampZoom(
    Math.min(1.25, (size.width - padding * 2) / contentWidth, (size.height - padding * 2) / contentHeight)
  )
  return {
    zoom,
    x: (size.width - contentWidth * zoom) / 2 - minX * zoom,
    y: (size.height - contentHeight * zoom) / 2 - minY * zoom
  }
}
