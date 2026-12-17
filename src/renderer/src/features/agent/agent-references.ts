import { unwrap } from '@renderer/lib/ipc'
import { buildLibraryReferenceToken } from '@shared/agent-reference-token'
import { getLibraryNoteTitle, type LibraryNoteSummary } from '@shared/library'
import type { Chapter, OutlineNode } from '@shared/types'

/** @ 引用类型 id：新增类型只需在这里扩展并补充 buildAgentReferenceGroups 的一节 */
export type AgentReferenceKindId = 'chapter' | 'volume' | 'library'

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
  /** 引用原文（悬停展示），如资料库笔记摘要；写回会话引用表供消息 chip 悬停 */
  referenceText?: string
}

/** 类型 + 该类型下的候选列表 */
export interface AgentReferenceGroup extends AgentReferenceKind {
  items: AgentReference[]
}

/** 当前支持的类型；顺序即弹层展示顺序 */
export const AGENT_REFERENCE_KINDS: AgentReferenceKind[] = [
  { id: 'chapter', label: '章节', hint: '引用某一章的正文' },
  { id: 'volume', label: '卷', hint: '引用某一卷的大纲' },
  { id: 'library', label: '资料库', hint: '引用一篇资料库笔记' }
]

/** 候选上限：过多会让弹层难以浏览 */
const MAX_ITEMS = 200

/**
 * 由章节、大纲节点与资料库笔记生成两级候选。
 * 章节编号按展示序号从 1 开始（与章节列表一致），卷按 order 升序编号，
 * 与主进程 @ 引用解析规则一一对应；资料库笔记用 @资料:<id> 定位。
 */
export function buildAgentReferenceGroups(
  chapters: Chapter[],
  nodes: OutlineNode[],
  notes: LibraryNoteSummary[] = []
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
    })),
    library: notes.slice(0, MAX_ITEMS).map((note) => {
      const title = getLibraryNoteTitle(note.title)
      return {
        label: `资料 · ${title}`,
        insert: buildLibraryReferenceToken(note.id),
        referenceText: note.excerpt ? `《${title}》\n\n${note.excerpt}` : `《${title}》（空笔记）`
      }
    })
  }

  return AGENT_REFERENCE_KINDS.map((kind) => ({ ...kind, items: items[kind.id] })).filter(
    (group) => group.items.length > 0
  )
}

/**
 * 读取 @ 引用候选；projectId 为 null 时（全局向导）只返回资料库候选。
 * 任一读取失败时降级为空列表，不阻塞输入。
 */
export async function loadAgentReferenceGroups(
  projectId: string | null
): Promise<AgentReferenceGroup[]> {
  try {
    const [chapters, nodes, notes] = await Promise.all([
      projectId
        ? window.api.chapter.list(projectId).then(unwrap)
        : Promise.resolve([] as Chapter[]),
      projectId
        ? window.api.outline.get(projectId).then(unwrap)
        : Promise.resolve([] as OutlineNode[]),
      window.api.library
        .listNotes({ trashed: false, pinnedOnly: false, keyword: '', sort: 'updated' })
        .then(unwrap)
    ])
    return buildAgentReferenceGroups(chapters, nodes, notes)
  } catch {
    return []
  }
}
