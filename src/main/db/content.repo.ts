import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { Character, WorldSection } from '@shared/types'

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

/** 读取项目的世界观设定分节 */
export function getWorld(projectId: string): WorldSection[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM world_section WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as WorldRow[]
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    content: r.content,
    order: r.sort_order
  }))
}

/** 整体替换世界观设定 */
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

/** 读取项目角色列表 */
export function getCharacters(projectId: string): Character[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM characters WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as CharacterRow[]
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    profile: r.profile,
    order: r.sort_order
  }))
}

/** 整体替换角色列表 */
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
