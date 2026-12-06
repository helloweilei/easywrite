import { randomUUID } from 'node:crypto'
import { getDatabase } from './index'
import type {
  AgentStep,
  AgentStepStatus,
  AgentToolCategory,
  AgentTask,
  AgentTaskStatus,
  AgentTrustScope,
  ConversationScope
} from '@shared/types'
import { parseJSON, stringifyJSON } from '@shared/utils'

// Agent 任务的持久化：task 记录任务生命周期，step 记录每次工具调用（审计依据），
// change 记录写操作前后快照（任务级撤销依据）。数据库行 snake_case 与领域对象 camelCase 显式转换。

interface AgentTaskRow {
  id: string
  project_id: string
  scope: string
  conversation_id: string | null
  goal: string
  status: string
  trust_scope: string
  steps: number
  mode: string
  input_tokens: number
  output_tokens: number
  error: string | null
  created_at: string
  finished_at: string | null
}

interface AgentStepRow {
  id: string
  task_id: string
  seq: number
  tool: string
  category: string | null
  arguments: string
  result: string | null
  status: string
  started_at: string
  finished_at: string | null
}

/** 数据库行（snake_case）-> 领域对象（camelCase） */
function toTask(row: AgentTaskRow): AgentTask {
  return {
    id: row.id,
    scope: row.scope as ConversationScope,
    // 全局任务库里存空串，领域层统一用 null 表示「不属于任何作品」
    projectId: row.project_id || null,
    conversationId: row.conversation_id,
    goal: row.goal,
    status: row.status as AgentTaskStatus,
    trustScope: row.trust_scope as AgentTrustScope,
    steps: row.steps,
    mode: row.mode as AgentTask['mode'],
    error: row.error,
    createdAt: row.created_at,
    finishedAt: row.finished_at
  }
}

function toStep(row: AgentStepRow): AgentStep {
  return {
    id: row.id,
    taskId: row.task_id,
    seq: row.seq,
    tool: row.tool,
    category: (row.category as AgentToolCategory) || 'read',
    arguments: parseJSON<Record<string, unknown>>(row.arguments) ?? {},
    result: row.result,
    status: row.status as AgentStepStatus,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  }
}

function getTaskRow(taskId: string): AgentTaskRow {
  const row = getDatabase().prepare('SELECT * FROM agent_task WHERE id = ?').get(taskId) as
    | AgentTaskRow
    | undefined
  if (!row) throw new Error('任务不存在或已被清理')
  return row
}

/** 新建任务：初始状态 running，mode 由协议层在首次调用模型后回写 */
export function createTask(input: {
  scope: ConversationScope
  projectId?: string | null
  goal: string
  conversationId?: string | null
}): AgentTask {
  if (input.scope === 'project' && !input.projectId) throw new Error('项目任务缺少作品归属')
  const now = new Date().toISOString()
  const row: AgentTaskRow = {
    id: randomUUID(),
    // 全局任务没有作品，project_id 存空串以满足列的非空约束
    project_id: input.scope === 'project' ? (input.projectId ?? '') : '',
    scope: input.scope,
    conversation_id: input.conversationId ?? null,
    goal: input.goal,
    status: 'running',
    trust_scope: 'none',
    steps: 0,
    mode: 'native',
    input_tokens: 0,
    output_tokens: 0,
    error: null,
    created_at: now,
    finished_at: null
  }
  getDatabase()
    .prepare(
      `INSERT INTO agent_task
       (id, project_id, scope, conversation_id, goal, status, trust_scope, steps, mode, input_tokens, output_tokens, error, created_at, finished_at)
       VALUES (@id, @project_id, @scope, @conversation_id, @goal, @status, @trust_scope, @steps, @mode, @input_tokens, @output_tokens, @error, @created_at, @finished_at)`
    )
    .run(row)
  return toTask(row)
}

export function getTask(taskId: string): AgentTask {
  return toTask(getTaskRow(taskId))
}

/** 列出某项目的全部任务（按创建时间倒序，供面板回看）；全局任务不属于任何作品 */
export function listTasks(projectId: string): AgentTask[] {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM agent_task
       WHERE scope = 'project' AND project_id = ?
       ORDER BY created_at DESC`
    )
    .all(projectId) as AgentTaskRow[]
  return rows.map(toTask)
}

/** 更新任务状态与累计步数（运行中高频调用，合并为单条 SQL 减少写放大） */
export function updateTask(
  taskId: string,
  patch: {
    status?: AgentTaskStatus
    trustScope?: AgentTrustScope
    steps?: number
    mode?: AgentTask['mode']
    error?: string | null
    finishedAt?: string | null
  }
): AgentTask {
  const row = getTaskRow(taskId)
  const next: AgentTaskRow = {
    ...row,
    status: patch.status ?? row.status,
    trust_scope: patch.trustScope ?? row.trust_scope,
    steps: patch.steps ?? row.steps,
    mode: patch.mode ?? row.mode,
    error: patch.error === undefined ? row.error : patch.error,
    finished_at: patch.finishedAt === undefined ? row.finished_at : patch.finishedAt
  }
  getDatabase()
    .prepare(
      `UPDATE agent_task
       SET status = @status, trust_scope = @trust_scope, steps = @steps, mode = @mode, error = @error, finished_at = @finished_at
       WHERE id = @id`
    )
    .run(next)
  return toTask(next)
}

/** 新增一步（工具调用开始），返回领域对象供事件广播 */
export function createStep(input: {
  taskId: string
  seq: number
  tool: string
  category: AgentToolCategory
  args: Record<string, unknown>
}): AgentStep {
  const now = new Date().toISOString()
  const row: AgentStepRow = {
    id: randomUUID(),
    task_id: input.taskId,
    seq: input.seq,
    tool: input.tool,
    category: input.category,
    arguments: stringifyJSON(input.args),
    result: null,
    status: 'running',
    started_at: now,
    finished_at: null
  }
  getDatabase()
    .prepare(
      `INSERT INTO agent_step (id, task_id, seq, tool, category, arguments, result, status, started_at, finished_at)
       VALUES (@id, @task_id, @seq, @tool, @category, @arguments, @result, @status, @started_at, @finished_at)`
    )
    .run(row)
  return toStep(row)
}

/** 回写步骤结果与状态（成功 / 失败 / 跳过） */
export function finishStep(stepId: string, result: string | null, status: AgentStepStatus): AgentStep {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM agent_step WHERE id = ?').get(stepId) as
    | AgentStepRow
    | undefined
  if (!row) throw new Error('步骤不存在')
  db.prepare('UPDATE agent_step SET result = ?, status = ?, finished_at = ? WHERE id = ?').run(
    result,
    status,
    new Date().toISOString(),
    stepId
  )
  return toStep(db.prepare('SELECT * FROM agent_step WHERE id = ?').get(stepId) as AgentStepRow)
}

/** 列出任务的全部步骤（按 seq 升序，供面板展示进度） */
export function listSteps(taskId: string): AgentStep[] {
  const rows = getDatabase()
    .prepare('SELECT * FROM agent_step WHERE task_id = ? ORDER BY seq ASC')
    .all(taskId) as AgentStepRow[]
  return rows.map(toStep)
}

/** 记录一次写操作的前后快照，供任务级撤销逆序恢复 */
export function recordChange(input: {
  taskId: string
  entity: 'chapter' | 'outline' | 'world' | 'character' | 'style' | 'skill'
  entityId: string
  before: string
  after: string
}): void {
  getDatabase()
    .prepare(
      `INSERT INTO agent_change (id, task_id, entity, entity_id, before, after, created_at)
       VALUES (@id, @task_id, @entity, @entity_id, @before, @after, @created_at)`
    )
    .run({
      id: randomUUID(),
      task_id: input.taskId,
      entity: input.entity,
      entity_id: input.entityId,
      before: input.before,
      after: input.after,
      created_at: new Date().toISOString()
    })
}
