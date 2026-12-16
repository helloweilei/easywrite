import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { ContextMenu } from '@renderer/components/ui/context-menu'
import { cn } from '@renderer/lib/utils'
import { type ClueBoard, type ClueCardType, type ClueNode, type ClueViewport } from '@shared/clues'
import { moveNodes } from '../model/board-ops'
import {
  CARD_WIDTH,
  nodeHeight,
  nodeScreenRect,
  rectFromPoints,
  rectsIntersect,
  screenToWorld,
  type Point
} from '../model/geometry'
import { blurActiveEditing, isTextEditingTarget, resolveCardIdAt } from '../model/clue-dom'
import { useClueActions } from '../hooks/use-clue-actions'
import { useClueCanvasState, type ConnectionDraft } from '../hooks/use-clue-canvas-state'
import { useClueViewport } from '../hooks/use-clue-viewport'
import { usePointerSession } from '../hooks/use-pointer-session'
import { ClueCanvasControls } from './ClueCanvasControls'
import { ClueConnectionPreview } from './ClueConnectionPreview'
import { ClueEdges } from './ClueEdges'
import { ClueMinimap } from './ClueMinimap'
import { ClueNodeCard, type ConnectionDirection } from './ClueNodeCard'
import { buildNodeContextMenuItems } from './clue-context-menu'

export interface ClueCanvasHandle {
  createCardAtCenter: (type: ClueCardType) => void
  focusNode: (nodeId: string) => void
  fitToContent: () => void
}

interface ClueCanvasProps {
  board: ClueBoard
  mutate: (updater: (board: ClueBoard) => ClueBoard) => void
  previewSet: (next: ClueBoard) => void
  commitPreview: (before: ClueBoard) => void
  updateViewport: (viewport: ClueViewport) => void
  undo: () => void
  redo: () => void
  /** 搜索/筛选：返回 false 的卡片淡化显示，但不改变画布布局 */
  isNodeVisible: (node: ClueNode) => boolean
}

/** 连线拖拽的位移阈值：小于该距离视为点击连接点而非拉线 */
const CONNECT_DRAG_THRESHOLD = 6
/** 框选的最小位移阈值：区分点击空白取消选择与拖拽框选 */
const MARQUEE_DRAG_THRESHOLD = 3
/** 缩放按钮与重置/适应画布的单次缩放倍率 */
const ZOOM_STEP = 1.2

/**
 * 线索画布：负责卡片/连线渲染与鼠标键盘交互编排。
 * 视口控制、交互状态与业务动作分别由对应 hook 承担，数据变更统一通过 board-ops 纯函数经 mutate/previewSet 提交。
 */
export const ClueCanvas = forwardRef<ClueCanvasHandle, ClueCanvasProps>(function ClueCanvas(
  { board, mutate, previewSet, commitPreview, updateViewport, undo, redo, isNodeVisible },
  ref
) {
  const canvasState = useClueCanvasState()
  const {
    selectedNodeIds,
    selectedNodeIdsRef,
    setSelectedNodeIds,
    selectedEdgeId,
    setSelectedEdgeId,
    editingNodeId,
    setEditingNodeId,
    editingEdgeId,
    setEditingEdgeId,
    connection,
    connectionRef,
    setConnection,
    contextMenu,
    setContextMenu,
    marquee,
    setMarquee,
    heights,
    heightsRef,
    handleHeightChange
  } = canvasState

  const boardRef = useRef(board)
  boardRef.current = board
  const previewSetRef = useRef(previewSet)
  previewSetRef.current = previewSet
  const commitPreviewRef = useRef(commitPreview)
  commitPreviewRef.current = commitPreview
  const updateViewportRef = useRef(updateViewport)
  updateViewportRef.current = updateViewport
  const undoRef = useRef(undo)
  undoRef.current = undo
  const redoRef = useRef(redo)
  redoRef.current = redo

  const { start: startPointerSession, cancel: cancelPointerSession } = usePointerSession()
  const {
    containerRef,
    size,
    sizeRef,
    spaceHeld,
    spaceHeldRef,
    panning,
    setPanning,
    fitToContent: fitViewportToContent,
    zoomAtCenter,
    resetZoom,
    navigateMinimap,
    centerOnNode
  } = useClueViewport({
    getViewport: () => boardRef.current.viewport,
    updateViewport
  })

  const {
    createCardAt,
    startEditingNode,
    finishNodeEdit,
    cancelNodeEdit,
    cycleStatus,
    changeNodeType,
    toggleNodeLock,
    selectEdge,
    editEdge,
    finishEdgeEdit,
    cancelEdgeEdit,
    setEdgeStyle,
    setEdgeArrow,
    removeEdge,
    connectCards,
    createConnectedCard,
    deleteNodeById,
    deleteSelection,
    duplicateSelection,
    openNodeContextMenu
  } = useClueActions({ boardRef, mutate, state: canvasState })

  const fitToContent = useCallback((): void => {
    fitViewportToContent(boardRef.current.nodes, heightsRef.current)
  }, [fitViewportToContent, heightsRef])

  const createCardAtCenter = useCallback(
    (type: ClueCardType): void => {
      const center = screenToWorld(
        { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 },
        boardRef.current.viewport
      )
      createCardAt(type, center)
    },
    [createCardAt, sizeRef]
  )

  const focusNode = useCallback(
    (nodeId: string): void => {
      const node = boardRef.current.nodes.find((item) => item.id === nodeId)
      if (!node) return
      setSelectedNodeIds([nodeId])
      setSelectedEdgeId(null)
      setEditingNodeId(null)
      setEditingEdgeId(null)
      centerOnNode(node, nodeHeight(nodeId, heightsRef.current))
    },
    [
      centerOnNode,
      heightsRef,
      setEditingEdgeId,
      setEditingNodeId,
      setSelectedEdgeId,
      setSelectedNodeIds
    ]
  )

  useImperativeHandle(
    ref,
    () => ({ createCardAtCenter, focusNode, fitToContent }),
    [createCardAtCenter, fitToContent, focusNode]
  )

  // 全局快捷键：撤销/重做、删除、复制、新建便签、取消连线/选择
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTextEditingTarget(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === 'Escape') {
        if (connectionRef.current) {
          cancelPointerSession()
          setConnection(null)
          return
        }
        setSelectedNodeIds([])
        setSelectedEdgeId(null)
        setContextMenu(null)
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        deleteSelection()
        return
      }
      if ((event.ctrlKey || event.metaKey) && key === 'd') {
        event.preventDefault()
        duplicateSelection()
        return
      }
      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault()
        if (event.shiftKey) redoRef.current()
        else undoRef.current()
        return
      }
      if ((event.ctrlKey || event.metaKey) && key === 'y') {
        event.preventDefault()
        redoRef.current()
        return
      }
      if (event.shiftKey && event.code === 'Digit1') {
        event.preventDefault()
        fitToContent()
        return
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && key === 'n') {
        event.preventDefault()
        createCardAtCenter('note')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    cancelPointerSession,
    connectionRef,
    createCardAtCenter,
    deleteSelection,
    duplicateSelection,
    fitToContent,
    setConnection,
    setContextMenu,
    setSelectedEdgeId,
    setSelectedNodeIds
  ])

  const handleNodePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, nodeId: string): void => {
      if (event.button !== 0) return
      // 按住空格时把事件留给画布处理，保证在卡片上也能拖动画布平移
      if (spaceHeldRef.current) return
      event.stopPropagation()
      blurActiveEditing()
      setContextMenu(null)
      const currentSelection = selectedNodeIdsRef.current
      const isMultiSelect = event.shiftKey || event.ctrlKey || event.metaKey

      let dragIds: string[]
      if (isMultiSelect) {
        if (currentSelection.includes(nodeId)) {
          setSelectedNodeIds(currentSelection.filter((id) => id !== nodeId))
          return
        }
        dragIds = [...currentSelection, nodeId]
        setSelectedNodeIds(dragIds)
      } else if (currentSelection.includes(nodeId)) {
        dragIds = currentSelection
      } else {
        dragIds = [nodeId]
        setSelectedNodeIds(dragIds)
      }
      setSelectedEdgeId(null)

      const startBoard = boardRef.current
      const movableIds = dragIds.filter(
        (id) => startBoard.nodes.find((node) => node.id === id)?.locked !== true
      )
      if (movableIds.length === 0) return

      const startClient = { x: event.clientX, y: event.clientY }
      const zoom = startBoard.viewport.zoom
      const initialBoard = startBoard
      let moved = false
      startPointerSession(
        (moveEvent) => {
          const dx = (moveEvent.clientX - startClient.x) / zoom
          const dy = (moveEvent.clientY - startClient.y) / zoom
          if (dx === 0 && dy === 0) return
          moved = true
          previewSetRef.current(moveNodes(initialBoard, movableIds, dx, dy))
        },
        () => {
          if (moved) commitPreviewRef.current(initialBoard)
        }
      )
    },
    [
      selectedNodeIdsRef,
      setContextMenu,
      setSelectedEdgeId,
      setSelectedNodeIds,
      spaceHeldRef,
      startPointerSession
    ]
  )

  const handleStartConnect = useCallback(
    (
      nodeId: string,
      direction: ConnectionDirection,
      event: ReactPointerEvent<HTMLSpanElement>
    ): void => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      blurActiveEditing()
      const node = boardRef.current.nodes.find((item) => item.id === nodeId)
      if (!node) return
      const start: Point = {
        x: direction === 'out' ? node.x + CARD_WIDTH : node.x,
        y: node.y + nodeHeight(node.id, heightsRef.current) / 2
      }
      const startClient = { x: event.clientX, y: event.clientY }
      const initial: ConnectionDraft = {
        nodeId,
        direction,
        start,
        current: start,
        targetNodeId: null,
        moved: false
      }
      setConnection(initial)
      let latest = initial

      startPointerSession(
        (moveEvent) => {
          const container = containerRef.current
          if (!container) return
          const rect = container.getBoundingClientRect()
          const world = screenToWorld(
            { x: moveEvent.clientX - rect.left, y: moveEvent.clientY - rect.top },
            boardRef.current.viewport
          )
          const candidate = resolveCardIdAt(moveEvent.clientX, moveEvent.clientY)
          latest = {
            ...latest,
            current: world,
            targetNodeId: candidate && candidate !== nodeId ? candidate : null,
            moved:
              Math.hypot(moveEvent.clientX - startClient.x, moveEvent.clientY - startClient.y) >
              CONNECT_DRAG_THRESHOLD
          }
          setConnection(latest)
        },
        (endEvent) => {
          setConnection(null)
          const container = containerRef.current
          if (!container) return
          const moved =
            Math.hypot(endEvent.clientX - startClient.x, endEvent.clientY - startClient.y) >
            CONNECT_DRAG_THRESHOLD
          if (!moved) return
          const element = document.elementFromPoint(endEvent.clientX, endEvent.clientY)
          const isInsideCanvas = element instanceof Node && container.contains(element)
          if (!isInsideCanvas) return
          const cardId = resolveCardIdAt(endEvent.clientX, endEvent.clientY)
          const rect = container.getBoundingClientRect()
          const world = screenToWorld(
            { x: endEvent.clientX - rect.left, y: endEvent.clientY - rect.top },
            boardRef.current.viewport
          )

          if (cardId && cardId !== nodeId) {
            const sourceId = direction === 'out' ? nodeId : cardId
            const targetId = direction === 'out' ? cardId : nodeId
            connectCards(sourceId, targetId)
            return
          }
          // 松手在自己的卡片上：视为取消，不生成新卡
          if (cardId === nodeId) return
          // 空白处松手：新建灵感便签并直接连线，便于顺着脉络快速延伸
          createConnectedCard(nodeId, direction, world)
        }
      )
    },
    [
      connectCards,
      containerRef,
      createConnectedCard,
      heightsRef,
      setConnection,
      startPointerSession
    ]
  )

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 && event.button !== 1) return
    blurActiveEditing()
    setContextMenu(null)
    const container = containerRef.current
    if (!container) return

    // 中键或按住空格：平移画布
    if (event.button === 1 || spaceHeldRef.current) {
      event.preventDefault()
      const startClient = { x: event.clientX, y: event.clientY }
      const startViewport = boardRef.current.viewport
      setPanning(true)
      startPointerSession(
        (moveEvent) => {
          updateViewportRef.current({
            ...startViewport,
            x: startViewport.x + (moveEvent.clientX - startClient.x),
            y: startViewport.y + (moveEvent.clientY - startClient.y)
          })
        },
        () => setPanning(false)
      )
      return
    }

    setSelectedEdgeId(null)
    setEditingEdgeId(null)
    setEditingNodeId(null)
    const rect = container.getBoundingClientRect()
    const startLocal = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    const isAdditive = event.shiftKey || event.ctrlKey || event.metaKey
    const previousSelection = selectedNodeIdsRef.current
    let isDragged = false
    setMarquee(rectFromPoints(startLocal, startLocal))

    startPointerSession(
      (moveEvent) => {
        const local = { x: moveEvent.clientX - rect.left, y: moveEvent.clientY - rect.top }
        const box = rectFromPoints(startLocal, local)
        if (box.width > MARQUEE_DRAG_THRESHOLD || box.height > MARQUEE_DRAG_THRESHOLD) {
          isDragged = true
        }
        setMarquee(box)
      },
      (endEvent) => {
        setMarquee(null)
        const local = { x: endEvent.clientX - rect.left, y: endEvent.clientY - rect.top }
        const box = rectFromPoints(startLocal, local)
        const isBoxSelect =
          isDragged || box.width > MARQUEE_DRAG_THRESHOLD || box.height > MARQUEE_DRAG_THRESHOLD
        if (!isBoxSelect) {
          if (!isAdditive) setSelectedNodeIds([])
          return
        }
        const current = boardRef.current
        const inside = current.nodes
          .filter((node) =>
            rectsIntersect(
              box,
              nodeScreenRect(node, nodeHeight(node.id, heightsRef.current), current.viewport)
            )
          )
          .map((node) => node.id)
        const next = isAdditive ? Array.from(new Set([...previousSelection, ...inside])) : inside
        setSelectedNodeIds(next)
      }
    )
  }

  const handleCanvasDoubleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const world = screenToWorld(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      boardRef.current.viewport
    )
    createCardAt('note', world)
  }

  const nodesById = useMemo(
    () => new Map(board.nodes.map((node) => [node.id, node])),
    [board.nodes]
  )

  const contextNode = contextMenu
    ? board.nodes.find((node) => node.id === contextMenu.nodeId)
    : undefined
  const contextItems = contextNode
    ? buildNodeContextMenuItems(contextNode, {
        changeNodeType,
        startEditingNode,
        duplicateSelection,
        toggleNodeLock,
        deleteNodeById
      })
    : []

  const viewport = board.viewport
  const gridSize = Math.max(12, 24 * viewport.zoom)
  const gridStyle: CSSProperties = {
    backgroundImage: 'radial-gradient(circle, hsl(var(--border)) 1px, transparent 1px)',
    backgroundSize: `${gridSize}px ${gridSize}px`,
    backgroundPosition: `${viewport.x}px ${viewport.y}px`
  }
  const connectionPreview = connection?.moved
    ? {
        from: connection.direction === 'out' ? connection.start : connection.current,
        to: connection.direction === 'out' ? connection.current : connection.start
      }
    : null

  return (
    <>
      <div
        ref={containerRef}
        onPointerDown={handleCanvasPointerDown}
        onDoubleClick={handleCanvasDoubleClick}
        onContextMenu={(event) => event.preventDefault()}
        style={gridStyle}
        className={cn(
          'relative h-full w-full overflow-hidden bg-background',
          panning ? 'cursor-grabbing' : spaceHeld ? 'cursor-grab' : 'cursor-default'
        )}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
        >
          <ClueEdges
            edges={board.edges}
            nodesById={nodesById}
            heights={heights}
            selectedEdgeId={selectedEdgeId}
            editingEdgeId={editingEdgeId}
            onSelectEdge={selectEdge}
            onEditEdge={editEdge}
            onFinishEdit={finishEdgeEdit}
            onCancelEdit={cancelEdgeEdit}
            onSetEdgeStyle={setEdgeStyle}
            onSetEdgeArrow={setEdgeArrow}
            onRemove={removeEdge}
          />

          {connectionPreview && (
            <ClueConnectionPreview
              from={connectionPreview.from}
              to={connectionPreview.to}
            />
          )}

          {board.nodes.map((node) => (
            <ClueNodeCard
              key={node.id}
              node={node}
              selected={selectedNodeIds.includes(node.id)}
              connectTarget={connection?.targetNodeId === node.id}
              dimmed={!isNodeVisible(node)}
              editing={editingNodeId === node.id}
              onPointerDown={handleNodePointerDown}
              onContextMenu={openNodeContextMenu}
              onDoubleClick={startEditingNode}
              onFinishEdit={finishNodeEdit}
              onCancelEdit={cancelNodeEdit}
              onCycleStatus={cycleStatus}
              onStartConnect={handleStartConnect}
              onHeightChange={handleHeightChange}
            />
          ))}
        </div>

        {marquee && (
          <div
            className="pointer-events-none absolute z-30 rounded-sm border border-primary bg-primary/10"
            style={{
              left: marquee.x,
              top: marquee.y,
              width: marquee.width,
              height: marquee.height
            }}
          />
        )}

        {board.nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-muted-foreground">双击画布创建便签，或点击上方「新增卡片」</p>
            <p className="text-xs text-muted-foreground">
              拖动卡片两侧圆点连线梳理故事脉络；空白处松手会自动新建并连接下一张卡片
            </p>
          </div>
        )}

        {board.nodes.length > 0 && (
          <ClueMinimap
            nodes={board.nodes}
            heights={heights}
            viewport={viewport}
            size={size}
            onNavigate={navigateMinimap}
          />
        )}

        <ClueCanvasControls
          zoom={viewport.zoom}
          onZoomIn={() => zoomAtCenter(ZOOM_STEP)}
          onZoomOut={() => zoomAtCenter(1 / ZOOM_STEP)}
          onResetZoom={resetZoom}
          onFitToContent={fitToContent}
        />
      </div>

      {contextMenu && contextNode && contextItems.length > 0 && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </>
  )
})
