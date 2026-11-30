import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { OutlineNode, OutlineNodeType } from '@shared/types'
import type {
  CreateOutlineNodeInput,
  MoveOutlineInput,
  SaveOutlineNodeInput
} from '@shared/ipc-schema'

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
    type: row.type as OutlineNodeType,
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

/**
 * 层级规则：root 只能为顶层且每项目唯一；volume 挂 root/顶层；
 * chapter 可挂 root/volume/顶层（兼容阶段 1 的扁平数据）；beat 只挂 chapter。
 */
function assertParentType(type: OutlineNodeType, parent: OutlineRow | null): void {
  if (type === 'root' && parent) throw new Error('总纲只能位于顶层')
  if (type === 'beat' && (!parent || parent.type !== 'chapter')) {
    throw new Error('细纲条目只能挂在章节节点下')
  }
  if (type === 'volume' && parent && parent.type !== 'root') {
    throw new Error('卷只能挂在总纲下或作为顶层节点')
  }
  if (type === 'chapter' && parent && parent.type !== 'root' && parent.type !== 'volume') {
    throw new Error('章节节点只能挂在总纲、卷下或作为顶层节点')
  }
}

/** 兄弟序列内追加序号：同父节点下 sort_order 最大值 + 1 */
function nextSortOrder(projectId: string, parentId: string | null): number {
  const { m } = getDatabase()
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM outline_node WHERE project_id = ? AND parent_id IS ?')
    .get(projectId, parentId) as { m: number }
  return m + 1
}

/** 读取项目大纲：按「父节点分组 + 组内顺序」返回扁平列表，渲染端自行组装树 */
export function getOutline(projectId: string): OutlineNode[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM outline_node WHERE project_id = ? ORDER BY parent_id ASC, sort_order ASC')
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

/** 新建大纲节点：支持 root / volume / chapter / beat 层级，追加到父节点（或顶层）末尾 */
export function createOutlineNode(input: CreateOutlineNodeInput): OutlineNode {
  const db = getDatabase()
  const parentId = input.parentId ?? null
  const parent = parentId ? getRow(parentId) : null
  if (parent && parent.project_id !== input.projectId) {
    throw new Error('父节点不属于当前项目')
  }
  const type = input.type
  assertParentType(type, parent)

  // 总纲全局唯一：它是项目级“总设定”锚点，出现多个会让树结构失去意义
  if (type === 'root') {
    const exists = db
      .prepare("SELECT 1 FROM outline_node WHERE project_id = ? AND type = 'root'")
      .get(input.projectId)
    if (exists) throw new Error('本项目已有总纲节点')
  }

  const row: OutlineRow = {
    id: randomUUID(),
    project_id: input.projectId,
    parent_id: parentId,
    type,
    title: input.title,
    content: input.content ?? '',
    sort_order: nextSortOrder(input.projectId, parentId),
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

/** 收集节点及其全部后代 id（删除 / 环检测共用） */
function collectSubtreeIds(nodeId: string): string[] {
  const ids = [nodeId]
  const children = getDatabase()
    .prepare('SELECT id FROM outline_node WHERE parent_id = ?')
    .all(nodeId) as { id: string }[]
  for (const child of children) ids.push(...collectSubtreeIds(child.id))
  return ids
}

/** 删除大纲节点：连同全部子节点一并移除（树形结构下孤立子节点无意义） */
export function deleteOutlineNode(nodeId: string): void {
  const db = getDatabase()
  const ids = collectSubtreeIds(nodeId)
  const remove = db.prepare('DELETE FROM outline_node WHERE id = ?')
  const tx = db.transaction(() => ids.forEach((id) => remove.run(id)))
  tx()
}

/** 按给定 id 顺序重排大纲（兼容旧的扁平列表重排接口） */
export function reorderOutline(projectId: string, orderedIds: string[]): void {
  const db = getDatabase()
  const update = db.prepare('UPDATE outline_node SET sort_order = ? WHERE id = ?')
  const tx = db.transaction(() => {
    orderedIds.forEach((id, index) => update.run(index, id))
  })
  tx()
}

/**
 * 移动节点（拖拽排序）：变更父节点并插入到目标兄弟序列的指定下标。
 * 校验：父类型合法、不可移动到自己或自己的后代下（会形成环）。
 * 实现上先在事务内改 parent_id，再对新的兄弟序列整体重编号。
 */
export function moveOutlineNode(input: MoveOutlineInput): OutlineNode {
  const db = getDatabase()
  const node = getRow(input.nodeId)
  const parent = input.parentId ? getRow(input.parentId) : null
  if (parent && parent.project_id !== node.project_id) {
    throw new Error('目标父节点不属于当前项目')
  }
  assertParentType(node.type as OutlineNodeType, parent)

  if (input.parentId) {
    const subtree = collectSubtreeIds(input.nodeId)
    if (subtree.includes(input.parentId)) {
      throw new Error('不能把节点移动到它自己的子节点下')
    }
  }

  const tx = db.transaction(() => {
    db.prepare('UPDATE outline_node SET parent_id = ?, sort_order = ? WHERE id = ?').run(
      input.parentId,
      nextSortOrder(node.project_id, input.parentId) + 1000,
      input.nodeId
    )
    // 重编号兄弟序列（含被移动节点），保证下标连续
    const siblings = db
      .prepare(
        'SELECT id FROM outline_node WHERE project_id = ? AND parent_id IS ? ORDER BY sort_order ASC, id ASC'
      )
      .all(node.project_id, input.parentId) as { id: string }[]
    const withoutSelf = siblings.filter((s) => s.id !== input.nodeId)
    const clamped = Math.min(input.index, withoutSelf.length)
    withoutSelf.splice(clamped, 0, { id: input.nodeId })
    const renumber = db.prepare('UPDATE outline_node SET sort_order = ? WHERE id = ?')
    withoutSelf.forEach((sibling, index) => renumber.run(index, sibling.id))
  })
  tx()

  return toNode(getRow(input.nodeId))
}

/** 建立大纲节点 -> 章节的关联，正文生成时据此精确取用本章细纲 */
export function linkChapter(nodeId: string, chapterId: string): void {
  getDatabase().prepare('UPDATE outline_node SET chapter_id = ? WHERE id = ?').run(chapterId, nodeId)
}

/** 解除单个节点的章节关联：用于清理指向已删除章节的悬空引用 */
export function unlinkChapterNode(nodeId: string): void {
  getDatabase().prepare('UPDATE outline_node SET chapter_id = NULL WHERE id = ?').run(nodeId)
}

/**
 * 解除某个章节与所有大纲节点的关联（章节被删除时调用）。
 * 表上没有外键级联，必须显式清理，否则大纲页会残留指向已删除章节的「前往章节」。
 * 返回受影响的项目 id 列表，供调用方决定广播范围。
 */
export function unlinkChapter(chapterId: string): string[] {
  const db = getDatabase()
  const rows = db
    .prepare('SELECT DISTINCT project_id FROM outline_node WHERE chapter_id = ?')
    .all(chapterId) as { project_id: string }[]
  db.prepare('UPDATE outline_node SET chapter_id = NULL WHERE chapter_id = ?').run(chapterId)
  return rows.map((row) => row.project_id)
}
