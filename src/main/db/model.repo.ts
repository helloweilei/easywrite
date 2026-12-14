import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import { getDatabase } from './index'
import type { ModelConfig } from '@shared/types'
import type { SaveModelInput } from '@shared/ipc-schema'

interface ModelRow {
  id: string
  provider: string
  name: string
  base_url: string
  model: string
  api_key: string
  temperature: number
  is_default: number
  created_at: string
}

/** 数据库行 -> 领域对象；绝不下发明文密钥，只暴露 hasApiKey */
function toConfig(row: ModelRow): ModelConfig {
  return {
    id: row.id,
    provider: row.provider,
    // 未命名配置回退为模型名，保证渲染层始终有可展示、可选择的名字
    name: row.name?.trim() || row.model,
    baseUrl: row.base_url,
    model: row.model,
    temperature: row.temperature,
    isDefault: row.is_default === 1,
    hasApiKey: row.api_key.length > 0
  }
}

// 密钥用 Electron safeStorage（底层即系统密钥环：Windows DPAPI / macOS Keychain / Linux libsecret）加密后落库
function encrypt(plain: string): string {
  return safeStorage.encryptString(plain).toString('base64')
}

function decrypt(enc: string): string {
  if (!enc) return ''
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return ''
  }
}

/** 列出全部模型配置（不含明文密钥） */
export function listModels(): ModelConfig[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM model_config ORDER BY is_default DESC, created_at ASC')
    .all() as ModelRow[]
  return rows.map(toConfig)
}

/** 新建/更新模型配置；apiKey 留空表示沿用已保存密钥 */
export function saveModel(input: SaveModelInput): ModelConfig {
  const db = getDatabase()
  const id = input.id ?? randomUUID()
  const existing = input.id
    ? (db.prepare('SELECT * FROM model_config WHERE id = ?').get(input.id) as ModelRow | undefined)
    : undefined

  // 同一时刻只允许一个默认模型
  if (input.isDefault) db.prepare('UPDATE model_config SET is_default = 0').run()

  const apiKey = input.apiKey ? encrypt(input.apiKey) : (existing?.api_key ?? '')
  // 未传 name 时沿用旧名称（兼容旧调用方），传空串则清空为默认回退
  const name = input.name !== undefined ? input.name.trim() : (existing?.name ?? '')

  db.prepare(
    `INSERT INTO model_config (id, provider, name, base_url, model, api_key, temperature, is_default, created_at)
     VALUES (@id, @provider, @name, @base_url, @model, @api_key, @temperature, @is_default, @created_at)
     ON CONFLICT(id) DO UPDATE SET
       provider = @provider, name = @name, base_url = @base_url, model = @model,
       api_key = @api_key, temperature = @temperature, is_default = @is_default`
  ).run({
    id,
    provider: input.provider,
    name,
    base_url: input.baseUrl,
    model: input.model,
    api_key: apiKey,
    temperature: input.temperature,
    is_default: input.isDefault ? 1 : 0,
    created_at: existing?.created_at ?? new Date().toISOString()
  })

  return toConfig(db.prepare('SELECT * FROM model_config WHERE id = ?').get(id) as ModelRow)
}

/** 将指定模型设为默认模型（事务内先清除旧默认再设置新默认） */
export function setDefaultModel(id: string): ModelConfig {
  const db = getDatabase()
  const existing = db.prepare('SELECT * FROM model_config WHERE id = ?').get(id) as
    | ModelRow
    | undefined
  if (!existing) throw new Error('模型配置不存在')

  const switchDefault = db.transaction(() => {
    db.prepare('UPDATE model_config SET is_default = 0').run()
    db.prepare('UPDATE model_config SET is_default = 1 WHERE id = ?').run(id)
  })
  switchDefault()

  return toConfig({ ...existing, is_default: 1 })
}

/** 删除模型配置 */
export function deleteModel(id: string): void {
  const info = getDatabase().prepare('DELETE FROM model_config WHERE id = ?').run(id)
  if (info.changes === 0) throw new Error('模型配置不存在')
}

/** 主进程内部使用的模型（含解密后的密钥），不经过 IPC 暴露 */
export interface ActiveModel {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
}

function toActive(row: ModelRow): ActiveModel {
  return {
    baseUrl: row.base_url,
    model: row.model,
    apiKey: decrypt(row.api_key),
    temperature: row.temperature
  }
}

/** 取当前生效模型：默认模型优先，否则取最早创建的一条 */
export function getActiveModel(): ActiveModel {
  const db = getDatabase()
  const row = (db.prepare('SELECT * FROM model_config WHERE is_default = 1').get() ??
    db.prepare('SELECT * FROM model_config ORDER BY created_at ASC').get()) as ModelRow | undefined
  if (!row) throw new Error('尚未配置模型，请先在「设置」中添加模型')
  return toActive(row)
}

/** 取指定模型配置（用于 AI 助手按用户选择指定模型问答） */
export function getModelById(id: string): ActiveModel {
  const row = getDatabase().prepare('SELECT * FROM model_config WHERE id = ?').get(id) as
    | ModelRow
    | undefined
  if (!row) throw new Error('所选模型配置不存在，请重新选择模型')
  return toActive(row)
}

/** 取指定模型（用于连接测试） */
export function getModelForTest(id: string): ActiveModel {
  const row = getDatabase().prepare('SELECT * FROM model_config WHERE id = ?').get(id) as
    | ModelRow
    | undefined
  if (!row) throw new Error('模型配置不存在')
  return toActive(row)
}
