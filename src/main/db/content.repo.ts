import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { Character, WorldSection } from '@shared/types'
import type {
  CreateCharacterInput,
  CreateWorldSectionInput,
  SaveCharacterInput,
  SaveWorldSectionInput
} from '@shared/ipc-schema'

interface WorldRow {
  id: string
  project_id: string
  title: string
  content: string
  sort_order: number
}

interface CharacterRow {
  id: string
  project_id: string
  name: string
  profile: string
  sort_order: number
}

/** 将数据库行（snake_case）映射为领域对象（camelCase） */
function toWorldSection(row: WorldRow): WorldSection {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    content: row.content,
    order: row.sort_order
  }
}

function toCharacter(row: CharacterRow): Character {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    profile: row.profile,
    order: row.sort_order
  }
}

// ---------------- 世界观 ----------------

/** 读取项目的世界观设定分节 */
export function getWorld(projectId: string): WorldSection[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM world_section WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as WorldRow[]
  return rows.map(toWorldSection)
}

/** 整体替换世界观设定（流水线生成时使用） */
export function replaceWorld(projectId: string, sections: { title: string; content: string }[]): void {
  const db = getDatabase()
  const insert = db.prepare(
    'INSERT INTO world_section (id, project_id, title, content, sort_order) VALUES (?, ?, ?, ?, ?)'
  )
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM world_section WHERE project_id = ?').run(projectId)
    sections.forEach((s, i) => insert.run(randomUUID(), projectId, s.title, s.content, i))
  })
  tx()
}

function getWorldRow(sectionId: string): WorldRow {
  const row = getDatabase().prepare('SELECT * FROM world_section WHERE id = ?').get(sectionId) as
    | WorldRow
    | undefined
  if (!row) throw new Error('世界观条目不存在或已被删除')
  return row
}

/** 读取单个世界观条目（按 id 保存 / 删除时定位） */
export function getWorldSection(sectionId: string): WorldSection {
  return toWorldSection(getWorldRow(sectionId))
}

/** 新建世界观条目：追加到末尾 */
export function createWorldSection(input: CreateWorldSectionInput): WorldSection {
  const db = getDatabase()
  const { m } = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM world_section WHERE project_id = ?')
    .get(input.projectId) as { m: number }
  const row: WorldRow = {
    id: randomUUID(),
    project_id: input.projectId,
    title: input.title,
    content: input.content ?? '',
    sort_order: m + 1
  }
  db.prepare(
    `INSERT INTO world_section (id, project_id, title, content, sort_order)
     VALUES (@id, @project_id, @title, @content, @sort_order)`
  ).run(row)
  return toWorldSection(row)
}

/** 保存世界观条目：标题 / 内容可改 */
export function saveWorldSection(input: SaveWorldSectionInput): WorldSection {
  const row = getWorldRow(input.id)
  const title = input.title ?? row.title
  const content = input.content ?? row.content
  getDatabase()
    .prepare('UPDATE world_section SET title = ?, content = ? WHERE id = ?')
    .run(title, content, input.id)
  return toWorldSection({ ...row, title, content })
}

/** 删除世界观条目 */
export function deleteWorldSection(sectionId: string): void {
  getDatabase().prepare('DELETE FROM world_section WHERE id = ?').run(sectionId)
}

// ---------------- 角色 ----------------

/** 读取项目角色列表 */
export function getCharacters(projectId: string): Character[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM characters WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as CharacterRow[]
  return rows.map(toCharacter)
}

/** 整体替换角色列表（流水线生成时使用） */
export function replaceCharacters(
  projectId: string,
  characters: { name: string; profile: string }[]
): void {
  const db = getDatabase()
  const insert = db.prepare(
    'INSERT INTO characters (id, project_id, name, profile, sort_order) VALUES (?, ?, ?, ?, ?)'
  )
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM characters WHERE project_id = ?').run(projectId)
    characters.forEach((c, i) => insert.run(randomUUID(), projectId, c.name, c.profile, i))
  })
  tx()
}

function getCharacterRow(characterId: string): CharacterRow {
  const row = getDatabase().prepare('SELECT * FROM characters WHERE id = ?').get(characterId) as
    | CharacterRow
    | undefined
  if (!row) throw new Error('角色不存在或已被删除')
  return row
}

/** 读取单个角色（按 id 保存 / 删除时定位） */
export function getCharacter(characterId: string): Character {
  return toCharacter(getCharacterRow(characterId))
}

/** 新建角色：追加到末尾 */
export function createCharacter(input: CreateCharacterInput): Character {
  const db = getDatabase()
  const { m } = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM characters WHERE project_id = ?')
    .get(input.projectId) as { m: number }
  const row: CharacterRow = {
    id: randomUUID(),
    project_id: input.projectId,
    name: input.name,
    profile: input.profile ?? '',
    sort_order: m + 1
  }
  db.prepare(
    `INSERT INTO characters (id, project_id, name, profile, sort_order)
     VALUES (@id, @project_id, @name, @profile, @sort_order)`
  ).run(row)
  return toCharacter(row)
}

/** 保存角色：姓名 / 人设可改 */
export function saveCharacter(input: SaveCharacterInput): Character {
  const row = getCharacterRow(input.id)
  const name = input.name ?? row.name
  const profile = input.profile ?? row.profile
  getDatabase()
    .prepare('UPDATE characters SET name = ?, profile = ? WHERE id = ?')
    .run(name, profile, input.id)
  return toCharacter({ ...row, name, profile })
}

/** 删除角色 */
export function deleteCharacter(characterId: string): void {
  getDatabase().prepare('DELETE FROM characters WHERE id = ?').run(characterId)
}
