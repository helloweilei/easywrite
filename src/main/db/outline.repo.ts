import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { OutlineNode } from '@shared/types'

interface OutlineRow {
  id: string
  project_id: string
  parent_id: string | null
  type: string
  title: string
  content: string
  sort_order: number
}

function toNode(row: OutlineRow): OutlineNode {
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    type: row.type as OutlineNode['type'],
    title: row.title,
    content: row.content,
    order: row.sort_order
  }
}

/** 读取项目大纲（按顺序的扁平列表，阶段 1 以章节级细纲为主） */
export function getOutline(projectId: string): OutlineNode[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM outline_node WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as OutlineRow[]
  return rows.map(toNode)
}

export interface OutlineNodeInput {
  title: string
  content: string
}

/** 整体替换大纲：先清空再按顺序写入（事务保证不中途失败留半份） */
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
