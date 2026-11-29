import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import { readChapterContent, writeChapterContent } from '../storage/chapters'
import type { Chapter, ChapterVersion, ChapterVersionSource } from '@shared/types'

interface VersionRow {
  id: string
  chapter_id: string
  content: string
  word_count: number
  source: string
  created_at: string
}

// 每章保留的版本数上限：覆盖过旧快照，防止长篇项目版本表无限膨胀
const MAX_VERSIONS_PER_CHAPTER = 50

/** 中日韩字符按字计数，其余按空白分词计数（与渲染端 countWords 口径一致） */
function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const words = text
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return cjk + words
}

function toVersion(row: VersionRow): ChapterVersion {
  return {
    id: row.id,
    chapterId: row.chapter_id,
    wordCount: row.word_count,
    source: row.source as ChapterVersionSource,
    createdAt: row.created_at
  }
}

function getChapterProjectId(chapterId: string): string {
  const row = getDatabase().prepare('SELECT project_id FROM chapter WHERE id = ?').get(chapterId) as
    | { project_id: string }
    | undefined
  if (!row) throw new Error('章节不存在或已被删除')
  return row.project_id
}

/**
 * 写入一条版本快照。内容与最新版本相同时跳过（避免自动保存/AI 中断产生噪音版本）。
 * 之后按保留上限裁剪最旧的版本。
 */
export function createVersion(chapterId: string, source: ChapterVersionSource): ChapterVersion {
  const projectId = getChapterProjectId(chapterId)
  const content = readChapterContent(projectId, chapterId)

  const latest = getDatabase()
    .prepare('SELECT content FROM chapter_version WHERE chapter_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
    .get(chapterId) as { content: string } | undefined
  if (latest && latest.content === content) {
    // 内容未变化：返回既有最新版本，调用方无需感知差异
    const row = getDatabase()
      .prepare('SELECT * FROM chapter_version WHERE chapter_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(chapterId) as VersionRow
    return toVersion(row)
  }

  const row: VersionRow = {
    id: randomUUID(),
    chapter_id: chapterId,
    content,
    word_count: countWords(content),
    source,
    created_at: new Date().toISOString()
  }

  const db = getDatabase()
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO chapter_version (id, chapter_id, content, word_count, source, created_at)
       VALUES (@id, @chapter_id, @content, @word_count, @source, @created_at)`
    ).run(row)
    // 裁剪：仅保留最近 N 条（按创建时间倒序）
    db.prepare(
      `DELETE FROM chapter_version WHERE chapter_id = ? AND id NOT IN (
         SELECT id FROM chapter_version WHERE chapter_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?
       )`
    ).run(chapterId, chapterId, MAX_VERSIONS_PER_CHAPTER)
  })
  tx()

  return toVersion(row)
}

/** 列出某章的版本（新 -> 旧），只返回元信息；正文在回滚时按需读取 */
export function listVersions(chapterId: string): ChapterVersion[] {
  const rows = getDatabase()
    .prepare(
      'SELECT id, chapter_id, content, word_count, source, created_at FROM chapter_version WHERE chapter_id = ? ORDER BY created_at DESC, id DESC'
    )
    .all(chapterId) as VersionRow[]
  return rows.map(toVersion)
}

/**
 * 回滚到指定版本：先把当前正文快照为 restore 来源（保底可再回滚），
 * 再用版本内容覆盖正文文件，并同步更新章节摘要。
 */
export function restoreVersion(versionId: string): Chapter {
  const db = getDatabase()
  const version = db.prepare('SELECT * FROM chapter_version WHERE id = ?').get(versionId) as
    | VersionRow
    | undefined
  if (!version) throw new Error('版本不存在或已被删除')

  const projectId = getChapterProjectId(version.chapter_id)
  // 先快照当前内容再覆盖，保证回滚本身可撤销
  createVersion(version.chapter_id, 'restore')

  writeChapterContent(projectId, version.chapter_id, version.content)

  const now = new Date().toISOString()
  const summary = version.content.replace(/\s+/g, '').slice(0, 200)
  db.prepare('UPDATE chapter SET summary = ?, updated_at = ? WHERE id = ?').run(
    summary,
    now,
    version.chapter_id
  )

  const chapterRow = db.prepare('SELECT * FROM chapter WHERE id = ?').get(version.chapter_id) as
    | {
        id: string
        project_id: string
        title: string
        sort_order: number
        summary: string
        status: string
        created_at: string
        updated_at: string
      }
    | undefined
  if (!chapterRow) throw new Error('章节不存在或已被删除')

  return {
    id: chapterRow.id,
    projectId: chapterRow.project_id,
    title: chapterRow.title,
    order: chapterRow.sort_order,
    summary: chapterRow.summary,
    status: chapterRow.status as Chapter['status'],
    createdAt: chapterRow.created_at,
    updatedAt: chapterRow.updated_at
  }
}

/** 删除章节时清理其全部版本 */
export function deleteVersionsOfChapter(chapterId: string): void {
  getDatabase().prepare('DELETE FROM chapter_version WHERE chapter_id = ?').run(chapterId)
}
