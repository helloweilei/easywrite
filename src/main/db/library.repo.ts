import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import {
  buildLibraryNoteExcerpt,
  toLibraryLikePattern,
  type CreateLibraryNoteInput,
  type LibraryFolder,
  type LibraryNote,
  type LibraryNoteSummary,
  type ListLibraryNotesInput,
  type MoveLibraryNoteInput,
  type SaveLibraryFolderInput,
  type SaveLibraryNoteInput,
  type SetLibraryNotePinnedInput
} from '@shared/library'

// 资料库仓储：文件夹与笔记的持久化。
// 列表只取元信息并在仓储内生成摘要；正文只在打开/保存/导出时读取，避免一次性载入大文本。

interface LibraryFolderRow {
  id: string
  name: string
  sort_order: number
  created_at: string
  updated_at: string
  note_count: number
}

interface LibraryNoteRow {
  id: string
  folder_id: string
  title: string
  content: string
  pinned: number
  deleted_at: string | null
  created_at: string
  updated_at: string
  folder_name: string | null
}

const FOLDER_SELECT = `
  SELECT
    f.id, f.name, f.sort_order, f.created_at, f.updated_at,
    (SELECT COUNT(*) FROM library_note n
     WHERE n.folder_id = f.id AND n.deleted_at IS NULL) AS note_count
  FROM library_folder f
`

const NOTE_SELECT = `
  SELECT
    n.id, n.folder_id, n.title, n.content, n.pinned, n.deleted_at,
    n.created_at, n.updated_at,
    p.name AS folder_name
  FROM library_note n
  LEFT JOIN library_folder p ON p.id = n.folder_id AND n.folder_id <> ''
`

function toFolder(row: LibraryFolderRow): LibraryFolder {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    noteCount: row.note_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toNoteSummary(row: LibraryNoteRow, keyword = ''): LibraryNoteSummary {
  return {
    id: row.id,
    folderId: row.folder_id || null,
    folderName: row.folder_name ?? null,
    title: row.title,
    excerpt: buildLibraryNoteExcerpt(row.content, keyword),
    pinned: row.pinned === 1,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toNote(row: LibraryNoteRow, keyword = ''): LibraryNote {
  return {
    ...toNoteSummary(row, keyword),
    content: row.content
  }
}

function assertFolderExists(folderId: string): void {
  const exists = getDatabase().prepare('SELECT 1 FROM library_folder WHERE id = ?').get(folderId)
  if (!exists) throw new Error('文件夹不存在或已被删除')
}

// ---------------- 文件夹 ----------------

export function listFolders(): LibraryFolder[] {
  const rows = getDatabase()
    .prepare(`${FOLDER_SELECT} ORDER BY f.sort_order ASC, f.created_at ASC`)
    .all() as LibraryFolderRow[]
  return rows.map(toFolder)
}

function getFolder(id: string): LibraryFolder {
  const row = getDatabase()
    .prepare(`${FOLDER_SELECT} WHERE f.id = ?`)
    .get(id) as LibraryFolderRow | undefined
  if (!row) throw new Error('文件夹不存在或已被删除')
  return toFolder(row)
}

/** 新建或重命名文件夹：拒绝同名（忽略大小写）；新建时排在末尾 */
export function saveFolder(input: SaveLibraryFolderInput): LibraryFolder {
  const db = getDatabase()
  const duplicate = db
    .prepare('SELECT 1 FROM library_folder WHERE lower(name) = lower(?) AND id <> ?')
    .get(input.name, input.id ?? '')
  if (duplicate) throw new Error('已存在同名文件夹')
  const now = new Date().toISOString()
  if (input.id) {
    const info = db
      .prepare('UPDATE library_folder SET name = ?, updated_at = ? WHERE id = ?')
      .run(input.name, now, input.id)
    if (info.changes === 0) throw new Error('文件夹不存在或已被删除')
    return getFolder(input.id)
  }
  const id = randomUUID()
  const nextOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM library_folder')
    .get() as { next: number }
  db.prepare(
    `INSERT INTO library_folder (id, name, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, input.name, nextOrder.next, now, now)
  return getFolder(id)
}

/** 删除文件夹：其中笔记（含回收站内）回到「未分类」，不删除笔记本身 */
export function deleteFolder(id: string): void {
  const db = getDatabase()
  const run = db.transaction(() => {
    const exists = db.prepare('SELECT 1 FROM library_folder WHERE id = ?').get(id)
    if (!exists) throw new Error('文件夹不存在或已被删除')
    db.prepare("UPDATE library_note SET folder_id = '' WHERE folder_id = ?").run(id)
    db.prepare('DELETE FROM library_folder WHERE id = ?').run(id)
  })
  run()
}

// ---------------- 笔记 ----------------

/** 列出笔记摘要：按条件过滤、按置顶优先排序；搜索同时匹配标题与正文 */
export function listNotes(input: ListLibraryNotesInput): LibraryNoteSummary[] {
  const conditions: string[] = [input.trashed ? 'n.deleted_at IS NOT NULL' : 'n.deleted_at IS NULL']
  const params: unknown[] = []
  if (input.pinnedOnly) conditions.push('n.pinned = 1')
  if (input.folderId !== undefined) {
    if (input.folderId === null) {
      conditions.push("n.folder_id = ''")
    } else {
      conditions.push('n.folder_id = ?')
      params.push(input.folderId)
    }
  }
  const keyword = input.keyword.trim()
  if (keyword) {
    const pattern = toLibraryLikePattern(keyword)
    conditions.push("(n.title LIKE ? ESCAPE '\\' OR n.content LIKE ? ESCAPE '\\')")
    params.push(pattern, pattern)
  }
  let orderBy: string
  if (input.sort === 'title') {
    orderBy = "COALESCE(NULLIF(n.title, ''), '未命名笔记') COLLATE NOCASE ASC"
  } else if (input.sort === 'created') {
    orderBy = 'n.created_at DESC'
  } else {
    orderBy = 'n.updated_at DESC'
  }
  const rows = getDatabase()
    .prepare(
      `${NOTE_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY n.pinned DESC, ${orderBy}`
    )
    .all(...params) as LibraryNoteRow[]
  return rows.map((row) => toNoteSummary(row, keyword))
}

export function getNote(id: string): LibraryNote {
  const row = getDatabase()
    .prepare(`${NOTE_SELECT} WHERE n.id = ?`)
    .get(id) as LibraryNoteRow | undefined
  if (!row) throw new Error('笔记不存在或已被删除')
  return toNote(row)
}

export function createNote(input: CreateLibraryNoteInput): LibraryNote {
  const db = getDatabase()
  if (input.folderId) assertFolderExists(input.folderId)
  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO library_note (id, folder_id, title, content, pinned, created_at, updated_at)
     VALUES (?, ?, '', '', 0, ?, ?)`
  ).run(id, input.folderId ?? '', now, now)
  return getNote(id)
}

/** 创建带内容的笔记（文件导入时使用） */
export function createNoteWithContent(
  folderId: string | null,
  title: string,
  content: string
): LibraryNote {
  const db = getDatabase()
  if (folderId) assertFolderExists(folderId)
  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO library_note (id, folder_id, title, content, pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  ).run(id, folderId ?? '', title, content, now, now)
  return getNote(id)
}

export function saveNote(input: SaveLibraryNoteInput): LibraryNote {
  const db = getDatabase()
  const now = new Date().toISOString()
  const info = db
    .prepare('UPDATE library_note SET title = ?, content = ?, updated_at = ? WHERE id = ?')
    .run(input.title, input.content, now, input.id)
  if (info.changes === 0) throw new Error('笔记不存在或已被删除')
  return getNote(input.id)
}

/** 丢弃完全空白且未进入回收站的新建笔记（用户新建后未输入内容就离开） */
export function discardEmptyNote(id: string): void {
  getDatabase()
    .prepare(
      "DELETE FROM library_note WHERE id = ? AND title = '' AND content = '' AND pinned = 0 AND deleted_at IS NULL"
    )
    .run(id)
}

export function trashNote(id: string): void {
  const db = getDatabase()
  const now = new Date().toISOString()
  const info = db
    .prepare('UPDATE library_note SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(now, now, id)
  if (info.changes === 0) throw new Error('笔记不存在或已被删除')
}

export function restoreNote(id: string): void {
  const db = getDatabase()
  const now = new Date().toISOString()
  const info = db
    .prepare('UPDATE library_note SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL')
    .run(now, id)
  if (info.changes === 0) throw new Error('回收站中不存在该笔记')
}

/** 彻底删除回收站中的笔记 */
export function purgeNote(id: string): void {
  const info = getDatabase()
    .prepare('DELETE FROM library_note WHERE id = ? AND deleted_at IS NOT NULL')
    .run(id)
  if (info.changes === 0) throw new Error('回收站中不存在该笔记')
}

/** 清空回收站，返回删除的笔记数 */
export function clearTrash(): number {
  const info = getDatabase().prepare('DELETE FROM library_note WHERE deleted_at IS NOT NULL').run()
  return info.changes
}

export function setNotePinned(input: SetLibraryNotePinnedInput): LibraryNote {
  const db = getDatabase()
  const info = db
    .prepare('UPDATE library_note SET pinned = ? WHERE id = ?')
    .run(input.pinned ? 1 : 0, input.id)
  if (info.changes === 0) throw new Error('笔记不存在或已被删除')
  return getNote(input.id)
}

export function moveNote(input: MoveLibraryNoteInput): LibraryNote {
  const db = getDatabase()
  if (input.folderId) assertFolderExists(input.folderId)
  const info = db
    .prepare('UPDATE library_note SET folder_id = ? WHERE id = ?')
    .run(input.folderId ?? '', input.id)
  if (info.changes === 0) throw new Error('笔记不存在或已被删除')
  return getNote(input.id)
}

/** 按给定顺序读取多篇笔记详情，供批量导出使用 */
export function getNotesByIds(ids: readonly string[]): LibraryNote[] {
  return ids.map((id) => getNote(id))
}
