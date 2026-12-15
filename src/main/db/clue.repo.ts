import { getDatabase } from './index'
import {
  clueBoardSchema,
  createEmptyClueBoard,
  type ClueBoard
} from '@shared/clues'

interface ClueBoardRow {
  project_id: string
  document: string
  updated_at: string
}

/** 读取项目线索板；未创建或数据损坏时返回空白画布，避免阻塞用户进入 */
export function getClueBoard(projectId: string): ClueBoard {
  const row = getDatabase()
    .prepare('SELECT * FROM clue_board WHERE project_id = ?')
    .get(projectId) as ClueBoardRow | undefined
  if (!row) return createEmptyClueBoard()
  try {
    const parsed = clueBoardSchema.safeParse(JSON.parse(row.document))
    return parsed.success ? parsed.data : createEmptyClueBoard()
  } catch {
    return createEmptyClueBoard()
  }
}

/** 保存整份线索板文档（覆盖式 upsert），返回校验后的规范数据 */
export function saveClueBoard(projectId: string, board: ClueBoard): ClueBoard {
  const db = getDatabase()
  const exists = db.prepare('SELECT 1 FROM project WHERE id = ?').get(projectId)
  if (!exists) throw new Error('项目不存在或已被删除')
  const validated = clueBoardSchema.parse(board)
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO clue_board (project_id, document, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       document = excluded.document,
       updated_at = excluded.updated_at`
  ).run(projectId, JSON.stringify(validated), now)
  return validated
}

/** 删除项目时清理其线索板，避免残留孤立数据 */
export function deleteProjectClueBoard(projectId: string): void {
  getDatabase().prepare('DELETE FROM clue_board WHERE project_id = ?').run(projectId)
}
