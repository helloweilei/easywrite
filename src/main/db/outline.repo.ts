import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { OutlineNode } from '@shared/types'
import type { CreateOutlineNodeInput, SaveOutlineNodeInput } from '@shared/ipc-schema'

interface OutlineRow {
  id: string
  project_id: string
  parent_id: string | null
  type: string
  title: string
  content: string
  sort_order: number
  chapter_id: string | null
}

/** 将数据库行（snake_case）映射为领域对象（camelCase） */
function toNode(row: OutlineRow): OutlineNode {
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    type: row.type as OutlineNode['type'],
    title: row.title,
    content: row.content,
    order: row.sort_order,
    chapterId: row.chapter_id
  }
}

function getRow(nodeId: string): OutlineRow {
  const row = getDatabase().prepare('SELECT * FROM outline_node WHERE id = ?').get(nodeId) as
    | OutlineRow
    | undefined
  if (!row) throw new Error('大纲节点不存在或已被删除')
  return row
}

/** 读取项目大纲（按顺序的扁平列表，阶段 1 以章节级细纲为主） */
export function getOutline(projectId: string): OutlineNode[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM outline_node WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as OutlineRow[]
  return rows.map(toNode)
}

/** 读取单个大纲节点（供章节生成等按 id 定位） */
export function getOutlineNode(nodeId: string): OutlineNode {
  return toNode(getRow(nodeId))
}

export interface OutlineNodeInput {
  title: string
  content: string
}

/** 整体替换大纲：先清空再按顺序写入（事务保证不中途失败留半份），用于 AI 生成全量覆盖 */
export function replaceOutline(projectId: string, nodes: OutlineNodeInput[]): void {
  const db = getDatabase()
  const insert = db.prepare(
    `INSERT INTO outline_node (id, project_id, parent_id, type, title, content, sort_order)
     VALUES (?, ?, NULL, 'chapter', ?, ?, ?)`
  )
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM outline_node WHERE project_id = ?').run(projectId)
    nodes.forEach((node, index) => {
      insert.run(randomUUID(), projectId, node.title, node.content, index)
    })
  })
  tx()
}

/** 新建大纲节点：追加到末尾（细纲为空时由「生成章节」或后续 AI 细化补全） */
export function createOutlineNode(input: CreateOutlineNodeInput): OutlineNode {
  const db = getDatabase()
  const { m } = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM outline_node WHERE project_id = ?')
    .get(input.projectId) as { m: number }

  const row: OutlineRow = {
    id: randomUUID(),
    project_id: input.projectId,
    parent_id: null,
    type: 'chapter',
    title: input.title,
    content: input.content ?? '',
    sort_order: m + 1,
    chapter_id: null
  }

  db.prepare(
    `INSERT INTO outline_node (id, project_id, parent_id, type, title, content, sort_order, chapter_id)
     VALUES (@id, @project_id, @parent_id, @type, @title, @content, @sort_order, @chapter_id)`
  ).run(row)

  return toNode(row)
}

/** 保存大纲节点：标题 / 细纲内容可改 */
export function saveOutlineNode(input: SaveOutlineNodeInput): OutlineNode {
  const row = getRow(input.id)
  const title = input.title ?? row.title
  const content = input.content ?? row.content
  getDatabase().prepare('UPDATE outline_node SET title = ?, content = ? WHERE id = ?').run(
    title,
    content,
    input.id
  )
  return toNode({ ...row, title, content })
}

/** 删除大纲节点：仅移除大纲条目，已关联章节保留（两者是独立实体，关联仅为引用） */
export function deleteOutlineNode(nodeId: string): void {
  getDatabase().prepare('DELETE FROM outline_node WHERE id = ?').run(nodeId)
}

/** 按给定 id 顺序重排大纲（sort_order 与数组下标一致） */
export function reorderOutline(projectId: string, orderedIds: string[]): void {
  const db = getDatabase()
  const update = db.prepare('UPDATE outline_node SET sort_order = ? WHERE id = ?')
  const tx = db.transaction(() => {
    orderedIds.forEach((id, index) => update.run(index, id))
  })
  tx()
}

/** 建立大纲节点 -> 章节的关联，正文生成时据此精确取用本章细纲 */
export function linkChapter(nodeId: string, chapterId: string): void {
  getDatabase().prepare('UPDATE outline_node SET chapter_id = ? WHERE id = ?').run(chapterId, nodeId)
}
