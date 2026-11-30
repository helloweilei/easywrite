# EasyWrite — 阶段 3：Agent 化与工具调用（设计）

> 目标：从「生成器」升级为「可执行动作的协作 Agent」，核心能力是**对当前书籍做针对性调整与扩展**（可精确到章节 / 段落 / 选区 / 大纲节点），而非泛泛聊天。
>
> 本文件是阶段 3 的实施依据，实现顺序、数据结构、协议与验收标准均以此为准。

---

## 1. 范围与决策

### 1.1 已确认的三项决策

| 决策 | 落地方案 |
|---|---|
| 提供「单次任务内信任」 | `agent_task.trust_scope`：默认 `none`；确认卡提供「本任务内信任写入」→ 置为 `write`，后续 `risk=write` 的步骤跳过确认；`risk=delete` **始终**确认；任务结束即失效 |
| 暂不支持多章批量 | 目标解析一次只产出单个 `chapterId`，工具入参不含章节数组；「改写前三章」这类需求由用户拆成多次任务 |
| 多模型分配后移 | 阶段 3 统一使用 `getActiveModel()`；`model_config` 增加 task 维度推迟到阶段 5 |

### 1.2 明确不做（防范围蔓延）

- 多章批量任务的编排
- 多模型 / 按任务分配模型
- 向量检索（RAG）与长期记忆库
- 富文本 diff（首期只做段落级纯文本对比）
- Agent 自主从零新建整本书（仍走「一键托管」流水线）

### 1.3 与现有能力的关系

| 现有能力 | 复用方式 |
|---|---|
| `chapter` / `outline_node` / `world_section` / `characters` 仓储 | 工具 handler 直接调用，不新增写入路径 |
| `rewrite-range.ts`（`normalizeSelection` / `sliceTarget` / `applyRewrite`） | `chapter.replace_range` / `rewrite_range` 的算法基础，保证与手动改写一致 |
| `chapter_version`（pre-ai / ai / manual / restore） | 章节正文的任务级撤销依据 |
| `runStream`（AbortController + delta/done/error） | Agent 执行步骤的流式与取消范式 |
| `pipeline/auto.ts` 阶段化 + 进度事件 | Agent 计划-执行循环的骨架参照 |
| `buildContext` + `GenerationOptions(stylePresetId, skillIds, context)` | 工具可携带的文风 / 技能 / 上下文选项 |
| `ConfirmDialog` + 版本历史 UI | 确认卡与撤销入口的交互参照 |

---

## 2. 数据模型

新增 5 张表。SQLite 建表语句追加到 `src/main/db/index.ts` 的 `SCHEMA`（全部 `IF NOT EXISTS`，幂等）。

```sql
-- 会话
CREATE TABLE IF NOT EXISTS conversation (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '新对话',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversation_project
  ON conversation (project_id, updated_at DESC);

-- 消息（含工具调用与工具结果，便于回看与重放）
CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,              -- user / assistant / tool
  content TEXT NOT NULL DEFAULT '',
  tool_calls TEXT,                 -- JSON: [{ id, name, arguments }]
  tool_results TEXT,               -- JSON: [{ toolCallId, ok, summary }]
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_conversation
  ON message (conversation_id, created_at);

-- 任务（一次用户指令 = 一个任务）
CREATE TABLE IF NOT EXISTS agent_task (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  conversation_id TEXT,
  goal TEXT NOT NULL,
  status TEXT NOT NULL,            -- pending/running/waiting_confirm/done/failed/cancelled
  trust_scope TEXT NOT NULL DEFAULT 'none',  -- none | write
  steps INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_task_project
  ON agent_task (project_id, created_at DESC);

-- 步骤（一次工具调用 = 一步）
CREATE TABLE IF NOT EXISTS agent_step (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  tool TEXT NOT NULL,
  arguments TEXT NOT NULL,         -- JSON
  result TEXT,                     -- JSON 摘要（长文本截断）
  status TEXT NOT NULL,            -- running/success/failed/skipped
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_step_task ON agent_step (task_id, seq);

-- 改动快照：任务级撤销的依据（章节正文仍复用 chapter_version）
CREATE TABLE IF NOT EXISTS agent_change (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  entity TEXT NOT NULL,            -- chapter | outline | world | character
  entity_id TEXT NOT NULL,
  before TEXT NOT NULL,            -- JSON 快照
  after TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_change_task ON agent_change (task_id);
```

### 2.1 领域类型（`src/shared/types.ts`）

```ts
export type AgentTaskStatus =
  | 'pending'
  | 'running'
  | 'waiting-confirm'
  | 'done'
  | 'failed'
  | 'cancelled'

/** 任务级信任范围：none = 每次确认；write = 本任务内的写入自动应用（删除仍确认） */
export type AgentTrustScope = 'none' | 'write'

export type AgentToolRisk = 'read' | 'write' | 'delete'

export interface AgentTask {
  id: string
  projectId: string
  conversationId: string | null
  goal: string
  status: AgentTaskStatus
  trustScope: AgentTrustScope
  steps: number
  error: string | null
  createdAt: string
  finishedAt: string | null
}

export interface AgentStep {
  id: string
  taskId: string
  seq: number
  tool: string
  arguments: Record<string, unknown>
  result: string | null
  status: 'running' | 'success' | 'failed' | 'skipped'
  startedAt: string
  finishedAt: string | null
}
```

---

## 3. 事件与确认协议

### 3.1 广播事件（`IPC_EVENTS`）

```ts
agentDelta: 'agent:delta',    // { taskId, delta }                     助手文字流
agentStep: 'agent:step',      // { taskId, step }                      步骤状态变化
agentTask: 'agent:task',      // { taskId, status, steps, error? }     任务状态变化
agentConfirm: 'agent:confirm' // { taskId, stepId, tool, risk, preview } 等待确认
```

`preview` 结构（确认卡渲染依据）：

```ts
export interface AgentChangePreview {
  entity: 'chapter' | 'outline' | 'world' | 'character'
  entityId: string
  /** 展示用标题，如「第 3 章 · 第 2 段」 */
  label: string
  before: string
  after: string
  /** 段落级 diff：added / removed / context 行 */
  diff: { type: 'added' | 'removed' | 'context'; text: string }[]
}
```

### 3.2 请求通道（`IPC_CHANNELS.agent`）

```ts
agent: {
  send: 'agent:send',                  // { projectId, conversationId?, goal, targets? }
  stop: 'agent:stop',                  // { taskId }
  confirm: 'agent:confirm',            // { taskId, stepId, decision }
  conversations: 'agent:conversations',// { projectId }
  messages: 'agent:messages',          // { conversationId }
  task: 'agent:task'                   // { taskId } 回看任务与步骤
}
```

```ts
export type AgentConfirmDecision = 'apply' | 'reject' | 'trust'
```

- `apply`：仅本次应用
- `reject`：跳过该步，模型收到「用户拒绝」的观察结果并调整计划
- `trust`：应用并把任务 `trust_scope` 置为 `write`

### 3.3 信任策略

```
risk=read   → 直接执行
risk=write  → trust_scope=write ? 执行 : 请求确认
risk=delete → 始终请求确认（不受信任影响）
```

任务结束时 `trust_scope` 随任务记录保存，不跨任务生效。

---

## 4. 工具层

### 4.1 工具接口（`src/main/agent/registry.ts`）

```ts
export interface AgentToolContext {
  projectId: string
  taskId: string
  /** 记录改动快照，供任务级撤销 */
  recordChange: (change: {
    entity: 'chapter' | 'outline' | 'world' | 'character'
    entityId: string
    before: string
    after: string
  }) => void
}

export interface AgentTool<Input> {
  name: string
  description: string
  inputSchema: z.ZodType<Input>
  risk: AgentToolRisk
  /** 写操作返回确认卡所需的前后对比；读操作不实现 */
  preview?: (input: Input, ctx: AgentToolContext) => Promise<AgentChangePreview>
  run: (input: Input, ctx: AgentToolContext) => Promise<unknown>
}
```

约定：

- 入参一律 zod 校验，校验失败直接把错误文本回给模型（让其自我修正）
- 返回值摘要化：正文截断为前后各 400 字，避免上下文膨胀
- 写工具必须调用 `ctx.recordChange`；章节正文同时依赖 `chapter_version` 快照

### 4.2 工具清单

| 分类 | 工具 | 关键入参 | 风险 | 迭代 |
|---|---|---|---|---|
| 读 | `book.overview` | — | read | 1 |
| 读 | `chapter.list` | — | read | 1 |
| 读 | `chapter.read` | `chapterId`, `offset?`, `limit?` | read | 1 |
| 读 | `chapter.search` | `query`, `chapterId?`, `limit?` | read | 1 |
| 读 | `outline.get` | — | read | 1 |
| 读 | `outline.read_node` | `nodeId` | read | 1 |
| 读 | `world.list` | `keyword?` | read | 1 |
| 读 | `character.list` | `keyword?` | read | 1 |
| 写 | `chapter.replace_range` | `chapterId`, `range{start,end}`, `text`, `fingerprint` | write | 2 |
| 写 | `chapter.append` | `chapterId`, `text`, `fingerprint` | write | 2 |
| 写 | `chapter.rewrite_range` | `chapterId`, `range`, `instruction`, `fingerprint` | write | 2 |
| 写 | `chapter.create` | `title` | write | 3 |
| 写 | `chapter.rename` | `chapterId`, `title` | write | 3 |
| 写 | `outline.upsert_node` | `nodeId?`, `parentId?`, `type`, `title`, `content?` | write | 3 |
| 写 | `outline.move_node` | `nodeId`, `parentId`, `index` | write | 3 |
| 写 | `world.upsert` | `sectionId?`, `title`, `content` | write | 3 |
| 写 | `character.upsert` | `characterId?`, `name`, `profile` | write | 3 |
| 配置 | `skill.apply` | `skillIds` | write | 3 |
| 配置 | `style.set` | `stylePresetId` | write | 3 |
| 删除 | `chapter.delete` | `chapterId` | delete | 4 |
| 删除 | `outline.delete` | `nodeId` | delete | 4 |

### 4.3 核心工具入参定义

```ts
/** 精确区间替换：正文调整的主力工具 */
export const chapterReplaceRangeSchema = z.object({
  chapterId: z.string().min(1),
  range: z.object({
    start: z.number().int().min(0),
    end: z.number().int().min(0)
  }),
  text: z.string().min(1).max(20000),
  /** 读取正文时返回的指纹，写入前校验，防止期间用户改动导致偏移错位 */
  fingerprint: z.string().min(8).max(64),
  reason: z.string().max(200).optional()
})

export const chapterRewriteRangeSchema = z.object({
  chapterId: z.string().min(1),
  range: z.object({ start: z.number().int().min(0), end: z.number().int().min(0) }),
  instruction: z.string().min(2).max(300),
  fingerprint: z.string().min(8).max(64)
})

export const chapterSearchSchema = z.object({
  query: z.string().min(1).max(100),
  chapterId: z.string().optional(),
  limit: z.number().int().min(1).max(20).default(10)
})
```

`chapter.rewrite_range` 内部复用 `sliceTarget` + 改写提示词 + `applyRewrite`，与手动「改写选中段落」完全同源。

---

## 5. 定位与引用

### 5.1 引用语法

| 语法 | 目标 | 说明 |
|---|---|---|
| `@第3章` / `@3` | chapter | 按序号或标题定位 |
| `@选中` | range | 取编辑器当前锁定选区 |
| `@第3章第2段` | paragraph | 段落区间 |
| `@卷1` | volume | 大纲卷节点 |
| `@节点:<id>` | node | 直接指定大纲节点 |

### 5.2 类型与解析

```ts
export interface AgentTarget {
  kind: 'chapter' | 'range' | 'paragraph' | 'volume' | 'node'
  chapterId?: string
  nodeId?: string
  start?: number
  end?: number
  /** 内容指纹，写入前校验漂移 */
  fingerprint?: string
}

/** 纯函数：把用户输入里的 @ 引用解析成结构化目标（可单测） */
export function parseAgentTargets(text: string, book: BookSnapshot): AgentTarget[]
```

### 5.3 定位规则

- 段落切分：`content.split(/\n{2,}/)`，索引从 1 开始
- 指纹算法：段落（或区间）去空白后取 `sha1` 前 8 位，附长度，形如 `a1b2c3d4:128`
- 写入前校验：指纹不符 → 该步失败，回给模型「正文已被修改，请重新读取章节」

---

## 6. 运行时

`src/main/agent/runtime.ts` 负责一个任务的完整生命周期：

```
用户目标 + targets
  → 装配系统提示（角色/文风/技能/上下文摘要/工具说明/信任范围）
  → 循环：
      调用模型（tools 优先，失败降级 JSON ReAct）
      解析 tool_calls
      逐个执行：
        read  → 直接执行
        write → trust_scope=write ? 执行 : 广播 agent:confirm 并挂起
        delete→ 广播 agent:confirm 并挂起
      把结果摘要写回消息，进入下一轮
  → 无 tool_calls 且模型给出结束语 → done
```

约束：

- 默认最多 12 步；单步超时 120s；任务级 token 上限（默认 80k，可配）
- `AgentTaskRegistry` 维护 `taskId → AbortController`，`agent.stop` 中止
- 同一章节的写入串行化：`chapterWriteLocks`（与手动「生成」互斥）

### 6.1 协议适配（`src/main/agent/protocol.ts`）

- 扩展 `llm/client.ts`：新增 `streamChatWithTools`，解析 `delta.tool_calls`（分片拼接 `arguments`），支持 `role: 'tool'` 消息与 `tool_choice`
- 端点不支持 tools（HTTP 400 / 无 tool_calls 且响应含拒绝文案）时，降级为 JSON ReAct 文本协议：

```
可用工具：<name: schema 摘要>
请输出 JSON：{"thought":"...","tool":"chapter.search","arguments":{...}}
或 {"thought":"...","final":"给用户的答复"}
```

降级状态记录在任务上，UI 标注「当前模型不支持原生工具调用，已使用兼容模式」。

---

## 7. 上下文预算

`src/main/agent/context.ts`：

- 系统提示常驻：书名、简介、文风/技能摘要、工具清单、信任策略
- 章节正文**不**预注入，由 `chapter.read` / `chapter.search` 按需取
- 前情摘要只注入最近 3 章的 `summary`
- 每步工具结果截断（正文前后各 400 字），完整内容落库在 `agent_step.result`

原则：**摘要优先，正文按需**，避免多步循环把全书反复塞进上下文。

---

## 8. 渲染层

```
src/renderer/src/features/agent/
  AgentPanel.tsx        # 右侧可折叠面板（任意视图唤起，可全屏）
  AgentComposer.tsx     # 输入框 + @ 引用选择器 + 选区拖入
  ToolCallCard.tsx      # 工具名 / 参数摘要 / 状态 / 展开结果
  ConfirmDiffCard.tsx   # 段落级 before/after diff + [应用][放弃][本任务内信任]
  PlanList.tsx          # 多步任务进度，可中断
  hooks/use-agent-session.ts  # 会话/任务/事件订阅
```

交互要点：

- 写操作确认卡必须展示 diff；`added` 行浅绿、`removed` 行浅红，使用语义令牌
- 应用后自动跳转到目标章节并高亮改动区间（复用现有选区高亮能力）
- 任务失败/取消时保留已完成步骤，允许 `task.undo` 回滚

---

## 9. 安全与治理

| 项 | 方案 |
|---|---|
| 权限 | read 自动；write 依 `trust_scope`；delete 始终确认 |
| 预算 | 12 步 / 单步 120s / 任务 80k tokens |
| 注入防护 | 正文与设定在提示中标记为「引用数据」，不作为指令执行 |
| 审计 | `agent_step` 落库 + 本地日志（参数与结果摘要） |
| 并发 | 章节写入锁，与手动生成互斥；任务间不共享锁 |
| 撤销 | `agent_change` + `chapter_version`，`agent.undo({ taskId })` 逆序恢复 |

---

## 10. 迭代计划

| 迭代 | 范围 | 验收 |
|---|---|---|
| 1 | 协议适配 + 运行时 + 8 个读工具 + 面板骨架 | 对话「第 3 章讲了什么」能读取并展示步骤 |
| 2 | `replace_range` / `append` / `rewrite_range` + 确认卡 + 任务信任 + 写入锁 | 「把第 2 章第 3 段写得更紧张」→ diff → 应用后正文更新 |
| 3 | @引用 + `chapter.search` + 会话/消息持久化 + 大纲/设定写工具 | 「把第 3 章主角人设改得更冷静」跨章节与角色卡 |
| 4 | 删除类工具 + 任务级撤销 + 审计与降级兜底 | 一次任务改 5 处，`task.undo` 全部回滚 |

---

## 11. 测试矩阵

| 层 | 用例 |
|---|---|
| 纯函数 | 引用解析（章节/段落/选区/非法输入）、指纹生成与校验、diff 计算 |
| 工具 | zod 校验边界、`replace_range` 越界与指纹漂移、写入后 summary 更新 |
| 运行时（mock LLM） | 单步、多步、需确认、拒绝后重规划、超步数、取消、降级模式 |
| 信任策略 | `write` 自动应用、`delete` 仍确认、任务结束失效 |
| 集成 | 三个验收场景（见下） |

### 验收场景

1. 「把第 3 章主角人设改得更冷静」→ 读角色 + 读第 3 章 + 改角色卡 + 改正文片段
2. 「第 2 章第 3 段写得更紧张」→ 段落定位 + 区间改写 + diff 确认
3. 「第 4 章太短，扩到 2000 字并保持文风」→ 读章节 + 文风注入 + append/replace + 字数校验

---

## 12. 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| 端点不支持 tools | 高 | 能力探测 + JSON ReAct 降级，任务上标注模式 |
| 多步上下文膨胀 | 中 | 摘要优先 + 工具结果截断 + token 预算 |
| 误改正文 | 高 | 最小区间编辑 + diff 确认 + 任务级撤销 |
| 定位漂移 | 中 | 内容指纹校验 + 失败即中止 |
| 与手动生成冲突 | 中 | 章节写入锁 + 任务互斥 |
| 模型幻觉出不存在的工具/参数 | 中 | zod 校验失败回灌错误文本，限定步数收敛 |
