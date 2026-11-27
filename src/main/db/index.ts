import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

// 单例 SQLite 连接：数据库文件存放在用户数据目录，随安装包升级不丢失。
let db: Database.Database | null = null

// 阶段 0 仅包含项目表；章节、角色、技能等表在对应阶段补充迁移。
const SCHEMA = `
CREATE TABLE IF NOT EXISTS project (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  synopsis       TEXT NOT NULL DEFAULT '',
  genre          TEXT NOT NULL DEFAULT '[]',
  starting_point TEXT NOT NULL DEFAULT 'blank',
  status         TEXT NOT NULL DEFAULT 'draft',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
`

/** 获取（并按需初始化）SQLite 单例连接 */
export function getDatabase(): Database.Database {
  if (db) return db
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  db = new Database(join(dir, 'easywrite.db'))
  db.pragma('journal_mode = WAL')
  db.exec(SCHEMA)
  return db
}

/** 关闭数据库连接（应用退出时调用） */
export function closeDatabase(): void {
  db?.close()
  db = null
}
