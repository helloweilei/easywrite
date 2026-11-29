import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

// 单例 SQLite 连接：数据库文件存放在用户数据目录，随安装包升级不丢失。
let db: Database.Database | null = null

// 统一使用 CREATE TABLE IF NOT EXISTS，启动时幂等建表；后续结构性变更再引入版本化迁移。
// 排序字段用 sort_order（避免 order 关键字），角色表用 characters（避免 character 关键字）。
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

CREATE TABLE IF NOT EXISTS model_config (
  id         TEXT PRIMARY KEY,
  provider   TEXT NOT NULL,
  base_url   TEXT NOT NULL,
  model      TEXT NOT NULL,
  api_key    TEXT NOT NULL DEFAULT '',
  temperature REAL NOT NULL DEFAULT 0.8,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapter (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title      TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  summary    TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outline_node (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  parent_id  TEXT,
  type       TEXT NOT NULL DEFAULT 'chapter',
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  chapter_id TEXT
);

CREATE TABLE IF NOT EXISTS world_section (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS characters (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name       TEXT NOT NULL,
  profile    TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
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
  // 幂等迁移：CREATE TABLE IF NOT EXISTS 不会给已存在的表补列，旧库需手动补 outline_node.chapter_id
  migrateOutlineChapterId(db)
  return db
}

/** 为旧数据库补充 outline_node.chapter_id 列（已存在则跳过） */
function migrateOutlineChapterId(db: Database.Database): void {
  const columns = db.prepare('PRAGMA table_info(outline_node)').all() as { name: string }[]
  if (!columns.some((column) => column.name === 'chapter_id')) {
    db.exec('ALTER TABLE outline_node ADD COLUMN chapter_id TEXT')
  }
}

/** 关闭数据库连接（应用退出时调用） */
export function closeDatabase(): void {
  db?.close()
  db = null
}
