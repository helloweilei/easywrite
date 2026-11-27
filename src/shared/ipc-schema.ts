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
