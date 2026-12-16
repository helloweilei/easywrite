import { useCallback, useRef, type MouseEvent as ReactMouseEvent, type MutableRefObject } from 'react'
import {
  CLUE_MAX_NODES,
  type ClueBoard,
  type ClueCardType,
  type ClueEdgeStyle,
  type ClueNode
} from '@shared/clues'
import {
  addNode,
  connectNodes,
  cycleNodeStatus,
  defaultStatusForType,
  duplicateNodes,
  removeEdge as removeEdgeOp,
  removeNodes,
  setEdgeArrow as setEdgeArrowOp,
  setEdgeStyle as setEdgeStyleOp,
  updateEdge,
  updateNode
} from '../model/board-ops'
import { CARD_FALLBACK_HEIGHT, CARD_WIDTH, type Point } from '../model/geometry'
import { blurActiveEditing } from '../model/clue-dom'
import type { ConnectionDirection } from '../components/ClueNodeCard'
import type { ClueCanvasState } from './use-clue-canvas-state'

// 画布业务动作：卡片/连线的增删改、选中与编辑态切换、右键菜单打开。
// 所有动作都通过 mutate 提交（进入撤销栈），并同步更新选中/编辑状态。

export interface ClueActions {
  createCardAt: (type: ClueCardType, center: Point) => void
  startEditingNode: (nodeId: string) => void
  finishNodeEdit: (nodeId: string, patch: { title: string; content: string }) => void
  cancelNodeEdit: () => void
  cycleStatus: (nodeId: string) => void
  changeNodeType: (nodeId: string, type: ClueCardType) => void
  toggleNodeLock: (nodeId: string) => void
  selectEdge: (edgeId: string) => void
  editEdge: (edgeId: string) => void
  finishEdgeEdit: (edgeId: string, label: string) => void
  cancelEdgeEdit: () => void
  setEdgeStyle: (edgeId: string, style: ClueEdgeStyle) => void
  setEdgeArrow: (edgeId: string, arrow: boolean) => void
  removeEdge: (edgeId: string) => void
  connectCards: (sourceId: string, targetId: string) => void
  createConnectedCard: (anchorNodeId: string, direction: ConnectionDirection, world: Point) => void
  deleteNodeById: (nodeId: string) => void
  deleteSelection: () => void
  duplicateSelection: () => void
  openNodeContextMenu: (event: ReactMouseEvent<HTMLDivElement>, nodeId: string) => void
}

interface ClueActionsOptions {
  boardRef: MutableRefObject<ClueBoard>
  mutate: (updater: (board: ClueBoard) => ClueBoard) => void
  state: ClueCanvasState
}

export function useClueActions({ boardRef, mutate, state }: ClueActionsOptions): ClueActions {
  const mutateRef = useRef(mutate)
  mutateRef.current = mutate
  const {
    setSelectedNodeIds,
    setSelectedEdgeId,
    setEditingNodeId,
    setEditingEdgeId,
    selectedNodeIdsRef,
    selectedEdgeIdRef,
    editingNodeIdRef,
    editingEdgeIdRef,
    setContextMenu
  } = state

  const createCardAt = useCallback(
    (type: ClueCardType, center: Point): void => {
      blurActiveEditing()
      const node: ClueNode = {
        id: crypto.randomUUID(),
        type,
        title: '',
        content: '',
        status: defaultStatusForType(type),
        x: Math.round(center.x - CARD_WIDTH / 2),
        y: Math.round(center.y - CARD_FALLBACK_HEIGHT / 2),
        locked: false
      }
      mutateRef.current((current) => addNode(current, node))
      setSelectedNodeIds([node.id])
      setSelectedEdgeId(null)
      setEditingEdgeId(null)
      setEditingNodeId(node.id)
    },
    [setEditingEdgeId, setEditingNodeId, setSelectedEdgeId, setSelectedNodeIds]
  )

  const startEditingNode = useCallback(
    (nodeId: string): void => {
      setSelectedNodeIds([nodeId])
      setSelectedEdgeId(null)
      setEditingEdgeId(null)
      setEditingNodeId(nodeId)
    },
    [setEditingEdgeId, setEditingNodeId, setSelectedEdgeId, setSelectedNodeIds]
  )

  const finishNodeEdit = useCallback(
    (nodeId: string, patch: { title: string; content: string }): void => {
      mutateRef.current((current) => updateNode(current, nodeId, patch))
      if (editingNodeIdRef.current === nodeId) setEditingNodeId(null)
    },
    [editingNodeIdRef, setEditingNodeId]
  )

  const cancelNodeEdit = useCallback((): void => {
    setEditingNodeId(null)
  }, [setEditingNodeId])

  const cycleStatus = useCallback((nodeId: string): void => {
    mutateRef.current((current) => cycleNodeStatus(current, nodeId))
  }, [])

  const changeNodeType = useCallback((nodeId: string, type: ClueCardType): void => {
    mutateRef.current((current) => updateNode(current, nodeId, { type }))
  }, [])

  const toggleNodeLock = useCallback((nodeId: string): void => {
    mutateRef.current((current) => {
      const node = current.nodes.find((item) => item.id === nodeId)
      if (!node) return current
      return updateNode(current, nodeId, { locked: !node.locked })
    })
  }, [])

  const selectEdge = useCallback(
    (edgeId: string): void => {
      blurActiveEditing()
      setSelectedEdgeId(edgeId)
      setSelectedNodeIds([])
      setEditingNodeId(null)
    },
    [setEditingNodeId, setSelectedEdgeId, setSelectedNodeIds]
  )

  const editEdge = useCallback(
    (edgeId: string): void => {
      setSelectedEdgeId(edgeId)
      setSelectedNodeIds([])
      setEditingNodeId(null)
      setEditingEdgeId(edgeId)
    },
    [setEditingEdgeId, setEditingNodeId, setSelectedEdgeId, setSelectedNodeIds]
  )

  const finishEdgeEdit = useCallback(
    (edgeId: string, label: string): void => {
      mutateRef.current((current) => updateEdge(current, edgeId, { label }))
      if (editingEdgeIdRef.current === edgeId) setEditingEdgeId(null)
    },
    [editingEdgeIdRef, setEditingEdgeId]
  )

  const cancelEdgeEdit = useCallback((): void => {
    setEditingEdgeId(null)
  }, [setEditingEdgeId])

  const setEdgeStyle = useCallback((edgeId: string, style: ClueEdgeStyle): void => {
    mutateRef.current((current) => setEdgeStyleOp(current, edgeId, style))
  }, [])

  const setEdgeArrow = useCallback((edgeId: string, arrow: boolean): void => {
    mutateRef.current((current) => setEdgeArrowOp(current, edgeId, arrow))
  }, [])

  const removeEdge = useCallback(
    (edgeId: string): void => {
      mutateRef.current((current) => removeEdgeOp(current, edgeId))
      if (selectedEdgeIdRef.current === edgeId) setSelectedEdgeId(null)
      if (editingEdgeIdRef.current === edgeId) setEditingEdgeId(null)
    },
    [editingEdgeIdRef, selectedEdgeIdRef, setEditingEdgeId, setSelectedEdgeId]
  )

  const connectCards = useCallback((sourceId: string, targetId: string): void => {
    mutateRef.current((current) => {
      const result = connectNodes(current, sourceId, targetId, () => crypto.randomUUID())
      return result ? result.board : current
    })
  }, [])

  const createConnectedCard = useCallback(
    (anchorNodeId: string, direction: ConnectionDirection, world: Point): void => {
      if (boardRef.current.nodes.length >= CLUE_MAX_NODES) return
      const newId = crypto.randomUUID()
      mutateRef.current((current) => {
        const placed: ClueNode = {
          id: newId,
          type: 'note',
          title: '',
          content: '',
          status: '',
          x: Math.round(world.x - CARD_WIDTH / 2),
          y: Math.round(world.y - CARD_FALLBACK_HEIGHT / 2),
          locked: false
        }
        const withNode = addNode(current, placed)
        const sourceId = direction === 'out' ? anchorNodeId : newId
        const targetId = direction === 'out' ? newId : anchorNodeId
        const result = connectNodes(withNode, sourceId, targetId, () => crypto.randomUUID())
        return result ? result.board : withNode
      })
      setSelectedNodeIds([newId])
      setSelectedEdgeId(null)
      setEditingNodeId(newId)
    },
    [boardRef, setEditingNodeId, setSelectedEdgeId, setSelectedNodeIds]
  )

  const deleteNodeById = useCallback(
    (nodeId: string): void => {
      mutateRef.current((current) => removeNodes(current, [nodeId]))
      setSelectedNodeIds(selectedNodeIdsRef.current.filter((id) => id !== nodeId))
      setSelectedEdgeId(null)
      if (editingNodeIdRef.current === nodeId) setEditingNodeId(null)
    },
    [
      editingNodeIdRef,
      selectedNodeIdsRef,
      setEditingNodeId,
      setSelectedEdgeId,
      setSelectedNodeIds
    ]
  )

  const deleteSelection = useCallback((): void => {
    const nodeIds = selectedNodeIdsRef.current
    const edgeId = selectedEdgeIdRef.current
    if (nodeIds.length === 0 && !edgeId) return
    mutateRef.current((current) => {
      let next = current
      if (nodeIds.length > 0) next = removeNodes(next, nodeIds)
      if (edgeId) next = removeEdgeOp(next, edgeId)
      return next
    })
    setSelectedNodeIds([])
    setSelectedEdgeId(null)
    setEditingNodeId(null)
    setEditingEdgeId(null)
  }, [
    editingEdgeIdRef,
    selectedEdgeIdRef,
    selectedNodeIdsRef,
    setEditingEdgeId,
    setEditingNodeId,
    setSelectedEdgeId,
    setSelectedNodeIds
  ])

  const duplicateSelection = useCallback((): void => {
    const ids = selectedNodeIdsRef.current
    if (ids.length === 0) return
    const result = duplicateNodes(boardRef.current, ids, () => crypto.randomUUID())
    if (result.newIds.length === 0) return
    mutateRef.current(() => result.board)
    setSelectedNodeIds(result.newIds)
    setSelectedEdgeId(null)
    setEditingNodeId(null)
    setEditingEdgeId(null)
  }, [
    boardRef,
    selectedNodeIdsRef,
    setEditingEdgeId,
    setEditingNodeId,
    setSelectedEdgeId,
    setSelectedNodeIds
  ])

  const openNodeContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>, nodeId: string): void => {
      blurActiveEditing()
      if (!selectedNodeIdsRef.current.includes(nodeId)) {
        setSelectedNodeIds([nodeId])
        setSelectedEdgeId(null)
      }
      setContextMenu({ x: event.clientX, y: event.clientY, nodeId })
    },
    [selectedNodeIdsRef, setContextMenu, setSelectedEdgeId, setSelectedNodeIds]
  )

  return {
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
  }
}
