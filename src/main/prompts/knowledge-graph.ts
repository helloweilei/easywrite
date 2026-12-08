import { z } from 'zod'
import type { ChatMessage } from '../llm/client'
import {
  KG_NODE_TYPE_LABELS,
  KG_NODE_TYPES,
  KG_RELATION_SUGGESTIONS,
  kgNodeTypeSchema
} from '@shared/knowledge-graph'
import type { GraphDraft } from '@shared/knowledge-graph-ops'
import { extractJSON } from './index'

// 知识图谱的 AI 提示词与结果解析。模型只输出 JSON，节点之间用「名称」互相引用，
// 合并时按名称与已有节点对齐（见 planGraphMerge），因此提示词要求名称与原文保持一致。

const TYPE_GUIDE = KG_NODE_TYPES.map((type) => `${type}（${KG_NODE_TYPE_LABELS[type]}）`).join('、')

const OUTPUT_FORMAT = `只输出 JSON，不要任何解释，格式：
{"nodes":[{"name":"名称","type":"character","description":"一两句话的要点"}],
 "edges":[{"source":"起点名称","target":"终点名称","relation":"关系","description":"可选补充"}]}
规则：
- type 只能取：${TYPE_GUIDE}
- 关系有方向（source → target），relation 用 2~4 个字，优先复用：${KG_RELATION_SUGGESTIONS.join('、')}
- 名称必须与设定原文一致，同一实体只用一个名称；edges 两端必须是 nodes 中或「已有节点」里的名称
- 不要编造与设定明显矛盾的内容`

const SYSTEM_PROMPT =
  '你是一位资深的小说策划编辑，擅长从设定资料中梳理人物关系、势力格局、地点、关键物品、事件与伏笔线索，并整理成知识图谱。'

/** 单段资料过长时截断，避免整本大纲撑爆上下文 */
const SECTION_LIMIT = 6000

function clip(text: string): string {
  return text.length > SECTION_LIMIT ? `${text.slice(0, SECTION_LIMIT)}\n……（已截断）` : text
}

export interface KgBuildPromptInput {
  projectName: string
  synopsis: string
  world: string
  characters: string
  outline: string
  existingNodes: string
  instruction?: string
}

/** 全书构建：从世界观 / 角色 / 大纲中抽取实体与关系 */
export function buildKgBuildMessages(input: KgBuildPromptInput): ChatMessage[] {
  const user = `作品：《${input.projectName}》
简介：${input.synopsis || '（无）'}

【世界观】
${clip(input.world) || '（无）'}

【角色】
${clip(input.characters) || '（无）'}

【大纲】
${clip(input.outline) || '（无）'}

【已有节点】（可直接在 edges 中引用，无需重复输出）
${input.existingNodes || '（无）'}

${input.instruction ? `侧重要求：${input.instruction}\n\n` : ''}请梳理这部作品的知识图谱：覆盖主要人物、势力、地点、关键物品、重大事件与伏笔线索，并给出它们之间最重要的关系，节点 15~40 个为宜。
${OUTPUT_FORMAT}`
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user }
  ]
}

export interface KgExpandPromptInput {
  projectName: string
  synopsis: string
  focusName: string
  focusType: string
  focusDescription: string
  neighbors: string
  world: string
  characters: string
  existingNodes: string
  instruction?: string
}

/** 单节点扩展：围绕某个节点补充新的关联实体与关系 */
export function buildKgExpandMessages(input: KgExpandPromptInput): ChatMessage[] {
  const user = `作品：《${input.projectName}》
简介：${input.synopsis || '（无）'}

【世界观】
${clip(input.world) || '（无）'}

【角色】
${clip(input.characters) || '（无）'}

【已有节点】（可直接在 edges 中引用）
${input.existingNodes || '（无）'}

【扩展中心】${input.focusName}（${input.focusType}）
${input.focusDescription || '（暂无描述）'}
已有关系：
${input.neighbors || '（无）'}

${input.instruction ? `侧重要求：${input.instruction}\n\n` : ''}请围绕「${input.focusName}」扩展知识图谱：补充 3~8 个与之相关、但尚未出现的实体（可以是合理推演出的伏笔、物品、地点、人物等），并给出它们与「${input.focusName}」或已有节点的关系。
${OUTPUT_FORMAT}`
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user }
  ]
}

/**
 * 宽松解析：模型偶尔会给出未知类型或缺字段，单条不合格只丢弃该条 / 回退默认值，
 * 不让一个坏字段毁掉整批结果。
 */
const aiNodeSchema = z.object({
  name: z.string().trim().min(1),
  type: kgNodeTypeSchema.catch('concept'),
  description: z.string().catch('')
})

const aiEdgeSchema = z.object({
  source: z.string().trim().min(1),
  target: z.string().trim().min(1),
  relation: z.string().trim().min(1),
  description: z.string().catch('')
})

/** 从模型输出解析图谱草稿：节点 key 即名称，关系两端按名称引用 */
export function parseAiGraphDraft(text: string): GraphDraft {
  const raw = extractJSON<{ nodes?: unknown; edges?: unknown }>(text)
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []

  const nodes = rawNodes.flatMap((item) => {
    const parsed = aiNodeSchema.safeParse(item)
    if (!parsed.success) return []
    return [{ key: parsed.data.name, ...parsed.data }]
  })
  const edges = rawEdges.flatMap((item) => {
    const parsed = aiEdgeSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })

  if (nodes.length === 0 && edges.length === 0) {
    throw new Error('模型没有给出可用的图谱内容，请重试')
  }
  return { nodes, edges }
}
