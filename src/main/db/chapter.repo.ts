import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import {
  deleteChapterContent,
  readChapterContent,
  writeChapterContent
} from '../storage/chapters'
import { deleteVersionsOfChapter } from './chapter-version.repo'
import { countWords } from '@shared/utils'
import type { Chapter, ChapterWithContent } from '@shared/types'
import type { CreateChapterInput, SaveChapterInput } from '@shared/ipc-schema'

interface ChapterRow {
  id: string
  project_id: string
  title: string
  sort_order: number
  summary: string
  word_count: number
  status: string
  created_at: string
  updated_at: string
}

/** 将数据库行（snake_case）映射为领域对象（camelCase） */
function toChapter(row: ChapterRow): Chapter {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    order: row.sort_order,
    summary: row.summary,
    status: row.status as Chapter['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function getRow(chapterId: string): ChapterRow {
  const row = getDatabase().prepare('SELECT * FROM chapter WHERE id = ?').get(chapterId) as
    | ChapterRow
    | undefined
  if (!row) throw new Error('章节不存在或已被删除')
  return row
}

/** 列出某项目的全部章节（按顺序） */
export function listChapters(projectId: string): Chapter[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM chapter WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as ChapterRow[]
  return rows.map(toChapter)
}

/** 读取单章（含正文） */
export function getChapter(chapterId: string): ChapterWithContent {
  const row = getRow(chapterId)
  return { ...toChapter(row), content: readChapterContent(row.project_id, chapterId) }
}

/** 新建章节：排在末尾，并初始化空正文文件 */
export function createChapter(input: CreateChapterInput): Chapter {
  const now = new Date().toISOString()
  const { m } = getDatabase()
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM chapter WHERE project_id = ?')
    .get(input.projectId) as { m: number }

  const row: ChapterRow = {
    id: randomUUID(),
    project_id: input.projectId,
    title: input.title,
    sort_order: m + 1,
    summary: '',
    word_count: 0,
    status: 'draft',
    created_at: now,
    updated_at: now
  }

  getDatabase()
    .prepare(
      `INSERT INTO chapter (id, project_id, title, sort_order, summary, word_count, status, created_at, updated_at)
       VALUES (@id, @project_id, @title, @sort_order, @summary, @word_count, @status, @created_at, @updated_at)`
    )
    .run(row)

  writeChapterContent(input.projectId, row.id, '')
  getDatabase().prepare('UPDATE project SET updated_at = ? WHERE id = ?').run(now, input.projectId)
  return toChapter(row)
}

/** 保存章节：标题/摘要/字数写库，正文写文件（自动保存复用此入口） */
export function saveChapter(input: SaveChapterInput): Chapter {
  const row = getRow(input.id)
  const now = new Date().toISOString()
  const title = input.title ?? row.title
  const summary = input.summary ?? row.summary
  const wordCount = input.content !== undefined ? countWords(input.content) : row.word_count

  getDatabase()
    .prepare('UPDATE chapter SET title = ?, summary = ?, word_count = ?, updated_at = ? WHERE id = ?')
    .run(title, summary, wordCount, now, input.id)

  if (input.content !== undefined) {
    writeChapterContent(row.project_id, input.id, input.content)
  }

  getDatabase().prepare('UPDATE project SET updated_at = ? WHERE id = ?').run(now, row.project_id)
  return toChapter({ ...row, title, summary, word_count: wordCount, updated_at: now })
}

/** 删除章节：删库记录、正文文件与版本历史 */
export function deleteChapter(chapterId: string): void {
  const row = getRow(chapterId)
  getDatabase().prepare('DELETE FROM chapter WHERE id = ?').run(chapterId)
  deleteChapterContent(row.project_id, chapterId)
  deleteVersionsOfChapter(chapterId)
  getDatabase()
    .prepare('UPDATE project SET updated_at = ? WHERE id = ?')
    .run(new Date().toISOString(), row.project_id)
}
