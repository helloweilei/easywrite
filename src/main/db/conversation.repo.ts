import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type {
  AgentReferenceSnippet,
  ArchivedConversation,
  Conversation,
  ConversationMessage,
  ConversationMessageRole,
  ConversationScope,
  ConversationToolCall,
  ConversationToolResult
} from '@shared/types'
import { parseJSON, stringifyJSON } from '@shared/utils'

// Agent 会话与消息的持久化：会话按「域」归属（项目 / 全局向导），消息保留角色、工具调用与结果摘要，
// 刷新或切换会话后可据此还原时间线（步骤明细仍在 agent_step，二者按任务关联）。
// 全局会话没有作品，project_id 存空串，映射层统一转成 null，避免上层到处判空串。

interface ConversationRow {
  id: string
  project_id: string
  scope: string
  title: string
  created_at: string
  updated_at: string
  archived_at: string | null
}

/** 全局会话在项目名位置展示的占位文案（归档列表用） */
const GLOBAL_PROJECT_LABEL = '全局会话'

interface MessageRow {
  id: string
  conversation_id: string
  role: string
  content: string
  tool_calls: string | null
  tool_results: string | null
  /** 引用原文（列名避开 SQL 保留字 references） */
  reference_snippets: string | null
  created_at: string
}

/** 会话标题取首条用户输入的前若干字，避免列表里全是「新对话」 */
const TITLE_MAX = 24

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    scope: row.scope as ConversationScope,
    // 全局会话库里存空串，领域层统一用 null 表示「不属于任何作品」
    projectId: row.project_id || null,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at
  }
}

function toMessage(row: MessageRow): ConversationMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as ConversationMessageRole,
    content: row.content,
    toolCalls: row.tool_calls ? parseJSON<ConversationToolCall[]>(row.tool_calls) : null,
    toolResults: row.tool_results ? parseJSON<ConversationToolResult[]>(row.tool_results) : null,
    references: row.reference_snippets
      ? parseJSON<AgentReferenceSnippet[]>(row.reference_snippets)
      : null,
    createdAt: row.created_at
  }
}

/** 由用户输入生成会话标题：去空白、截断，空输入回退「新对话」 */
export function deriveConversationTitle(goal: string): string {
  const text = goal.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, TITLE_MAX) : '新对话'
}

export function createConversation(input: {
  scope: ConversationScope
  projectId?: string | null
  title?: string
}): Conversation {
  if (input.scope === 'project' && !input.projectId) throw new Error('项目会话缺少作品归属')
  const now = new Date().toISOString()
  const row: ConversationRow = {
    id: randomUUID(),
    // 全局会话没有作品，project_id 存空串以满足列的非空约束
    project_id: input.scope === 'project' ? (input.projectId ?? '') : '',
    scope: input.scope,
    title: input.title || '新对话',
    created_at: now,
    updated_at: now,
    archived_at: null
  }
  getDatabase()
    .prepare(
      `INSERT INTO conversation (id, project_id, scope, title, created_at, updated_at, archived_at)
       VALUES (@id, @project_id, @scope, @title, @created_at, @updated_at, @archived_at)`
    )
    .run(row)
  return toConversation(row)
}

export function getConversation(conversationId: string): Conversation {
  const row = getDatabase()
    .prepare('SELECT * FROM conversation WHERE id = ?')
    .get(conversationId) as ConversationRow | undefined
  if (!row) throw new Error('会话不存在或已被清理')
  return toConversation(row)
}

/**
 * 列出某一域的会话（最近更新在前，不含已归档），供面板切换。
 * 全局域不按作品过滤；项目域必须给出 projectId，避免把别的作品的会话混进来。
 */
export function listConversations(input: {
  scope: ConversationScope
  projectId?: string | null
}): Conversation[] {
  const db = getDatabase()
  if (input.scope === 'global') {
    const rows = db
      .prepare(
        `SELECT * FROM conversation
         WHERE scope = 'global' AND archived_at IS NULL
         ORDER BY updated_at DESC`
      )
      .all() as ConversationRow[]
    return rows.map(toConversation)
  }
  if (!input.projectId) throw new Error('列出项目会话缺少 projectId')
  const rows = db
    .prepare(
      `SELECT * FROM conversation
       WHERE scope = 'project' AND project_id = ? AND archived_at IS NULL
       ORDER BY updated_at DESC`
    )
    .all(input.projectId) as ConversationRow[]
  return rows.map(toConversation)
}

/**
 * 列出所有域的已归档会话（按归档时间倒序），供设置页存储管理展示。
 * 全局会话没有对应作品，用 LEFT JOIN + 占位名，避免被内连接静默过滤掉。
 */
export function listArchivedConversations(): ArchivedConversation[] {
  const rows = getDatabase()
    .prepare(
      `SELECT c.*, p.name AS project_name
       FROM conversation c
       LEFT JOIN project p ON p.id = c.project_id
       WHERE c.archived_at IS NOT NULL
       ORDER BY c.archived_at DESC`
    )
    .all() as (ConversationRow & { project_name: string | null })[]
  return rows.map((row) => ({
    ...toConversation(row),
    projectName: row.project_name || GLOBAL_PROJECT_LABEL
  }))
}

/**
 * 重命名会话：只更新标题。
 * 刻意不动 updated_at——改个名字不应把会话顶到历史列表最前面。
 */
export function renameConversation(conversationId: string, title: string): Conversation {
  const result = getDatabase()
    .prepare('UPDATE conversation SET title = ? WHERE id = ?')
    .run(title, conversationId)
  if (result.changes === 0) throw new Error('会话不存在或已被清理')
  return getConversation(conversationId)
}

/** 归档会话：归档后不再出现在历史列表，也不能继续打开查看 */
export function archiveConversation(conversationId: string): void {
  const now = new Date().toISOString()
  const result = getDatabase()
    .prepare('UPDATE conversation SET archived_at = ? WHERE id = ? AND archived_at IS NULL')
    .run(now, conversationId)
  if (result.changes === 0) throw new Error('会话不存在或已归档')
}

/**
 * 彻底删除会话及其派生数据（消息、任务、步骤、改动快照）。
 * 表间未建外键，需按依赖顺序手动清理。
 */
export function deleteConversation(conversationId: string): void {
  const db = getDatabase()
  const remove = db.transaction(() => {
    db.prepare('DELETE FROM message WHERE conversation_id = ?').run(conversationId)
    db.prepare(
      `DELETE FROM agent_change
       WHERE task_id IN (SELECT id FROM agent_task WHERE conversation_id = ?)`
    ).run(conversationId)
    db.prepare(
      `DELETE FROM agent_step
       WHERE task_id IN (SELECT id FROM agent_task WHERE conversation_id = ?)`
    ).run(conversationId)
    db.prepare('DELETE FROM agent_task WHERE conversation_id = ?').run(conversationId)
    db.prepare('DELETE FROM conversation WHERE id = ?').run(conversationId)
  })
  remove()
}

/** 一键删除全部已归档会话，返回删除数量 */
export function deleteArchivedConversations(): number {
  const rows = getDatabase()
    .prepare('SELECT id FROM conversation WHERE archived_at IS NOT NULL')
    .all() as { id: string }[]
  const remove = getDatabase().transaction(() => {
    for (const row of rows) deleteConversation(row.id)
  })
  remove()
  return rows.length
}

/** 追加一条消息，并同步刷新会话的 updated_at（列表按最近活跃排序） */
export function appendMessage(input: {
  conversationId: string
  role: ConversationMessageRole
  content: string
  toolCalls?: ConversationToolCall[] | null
  toolResults?: ConversationToolResult[] | null
  references?: AgentReferenceSnippet[] | null
}): ConversationMessage {
  const now = new Date().toISOString()
  const row: MessageRow = {
    id: randomUUID(),
    conversation_id: input.conversationId,
    role: input.role,
    content: input.content,
    tool_calls: input.toolCalls?.length ? stringifyJSON(input.toolCalls) : null,
    tool_results: input.toolResults?.length ? stringifyJSON(input.toolResults) : null,
    reference_snippets: input.references?.length ? stringifyJSON(input.references) : null,
    created_at: now
  }
  const db = getDatabase()
  db.prepare(
    `INSERT INTO message (id, conversation_id, role, content, tool_calls, tool_results, reference_snippets, created_at)
     VALUES (@id, @conversation_id, @role, @content, @tool_calls, @tool_results, @reference_snippets, @created_at)`
  ).run(row)
  db.prepare('UPDATE conversation SET updated_at = ? WHERE id = ?').run(now, input.conversationId)
  return toMessage(row)
}

/**
 * 按时间顺序读取会话消息。
 * 传入 limit 时只取最近 limit 条（续接会话回喂模型时用），返回顺序仍是时间正序。
 */
export function listMessages(conversationId: string, limit?: number): ConversationMessage[] {
  const db = getDatabase()
  if (limit && limit > 0) {
    const rows = db
      .prepare(
        `SELECT * FROM message
         WHERE conversation_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(conversationId, limit) as MessageRow[]
    return rows.reverse().map(toMessage)
  }
  const rows = db
    .prepare('SELECT * FROM message WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(conversationId) as MessageRow[]
  return rows.map(toMessage)
}
