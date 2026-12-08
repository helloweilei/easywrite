import {
  KG_FILE_FORMAT,
  KG_FILE_VERSION,
  type KgEdge,
  type KgNodeType,
  type KnowledgeGraph,
  type KnowledgeGraphFile
} from './knowledge-graph'

// 知识图谱的纯函数运算：合并规划、邻域收集、文件格式转换。
// 不触碰数据库与 IO，导入 / AI 生成 / 同步作品三条入口共用同一套合并规则，便于单测覆盖。

/** 待合并的节点草稿：key 仅用于草稿内部的连线引用（文件 id 或 AI 给出的名称） */
export interface DraftNode {
  key: string
  type: KgNodeType
  name: string
  description: string
  /** 来源实体 id（同步自角色 / 世界观时提供），优先按它匹配已有节点 */
  sourceId?: string
}

/** 待合并的关系草稿：两端引用草稿节点 key，也可直接写已有节点的名称 */
export interface DraftEdge {
  source: string
  target: string
  relation: string
  description: string
}

export interface GraphDraft {
  nodes: DraftNode[]
  edges: DraftEdge[]
}

export interface PlannedNode {
  id: string
  type: KgNodeType
  name: string
  description: string
  sourceId: string
}

export interface PlannedEdge {
  sourceId: string
  targetId: string
  relation: string
  description: string
}

/** 合并规划：仓储层据此在一个事务内落库 */
export interface MergePlan {
  createNodes: PlannedNode[]
  /** 已有节点描述为空、草稿提供了描述时回填；不覆盖用户已写的内容 */
  updateNodes: { id: string; description: string }[]
  createEdges: PlannedEdge[]
}

/** 名称归一化：忽略首尾 / 中间空白与大小写，避免「林 风」「林风」被当成两个人 */
export function normalizeKgName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase()
}

function edgeKey(sourceId: string, targetId: string, relation: string): string {
  return `${sourceId}\u0000${targetId}\u0000${relation.trim()}`
}

/**
 * 规划把草稿合并进现有图谱：
 * - 节点先按 sourceId、再按归一化名称匹配已有节点，匹配不到才新建（草稿内同名也只建一个）；
 * - 关系两端先查草稿 key，再按名称查已有 / 新建节点，解析不到或自环的关系直接丢弃；
 * - 同一对节点间同名关系不重复创建。
 * createId 由调用方注入（生产用 randomUUID，测试用可预测序列）。
 */
export function planGraphMerge(
  existing: KnowledgeGraph,
  draft: GraphDraft,
  createId: () => string
): MergePlan {
  const idBySource = new Map<string, string>()
  const idByName = new Map<string, string>()
  const descriptionById = new Map<string, string>()
  for (const node of existing.nodes) {
    if (node.sourceId) idBySource.set(node.sourceId, node.id)
    idByName.set(normalizeKgName(node.name), node.id)
    descriptionById.set(node.id, node.description)
  }

  const plan: MergePlan = { createNodes: [], updateNodes: [], createEdges: [] }
  const idByDraftKey = new Map<string, string>()
  const updatedIds = new Set<string>()

  for (const draftNode of draft.nodes) {
    const name = draftNode.name.trim()
    if (!name) continue
    const nameKey = normalizeKgName(name)
    const matchedId =
      (draftNode.sourceId && idBySource.get(draftNode.sourceId)) || idByName.get(nameKey)

    if (matchedId) {
      idByDraftKey.set(draftNode.key, matchedId)
      const description = draftNode.description.trim()
      const hasEmptyDescription = !descriptionById.get(matchedId)?.trim()
      if (description && hasEmptyDescription && !updatedIds.has(matchedId)) {
        updatedIds.add(matchedId)
        descriptionById.set(matchedId, description)
        // 草稿里新建的节点直接改规划内容，已有节点才记为更新
        const planned = plan.createNodes.find((node) => node.id === matchedId)
        if (planned) planned.description = description
        else plan.updateNodes.push({ id: matchedId, description })
      }
      continue
    }

    const id = createId()
    plan.createNodes.push({
      id,
      type: draftNode.type,
      name,
      description: draftNode.description.trim(),
      sourceId: draftNode.sourceId ?? ''
    })
    idByDraftKey.set(draftNode.key, id)
    idByName.set(nameKey, id)
    descriptionById.set(id, draftNode.description.trim())
    if (draftNode.sourceId) idBySource.set(draftNode.sourceId, id)
  }

  const resolve = (reference: string): string | undefined =>
    idByDraftKey.get(reference) ?? idByName.get(normalizeKgName(reference))

  const seenEdges = new Set(
    existing.edges.map((edge) => edgeKey(edge.sourceId, edge.targetId, edge.relation))
  )
  for (const draftEdge of draft.edges) {
    const sourceId = resolve(draftEdge.source)
    const targetId = resolve(draftEdge.target)
    const relation = draftEdge.relation.trim()
    if (!sourceId || !targetId || sourceId === targetId || !relation) continue
    const key = edgeKey(sourceId, targetId, relation)
    if (seenEdges.has(key)) continue
    seenEdges.add(key)
    plan.createEdges.push({
      sourceId,
      targetId,
      relation,
      description: draftEdge.description.trim()
    })
  }

  return plan
}

/**
 * 以 rootId 为中心收集 depth 跳以内的节点（关系按无向处理）。
 * 用于「扩展探索」：只展示某个节点周围的子图，逐跳展开。
 */
export function collectNeighborhood(
  edges: Pick<KgEdge, 'sourceId' | 'targetId'>[],
  rootId: string,
  depth: number
): Set<string> {
  const adjacency = new Map<string, string[]>()
  const link = (from: string, to: string): void => {
    const list = adjacency.get(from)
    if (list) list.push(to)
    else adjacency.set(from, [to])
  }
  for (const edge of edges) {
    link(edge.sourceId, edge.targetId)
    link(edge.targetId, edge.sourceId)
  }

  const visited = new Set([rootId])
  let frontier = [rootId]
  for (let hop = 0; hop < depth && frontier.length > 0; hop++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const neighborId of adjacency.get(id) ?? []) {
        if (visited.has(neighborId)) continue
        visited.add(neighborId)
        next.push(neighborId)
      }
    }
    frontier = next
  }
  return visited
}

/** 统计每个节点的关系数（度），3D 视图据此决定节点大小 */
export function countDegrees(edges: Pick<KgEdge, 'sourceId' | 'targetId'>[]): Map<string, number> {
  const degrees = new Map<string, number>()
  for (const edge of edges) {
    degrees.set(edge.sourceId, (degrees.get(edge.sourceId) ?? 0) + 1)
    degrees.set(edge.targetId, (degrees.get(edge.targetId) ?? 0) + 1)
  }
  return degrees
}

/** 领域图谱 → 导出文件（剔除 projectId / 时间戳等与本机数据库绑定的字段） */
export function toKnowledgeGraphFile(
  graph: KnowledgeGraph,
  meta: { projectName: string; exportedAt: string }
): KnowledgeGraphFile {
  const nodeIds = new Set(graph.nodes.map((node) => node.id))
  return {
    format: KG_FILE_FORMAT,
    version: KG_FILE_VERSION,
    projectName: meta.projectName,
    exportedAt: meta.exportedAt,
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: node.type,
      name: node.name,
      description: node.description
    })),
    edges: graph.edges
      .filter((edge) => nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId))
      .map((edge) => ({
        source: edge.sourceId,
        target: edge.targetId,
        relation: edge.relation,
        description: edge.description
      }))
  }
}

/** 导入文件 → 合并草稿：文件内 id 作为草稿 key，仅用于解析连线 */
export function fileToGraphDraft(file: KnowledgeGraphFile): GraphDraft {
  return {
    nodes: file.nodes.map((node) => ({
      key: node.id,
      type: node.type,
      name: node.name,
      description: node.description
    })),
    edges: file.edges.map((edge) => ({ ...edge }))
  }
}
