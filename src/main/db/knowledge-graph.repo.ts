import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type {
  KgEdge,
  KgNode,
  KgNodeType,
  KnowledgeGraph,
  SaveKgEdgeData,
  SaveKgNodeData
} from '@shared/knowledge-graph'
import type { MergePlan } from '@shared/knowledge-graph-ops'

interface KgNodeRow {
  id: string
  project_id: string
  type: KgNodeType
  name: string
  description: string
  source_id: string
  created_at: string
  updated_at: string
}

interface KgEdgeRow {
  id: string
  project_id: string
  source_id: string
  target_id: string
  relation: string
  description: string
  created_at: string
}

/** 数据库行（snake_case）→ 领域对象（camelCase） */
function toKgNode(row: KgNodeRow): KgNode {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type,
    name: row.name,
    description: row.description,
    sourceId: row.source_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toKgEdge(row: KgEdgeRow): KgEdge {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceId: row.source_id,
    targetId: row.target_id,
    relation: row.relation,
    description: row.description,
    createdAt: row.created_at
  }
}

const INSERT_NODE_SQL = `INSERT INTO kg_node
  (id, project_id, type, name, description, source_id, created_at, updated_at)
  VALUES (@id, @project_id, @type, @name, @description, @source_id, @created_at, @updated_at)`

const INSERT_EDGE_SQL = `INSERT INTO kg_edge
  (id, project_id, source_id, target_id, relation, description, created_at)
  VALUES (@id, @project_id, @source_id, @target_id, @relation, @description, @created_at)`

/** 读取作品的完整图谱（节点按创建时间排序，保证布局初始化稳定） */
export function getGraph(projectId: string): KnowledgeGraph {
  const db = getDatabase()
  const nodes = db
    .prepare('SELECT * FROM kg_node WHERE project_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(projectId) as KgNodeRow[]
  const edges = db
    .prepare('SELECT * FROM kg_edge WHERE project_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(projectId) as KgEdgeRow[]
  return { nodes: nodes.map(toKgNode), edges: edges.map(toKgEdge) }
}

function getNodeRow(nodeId: string): KgNodeRow {
  const row = getDatabase().prepare('SELECT * FROM kg_node WHERE id = ?').get(nodeId) as
    | KgNodeRow
    | undefined
  if (!row) throw new Error('图谱节点不存在或已被删除')
  return row
}

export function getNode(nodeId: string): KgNode {
  return toKgNode(getNodeRow(nodeId))
}

/** 新建或更新节点：带 id 视为更新（类型 / 名称 / 描述均可改），否则新建 */
export function saveNode(input: SaveKgNodeData): KgNode {
  const now = new Date().toISOString()
  if (input.id) {
    const row = getNodeRow(input.id)
    if (row.project_id !== input.projectId) throw new Error('图谱节点不属于当前作品')
    getDatabase()
      .prepare('UPDATE kg_node SET type = ?, name = ?, description = ?, updated_at = ? WHERE id = ?')
      .run(input.type, input.name, input.description, now, input.id)
    return toKgNode({
      ...row,
      type: input.type,
      name: input.name,
      description: input.description,
      updated_at: now
    })
  }

  const row: KgNodeRow = {
    id: randomUUID(),
    project_id: input.projectId,
    type: input.type,
    name: input.name,
    description: input.description,
    source_id: '',
    created_at: now,
    updated_at: now
  }
  getDatabase().prepare(INSERT_NODE_SQL).run(row)
  return toKgNode(row)
}

/** 删除节点并级联删除与之相连的关系，避免留下悬空连线；返回所属作品 id 供广播 */
export function deleteNode(nodeId: string): string {
  const db = getDatabase()
  const row = getNodeRow(nodeId)
  db.transaction(() => {
    db.prepare('DELETE FROM kg_edge WHERE source_id = ? OR target_id = ?').run(nodeId, nodeId)
    db.prepare('DELETE FROM kg_node WHERE id = ?').run(nodeId)
  })()
  return row.project_id
}

/** 新建或更新关系：两端节点必须存在且属于同一作品 */
export function saveEdge(input: SaveKgEdgeData): KgEdge {
  const source = getNodeRow(input.sourceId)
  const target = getNodeRow(input.targetId)
  if (source.project_id !== input.projectId || target.project_id !== input.projectId) {
    throw new Error('关系两端的节点必须属于当前作品')
  }

  const db = getDatabase()
  if (input.id) {
    const info = db
      .prepare(
        'UPDATE kg_edge SET source_id = ?, target_id = ?, relation = ?, description = ? WHERE id = ?'
      )
      .run(input.sourceId, input.targetId, input.relation, input.description, input.id)
    if (info.changes === 0) throw new Error('关系不存在或已被删除')
    const row = db.prepare('SELECT * FROM kg_edge WHERE id = ?').get(input.id) as KgEdgeRow
    return toKgEdge(row)
  }

  const row: KgEdgeRow = {
    id: randomUUID(),
    project_id: input.projectId,
    source_id: input.sourceId,
    target_id: input.targetId,
    relation: input.relation,
    description: input.description,
    created_at: new Date().toISOString()
  }
  db.prepare(INSERT_EDGE_SQL).run(row)
  return toKgEdge(row)
}

/** 删除关系，返回所属作品 id 供广播 */
export function deleteEdge(edgeId: string): string {
  const db = getDatabase()
  const row = db.prepare('SELECT project_id FROM kg_edge WHERE id = ?').get(edgeId) as
    | { project_id: string }
    | undefined
  if (!row) throw new Error('关系不存在或已被删除')
  db.prepare('DELETE FROM kg_edge WHERE id = ?').run(edgeId)
  return row.project_id
}

/**
 * 在一个事务内落地合并规划；replace 为 true 时先清空该作品的图谱。
 * 导入 / AI 生成 / 同步作品都走这里，保证要么全部生效、要么全部回滚。
 */
export function applyMergePlan(projectId: string, plan: MergePlan, replace = false): void {
  const db = getDatabase()
  const insertNode = db.prepare(INSERT_NODE_SQL)
  const insertEdge = db.prepare(INSERT_EDGE_SQL)
  const updateDescription = db.prepare(
    'UPDATE kg_node SET description = ?, updated_at = ? WHERE id = ? AND project_id = ?'
  )

  db.transaction(() => {
    if (replace) deleteProjectGraph(projectId)
    const now = new Date().toISOString()
    for (const node of plan.createNodes) {
      insertNode.run({
        id: node.id,
        project_id: projectId,
        type: node.type,
        name: node.name,
        description: node.description,
        source_id: node.sourceId,
        created_at: now,
        updated_at: now
      })
    }
    for (const node of plan.updateNodes) {
      updateDescription.run(node.description, now, node.id, projectId)
    }
    for (const edge of plan.createEdges) {
      insertEdge.run({
        id: randomUUID(),
        project_id: projectId,
        source_id: edge.sourceId,
        target_id: edge.targetId,
        relation: edge.relation,
        description: edge.description,
        created_at: now
      })
    }
  })()
}

/** 清空作品的全部图谱数据（删除作品 / 替换导入时调用） */
export function deleteProjectGraph(projectId: string): void {
  const db = getDatabase()
  db.prepare('DELETE FROM kg_edge WHERE project_id = ?').run(projectId)
  db.prepare('DELETE FROM kg_node WHERE project_id = ?').run(projectId)
}
