import { useEffect, useMemo, useRef } from 'react'
import { countDegrees } from '@shared/knowledge-graph-ops'
import { KnowledgeGraphScene } from '../engine/graph-scene'
import type { SceneEdge, SceneNode } from '../engine/scene-types'
import { computeVisibleIds } from '../graph-visibility'
import { useKnowledgeGraphStore } from '../store'

/**
 * 3D 画布：挂载 KnowledgeGraphScene，并把 store 中的数据 / 选中 / 筛选 / 镜头指令同步给它。
 * 场景是命令式对象，只在挂载时创建一次；后续变化全部通过它的公开方法推送。
 */
export function GraphCanvas() {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<KnowledgeGraphScene | null>(null)

  const graph = useKnowledgeGraphStore((state) => state.graph)
  const selectedNodeId = useKnowledgeGraphStore((state) => state.selectedNodeId)
  const hiddenTypes = useKnowledgeGraphStore((state) => state.hiddenTypes)
  const explore = useKnowledgeGraphStore((state) => state.explore)
  const focusRequest = useKnowledgeGraphStore((state) => state.focusRequest)
  const resetViewNonce = useKnowledgeGraphStore((state) => state.resetViewNonce)
  const isAutoRotate = useKnowledgeGraphStore((state) => state.isAutoRotate)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const { select, requestFocus } = useKnowledgeGraphStore.getState()
    const scene = new KnowledgeGraphScene(container, {
      onSelect: select,
      onActivate: requestFocus
    })
    sceneRef.current = scene
    return () => {
      scene.dispose()
      sceneRef.current = null
    }
  }, [])

  const sceneData = useMemo(() => {
    const degrees = countDegrees(graph.edges)
    const nodes: SceneNode[] = graph.nodes.map((node) => ({
      id: node.id,
      name: node.name,
      type: node.type,
      degree: degrees.get(node.id) ?? 0
    }))
    const edges: SceneEdge[] = graph.edges.map((edge) => ({
      id: edge.id,
      sourceId: edge.sourceId,
      targetId: edge.targetId,
      relation: edge.relation
    }))
    return { nodes, edges }
  }, [graph])

  const visibleIds = useMemo(
    () => computeVisibleIds(graph, hiddenTypes, explore),
    [graph, hiddenTypes, explore]
  )

  useEffect(() => {
    sceneRef.current?.setGraph(sceneData.nodes, sceneData.edges)
  }, [sceneData])

  // 依赖 sceneData：图谱重建后需要重新套用选中与筛选状态
  useEffect(() => {
    sceneRef.current?.setFocusState({ selectedId: selectedNodeId, visibleIds })
  }, [selectedNodeId, visibleIds, sceneData])

  useEffect(() => {
    if (focusRequest) sceneRef.current?.focusNode(focusRequest.nodeId)
  }, [focusRequest])

  useEffect(() => {
    if (resetViewNonce > 0) sceneRef.current?.resetView()
  }, [resetViewNonce])

  useEffect(() => {
    sceneRef.current?.setAutoRotate(isAutoRotate)
  }, [isAutoRotate])

  return <div ref={containerRef} className="absolute inset-0 overflow-hidden" />
}
