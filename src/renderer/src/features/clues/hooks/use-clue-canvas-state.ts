import { useCallback, useRef, useState, type MutableRefObject } from 'react'
import type { NodeHeights, Rect } from '../model/geometry'
import type { ConnectionDirection } from '../components/ClueNodeCard'

// 画布交互状态容器：选中、编辑、连线草稿、框选、右键菜单与卡片实测高度。
// state 用于渲染，ref 供指针事件/全局快捷键同步读取最新值，setter 同时维护两者。

export interface ConnectionDraft {
  nodeId: string
  direction: ConnectionDirection
  start: { x: number; y: number }
  current: { x: number; y: number }
  targetNodeId: string | null
  moved: boolean
}

export interface ContextMenuState {
  x: number
  y: number
  nodeId: string
}

export interface ClueCanvasState {
  selectedNodeIds: string[]
  selectedNodeIdsRef: MutableRefObject<string[]>
  setSelectedNodeIds: (ids: string[]) => void
  selectedEdgeId: string | null
  selectedEdgeIdRef: MutableRefObject<string | null>
  setSelectedEdgeId: (id: string | null) => void
  editingNodeId: string | null
  editingNodeIdRef: MutableRefObject<string | null>
  setEditingNodeId: (id: string | null) => void
  editingEdgeId: string | null
  editingEdgeIdRef: MutableRefObject<string | null>
  setEditingEdgeId: (id: string | null) => void
  connection: ConnectionDraft | null
  connectionRef: MutableRefObject<ConnectionDraft | null>
  setConnection: (draft: ConnectionDraft | null) => void
  contextMenu: ContextMenuState | null
  setContextMenu: (menu: ContextMenuState | null) => void
  marquee: Rect | null
  setMarquee: (rect: Rect | null) => void
  heights: NodeHeights
  heightsRef: MutableRefObject<NodeHeights>
  handleHeightChange: (nodeId: string, height: number) => void
}

export function useClueCanvasState(): ClueCanvasState {
  const [selectedNodeIds, setSelectedNodeIdsState] = useState<string[]>([])
  const [selectedEdgeId, setSelectedEdgeIdState] = useState<string | null>(null)
  const [editingNodeId, setEditingNodeIdState] = useState<string | null>(null)
  const [editingEdgeId, setEditingEdgeIdState] = useState<string | null>(null)
  const [connection, setConnectionState] = useState<ConnectionDraft | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [heights, setHeights] = useState<NodeHeights>({})

  const selectedNodeIdsRef = useRef(selectedNodeIds)
  const selectedEdgeIdRef = useRef(selectedEdgeId)
  const editingNodeIdRef = useRef(editingNodeId)
  const editingEdgeIdRef = useRef(editingEdgeId)
  const connectionRef = useRef<ConnectionDraft | null>(connection)
  const heightsRef = useRef(heights)
  heightsRef.current = heights

  const setSelectedNodeIds = useCallback((ids: string[]): void => {
    selectedNodeIdsRef.current = ids
    setSelectedNodeIdsState(ids)
  }, [])
  const setSelectedEdgeId = useCallback((id: string | null): void => {
    selectedEdgeIdRef.current = id
    setSelectedEdgeIdState(id)
  }, [])
  const setEditingNodeId = useCallback((id: string | null): void => {
    editingNodeIdRef.current = id
    setEditingNodeIdState(id)
  }, [])
  const setEditingEdgeId = useCallback((id: string | null): void => {
    editingEdgeIdRef.current = id
    setEditingEdgeIdState(id)
  }, [])
  const setConnection = useCallback((draft: ConnectionDraft | null): void => {
    connectionRef.current = draft
    setConnectionState(draft)
  }, [])

  const handleHeightChange = useCallback((nodeId: string, height: number): void => {
    if (height <= 0) return
    setHeights((previous) =>
      previous[nodeId] === height ? previous : { ...previous, [nodeId]: height }
    )
  }, [])

  return {
    selectedNodeIds,
    selectedNodeIdsRef,
    setSelectedNodeIds,
    selectedEdgeId,
    selectedEdgeIdRef,
    setSelectedEdgeId,
    editingNodeId,
    editingNodeIdRef,
    setEditingNodeId,
    editingEdgeId,
    editingEdgeIdRef,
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
  }
}
