import type { OutlineNode, OutlineNodeType } from './types'

/** 各类型节点的中文名：标题展示、按钮文案、提示语共用同一份定义（不含图标，便于纯逻辑单测） */
export const OUTLINE_TYPE_LABEL: Record<OutlineNodeType, string> = {
  root: '总纲',
  volume: '卷',
  chapter: '章',
  beat: '细纲'
}

/** 新建节点时的默认标题：卷/章的序号由展示层统一加，标题里不再重复「卷」「章」二字 */
export function defaultNodeTitle(type: OutlineNodeType): string {
  if (type === 'volume' || type === 'chapter') return '未命名'
  return `未命名${OUTLINE_TYPE_LABEL[type]}`
}

/** 标题中可能自带的序号前缀（第 N 章/节/回/卷）：AI 生成或手填时常见，展示时统一由编号接管 */
const ORDINAL_PREFIX = /^\s*第\s*[0-9一二三四五六七八九十百千零两]+\s*[章节回卷]\s*[:：、.．]?\s*/

/** 去掉标题自带的序号，避免出现「第 3 章：第 3 章 雨夜」这类重复 */
export function stripOrdinalPrefix(title: string): string {
  return title.replace(ORDINAL_PREFIX, '').trim() || title
}

/**
 * 用于跨表匹配的标题规范化：去掉序号前缀与全部空白。
 * 大纲节点与章节的标题常一方带「第 N 章」、一方不带，需要抹平差异才能按标题对齐。
 */
export function normalizeOutlineTitle(title: string): string {
  return stripOrdinalPrefix(title).replace(/\s+/g, '')
}

export interface OutlineTitleParts {
  /** 主标题文本 */
  text: string
  /** 需要弱化显示的附加说明（细纲等）；卷/章由编号表达，不追加 */
  hint?: string
}

/**
 * 节点标题的展示形态：卷与章统一为「第 N 卷：标题」「第 N 章：标题」，
 * 其余类型保持原标题（总纲全书唯一，不再追加类型词）。
 * 编号由树的中序遍历得出，未拿到编号时退回原标题 + 类型词。
 */
export function formatOutlineTitle(node: OutlineNode, ordinal?: number): OutlineTitleParts {
  if (node.type === 'volume' || node.type === 'chapter') {
    if (!ordinal) return { text: node.title, hint: OUTLINE_TYPE_LABEL[node.type] }
    const unit = node.type === 'volume' ? '卷' : '章'
    return { text: `第 ${ordinal} ${unit}：${stripOrdinalPrefix(node.title)}` }
  }
  if (node.type === 'beat') return { text: node.title }
  return { text: node.title }
}
