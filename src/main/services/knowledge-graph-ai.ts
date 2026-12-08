import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as contentRepo from '../db/content.repo'
import * as graphRepo from '../db/knowledge-graph.repo'
import * as outlineRepo from '../db/outline.repo'
import * as projectRepo from '../db/project.repo'
import {
  buildKgBuildMessages,
  buildKgExpandMessages,
  parseAiGraphDraft
} from '../prompts/knowledge-graph'
import { buildTree, type TreeNode } from '@shared/outline-tree'
import { KG_NODE_TYPE_LABELS, type KgChangeSummary, type KnowledgeGraph } from '@shared/knowledge-graph'
import { mergeDraftIntoGraph } from './knowledge-graph'

// AI 构建 / 扩展知识图谱：组装作品资料 → 请求模型输出 JSON → 宽松解析 → 按名称合并落库。

/** 结构化抽取需要稳定输出，温度低于正文创作 */
const EXTRACTION_TEMPERATURE = 0.4

/** 已有节点清单只给名称与类型，控制提示词长度 */
const EXISTING_NODES_LIMIT = 200

function describeExistingNodes(graph: KnowledgeGraph): string {
  return graph.nodes
    .slice(0, EXISTING_NODES_LIMIT)
    .map((node) => `${node.name}（${KG_NODE_TYPE_LABELS[node.type]}）`)
    .join('、')
}

function describeOutline(tree: TreeNode[], depth = 0): string {
  return tree
    .map((item) => {
      const indent = '  '.repeat(depth)
      const content = item.node.content ? `：${item.node.content.replace(/\s+/g, ' ')}` : ''
      const children = describeOutline(item.children, depth + 1)
      return `${indent}- ${item.node.title}${content}${children ? `\n${children}` : ''}`
    })
    .join('\n')
}

function describeProjectMaterials(projectId: string): { world: string; characters: string } {
  const world = contentRepo
    .getWorld(projectId)
    .map((section) => `## ${section.title}\n${section.content}`)
    .join('\n\n')
  const characters = contentRepo
    .getCharacters(projectId)
    .map((character) => `${character.name}：${character.profile}`)
    .join('\n')
  return { world, characters }
}

async function requestDraft(messages: ReturnType<typeof buildKgBuildMessages>) {
  const text = await streamChat({
    ...getActiveModel(),
    temperature: EXTRACTION_TEMPERATURE,
    messages
  })
  return parseAiGraphDraft(text)
}

/** AI 全书构建：基于世界观、角色、大纲抽取实体与关系，合并进现有图谱 */
export async function aiBuildGraph(projectId: string, instruction?: string): Promise<KgChangeSummary> {
  const project = projectRepo.getProject(projectId)
  const graph = graphRepo.getGraph(projectId)
  const draft = await requestDraft(
    buildKgBuildMessages({
      projectName: project.name,
      synopsis: project.synopsis,
      ...describeProjectMaterials(projectId),
      outline: describeOutline(buildTree(outlineRepo.getOutline(projectId))),
      existingNodes: describeExistingNodes(graph),
      instruction
    })
  )
  return mergeDraftIntoGraph(projectId, draft)
}

/** AI 扩展单个节点：围绕它补充新的关联实体与关系 */
export async function aiExpandNode(
  projectId: string,
  nodeId: string,
  instruction?: string
): Promise<KgChangeSummary> {
  const project = projectRepo.getProject(projectId)
  const graph = graphRepo.getGraph(projectId)
  const focus = graph.nodes.find((node) => node.id === nodeId)
  if (!focus) throw new Error('图谱节点不存在或已被删除')

  const nameById = new Map(graph.nodes.map((node) => [node.id, node.name]))
  const neighbors = graph.edges
    .filter((edge) => edge.sourceId === nodeId || edge.targetId === nodeId)
    .map((edge) => `${nameById.get(edge.sourceId)} -[${edge.relation}]-> ${nameById.get(edge.targetId)}`)
    .join('\n')

  const draft = await requestDraft(
    buildKgExpandMessages({
      projectName: project.name,
      synopsis: project.synopsis,
      ...describeProjectMaterials(projectId),
      focusName: focus.name,
      focusType: KG_NODE_TYPE_LABELS[focus.type],
      focusDescription: focus.description,
      neighbors,
      existingNodes: describeExistingNodes(graph),
      instruction
    })
  )
  return mergeDraftIntoGraph(projectId, draft)
}
