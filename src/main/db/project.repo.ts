import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { Project, ProjectSummary } from '@shared/types'
import type { CreateProjectInput } from '@shared/ipc-schema'
import { parseJSON, stringifyJSON } from '@shared/utils'

/** 数据库行结构（snake_case），与领域对象（camelCase）通过 mapper 显式转换 */
interface ProjectRow {
  id: string
  name: string
  synopsis: string
  genre: string
  starting_point: string
  status: string
  created_at: string
  updated_at: string
}

/** 将数据库行（snake_case）映射为领域对象（camelCase） */
function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    synopsis: row.synopsis,
    genre: parseJSON(row.genre) ?? [],
    startingPoint: row.starting_point as Project['startingPoint'],
    status: row.status as Project['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** 按最近更新排序列出全部项目摘要 */
export function listProjects(): ProjectSummary[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM project ORDER BY updated_at DESC')
    .all() as ProjectRow[]
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    synopsis: row.synopsis,
    updatedAt: row.updated_at
  }))
}

/** 读取单个项目；不存在时抛出可读错误，由 IPC 边界统一转为 IpcResult */
export function getProject(id: string): Project {
  const row = getDatabase().prepare('SELECT * FROM project WHERE id = ?').get(id)
  if (!row) throw new Error('项目不存在或已被删除')
  return toProject(row as ProjectRow)
}

/** 创建项目并落库，返回完整领域对象 */
export function createProject(input: CreateProjectInput): Project {
  const now = new Date().toISOString()
  const project: Project = {
    id: randomUUID(),
    name: input.name,
    synopsis: input.synopsis ?? '',
    genre: input.genre ?? [],
    startingPoint: input.startingPoint ?? 'blank',
    status: 'draft',
    createdAt: now,
    updatedAt: now
  }

  getDatabase()
    .prepare(
      `INSERT INTO project (id, name, synopsis, genre, starting_point, status, created_at, updated_at)
       VALUES (@id, @name, @synopsis, @genre, @starting_point, @status, @created_at, @updated_at)`
    )
    .run({
      id: project.id,
      name: project.name,
      synopsis: project.synopsis,
      genre: stringifyJSON(project.genre),
      starting_point: project.startingPoint,
      status: project.status,
      created_at: project.createdAt,
      updated_at: project.updatedAt
    })

  return project
}

/** 删除项目（阶段 0 为物理删除，回收站能力后续阶段补充） */
export function deleteProject(id: string): void {
  const info = getDatabase().prepare('DELETE FROM project WHERE id = ?').run(id)
  // SQLite 删除不存在的行不会报错，需显式检查影响行数，避免「静默成功」
  if (info.changes === 0) throw new Error('项目不存在或已被删除')
}
