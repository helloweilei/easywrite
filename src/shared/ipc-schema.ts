import { open } from 'fs'
import { z } from 'zod'

// IPC 入参的 zod 校验：所有跨进程数据在主进程边界统一校验，类型由 schema 推导，避免手写类型漂移。

export const startingPointSchema = z.enum(['auto', 'outline', 'blank'])

export const projectStatusSchema = z.enum(['draft', 'completed', 'abandoned'])

/** 封面图 data URL 校验：空串表示清除封面，非空仅允许 png/jpeg/webp 且限制在约 2MB 内 */
export const coverDataUrlSchema = z
  .string()
  .max(2_800_000, '封面图片过大，请选择小于 2MB 的图片')
  .refine(
    (value) =>
      value === '' || /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    '封面图片格式不支持'
  )

export const projectIdSchema = z.string().uuid()

const genreListSchema = z.array(z.string().trim().min(1).max(20)).max(10)

/** 项目文风：空串表示未指定（默认作家口吻），否则为文风预设 id */
const projectStylePresetIdSchema = z.union([z.literal(''), z.string().uuid()])

/**
 * 方案卡种子：创作向导「用此方案新建作品」时随项目一并落库。
 * 角色的角色定位/动机等没有独立列，由调用方拼成人设文本放进 profile。
 */
const characterSeedSchema = z.object({
  name: z.string().trim().min(1, '角色名不能为空').max(50),
  profile: z.string().max(4000).default('')
})

const worldSeedSchema = z.object({
  title: z.string().trim().min(1, '世界观标题不能为空').max(50),
  content: z.string().max(4000).default('')
})

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, '书名不能为空').max(100),
  synopsis: z.string().max(2000).optional(),
  genre: genreListSchema.optional(),
  cover: coverDataUrlSchema.optional(),
  targetWords: z.number().int().min(0).max(100_000_000).optional(),
  stylePresetId: projectStylePresetIdSchema.optional(),
  status: projectStatusSchema.optional(),
  startingPoint: startingPointSchema.optional(),
  /** 角色种子：创建成功后写入角色卡 */
  characterSeeds: z.array(characterSeedSchema).max(10).optional(),
  /** 世界观种子：创建成功后写入世界观分节 */
  worldSeeds: z.array(worldSeedSchema).max(12).optional()
})

export type CreateProjectInput = z.infer<typeof createProjectSchema>

export const updateProjectSchema = z.object({
  id: projectIdSchema,
  name: z.string().trim().min(1, '书名不能为空').max(100).optional(),
  synopsis: z.string().max(2000).optional(),
  genre: genreListSchema.optional(),
  cover: coverDataUrlSchema.optional(),
  targetWords: z.number().int().min(0).max(100_000_000).optional(),
  stylePresetId: projectStylePresetIdSchema.optional(),
  status: projectStatusSchema.optional(),
  /** 项目默认写作技巧（生成请求未显式指定时使用） */
  skillIds: z.array(z.string().uuid()).optional()
})

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>

// ---------------- 模型配置 ----------------

export const saveModelSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z.string().trim().min(1).default('deepseek'),
  /** 配置名称：用于在 AI 助手的模型选择器中区分不同配置，留空回退为模型名 */
  name: z.string().trim().max(50).optional(),
  baseUrl: z.string().trim().url('Base URL 不合法'),
  model: z.string().trim().min(1, '模型名不能为空'),
  // 留空表示不修改已保存的密钥
  apiKey: z.string().optional(),
  temperature: z.number().min(0).max(2).default(0.8),
  isDefault: z.boolean().default(true)
})

export type SaveModelInput = z.infer<typeof saveModelSchema>

export const modelIdSchema = z.string().uuid()

// ---------------- 章节 ----------------

export const createChapterSchema = z.object({
  projectId: projectIdSchema,
  title: z.string().trim().min(1).default('未命名章节')
})

export type CreateChapterInput = z.infer<typeof createChapterSchema>

export const createChapterWithOutlineSchema = z.object({
  projectId: projectIdSchema,
  /** 用户指定的章节标题；缺省或空串表示由 AI 拟定 */
  title: z.string().trim().max(60).optional()
})

export type CreateChapterWithOutlineInput = z.infer<typeof createChapterWithOutlineSchema>

export const saveChapterSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).optional(),
  content: z.string().optional(),
  summary: z.string().optional()
})

export type SaveChapterInput = z.infer<typeof saveChapterSchema>

export const chapterIdSchema = z.string().uuid()

// 生成精细控制：写作技巧 / 上下文注入（阶段 2）；文风已提升为项目属性，不再随请求下发
export const contextConfigSchema = z.object({
  // null = 注入全部；空数组 = 不注入
  worldSectionIds: z.array(z.string().uuid()).nullable(),
  characterIds: z.array(z.string().uuid()).nullable(),
  includePrevSummary: z.boolean().default(true)
})

export type ContextConfigInput = z.infer<typeof contextConfigSchema>

export const generationOptionsSchema = z.object({
  skillIds: z.array(z.string().uuid()).default([]),
  context: contextConfigSchema.optional()
})

export type GenerationOptionsInput = z.infer<typeof generationOptionsSchema>

export const chapterActionSchema = z.object({
  projectId: projectIdSchema,
  chapterId: chapterIdSchema,
  options: generationOptionsSchema.optional()
})

export const rewriteSchema = z.object({
  projectId: projectIdSchema,
  chapterId: chapterIdSchema,
  instruction: z.string().trim().min(1, '请描述改写要求'),
  /**
   * 选中的文本区间（编辑器中的精确范围）；缺省则改写整章。
   * 用区间而非片段字符串，避免相同文字在正文中出现多次时替换错位置。
   */
  selectionRange: z
    .object({ start: z.number().int().min(0), end: z.number().int().min(0) })
    .optional(),
  options: generationOptionsSchema.optional()
})

export type RewriteInput = z.infer<typeof rewriteSchema>

// ---------- 章节版本历史 ----------

export const saveChapterVersionSchema = z.object({
  chapterId: chapterIdSchema,
  source: z.enum(['manual']).optional()
})

export type SaveChapterVersionInput = z.infer<typeof saveChapterVersionSchema>

export const restoreChapterVersionSchema = z.object({
  versionId: z.string().uuid()
})

export type RestoreChapterVersionInput = z.infer<typeof restoreChapterVersionSchema>

// ---------------- 大纲编辑 / 章节联动 ----------------

export const createOutlineNodeSchema = z.object({
  projectId: projectIdSchema,
  title: z.string().trim().min(1, '标题不能为空'),
  content: z.string().optional(),
  // 父节点；null/缺省 = 顶层（兼容阶段 1 的扁平大纲）
  parentId: z.string().uuid().nullish(),
  // 层级类型：总纲 / 卷 / 章 / 细纲
  type: z.enum(['root', 'volume', 'chapter', 'beat']).default('chapter')
})

export type CreateOutlineNodeInput = z.infer<typeof createOutlineNodeSchema>

export const saveOutlineNodeSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).optional(),
  content: z.string().optional()
})

export type SaveOutlineNodeInput = z.infer<typeof saveOutlineNodeSchema>

export const outlineNodeIdSchema = z.string().uuid()

export const reorderOutlineSchema = z.object({
  projectId: projectIdSchema,
  orderedIds: z.array(z.string().uuid()).min(1)
})

export type ReorderOutlineInput = z.infer<typeof reorderOutlineSchema>

// 移动节点：变更父节点并插入到兄弟序列的指定下标（拖拽排序）
export const moveOutlineSchema = z.object({
  nodeId: outlineNodeIdSchema,
  parentId: z.string().uuid().nullable(),
  index: z.number().int().min(0)
})

export type MoveOutlineInput = z.infer<typeof moveOutlineSchema>

export const outlineCreateChapterSchema = z.object({
  projectId: projectIdSchema,
  nodeId: outlineNodeIdSchema
})

export type OutlineCreateChapterInput = z.infer<typeof outlineCreateChapterSchema>

// ---------------- 流水线 ----------------

/** 一键托管入参：作品简介/书名已在项目中，只需可选的补充描述与生成范围控制 */
export const pipelineRunSchema = z.object({
  projectId: projectIdSchema,
  /** 补充描述（可选）：在作品简介之外追加给 AI 的额外要求 */
  note: z.string().trim().max(2000).optional(),
  /** 勾选的写作技巧 id，逐章生成时注入 */
  skillIds: z.array(z.string().uuid()).default([]),
  /** 是否生成世界观 / 角色 / 大纲；关闭时沿用项目已有数据 */
  generateWorld: z.boolean().default(true),
  generateCharacters: z.boolean().default(true),
  generateOutline: z.boolean().default(true)
})

export type PipelineRunInput = z.infer<typeof pipelineRunSchema>

// ---------------- 世界观 / 角色 CRUD ----------------

export const createWorldSectionSchema = z.object({
  projectId: projectIdSchema,
  title: z.string().trim().min(1, '标题不能为空'),
  content: z.string().optional()
})

export type CreateWorldSectionInput = z.infer<typeof createWorldSectionSchema>

export const saveWorldSectionSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).optional(),
  content: z.string().optional()
})

export type SaveWorldSectionInput = z.infer<typeof saveWorldSectionSchema>

export const worldSectionIdSchema = z.string().uuid()

export const createCharacterSchema = z.object({
  projectId: projectIdSchema,
  name: z.string().trim().min(1, '角色名不能为空'),
  profile: z.string().optional()
})

export type CreateCharacterInput = z.infer<typeof createCharacterSchema>

export const saveCharacterSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).optional(),
  profile: z.string().optional()
})

export type SaveCharacterInput = z.infer<typeof saveCharacterSchema>

export const characterIdSchema = z.string().uuid()

// ---------------- AI 扩写（世界观 / 角色） ----------------

export const expandWorldSectionSchema = z.object({
  id: worldSectionIdSchema,
  // 可选的扩写侧重，如「补充力量体系的代价与限制」
  instruction: z.string().trim().max(500).optional()
})

export type ExpandWorldSectionInput = z.infer<typeof expandWorldSectionSchema>

export const expandCharacterSchema = z.object({
  id: characterIdSchema,
  instruction: z.string().trim().max(500).optional()
})

export type ExpandCharacterInput = z.infer<typeof expandCharacterSchema>

// ---------------- 文风预设 / 写作技巧 ----------------

export const saveStylePresetSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, '名称不能为空').max(50),
  description: z.string().trim().max(200).optional(),
  prompt: z.string().trim().min(1, '文风指导不能为空').max(2000)
})

export type SaveStylePresetInput = z.infer<typeof saveStylePresetSchema>

export const stylePresetIdSchema = z.string().uuid()

export const saveSkillSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, '名称不能为空').max(50),
  description: z.string().trim().max(200).optional(),
  prompt: z.string().trim().min(1, '写作技巧指导不能为空').max(2000)
})

export type SaveSkillInput = z.infer<typeof saveSkillSchema>

export const skillIdSchema = z.string().uuid()

// ---------------- 上下文预览 / 导入导出 ----------------

export const contextPreviewSchema = z.object({
  projectId: projectIdSchema,
  chapterId: chapterIdSchema
})

export type ContextPreviewInput = z.infer<typeof contextPreviewSchema>

export const exportFormatSchema = z.enum(['md', 'txt'])

export const exportBookSchema = z.object({
  projectId: projectIdSchema,
  format: exportFormatSchema
})

export type ExportBookInput = z.infer<typeof exportBookSchema>

export const exportChapterSchema = z.object({
  chapterId: chapterIdSchema,
  format: exportFormatSchema
})

export type ExportChapterInput = z.infer<typeof exportChapterSchema>

export const importChaptersSchema = z.object({
  projectId: projectIdSchema
})

export type ImportChaptersInput = z.infer<typeof importChaptersSchema>

// ---------------- Agent（阶段 3） ----------------

/** 用户输入里的 @ 引用目标；迭代 1 透传不解析，迭代 3 由 parseAgentTargets 产出 */
export const agentTargetSchema = z.object({
  kind: z.enum(['chapter', 'range', 'paragraph', 'volume', 'node', 'note']),
  chapterId: z.string().uuid().optional(),
  nodeId: z.string().uuid().optional(),
  noteId: z.string().uuid().optional(),
  start: z.number().int().min(0).optional(),
  end: z.number().int().min(0).optional(),
  fingerprint: z.string().min(8).max(64).optional()
})

/** 会话域：项目（针对某部作品）/ 全局（无作品时的创作向导） */
export const conversationScopeSchema = z.enum(['project', 'global'])

/**
 * Agent 任务下发：全局模式下没有 projectId（向导不读写任何作品），
 * 因此 projectId 改为可选，由 scope 决定是否必填。
 */
export const agentSendSchema = z
  .object({
    scope: conversationScopeSchema.default('project'),
    projectId: projectIdSchema.optional(),
    conversationId: z.string().uuid().optional(),
    goal: z.string().trim().min(1, '请先输入你的需求').max(4000),
    targets: z.array(agentTargetSchema).optional(),
    /** 运行模式：ask 为只读问答，主进程不会注册任何读写/删除工具；缺省 craft */
    mode: z.enum(['craft', 'ask']).default('craft'),
    /** 指定本次问答使用的模型配置；缺省使用默认模型 */
    modelId: z.string().uuid().optional()
  })
  .superRefine((value, ctx) => {
    if (value.scope === 'project' && !value.projectId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectId'],
        message: '项目会话缺少 projectId'
      })
    }
  })

export type AgentSendInput = z.infer<typeof agentSendSchema>

export const agentTaskIdSchema = z.string().uuid()

export const agentStopSchema = z.object({
  taskId: agentTaskIdSchema
})

export type AgentStopInput = z.infer<typeof agentStopSchema>

export const agentConfirmSchema = z.object({
  taskId: agentTaskIdSchema,
  stepId: z.string().uuid(),
  decision: z.enum(['apply', 'reject', 'trust'])
})

export type AgentConfirmInput = z.infer<typeof agentConfirmSchema>

/** 选项选择：用户提交某个选项（自由输入项同时带上文本） */
export const agentChooseSchema = z.object({
  taskId: agentTaskIdSchema,
  stepId: z.string().uuid(),
  optionId: z.string().min(1).max(60),
  text: z.string().max(2000).optional()
})

export type AgentChooseInput = z.infer<typeof agentChooseSchema>

/** 会话列表：按域查询，全局域不带 projectId */
export const agentConversationsSchema = z
  .object({
    scope: conversationScopeSchema.default('project'),
    projectId: projectIdSchema.optional()
  })
  .superRefine((value, ctx) => {
    if (value.scope === 'project' && !value.projectId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectId'],
        message: '项目会话列表缺少 projectId'
      })
    }
  })

export type AgentConversationsInput = z.infer<typeof agentConversationsSchema>

export const agentMessagesSchema = z.object({
  conversationId: z.string().uuid()
})

export type AgentMessagesInput = z.infer<typeof agentMessagesSchema>

/** 会话级操作（归档 / 彻底删除） */
export const agentConversationSchema = z.object({
  conversationId: z.string().uuid()
})

export type AgentConversationInput = z.infer<typeof agentConversationSchema>

/** 重命名会话：标题长度与自动生成的标题上限保持一致 */
export const agentRenameConversationSchema = z.object({
  conversationId: z.string().uuid(),
  title: z.string().trim().min(1, '标题不能为空').max(50)
})

export type AgentRenameConversationInput = z.infer<typeof agentRenameConversationSchema>

/** 已归档会话列表 / 一键清理：无入参，保留统一 schema 以便校验 */
export const agentArchivedListSchema = z.object({})

export type AgentArchivedListInput = z.infer<typeof agentArchivedListSchema>

export const agentTaskSchema = z.object({
  taskId: agentTaskIdSchema
})

export type AgentTaskInput = z.infer<typeof agentTaskSchema>

// ---------------- 窗口 ----------------

/** 顶栏「编辑」按钮触发原生菜单弹出（坐标为按钮位置，DIP = CSS 像素） */
export const menuPopupSchema = z.object({
  x: z.number().min(0),
  y: z.number().min(0),
  type: z.enum(['edit', 'tools']),
  /** 当前打开的作品；工具菜单据此决定知识图谱窗口默认展示哪部作品 */
  projectId: z.string().uuid().nullish()
})

export type MenuPopupInput = z.infer<typeof menuPopupSchema>

/** 渲染进程主题模式，用于同步 Windows 标题栏（窗口控制按钮区域）配色 */
export const titleBarThemeSchema = z.object({
  mode: z.enum(['light', 'dark'])
})

export type TitleBarThemeInput = z.infer<typeof titleBarThemeSchema>
export const openGraphWindowSchema = z.object({
  projectId: projectIdSchema
})
