import {
  KG_STANDALONE_SCOPE_ID,
  saveKgEdgeSchema,
  saveKgNodeSchema,
  type KgChangeSummary,
  type KgEdge,
  type KgNode,
  type KnowledgeGraph,
  type SaveKgEdgeData,
  type SaveKgEdgeInput,
  type SaveKgNodeData,
  type SaveKgNodeInput
} from '@shared/knowledge-graph'
import { planGraphMerge, type GraphDraft } from '@shared/knowledge-graph-ops'

// 通用图谱只存在渲染进程内存里（不入库），这里负责内存图谱的节点 / 关系增删改与文件合并。
// 校验复用 shared schema，保证与作品图谱的约束一致；createId 由调用方注入，便于单测。

type CreateId = () => string

/** 在内存图谱中新建或更新节点；更新时保留创建时间与来源 id */
export function upsertLocalNode(
  graph: KnowledgeGraph,
  input: Omit<SaveKgNodeInput, 'projectId'>,
  createId: CreateId
): { graph: KnowledgeGraph; node: KgNode } {
  const data: SaveKgNodeData = saveKgNodeSchema.parse({
    ...input,
    projectId: KG_STANDALONE_SCOPE_ID
  })
  const now = new Date().toISOString()

  if (data.id) {
    const existing = graph.nodes.find((node) => node.id === data.id)
    if (!existing) throw new Error('节点不存在或已被删除')
    const node: KgNode = {
      ...existing,
      type: data.type,
      name: data.name,
      description: data.description,
      updatedAt: now
    }
    return {
      graph: { ...graph, nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)) },
      node
    }
  }

  const node: KgNode = {
    id: createId(),
    projectId: KG_STANDALONE_SCOPE_ID,
    type: data.type,
    name: data.name,
    description: data.description,
    sourceId: '',
    createdAt: now,
    updatedAt: now
  }
  return { graph: { ...graph, nodes: [...graph.nodes, node] }, node }
}

/** 在内存图谱中新建或更新关系；两端节点必须存在 */
export function upsertLocalEdge(
  graph: KnowledgeGraph,
  input: Omit<SaveKgEdgeInput, 'projectId'>,
  createId: CreateId
): { graph: KnowledgeGraph; edge: KgEdge } {
  const data: SaveKgEdgeData = saveKgEdgeSchema.parse({
    ...input,
    projectId: KG_STANDALONE_SCOPE_ID
  })
  const hasNode = (nodeId: string): boolean => graph.nodes.some((node) => node.id === nodeId)
  if (!hasNode(data.sourceId) || !hasNode(data.targetId)) {
    throw new Error('关系两端的节点必须存在')
  }

  const now = new Date().toISOString()
  if (data.id) {
    const existing = graph.edges.find((edge) => edge.id === data.id)
    if (!existing) throw new Error('关系不存在或已被删除')
    const edge: KgEdge = {
      ...existing,
      sourceId: data.sourceId,
      targetId: data.targetId,
      relation: data.relation,
      description: data.description
    }
    return {
      graph: { ...graph, edges: graph.edges.map((item) => (item.id === edge.id ? edge : item)) },
      edge
    }
  }

  const edge: KgEdge = {
    id: createId(),
    projectId: KG_STANDALONE_SCOPE_ID,
    sourceId: data.sourceId,
    targetId: data.targetId,
    relation: data.relation,
    description: data.description,
    createdAt: now
  }
  return { graph: { ...graph, edges: [...graph.edges, edge] }, edge }
}

/** 删除节点并级联删除与之相连的关系，避免留下悬空连线 */
export function removeLocalNode(graph: KnowledgeGraph, nodeId: string): KnowledgeGraph {
  return {
    nodes: graph.nodes.filter((node) => node.id !== nodeId),
    edges: graph.edges.filter((edge) => edge.sourceId !== nodeId && edge.targetId !== nodeId)
  }
}

/** 删除单条关系 */
export function removeLocalEdge(graph: KnowledgeGraph, edgeId: string): KnowledgeGraph {
  return { ...graph, edges: graph.edges.filter((edge) => edge.id !== edgeId) }
}

/** 把导入草稿合并进内存图谱；合并规则与作品图谱共用 planGraphMerge */
export function mergeLocalGraph(
  existing: KnowledgeGraph,
  draft: GraphDraft,
  createId: CreateId
): { graph: KnowledgeGraph; summary: KgChangeSummary } {
  const plan = planGraphMerge(existing, draft, createId)
  const now = new Date().toISOString()

  const createdNodes: KgNode[] = plan.createNodes.map((node) => ({
    ...node,
    projectId: KG_STANDALONE_SCOPE_ID,
    createdAt: now,
    updatedAt: now
  }))
  const updatedDescriptions = new Map(
    plan.updateNodes.map((update) => [update.id, update.description])
  )
  // 已有节点只回填空描述，不覆盖用户已写的内容
  const nodes = existing.nodes.map((node) => {
    const description = updatedDescriptions.get(node.id)
    return description === undefined ? node : { ...node, description, updatedAt: now }
  })
  const createdEdges: KgEdge[] = plan.createEdges.map((edge) => ({
    ...edge,
    id: createId(),
    projectId: KG_STANDALONE_SCOPE_ID,
    createdAt: now
  }))

  return {
    graph: { nodes: [...nodes, ...createdNodes], edges: [...existing.edges, ...createdEdges] },
    summary: {
      addedNodeIds: createdNodes.map((node) => node.id),
      addedEdgeCount: createdEdges.length,
      updatedNodeCount: plan.updateNodes.length
    }
  }
}
