import { z } from 'zod'

// 知识图谱领域模型：小说中的人物、势力、地点、物品、事件、线索、设定以及它们之间的关系。
// 类型与 zod schema 同源推导，主进程（落库 / 导入校验）与渲染进程（表单 / 3D 视图）共用。

/** 节点类型：顺序即图例与筛选面板的展示顺序 */
export const KG_NODE_TYPES = [
  'character',
  'faction',
  'location',
  'item',
  'event',
  'clue',
  'concept'
] as const

export const kgNodeTypeSchema = z.enum(KG_NODE_TYPES)

export type KgNodeType = z.infer<typeof kgNodeTypeSchema>

export const KG_NODE_TYPE_LABELS: Record<KgNodeType, string> = {
  character: '人物',
  faction: '势力',
  location: '地点',
  item: '物品',
  event: '事件',
  clue: '线索',
  concept: '设定'
}

/** 常用关系词：表单里作为快捷选项，AI 生成时也提示模型优先复用，减少同义词泛滥 */
export const KG_RELATION_SUGGESTIONS = [
  '师徒',
  '恋人',
  '亲属',
  '挚友',
  '敌对',
  '同盟',
  '隶属',
  '位于',
  '持有',
  '参与',
  '导致',
  '揭示',
  '暗恋',
  '背叛'
] as const

export const KG_NAME_MAX = 60
export const KG_RELATION_MAX = 40
export const KG_DESCRIPTION_MAX = 4000

export interface KgNode {
  id: string
  projectId: string
  type: KgNodeType
  name: string
  description: string
  /** 来源实体 id（同步自角色 / 世界观时记录，便于再次同步时去重）；手工或 AI 创建为空串 */
  sourceId: string
  createdAt: string
  updatedAt: string
}

export interface KgEdge {
  id: string
  projectId: string
  sourceId: string
  targetId: string
  /** 关系名，如「师徒」「位于」；有向：source → target */
  relation: string
  description: string
  createdAt: string
}

export interface KnowledgeGraph {
  nodes: KgNode[]
  edges: KgEdge[]
}

/**
 * 通用图谱的固定标识：不关联任何作品，也不写入数据库，
 * 仅作为内存中节点 / 关系的 projectId 占位；持久化只通过导入导出 JSON 文件完成。
 */
export const KG_STANDALONE_SCOPE_ID = '00000000-0000-4000-8000-000000000001'

// ---------------- IPC 入参 ----------------

const projectIdSchema = z.string().uuid()

export const kgProjectInputSchema = z.object({ projectId: projectIdSchema })

export type KgProjectInput = z.infer<typeof kgProjectInputSchema>

export const saveKgNodeSchema = z.object({
  /** 缺省表示新建 */
  id: z.string().uuid().optional(),
  projectId: projectIdSchema,
  type: kgNodeTypeSchema,
  name: z.string().trim().min(1, '节点名称不能为空').max(KG_NAME_MAX),
  description: z.string().max(KG_DESCRIPTION_MAX).default('')
})

/** 渲染进程提交的入参（description 可省略） */
export type SaveKgNodeInput = z.input<typeof saveKgNodeSchema>
/** 主进程校验后的数据（默认值已补齐） */
export type SaveKgNodeData = z.infer<typeof saveKgNodeSchema>

export const saveKgEdgeSchema = z
  .object({
    id: z.string().uuid().optional(),
    projectId: projectIdSchema,
    sourceId: z.string().uuid(),
    targetId: z.string().uuid(),
    relation: z.string().trim().min(1, '关系名称不能为空').max(KG_RELATION_MAX),
    description: z.string().max(KG_DESCRIPTION_MAX).default('')
  })
  .refine((edge) => edge.sourceId !== edge.targetId, {
    message: '关系的两端不能是同一个节点',
    path: ['targetId']
  })

export type SaveKgEdgeInput = z.input<typeof saveKgEdgeSchema>
export type SaveKgEdgeData = z.infer<typeof saveKgEdgeSchema>

export const kgEntityIdSchema = z.string().uuid()

/** 导入方式：merge 按名称合并到现有图谱；replace 清空后整体替换 */
export const kgImportModeSchema = z.enum(['merge', 'replace'])

export type KgImportMode = z.infer<typeof kgImportModeSchema>

export const kgImportSchema = z.object({
  projectId: projectIdSchema,
  mode: kgImportModeSchema
})

export type KgImportInput = z.infer<typeof kgImportSchema>

export const kgAiBuildSchema = z.object({
  projectId: projectIdSchema,
  /** 可选的侧重说明，如「重点梳理主角阵营的人际关系」 */
  instruction: z.string().trim().max(500).optional()
})

export type KgAiBuildInput = z.infer<typeof kgAiBuildSchema>

export const kgAiExpandSchema = z.object({
  projectId: projectIdSchema,
  nodeId: z.string().uuid(),
  instruction: z.string().trim().max(500).optional()
})

export type KgAiExpandInput = z.infer<typeof kgAiExpandSchema>

/** 图谱变更结果：告知渲染进程本次新增了多少，用于提示与新节点定位 */
export interface KgChangeSummary {
  addedNodeIds: string[]
  addedEdgeCount: number
  updatedNodeCount: number
}

/** 独立图谱导入结果：文件内容交给渲染进程合并，fileName 用于顶栏展示 */
export interface KgStandaloneImportResult {
  file: KnowledgeGraphFile
  fileName: string
}

// ---------------- 导入导出文件格式 ----------------

export const KG_FILE_FORMAT = 'easywrite-knowledge-graph'
export const KG_FILE_VERSION = 1

/**
 * 导出文件：节点 id 只在文件内部用于连线引用，导入时会重新分配，
 * 因此这里不要求 uuid，方便用户手写或从其他工具转换。
 */
export const kgFileSchema = z.object({
  format: z.literal(KG_FILE_FORMAT),
  version: z.literal(KG_FILE_VERSION),
  projectName: z.string().optional(),
  exportedAt: z.string().optional(),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1),
        type: kgNodeTypeSchema,
        name: z.string().trim().min(1).max(KG_NAME_MAX),
        description: z.string().max(KG_DESCRIPTION_MAX).default('')
      })
    )
    .max(5000),
  edges: z
    .array(
      z.object({
        source: z.string().min(1),
        target: z.string().min(1),
        relation: z.string().trim().min(1).max(KG_RELATION_MAX),
        description: z.string().max(KG_DESCRIPTION_MAX).default('')
      })
    )
    .max(20000)
})

export type KnowledgeGraphFile = z.infer<typeof kgFileSchema>

/** 通用图谱导出：内容由渲染进程的内存图谱生成，主进程只做校验与写盘 */
export const kgFileExportSchema = z.object({
  file: kgFileSchema,
  defaultName: z.string().trim().min(1).max(120)
})

export type KgFileExportInput = z.infer<typeof kgFileExportSchema>
