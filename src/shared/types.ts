// 跨进程共享的领域类型：主进程与渲染进程共用，保证单一事实来源。

/** 起步偏好：一键托管 / 自建大纲 / 空白起步 */
export type StartingPoint = 'auto' | 'outline' | 'blank'

/** 作品写作状态：草稿 / 完结 / 废弃 */
export type ProjectStatus = 'draft' | 'completed' | 'abandoned'

export interface Project {
  id: string
  name: string
  synopsis: string
  genre: string[]
  /** 封面图 data URL；空串表示未设置封面 */
  cover: string
  /** 目标字数；0 表示未设定 */
  targetWords: number
  /** 项目统一文风预设 id；空串表示未指定（默认作家口吻） */
  stylePresetId: string
  /** 项目默认写作技巧 id 列表；生成请求未显式指定技巧时使用 */
  skillIds: string[]
  startingPoint: StartingPoint
  status: ProjectStatus
  /** 当前总字数（各章正文字数之和） */
  wordCount: number
  /** 当前章节数 */
  chapterCount: number
  createdAt: string
  updatedAt: string
}

/** 列表页使用的作品摘要字段 */
export type ProjectSummary = Omit<Project, 'createdAt'>

// ---------------- 章节 ----------------

export type ChapterStatus = 'draft' | 'done'

export interface Chapter {
  id: string
  projectId: string
  title: string
  order: number
  /** 本章摘要（用于后续生成的上下文滚动摘要） */
  summary: string
  status: ChapterStatus
  createdAt: string
  updatedAt: string
}

/** 读取单章时连同正文一起返回（正文存文件系统） */
export interface ChapterWithContent extends Chapter {
  content: string
}

/** 新建章节（AI 同时规划大纲）的结果 */
export interface ChapterWithOutlineResult {
  chapterId: string
  /** 大纲节点 id；null 表示细纲未生成（章节仍已创建） */
  nodeId: string | null
  /** 非致命问题（如大纲生成失败）的提示，供界面就地展示 */
  warning: string | null
}

// ---------------- 大纲 ----------------

export type OutlineNodeType = 'root' | 'volume' | 'chapter' | 'beat'

export interface OutlineNode {
  id: string
  projectId: string
  parentId: string | null
  type: OutlineNodeType
  title: string
  /** 细纲内容：核心事件 / 冲突 / 结尾钩子 */
  content: string
  order: number
  /** 关联章节 id；由「生成章节」或流水线建立，正文生成时据此精确取用细纲，避免标题匹配失联 */
  chapterId: string | null
}

// ---------------- 世界观 / 角色 ----------------

export interface WorldSection {
  id: string
  projectId: string
  title: string
  content: string
  order: number
}

export interface Character {
  id: string
  projectId: string
  name: string
  /** 人设描述（Markdown 文本） */
  profile: string
  order: number
}

// ---------------- 章节版本历史 ----------------

/** 版本来源：AI 改写前快照 / AI 产物 / 手动存档 / 回滚前快照 */
export type ChapterVersionSource = 'pre-ai' | 'ai' | 'manual' | 'restore'

export interface ChapterVersion {
  id: string
  chapterId: string
  wordCount: number
  source: ChapterVersionSource
  createdAt: string
}

// ---------------- 文风预设 / 写作技巧 ----------------

export interface StylePreset {
  id: string
  name: string
  description: string
  /** 注入生成任务系统提示的文风指导片段 */
  prompt: string
  isBuiltin: boolean
  order: number
}

export interface Skill {
  id: string
  name: string
  description: string
  /** 注入生成任务系统提示的写作技巧片段 */
  prompt: string
  isBuiltin: boolean
  order: number
}

// ---------------- 上下文注入 ----------------

/**
 * 生成任务的上下文注入配置：null 表示注入全部，数组为空等价于不注入。
 * 由渲染端「上下文面板」勾选产生，主进程按其裁剪装配内容。
 */
export interface ContextConfig {
  worldSectionIds: string[] | null
  characterIds: string[] | null
  includePrevSummary: boolean
}

/**
 * 生成任务的精细控制项（写作技巧 / 上下文注入）。
 * 文风不再随请求下发：它已提升为项目属性，主进程按项目统一读取，保证同项目文风一致。
 */
export interface GenerationOptions {
  skillIds: string[]
  context?: ContextConfig
}

/** 上下文预览：生成某章时实际会注入的内容（供可视化面板勾选） */
export interface ContextPreview {
  worldSections: { id: string; title: string; content: string }[]
  characters: { id: string; name: string; profile: string }[]
  prevSummary: string
  chapterOutline: string
}

// ---------------- 模型配置 ----------------

export interface ModelConfig {
  id: string
  provider: string
  /** 用户为配置指定的名称；未填写时回退为模型名 */
  name: string
  baseUrl: string
  model: string
  temperature: number
  isDefault: boolean
  /** 是否已保存密钥；明文密钥绝不下发到渲染进程 */
  hasApiKey: boolean
}

// ---------------- 流水线进度 ----------------

export type PipelineStage = 'world' | 'characters' | 'outline' | 'chapters' | 'done'

export interface PipelineProgress {
  projectId: string
  stage: PipelineStage
  message: string
  current: number
  total: number
}

/**
 * 所有 IPC 的统一返回结构：渲染进程只面对该结构，失败信息可读、可提示。
 */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

// ---------------- Agent（阶段 3） ----------------

export type AgentTaskStatus =
  | 'pending'
  | 'running'
  | 'waiting-confirm'
  | 'done'
  | 'failed'
  | 'cancelled'

/** 任务级信任范围：none = 每次写入都确认；write = 本任务内的写入自动应用（删除仍确认） */
export type AgentTrustScope = 'none' | 'write'

/** 工具风险分级：决定执行前是否需要确认 */
export type AgentToolRisk = 'read' | 'write' | 'delete'

/**
 * Agent 运行模式：
 * - craft：可以读写作品（写操作仍需确认）；
 * - ask：只回答与检索，**禁止任何修改操作**（主进程只注册只读工具）。
 */
export type AgentMode = 'craft' | 'ask'

/** 工具业务分类：供步骤卡片打标签展示（读/写/配置/删除） */
export type AgentToolCategory = 'read' | 'write' | 'config' | 'delete'

/** 确认卡的三种决策：仅本次应用 / 拒绝并回喂观察 / 应用并信任本任务后续写入 */
export type AgentConfirmDecision = 'apply' | 'reject' | 'trust'

export type AgentStepStatus = 'running' | 'success' | 'failed' | 'skipped'

/** 一次用户指令 = 一个任务；trust_scope 随任务结束失效，不跨任务生效 */
export interface AgentTask {
  id: string
  /** 任务所属域：全局任务不触碰作品数据 */
  scope: ConversationScope
  /** 项目任务所属作品；全局任务为 null */
  projectId: string | null
  conversationId: string | null
  goal: string
  status: AgentTaskStatus
  trustScope: AgentTrustScope
  steps: number
  /** 协议模式：native = 原生工具调用，react = 文本降级（端点不支持 tools 时） */
  mode: 'native' | 'react'
  error: string | null
  createdAt: string
  finishedAt: string | null
}

/** 一次工具调用 = 一步；arguments/result 为 JSON（长文本截断） */
export interface AgentStep {
  id: string
  taskId: string
  seq: number
  tool: string
  /** 工具业务分类（读/写/配置/删除），供步骤卡片打标签 */
  category: AgentToolCategory
  arguments: Record<string, unknown>
  result: string | null
  status: AgentStepStatus
  startedAt: string
  finishedAt: string | null
}

/** 写操作确认卡的渲染依据：段落级 before/after diff */
export interface AgentChangePreview {
  /** style / skill 属于配置类改动（项目文风、项目默认技巧） */
  entity: 'chapter' | 'outline' | 'world' | 'character' | 'style' | 'skill'
  entityId: string
  /** 展示用标题，如「第 3 章 · 第 2 段」 */
  label: string
  before: string
  after: string
  diff: { type: 'added' | 'removed' | 'context'; text: string }[]
}

/** 用户输入中的 @ 引用解析结果（@第3章 / @选中 / @选段:3:120-180 / @第3章第2段 / @卷1 / @节点:<id>） */
export interface AgentTarget {
  kind: 'chapter' | 'range' | 'paragraph' | 'volume' | 'node' | 'note'
  chapterId?: string
  nodeId?: string
  /** 资料库笔记 id（kind='note'） */
  noteId?: string
  start?: number
  end?: number
  /** 内容指纹，写入前校验漂移 */
  fingerprint?: string
}

/**
 * 会话域：project = 针对某部作品工作；global = 未打开作品时的「创作向导」。
 * 全局会话不读任何作品数据、不注册业务工具，历史列表按域分开。
 */
export type ConversationScope = 'project' | 'global'

/** 会话 */
export interface Conversation {
  id: string
  scope: ConversationScope
  /** 项目会话所属作品；全局会话为 null（库内存空串，映射层转 null） */
  projectId: string | null
  title: string
  createdAt: string
  updatedAt: string
  /** 归档时间；非空表示已归档，不再出现在历史列表且不可继续查看 */
  archivedAt: string | null
}

/** 归档会话列表项：额外带上所属作品名，便于在设置页跨项目展示 */
export interface ArchivedConversation extends Conversation {
  projectName: string
}

/** 会话消息的角色：user/assistant 为对话，tool 为工具结果留痕，thinking 为模型思考过程 */
export type ConversationMessageRole = 'user' | 'assistant' | 'tool' | 'thinking'

/** 消息里记录的工具调用（arguments 为 JSON 字符串，便于原样回放） */
export interface ConversationToolCall {
  id: string
  name: string
  arguments: string
}

/** 消息里记录的工具结果摘要 */
export interface ConversationToolResult {
  toolCallId: string
  /** 工具名（如 chapter.read），用于历史回看时标注来源 */
  tool?: string
  /** 工具业务分类，历史回看时用来还原步骤卡片标签 */
  category?: AgentToolCategory
  /** 调用入参（JSON 字符串），历史回看时还原步骤卡片参数区 */
  arguments?: string
  ok: boolean
  summary: string
}

/** 用户引用的一段原文：token 与输入里的引用标记一一对应 */
export interface AgentReferenceSnippet {
  /** 输入中的引用 token（如 @选段:1:182-276 / @资料:<id>） */
  token: string
  /** 章节选区引用的定位信息；资料库笔记引用只使用 token 与 text */
  chapterId?: string
  /** 章节展示序号（1 起） */
  chapterNumber?: number
  start?: number
  end?: number
  /** 引用时的原文，供提示词直接使用与悬停展示，避免模型再次检索 */
  text: string
}

/** 持久化的会话消息：刷新/切换会话后可还原时间线 */
export interface ConversationMessage {
  id: string
  conversationId: string
  role: ConversationMessageRole
  content: string
  toolCalls: ConversationToolCall[] | null
  toolResults: ConversationToolResult[] | null
  /** 用户消息携带的引用原文（thinking / tool 消息为 null） */
  references: AgentReferenceSnippet[] | null
  createdAt: string
}

// ---------------- 全局向导：作品方案卡 ----------------

/** 方案卡里的角色种子 */
export interface ProposalCharacter {
  name: string
  /** 定位：主角 / 对手 / 关键配角 */
  role: string
  motivation: string
  flaw: string
  arc: string
}

/**
 * 作品方案卡：全局向导在信息足够后产出的结构化建议。
 * 只作为对话产出展示，落库确认仍由用户在「新建作品」表单里完成。
 */
export interface ProposalCard {
  titleCandidates: string[]
  genre: string[]
  logline: string
  /** 建议目标字数；0 表示未给出建议 */
  targetWords: number
  /** 建议文风名称（自由文本，不强制对应某条预设） */
  styleName: string
  /** 开篇钩子：一段场景示例 */
  hook: string
  characters: ProposalCharacter[]
  worldRules: string[]
}

/** 全局模式唯一的工具名：产出方案卡（非写库工具） */
export const PROPOSAL_TOOL_NAME = 'proposal.card'

/**
 * 草稿流式来源：同一条 draft:delta 通道上，不同任务的增量靠 scope 区分归属。
 * - world / character：单条设定扩写，targetId 为条目 id；
 * - outline / chapterPlan：整段 JSON 生成，targetId 为项目 id（界面只显示进度字数）；
 * - pipeline：一键托管的前几个阶段，targetId 为项目 id。
 */
export type DraftScope = 'world' | 'character' | 'outline' | 'chapterPlan' | 'pipeline'

/** 草稿流式增量事件的载荷 */
export interface DraftDeltaPayload {
  scope: DraftScope
  targetId: string
  delta: string
}

/**
 * 角色种子：新建作品时随项目写入角色卡。
 * 角色表只有 name + profile，定位/动机等字段由调用方拼进 profile 文本。
 */
export interface CharacterSeed {
  name: string
  profile: string
}

/** 世界观种子：新建作品时每条规则写入一个世界观分节 */
export interface WorldSeed {
  title: string
  content: string
}
