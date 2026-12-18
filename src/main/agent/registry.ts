import { z } from 'zod'
import type {
  AgentChangePreview,
  AgentToolCategory,
  AgentToolRisk,
  ConversationScope
} from '@shared/types'
import type { AgentToolDefinition } from '../llm/client'

/**
 * 工具注册中心：统一工具契约、zod 入参校验、风险分级与确认卡预览。
 * 约定：
 * - 入参一律 zod 校验，校验失败把错误文本回给模型让其自我修正；
 * - 写工具必须调用 ctx.recordChange 记录前后快照（任务级撤销依据）；
 * - 读工具不实现 preview，写/删除工具实现 preview 供确认卡渲染 diff。
 */

export interface AgentToolContext {
  projectId: string
  taskId: string
  /** 当前步骤 id：preview 与 run 之间传递中间产物（如改写生成的正文） */
  stepId: string
  /** 任务取消信号：写工具内部的 LLM 调用据此中止 */
  signal?: AbortSignal
  /**
   * 向渲染进程推送本步骤的专属流式输出（如生成中的正文）。
   * 只有声明了 stream: true 的工具才会拿到该函数，避免普通工具误用。
   */
  emitStream?: (delta: string) => void
  /** 记录改动快照，供任务级撤销 */
  recordChange: (change: {
    entity: 'chapter' | 'outline' | 'world' | 'character' | 'style' | 'skill'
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
  /** 业务分类（读/写/配置/删除），供步骤卡片打标签展示 */
  category: AgentToolCategory
  /**
   * 可用的会话域：缺省仅项目域。
   * 全局向导不读写任何作品数据，因此业务工具一律不注册到 global 域。
   */
  availableIn?: readonly ConversationScope[]
  /** 写操作返回确认卡所需的前后对比；读操作不实现 */
  preview?: (input: Input, ctx: AgentToolContext) => Promise<AgentChangePreview>
  /**
   * 声明该工具会输出流式内容（通过 ctx.emitStream）。
   * 声明后 runtime 才会把增量广播为 agentToolStream，UI 在步骤卡片里实时展示。
   */
  stream?: boolean
  run: (input: Input, ctx: AgentToolContext) => Promise<unknown>
}

const registry = new Map<string, AgentTool<unknown>>()

export function registerTool<Input>(tool: AgentTool<Input>): void {
  if (registry.has(tool.name)) throw new Error(`工具名重复：${tool.name}`)
  registry.set(tool.name, tool as AgentTool<unknown>)
}

/** 工具是否可用于指定会话域（缺省视为仅项目域） */
export function isToolAvailable(tool: AgentTool<unknown>, scope: ConversationScope): boolean {
  return (tool.availableIn ?? ['project']).includes(scope)
}

/** 工具筛选条件：Ask（只读）模式下只保留 risk === 'read' 的工具 */
export interface ToolFilterOptions {
  readOnly?: boolean
}

/** 工具在当前会话域 + 模式下是否可用：域不符或只读模式下非只读工具一律视同不存在 */
export function isToolUsable(
  tool: AgentTool<unknown>,
  scope: ConversationScope,
  options?: ToolFilterOptions
): boolean {
  if (!isToolAvailable(tool, scope)) return false
  if (options?.readOnly && tool.risk !== 'read') return false
  return true
}

/** 按名字取工具；给出 scope / 过滤条件时，不满足的工具视同不存在 */
export function getTool(
  name: string,
  scope?: ConversationScope,
  options?: ToolFilterOptions
): AgentTool<unknown> | undefined {
  const tool = registry.get(name)
  if (!tool) return undefined
  return scope && !isToolUsable(tool, scope, options) ? undefined : tool
}

export function listTools(): AgentTool<unknown>[] {
  return [...registry.values()]
}

/**
 * 把 zod 入参 schema 转成 OpenAI function calling 所需的 JSON Schema。
 * 只覆盖工具用到的常用类型（object/string/number/boolean/array/enum 及 optional/default/nullable 包装），
 * 遇到未知类型抛出，避免静默生成错误 schema 让模型幻觉出非法参数。
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = schema._def

  switch (def.typeName) {
    // superRefine / transform 等包装不改变对象字段结构，解开后按内层 schema 生成
    case 'ZodEffects':
      return zodToJsonSchema(def.schema)
    case 'ZodObject': {
      const shape = def.shape() as Record<string, z.ZodTypeAny>
      const properties: Record<string, unknown> = {}
      const required: string[] = []
      for (const [key, field] of Object.entries(shape)) {
        const { inner, optional } = unwrapField(field)
        properties[key] = zodToJsonSchema(inner)
        if (!optional) required.push(key)
      }
      const result: Record<string, unknown> = { type: 'object', properties }
      if (required.length > 0) result.required = required
      return result
    }
    case 'ZodString': {
      const min = def.checks.find((c: { kind: string }) => c.kind === 'min') as
        | { value: number }
        | undefined
      const max = def.checks.find((c: { kind: string }) => c.kind === 'max') as
        | { value: number }
        | undefined
      return { type: 'string', ...(min ? { minLength: min.value } : {}), ...(max ? { maxLength: max.value } : {}) }
    }
    case 'ZodNumber': {
      const isInt = def.checks.some((c: { kind: string }) => c.kind === 'int')
      const min = def.checks.find((c: { kind: string }) => c.kind === 'min') as
        | { value: number }
        | undefined
      const max = def.checks.find((c: { kind: string }) => c.kind === 'max') as
        | { value: number }
        | undefined
      return {
        type: isInt ? 'integer' : 'number',
        ...(min ? { minimum: min.value } : {}),
        ...(max ? { maximum: max.value } : {})
      }
    }
    case 'ZodBoolean':
      return { type: 'boolean' }
    case 'ZodArray':
      return { type: 'array', items: zodToJsonSchema(def.type) }
    case 'ZodEnum':
      return { type: 'string', enum: def.values as string[] }
    default:
      throw new Error(`暂不支持的 zod 类型：${def.typeName}`)
  }
}

/**
 * 解包 optional / default / nullable / effects 等包装层，
 * 返回最内层 schema 以及「是否可选」（用于决定是否出现在 required 列表）。
 */
function unwrapField(field: z.ZodTypeAny): { inner: z.ZodTypeAny; optional: boolean } {
  let current = field
  let optional = false
  // 循环解包，避免嵌套包装（如 optional().nullable()）漏判
  while (true) {
    const typeName = current._def.typeName
    if (typeName === 'ZodOptional' || typeName === 'ZodDefault') {
      optional = true
      current = current._def.innerType
    } else if (typeName === 'ZodNullable') {
      current = current._def.innerType
    } else if (typeName === 'ZodEffects') {
      current = current._def.schema
    } else {
      return { inner: current, optional }
    }
  }
}

/**
 * 生成发给模型的工具定义列表（原生 tool_calls 协议用），按会话域与模式过滤。
 * readOnly 用于 Ask 模式：模型根本看不到写/删除工具，从协议层杜绝误改。
 */
export function buildToolDefinitions(
  scope: ConversationScope = 'project',
  options?: ToolFilterOptions
): AgentToolDefinition[] {
  return listTools()
    .filter((tool) => isToolUsable(tool, scope, options))
    .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: zodToJsonSchema(tool.inputSchema)
      }
    }))
}
