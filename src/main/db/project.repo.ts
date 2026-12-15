import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import * as contentRepo from './content.repo'
import { deleteProjectGraph } from './knowledge-graph.repo'
import { deleteProjectClueBoard } from './clue.repo'
import {
  deleteProjectDir,
  readProjectCoverDataUrl,
  saveProjectCover
} from '../storage/covers'
import type { Project, ProjectStatus, ProjectSummary } from '@shared/types'
import type { CreateProjectInput, UpdateProjectInput } from '@shared/ipc-schema'
import { parseJSON, stringifyJSON } from '@shared/utils'

/** 数据库行结构（snake_case），与领域对象（camelCase）通过 mapper 显式转换 */
interface ProjectRow {
  id: string
  name: string
  synopsis: string
  genre: string
  cover_path: string
  target_words: number
  style_preset_id: string
  skill_ids: string
  starting_point: string
  status: string
  created_at: string
  updated_at: string
}

interface ProjectWithStatsRow extends ProjectRow {
  word_count: number
  chapter_count: number
}

const VALID_STATUSES = new Set<ProjectStatus>(['draft', 'completed', 'abandoned'])

function normalizeStatus(raw: string): ProjectStatus {
  return VALID_STATUSES.has(raw as ProjectStatus) ? (raw as ProjectStatus) : 'draft'
}

/** 将数据库行（snake_case）映射为领域对象（camelCase） */
function toProject(row: ProjectWithStatsRow): Project {
  return {
    id: row.id,
    name: row.name,
    synopsis: row.synopsis,
    genre: parseJSON(row.genre) ?? [],
    cover: readProjectCoverDataUrl(row.id, row.cover_path),
    targetWords: row.target_words ?? 0,
    stylePresetId: row.style_preset_id ?? '',
    skillIds: parseJSON<string[]>(row.skill_ids) ?? [],
    startingPoint: row.starting_point as Project['startingPoint'],
    status: normalizeStatus(row.status),
    wordCount: row.word_count ?? 0,
    chapterCount: row.chapter_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

const PROJECT_WITH_STATS_SQL = `
  SELECT
    p.*,
    COALESCE(SUM(c.word_count), 0) AS word_count,
    COUNT(c.id) AS chapter_count
  FROM project p
  LEFT JOIN chapter c ON c.project_id = p.id
`

/** 按最近更新排序列出全部项目摘要（含总字数、章节数与封面） */
export function listProjects(): ProjectSummary[] {
  const rows = getDatabase()
    .prepare(`${PROJECT_WITH_STATS_SQL} GROUP BY p.id ORDER BY p.updated_at DESC`)
    .all() as ProjectWithStatsRow[]
  return rows.map((row) => {
    const { createdAt: _createdAt, ...summary } = toProject(row)
    return summary
  })
}

/** 读取单个项目；不存在时抛出可读错误，由 IPC 边界统一转为 IpcResult */
export function getProject(id: string): Project {
  const row = getDatabase()
    .prepare(`${PROJECT_WITH_STATS_SQL} WHERE p.id = ? GROUP BY p.id`)
    .get(id) as ProjectWithStatsRow | undefined
  if (!row) throw new Error('项目不存在或已被删除')
  return toProject(row)
}

/** 创建项目并落库，返回完整领域对象 */
export function createProject(input: CreateProjectInput): Project {
  const id = randomUUID()
  const now = new Date().toISOString()
  const coverPath = input.cover ? saveProjectCover(id, input.cover) : ''
  const targetWords = input.targetWords ?? 0
  const status: ProjectStatus = input.status ?? 'draft'
  const startingPoint = input.startingPoint ?? 'blank'
  const genre = input.genre ?? []
  const synopsis = input.synopsis ?? ''
  const stylePresetId = input.stylePresetId ?? ''

  getDatabase()
    .prepare(
      `INSERT INTO project (id, name, synopsis, genre, cover_path, target_words, style_preset_id, starting_point, status, created_at, updated_at)
       VALUES (@id, @name, @synopsis, @genre, @cover_path, @target_words, @style_preset_id, @starting_point, @status, @created_at, @updated_at)`
    )
    .run({
      id,
      name: input.name,
      synopsis,
      genre: stringifyJSON(genre),
      cover_path: coverPath,
      target_words: targetWords,
      style_preset_id: stylePresetId,
      starting_point: startingPoint,
      status,
      created_at: now,
      updated_at: now
    })

  // 方案卡种子：随作品一起落库，用户不必新建后再逐个补录角色与世界观
  if (input.characterSeeds?.length) {
    contentRepo.replaceCharacters(id, input.characterSeeds)
  }
  if (input.worldSeeds?.length) {
    contentRepo.replaceWorld(id, input.worldSeeds)
  }

  return {
    id,
    name: input.name,
    synopsis,
    genre,
    cover: input.cover ?? '',
    targetWords,
    stylePresetId,
    skillIds: [],
    startingPoint,
    status,
    wordCount: 0,
    chapterCount: 0,
    createdAt: now,
    updatedAt: now
  }
}

/** 更新作品信息（书名 / 简介 / 封面 / 类型 / 写作状态 / 目标字数） */
export function updateProject(input: UpdateProjectInput): Project {
  const existing = getDatabase()
    .prepare('SELECT * FROM project WHERE id = ?')
    .get(input.id) as ProjectRow | undefined
  if (!existing) throw new Error('项目不存在或已被删除')

  const now = new Date().toISOString()
  const name = input.name ?? existing.name
  const synopsis = input.synopsis ?? existing.synopsis
  const genre = input.genre !== undefined ? stringifyJSON(input.genre) : existing.genre
  const coverPath =
    input.cover !== undefined ? saveProjectCover(input.id, input.cover) : existing.cover_path
  const targetWords = input.targetWords ?? existing.target_words
  const stylePresetId = input.stylePresetId ?? existing.style_preset_id
  const skillIds = input.skillIds !== undefined ? stringifyJSON(input.skillIds) : existing.skill_ids
  const status = input.status ?? existing.status

  getDatabase()
    .prepare(
      `UPDATE project
       SET name = ?, synopsis = ?, genre = ?, cover_path = ?, target_words = ?, style_preset_id = ?, skill_ids = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(name, synopsis, genre, coverPath, targetWords, stylePresetId, skillIds, status, now, input.id)

  return getProject(input.id)
}

/** 删除项目（同时清理磁盘上的章节正文与封面资源） */
export function deleteProject(id: string): void {
  const info = getDatabase().prepare('DELETE FROM project WHERE id = ?').run(id)
  // SQLite 删除不存在的行不会报错，需显式检查影响行数，避免「静默成功」
  if (info.changes === 0) throw new Error('项目不存在或已被删除')
  deleteProjectGraph(id)
  deleteProjectClueBoard(id)
  deleteProjectDir(id)
}
