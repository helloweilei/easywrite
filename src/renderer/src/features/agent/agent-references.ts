import { unwrap } from '@renderer/lib/ipc'
import type { Chapter, OutlineNode } from '@shared/types'

/** @ 引用类型 id：新增类型只需在这里扩展并补充 buildAgentReferenceGroups 的一节 */
export type AgentReferenceKindId = 'chapter' | 'volume'

/** @ 引用的类型元信息（第一级菜单） */
export interface AgentReferenceKind {
  id: AgentReferenceKindId
  label: string
  hint: string
}

/** 具体可选项（第二级菜单）：insert 为插入输入框的引用文本，由主进程解析定位 */
export interface AgentReference {
  label: string
  insert: string
}

/** 类型 + 该类型下的候选列表 */
export interface AgentReferenceGroup extends AgentReferenceKind {
  items: AgentReference[]
}

/** 当前支持的类型；顺序即弹层展示顺序（后续可加「选区」「角色」等） */
export const AGENT_REFERENCE_KINDS: AgentReferenceKind[] = [
  { id: 'chapter', label: '章节', hint: '引用某一章的正文' },
  { id: 'volume', label: '卷', hint: '引用某一卷的大纲' }
]

/** 候选上限：过多会让弹层难以浏览 */
const MAX_ITEMS = 200

/**
 * 由章节与大纲节点生成两级候选。
 * 章节编号按展示序号从 1 开始（与章节列表一致），卷按 order 升序编号，
 * 与主进程 @ 引用解析规则一一对应。
 */
export function buildAgentReferenceGroups(
  chapters: Chapter[],
  nodes: OutlineNode[]
): AgentReferenceGroup[] {
  const orderedChapters = [...chapters].sort((left, right) => left.order - right.order)
  const volumes = nodes
    .filter((node) => node.type === 'volume')
    .sort((left, right) => left.order - right.order)

  const items: Record<AgentReferenceKindId, AgentReference[]> = {
    chapter: orderedChapters.slice(0, MAX_ITEMS).map((chapter, index) => ({
      label: `第${index + 1}章 · ${chapter.title}`,
      insert: `@第${index + 1}章`
    })),
    volume: volumes.map((node, index) => ({
      label: `第${index + 1}卷 · ${node.title}`,
      insert: `@卷${index + 1}`
    }))
  }

  return AGENT_REFERENCE_KINDS.map((kind) => ({ ...kind, items: items[kind.id] })).filter(
    (group) => group.items.length > 0 || group.id === 'chapter'
  )
}

/** 引用 token 语法：与主进程 targets.ts 保持一致 */
const REFERENCE_TOKEN_SOURCE =
  '@(?:节点[:：][0-9a-fA-F-]{36}|卷\\s*\\d+|第\\s*\\d+\\s*章(?:\\s*第\\s*\\d+\\s*段)?|\\d+|选中)'
// 判定单段是否整体是引用用非全局锚定正则，避免 lastIndex 干扰
const REFERENCE_TOKEN_EXACT = new RegExp(`^(?:${REFERENCE_TOKEN_SOURCE})$`)

// split 需要捕获组才能保留分隔符，否则引用 token 会被直接切掉
const REFERENCE_SPLIT = new RegExp(`(${REFERENCE_TOKEN_SOURCE})`)

/** 以引用 token 为界切分文本，便于渲染成 chip + 普通文本 */
export function splitAgentReferenceText(text: string): { text: string; isReference: boolean }[] {
  return text
    .split(REFERENCE_SPLIT)
    .filter((segment) => segment !== '')
    .map((segment) => ({ text: segment, isReference: REFERENCE_TOKEN_EXACT.test(segment) }))
}

/** 读取当前项目的 @ 引用候选；任一读取失败时降级为空列表，不阻塞输入 */
export async function loadAgentReferenceGroups(projectId: string): Promise<AgentReferenceGroup[]> {
  try {
    const [chapters, nodes] = await Promise.all([
      window.api.chapter.list(projectId).then(unwrap),
      window.api.outline.get(projectId).then(unwrap)
    ])
    return buildAgentReferenceGroups(chapters, nodes)
  } catch {
    return []
  }
}
