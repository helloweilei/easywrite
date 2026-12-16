import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { countWords } from '@shared/utils'
import { readChapterContent } from '../storage/chapters'
import {
  CHARACTER_NAMING_SKILL_DESCRIPTION,
  CHARACTER_NAMING_SKILL_ID,
  CHARACTER_NAMING_SKILL_NAME,
  CHARACTER_NAMING_SKILL_PROMPT
} from '../prompts/skill-presets'

// 单例 SQLite 连接：数据库文件存放在用户数据目录，随安装包升级不丢失。
let db: Database.Database | null = null

// 统一使用 CREATE TABLE IF NOT EXISTS，启动时幂等建表；后续结构性变更再引入版本化迁移。
// 排序字段用 sort_order（避免 order 关键字），角色表用 characters（避免 character 关键字）。
const SCHEMA = `
CREATE TABLE IF NOT EXISTS project (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  synopsis        TEXT NOT NULL DEFAULT '',
  genre           TEXT NOT NULL DEFAULT '[]',
  cover_path      TEXT NOT NULL DEFAULT '',
  target_words    INTEGER NOT NULL DEFAULT 0,
  style_preset_id TEXT NOT NULL DEFAULT '',
  skill_ids       TEXT NOT NULL DEFAULT '[]',
  starting_point  TEXT NOT NULL DEFAULT 'blank',
  status          TEXT NOT NULL DEFAULT 'draft',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_config (
  id         TEXT PRIMARY KEY,
  provider   TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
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
  word_count INTEGER NOT NULL DEFAULT 0,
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

-- 章节版本快照：AI 覆盖前 / AI 产物 / 手动存档 / 回滚前
CREATE TABLE IF NOT EXISTS chapter_version (
  id         TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  content    TEXT NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  source     TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chapter_version_chapter
  ON chapter_version (chapter_id, created_at DESC);

-- 文风预设与写作技巧：内置（builtin=1，可编辑但不可删除）与用户自定义并存
CREATE TABLE IF NOT EXISTS style_preset (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  prompt      TEXT NOT NULL,
  builtin     INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS skill (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  prompt      TEXT NOT NULL,
  builtin     INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- 会话：Agent 对话的容器（阶段 3）
-- scope 区分「项目会话」与「全局创作向导」；全局会话没有作品，project_id 存空串（列保持 NOT NULL）
CREATE TABLE IF NOT EXISTS conversation (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL DEFAULT '',
  scope       TEXT NOT NULL DEFAULT 'project',
  title       TEXT NOT NULL DEFAULT '新对话',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  archived_at TEXT                            -- 非空表示已归档，历史列表不再展示
);
CREATE INDEX IF NOT EXISTS idx_conversation_project
  ON conversation (project_id, updated_at DESC);

-- 消息（含工具调用、工具结果与引用原文，便于回看与重放）
CREATE TABLE IF NOT EXISTS message (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role            TEXT NOT NULL,              -- user / assistant / tool / thinking
  content         TEXT NOT NULL DEFAULT '',
  tool_calls      TEXT,                       -- JSON: [{ id, name, arguments }]
  tool_results    TEXT,                       -- JSON: [{ toolCallId, ok, summary }]
  reference_snippets TEXT,                    -- JSON: [{ token, chapterId, start, end, text }]
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_conversation
  ON message (conversation_id, created_at);

-- 任务（一次用户指令 = 一个任务）
CREATE TABLE IF NOT EXISTS agent_task (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL DEFAULT '',
  scope           TEXT NOT NULL DEFAULT 'project',
  conversation_id TEXT,
  goal            TEXT NOT NULL,
  status          TEXT NOT NULL,              -- pending/running/waiting_confirm/done/failed/cancelled
  trust_scope     TEXT NOT NULL DEFAULT 'none',  -- none | write
  steps           INTEGER NOT NULL DEFAULT 0,
  mode            TEXT NOT NULL DEFAULT 'native', -- native | react
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  error           TEXT,
  created_at      TEXT NOT NULL,
  finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_task_project
  ON agent_task (project_id, created_at DESC);

-- 步骤（一次工具调用 = 一步）
CREATE TABLE IF NOT EXISTS agent_step (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  tool       TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT 'read',   -- read/write/config/delete，展示用标签
  arguments  TEXT NOT NULL,                  -- JSON
  result     TEXT,                           -- JSON 摘要（长文本截断）
  status     TEXT NOT NULL,                  -- running/success/failed/skipped
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_step_task ON agent_step (task_id, seq);

-- 改动快照：任务级撤销的依据（章节正文仍复用 chapter_version）
CREATE TABLE IF NOT EXISTS agent_change (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL,
  entity     TEXT NOT NULL,                   -- chapter | outline | world | character
  entity_id  TEXT NOT NULL,
  before     TEXT NOT NULL,                   -- JSON 快照
  after      TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_change_task ON agent_change (task_id);

-- 线索板：每个项目一块自由画布，整份画布文档以 JSON 存储，便于整体读写与后续扩展字段
CREATE TABLE IF NOT EXISTS clue_board (
  project_id TEXT PRIMARY KEY,
  document   TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 资料库：独立于作品的全局 Markdown 笔记；deleted_at 非空表示在回收站
CREATE TABLE IF NOT EXISTS library_folder (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS library_note (
  id         TEXT PRIMARY KEY,
  folder_id  TEXT NOT NULL DEFAULT '',
  title      TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '',
  pinned     INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_library_note_list
  ON library_note (deleted_at, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_library_note_folder
  ON library_note (folder_id);

-- 知识图谱：人物 / 势力 / 地点 / 物品 / 事件 / 线索 / 设定 节点及其有向关系
CREATE TABLE IF NOT EXISTS kg_node (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'concept',
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_id   TEXT NOT NULL DEFAULT '',     -- 同步自角色 / 世界观时记录来源 id，空串表示手工或 AI 创建
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kg_node_project ON kg_node (project_id);

CREATE TABLE IF NOT EXISTS kg_edge (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  source_id   TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  relation    TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kg_edge_project ON kg_edge (project_id);
`

// 内置文风/技巧种子：固定 UUID + INSERT OR IGNORE，保证升级幂等
// （内置条目在业务层可编辑、不可删除，见 prompt-block.repo.ts）
const SEEDS = `
INSERT OR IGNORE INTO style_preset (id, name, description, prompt, builtin, sort_order) VALUES
  ('00000000-0000-4000-8000-000000000001', '平实利落', '短句推进，克制准确', '语言简洁准确，多用短句，少形容词堆砌，叙事直接推进，不绕弯子。', 1, 0),
  ('00000000-0000-4000-8000-000000000002', '细腻抒情', '注重心理与环境描写', '笔触细腻，注重心理与环境描写，允许适度抒情但不矫饰，情绪藏在细节里。', 1, 1),
  ('00000000-0000-4000-8000-000000000003', '冷硬悬疑', '克制叙述，留白释放信息', '冷静克制的叙述口吻，信息有保留地释放，营造紧张与不确定感，避免直白解释。', 1, 2),
  ('00000000-0000-4000-8000-000000000004', '轻松幽默', '诙谐吐槽，不破剧情张力', '语调轻松诙谐，允许吐槽与俏皮比喻，但不破坏剧情张力，严肃场景收敛。', 1, 3);

INSERT OR IGNORE INTO skill (id, name, description, prompt, builtin, sort_order) VALUES
  ('00000000-0000-4000-8000-000000000101', '对话自然', '口语化、有角色区分度', '写对话时口语化、有个性区分度，避免书面腔；不同角色的语气、用词习惯要有差异。', 1, 0),
  ('00000000-0000-4000-8000-000000000102', '画面感', '具体动作与环境细节', '多用具体动作、环境细节与五感描写，少用抽象总结性语句，让读者“看见”场景。', 1, 1),
  ('00000000-0000-4000-8000-000000000103', '情绪铺垫', '爆发前先蓄势', '关键情绪爆发前先铺垫细节与小事，避免直白宣告情绪，让情绪有来处。', 1, 2),
  ('00000000-0000-4000-8000-000000000104', '钩子结尾', '章末留悬念', '章末留下悬念或反转钩子，驱动读者继续阅读，但避免生硬的“欲知后事”式断章。', 1, 3),
  ('00000000-0000-4000-8000-000000000105', '打斗场面', '节奏与攻防逻辑', '战斗描写注重节奏与空间感，短句加快节奏，交代攻防逻辑与代价，而非罗列招式名。', 1, 4),
  ('00000000-0000-4000-8000-000000000106', '去 AI 腔', '避免套路化表达', '避免“仿佛在诉说”“空气中弥漫着”“不禁”等套路化表达与过度排比，用平实自然的语言。', 1, 5);
`

// 历史种子把内置技巧 id 的尾段写成了 11 位（不符合 UUID 规范），这里记录旧 id 与修正后 id 的映射，
// 供旧库就地改写，避免补种后新旧 id 并存出现重复的内置技巧。
const LEGACY_BUILTIN_SKILL_IDS: readonly (readonly [legacyId: string, id: string])[] = [
  ['00000000-0000-4000-8000-00000000101', '00000000-0000-4000-8000-000000000101'],
  ['00000000-0000-4000-8000-00000000102', '00000000-0000-4000-8000-000000000102'],
  ['00000000-0000-4000-8000-00000000103', '00000000-0000-4000-8000-000000000103'],
  ['00000000-0000-4000-8000-00000000104', '00000000-0000-4000-8000-000000000104'],
  ['00000000-0000-4000-8000-00000000105', '00000000-0000-4000-8000-000000000105'],
  ['00000000-0000-4000-8000-00000000106', '00000000-0000-4000-8000-000000000106']
]

/** 获取（并按需初始化）SQLite 单例连接 */
export function getDatabase(): Database.Database {
  if (db) return db
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  db = new Database(join(dir, 'easywrite.db'))
  db.pragma('journal_mode = WAL')
  db.exec(SCHEMA)
  // 先修正历史种子的非法 id，再补种，避免旧库出现两条重复的内置技巧
  migrateBuiltinSkillIds(db)
  db.exec(SEEDS)
  seedCharacterNamingSkill(db)
  // 幂等迁移：CREATE TABLE IF NOT EXISTS 不会给已存在的表补列，旧库需手动补列
  ensureColumn(db, 'outline_node', 'chapter_id', 'TEXT')
  ensureColumn(db, 'agent_step', 'category', "TEXT NOT NULL DEFAULT 'read'")
  ensureColumn(db, 'project', 'cover_path', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'project', 'target_words', 'INTEGER NOT NULL DEFAULT 0')
  // 模型配置名称：旧库补列后为空串，由 mapper 回退为模型名
  ensureColumn(db, 'model_config', 'name', "TEXT NOT NULL DEFAULT ''")
  // 文风改为项目属性：同一项目统一使用一种文风
  ensureColumn(db, 'project', 'style_preset_id', "TEXT NOT NULL DEFAULT ''")
  // 项目默认写作技巧（JSON 数组）：Agent 可批量应用，生成时作为未显式指定技巧的回退
  ensureColumn(db, 'project', 'skill_ids', "TEXT NOT NULL DEFAULT '[]'")
  // 会话归档：归档后从历史列表隐藏，可在设置 → 存储管理中查看与彻底删除。
  // 索引必须放在补列之后创建，否则旧库（无 archived_at 列）会在执行 SCHEMA 时报错
  ensureColumn(db, 'conversation', 'archived_at', 'TEXT')
  // 会话域：旧库的会话一律归为 project 域，全局会话（创作向导）由新版本写入
  ensureColumn(db, 'conversation', 'scope', "TEXT NOT NULL DEFAULT 'project'")
  ensureColumn(db, 'agent_task', 'scope', "TEXT NOT NULL DEFAULT 'project'")
  // 引用原文：用户消息随存选区片段，历史回看时可悬停查看完整内容。
  // 列名避开 SQL 保留字 references（否则 INSERT 的列名会被当成外键语法）
  ensureColumn(db, 'message', 'reference_snippets', 'TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_conversation_archived ON conversation (archived_at DESC)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_conversation_scope ON conversation (scope, updated_at DESC)')
  migrateChapterWordCount(db)
  return db
}

/**
 * 补种「角色起名」技巧（后加的种子，老库的 SEEDS 里没有）。
 * 用参数化插入而不是写进 SEEDS：文案里有大量中文标点与引号，走参数更安全。
 */
function seedCharacterNamingSkill(db: Database.Database): void {
  db.prepare(
    `INSERT OR IGNORE INTO skill (id, name, description, prompt, builtin, sort_order)
     VALUES (?, ?, ?, ?, 1, ?)`
  ).run(
    CHARACTER_NAMING_SKILL_ID,
    CHARACTER_NAMING_SKILL_NAME,
    CHARACTER_NAMING_SKILL_DESCRIPTION,
    CHARACTER_NAMING_SKILL_PROMPT,
    6
  )
}

/**
 * 修正旧库中内置技巧的非法 id：直接改写主键而不是新增记录。
 * 若目标 id 已存在（说明此前已用新 id 补种过），则旧行属于重复数据，删除即可。
 * skill 的 id 没有被其他表外键引用，改主键不会破坏关联。
 */
function migrateBuiltinSkillIds(db: Database.Database): void {
  const findBySkillId = db.prepare('SELECT 1 FROM skill WHERE id = ? AND builtin = 1')
  const updateSkillId = db.prepare('UPDATE skill SET id = ? WHERE id = ? AND builtin = 1')
  const deleteSkill = db.prepare('DELETE FROM skill WHERE id = ? AND builtin = 1')

  const migrate = db.transaction(() => {
    for (const [legacyId, id] of LEGACY_BUILTIN_SKILL_IDS) {
      if (!findBySkillId.get(legacyId)) continue
      if (findBySkillId.get(id)) {
        deleteSkill.run(legacyId)
        continue
      }
      updateSkillId.run(id, legacyId)
    }
  })
  migrate()
}

/** 幂等补列：列不存在时执行 ALTER TABLE ADD COLUMN，返回是否新添加了该列 */
function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  definition: string
): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  if (columns.some((col) => col.name === column)) return false
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  return true
}

/** 为旧数据库补充 chapter.word_count 列，并从磁盘章节正文回填历史字数 */
function migrateChapterWordCount(db: Database.Database): void {
  const added = ensureColumn(db, 'chapter', 'word_count', 'INTEGER NOT NULL DEFAULT 0')
  if (!added) return

  const rows = db.prepare('SELECT id, project_id FROM chapter').all() as {
    id: string
    project_id: string
  }[]
  const update = db.prepare('UPDATE chapter SET word_count = ? WHERE id = ?')
  const backfill = db.transaction(() => {
    for (const row of rows) {
      const words = countWords(readChapterContent(row.project_id, row.id))
      update.run(words, row.id)
    }
  })
  backfill()
}

/** 关闭数据库连接（应用退出时调用） */
export function closeDatabase(): void {
  db?.close()
  db = null
}
