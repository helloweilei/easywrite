import { z } from 'zod'

// IPC 入参的 zod 校验：所有跨进程数据在主进程边界统一校验，类型由 schema 推导，避免手写类型漂移。

export const startingPointSchema = z.enum(['auto', 'outline', 'blank'])

export const projectIdSchema = z.string().uuid()

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, '书名不能为空').max(100),
  synopsis: z.string().max(2000).optional(),
  genre: z.array(z.string().trim().min(1)).max(10).optional(),
  startingPoint: startingPointSchema.optional()
})

export type CreateProjectInput = z.infer<typeof createProjectSchema>

// ---------------- 模型配置 ----------------

export const saveModelSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z.string().trim().min(1).default('deepseek'),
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

export const saveChapterSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).optional(),
  content: z.string().optional(),
  summary: z.string().optional()
})

export type SaveChapterInput = z.infer<typeof saveChapterSchema>

export const chapterIdSchema = z.string().uuid()

export const chapterActionSchema = z.object({
  projectId: projectIdSchema,
  chapterId: chapterIdSchema
})

export const rewriteSchema = z.object({
  projectId: projectIdSchema,
  chapterId: chapterIdSchema,
  instruction: z.string().trim().min(1, '请描述改写要求'),
  /** 选中的原文片段；为空则针对整章 */
  selection: z.string().optional()
})

export type RewriteInput = z.infer<typeof rewriteSchema>

// ---------------- 大纲编辑 / 章节联动 ----------------

export const createOutlineNodeSchema = z.object({
  projectId: projectIdSchema,
  title: z.string().trim().min(1, '章节标题不能为空'),
  content: z.string().optional()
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

export const outlineCreateChapterSchema = z.object({
  projectId: projectIdSchema,
  nodeId: outlineNodeIdSchema
})

export type OutlineCreateChapterInput = z.infer<typeof outlineCreateChapterSchema>

// ---------------- 流水线 ----------------

export const pipelineRunSchema = z.object({
  projectId: projectIdSchema,
  idea: z.string().trim().min(1, '请先描述你的创意')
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
