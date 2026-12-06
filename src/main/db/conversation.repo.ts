import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type {
  Conversation,
  ConversationMessage,
  ConversationMessageRole,
  ConversationToolCall,
  ConversationToolResult
} from '@shared/types'
import { parseJSON, stringifyJSON } from '@shared/utils'

// Agent 会话与消息的持久化：会话记录归属项目，消息保留角色、工具调用与结果摘要，
// 刷新或切换会话后可据此还原时间线（步骤明细仍在 agent_step，二者按任务关联）。

interface ConversationRow {
  id: string
  project_id: string
  title: string
  created_at: string
  updated_at: string
}

interface MessageRow {
  id: string
  conversation_id: string
  role: string
  content: string
  tool_calls: string | null
  tool_results: string | null
  created_at: string
}

/** 会话标题取首条用户输入的前若干字，避免列表里全是「新对话」 */
const TITLE_MAX = 24

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at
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
    createdAt: row.created_at
  }
}

/** 由用户输入生成会话标题：去空白、截断，空输入回退「新对话」 */
export function deriveConversationTitle(goal: string): string {
  const text = goal.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, TITLE_MAX) : '新对话'
}

export function createConversation(input: { projectId: string; title?: string }): Conversation {
  const now = new Date().toISOString()
  const row: ConversationRow = {
    id: randomUUID(),
    project_id: input.projectId,
    title: input.title || '新对话',
    created_at: now,
    updated_at: now
  }
  getDatabase()
    .prepare(
      `INSERT INTO conversation (id, project_id, title, created_at, updated_at)
       VALUES (@id, @project_id, @title, @created_at, @updated_at)`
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

/** 列出项目的会话（最近更新在前），供面板切换 */
export function listConversations(projectId: string): Conversation[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM conversation WHERE project_id = ? ORDER BY updated_at DESC')
    .all(projectId) as ConversationRow[]
  return rows.map(toConversation)
}

/** 追加一条消息，并同步刷新会话的 updated_at（列表按最近活跃排序） */
export function appendMessage(input: {
  conversationId: string
  role: ConversationMessageRole
  content: string
  toolCalls?: ConversationToolCall[] | null
  toolResults?: ConversationToolResult[] | null
}): ConversationMessage {
  const now = new Date().toISOString()
  const row: MessageRow = {
    id: randomUUID(),
    conversation_id: input.conversationId,
    role: input.role,
    content: input.content,
    tool_calls: input.toolCalls?.length ? stringifyJSON(input.toolCalls) : null,
    tool_results: input.toolResults?.length ? stringifyJSON(input.toolResults) : null,
    created_at: now
  }
  const db = getDatabase()
  db.prepare(
    `INSERT INTO message (id, conversation_id, role, content, tool_calls, tool_results, created_at)
     VALUES (@id, @conversation_id, @role, @content, @tool_calls, @tool_results, @created_at)`
  ).run(row)
  db.prepare('UPDATE conversation SET updated_at = ? WHERE id = ?').run(now, input.conversationId)
  return toMessage(row)
}

/** 按时间顺序读取会话消息 */
export function listMessages(conversationId: string): ConversationMessage[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM message WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(conversationId) as MessageRow[]
  return rows.map(toMessage)
}
