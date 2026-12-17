/**
 * @ 引用 token 的语法与切分（渲染层 chip 与主进程解析共用一份定义，避免两处正则漂移）。
 * 支持：@第3章 / @第3章第2段 / @3 / @卷1 / @节点:<id> / @选中 / @选段:3:120-180 / @资料:<id>
 */

/** 无捕获组的 token 语法；渲染层切分时依赖外层唯一捕获组保留分隔符 */
export const AGENT_REFERENCE_TOKEN_SOURCE =
  '@(?:节点[:：][0-9a-fA-F-]{36}|卷\\s*\\d+|第\\s*\\d+\\s*章(?:\\s*第\\s*\\d+\\s*段)?|选段\\s*[:：]\\s*\\d+\\s*[:：]\\s*\\d+\\s*-\\s*\\d+|选中|\\d+|资料[:：][0-9a-fA-F-]{36})'

/**
 * 主进程匹配用：带捕获组的新正则。
 * 分组顺序：节点 id / 卷序号 / 章序号 / 段序号 / 选区章序号 / 选区起点 / 选区终点 / 纯数字简写 / 资料库笔记 id。
 * 每次调用新建实例，避免全局匹配的 lastIndex 在多次解析间串扰。
 */
export function createAgentReferencePattern(): RegExp {
  return new RegExp(
    '@(?:节点[:：]([0-9a-fA-F-]{36})|卷\\s*(\\d+)|第\\s*(\\d+)\\s*章(?:\\s*第\\s*(\\d+)\\s*段)?|选段\\s*[:：]\\s*(\\d+)\\s*[:：]\\s*(\\d+)\\s*-\\s*(\\d+)|选中|(\\d+)|资料[:：]([0-9a-fA-F-]{36}))',
    'g'
  )
}

/** 选区引用 token 的精确匹配 */
const SELECTION_TOKEN_EXACT = /^@选段\s*[:：]\s*(\d+)\s*[:：]\s*(\d+)\s*-\s*(\d+)$/

/**
 * 正文选区的引用 token：@选段:章节序号:起始-结束。
 * 章节与区间一起编进 token，跨进程、落库回看时都不依赖渲染层的临时选区状态。
 */
export function buildSelectionReferenceToken(
  chapterNumber: number,
  start: number,
  end: number
): string {
  const from = Math.max(0, Math.floor(start))
  const to = Math.max(from, Math.floor(end))
  return `@选段:${chapterNumber}:${from}-${to}`
}

/** 从选区 token 还原章节序号与字符区间；非选区 token 返回 null */
export function parseSelectionReferenceToken(
  token: string
): { chapterNumber: number; start: number; end: number } | null {
  const match = SELECTION_TOKEN_EXACT.exec(token)
  if (!match) return null
  return { chapterNumber: Number(match[1]), start: Number(match[2]), end: Number(match[3]) }
}

/** 选区引用的展示文案；非选区 token 返回 null，由调用方沿用既有展示 */
export function selectionReferenceLabel(insert: string): string | null {
  const selection = parseSelectionReferenceToken(insert)
  if (!selection) return null
  return `第${selection.chapterNumber}章 · 选段（${selection.end - selection.start} 字）`
}

/** 选区引用 token 的精确匹配 */
const LIBRARY_TOKEN_EXACT = /^@资料\s*[:：]\s*([0-9a-fA-F-]{36})$/

/** 资料库笔记引用 token：@资料:<笔记id> */
export function buildLibraryReferenceToken(noteId: string): string {
  return `@资料:${noteId.trim()}`
}

/** 从资料库引用 token 还原笔记 id；非资料库 token 返回 null */
export function parseLibraryReferenceToken(token: string): string | null {
  const match = LIBRARY_TOKEN_EXACT.exec(token)
  return match ? match[1] : null
}

/** 资料库引用的展示文案；token 不含标题，这里只给出类型文案，标题由候选列表展示 */
export function libraryReferenceLabel(insert: string): string | null {
  return parseLibraryReferenceToken(insert) ? '资料库笔记' : null
}

/** 提取输入里所有 @资料:<id> 引用的笔记 id（按出现顺序去重） */
export function extractLibraryReferenceIds(text: string): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(createAgentReferencePattern())) {
    const noteId = match[9]
    if (!noteId || seen.has(noteId.toLowerCase())) continue
    seen.add(noteId.toLowerCase())
    ids.push(noteId.toLowerCase())
  }
  return ids
}

/** 引用切分结果：引用段带可读 label，普通文本 label 即原文 */
export interface AgentReferenceSegment {
  text: string
  isReference: boolean
  label: string
}

const REFERENCE_TOKEN_EXACT = new RegExp(`^(?:${AGENT_REFERENCE_TOKEN_SOURCE})$`)
const REFERENCE_SPLIT = new RegExp(`(${AGENT_REFERENCE_TOKEN_SOURCE})`)

/** 以引用 token 为界切分文本，便于渲染成 chip + 普通文本 */
export function splitAgentReferenceText(text: string): AgentReferenceSegment[] {
  return text
    .split(REFERENCE_SPLIT)
    .filter((segment) => segment !== '')
    .map((segment) => {
      const isReference = REFERENCE_TOKEN_EXACT.test(segment)
      return {
        text: segment,
        isReference,
        label: isReference
          ? (selectionReferenceLabel(segment) ??
            libraryReferenceLabel(segment) ??
            segment)
          : segment
      }
    })
}
