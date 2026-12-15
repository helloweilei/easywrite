import type { PointerEvent } from 'react'
import type { ClueNode, ClueViewport } from '@shared/clues'
import { CLUE_CARD_VISUALS } from '../clue-style'
import { CARD_WIDTH, nodeHeight, rectFromPoints, screenToWorld, type NodeHeights } from '../model/geometry'

const MAP_WIDTH = 168
const MAP_HEIGHT = 104
/** 世界包围盒外扩留白，避免节点贴在小地图边缘 */
const MAP_WORLD_PADDING = 120

interface ClueMinimapProps {
  nodes: readonly ClueNode[]
  heights: NodeHeights
  viewport: ClueViewport
  size: { width: number; height: number }
  onNavigate: (worldPoint: { x: number; y: number }) => void
}

/** 小地图：展示全部卡片与当前视口位置，点击可快速跳转 */
export function ClueMinimap({ nodes, heights, viewport, size, onNavigate }: ClueMinimapProps) {
  const viewportRect = rectFromPoints(
    screenToWorld({ x: 0, y: 0 }, viewport),
    screenToWorld({ x: size.width, y: size.height }, viewport)
  )

  let minX = viewportRect.x
  let minY = viewportRect.y
  let maxX = viewportRect.x + viewportRect.width
  let maxY = viewportRect.y + viewportRect.height
  for (const node of nodes) {
    minX = Math.min(minX, node.x)
    minY = Math.min(minY, node.y)
    maxX = Math.max(maxX, node.x + CARD_WIDTH)
    maxY = Math.max(maxY, node.y + nodeHeight(node.id, heights))
  }
  minX -= MAP_WORLD_PADDING
  minY -= MAP_WORLD_PADDING
  maxX += MAP_WORLD_PADDING
  maxY += MAP_WORLD_PADDING

  const worldWidth = Math.max(1, maxX - minX)
  const worldHeight = Math.max(1, maxY - minY)
  const scale = Math.min(MAP_WIDTH / worldWidth, MAP_HEIGHT / worldHeight)
  const offsetX = (MAP_WIDTH - worldWidth * scale) / 2
  const offsetY = (MAP_HEIGHT - worldHeight * scale) / 2
  const toMap = (x: number, y: number): { x: number; y: number } => ({
    x: offsetX + (x - minX) * scale,
    y: offsetY + (y - minY) * scale
  })

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.stopPropagation()
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    const mapX = event.clientX - rect.left
    const mapY = event.clientY - rect.top
    onNavigate({
      x: (mapX - offsetX) / scale + minX,
      y: (mapY - offsetY) / scale + minY
    })
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      onDoubleClick={(event) => event.stopPropagation()}
      title="小地图：点击跳转视口"
      style={{ width: MAP_WIDTH, height: MAP_HEIGHT }}
      className="absolute bottom-16 right-4 z-20 cursor-pointer overflow-hidden rounded-lg border border-border bg-card/95 shadow-md backdrop-blur"
    >
      <div
        className="pointer-events-none absolute border border-primary/60 bg-primary/10"
        style={{
          left: offsetX + (viewportRect.x - minX) * scale,
          top: offsetY + (viewportRect.y - minY) * scale,
          width: viewportRect.width * scale,
          height: viewportRect.height * scale
        }}
      />
      {nodes.map((node) => {
        const point = toMap(node.x, node.y)
        return (
          <div
            key={node.id}
            className={`pointer-events-none absolute rounded-[2px] opacity-70 ${CLUE_CARD_VISUALS[node.type].dotClass}`}
            style={{
              left: point.x,
              top: point.y,
              width: Math.max(3, CARD_WIDTH * scale),
              height: Math.max(3, nodeHeight(node.id, heights) * scale)
            }}
          />
        )
      })}
    </div>
  )
}
