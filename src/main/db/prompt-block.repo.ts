import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type { Skill, StylePreset } from '@shared/types'
import type { SaveSkillInput, SaveStylePresetInput } from '@shared/ipc-schema'

/** 文风预设 / 写作技能共用的行结构（两张表 schema 完全一致） */
interface PromptBlockRow {
  id: string
  name: string
  description: string
  prompt: string
  builtin: number
  sort_order: number
}

interface PromptBlock {
  id: string
  name: string
  description: string
  prompt: string
  isBuiltin: boolean
  order: number
}

function toBlock(row: PromptBlockRow): PromptBlock {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    prompt: row.prompt,
    isBuiltin: row.builtin === 1,
    order: row.sort_order
  }
}

/**
 * 通用「提示词片段库」仓储工厂：skill / style_preset 两表结构一致，
 * 通过表名绑定生成同构 API，避免复制粘贴两份几乎相同的实现。
 */
function createRepo(table: 'skill' | 'style_preset') {
  const label = table === 'skill' ? '技能' : '文风预设'

  function list(): PromptBlock[] {
    const rows = getDatabase()
      .prepare(`SELECT * FROM ${table} ORDER BY builtin DESC, sort_order ASC`)
      .all() as PromptBlockRow[]
    return rows.map(toBlock)
  }

  function getRow(id: string): PromptBlockRow {
    const row = getDatabase().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
      | PromptBlockRow
      | undefined
    if (!row) throw new Error(`${label}不存在或已被删除`)
    return row
  }

  function save(input: SaveSkillInput | SaveStylePresetInput): PromptBlock {
    if (input.id) {
      // 内置条目是全局基线，禁止改动：避免被误改后影响所有项目且难以恢复
      const existing = getRow(input.id)
      if (existing.builtin === 1) throw new Error(`内置${label}不可修改，可另建自定义${label}`)
    }

    const id = input.id ?? randomUUID()
    const existing = input.id ? getRow(input.id) : undefined
    const row: PromptBlockRow = {
      id,
      name: input.name,
      description: input.description ?? '',
      prompt: input.prompt,
      builtin: existing?.builtin ?? 0,
      sort_order: existing?.sort_order ?? nextSortOrder()
    }

    getDatabase()
      .prepare(
        `INSERT INTO ${table} (id, name, description, prompt, builtin, sort_order)
         VALUES (@id, @name, @description, @prompt, @builtin, @sort_order)
         ON CONFLICT(id) DO UPDATE SET
           name = @name, description = @description, prompt = @prompt`
      )
      .run(row)

    return toBlock(getRow(id))
  }

  function remove(id: string): void {
    const row = getRow(id)
    if (row.builtin === 1) throw new Error(`内置${label}不可删除`)
    getDatabase().prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
  }

  function nextSortOrder(): number {
    const { m } = getDatabase()
      .prepare(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM ${table}`)
      .get() as { m: number }
    return m + 1
  }

  return { list, save, remove }
}

const skillRepo = createRepo('skill')
const styleRepo = createRepo('style_preset')

// ---------------- 技能 ----------------

/** 列出全部写作技能（内置在前） */
export function listSkills(): Skill[] {
  return skillRepo.list() as Skill[]
}

/** 新建 / 更新自定义技能 */
export function saveSkill(input: SaveSkillInput): Skill {
  return skillRepo.save(input) as Skill
}

/** 删除自定义技能 */
export function deleteSkill(id: string): void {
  skillRepo.remove(id)
}

// ---------------- 文风预设 ----------------

/** 列出全部文风预设（内置在前） */
export function listStyles(): StylePreset[] {
  return styleRepo.list() as StylePreset[]
}

/** 新建 / 更新自定义文风预设 */
export function saveStyle(input: SaveStylePresetInput): StylePreset {
  return styleRepo.save(input) as StylePreset
}

/** 删除自定义文风预设 */
export function deleteStyle(id: string): void {
  styleRepo.remove(id)
}
