/**
 * @ 引用 token 的语法与切分（渲染层 chip 与主进程解析共用一份定义，避免两处正则漂移）。
 * 支持：@第3章 / @第3章第2段 / @3 / @卷1 / @节点:<id> / @选中 / @选段:3:120-180
 */

/** 无捕获组的 token 语法；渲染层切分时依赖外层唯一捕获组保留分隔符 */
export const AGENT_REFERENCE_TOKEN_SOURCE =
  '@(?:节点[:：][0-9a-fA-F-]{36}|卷\\s*\\d+|第\\s*\\d+\\s*章(?:\\s*第\\s*\\d+\\s*段)?|选段\\s*[:：]\\s*\\d+\\s*[:：]\\s*\\d+\\s*-\\s*\\d+|选中|\\d+)'

/**
 * 主进程匹配用：带捕获组的新正则。
 * 分组顺序：节点 id / 卷序号 / 章序号 / 段序号 / 选区章序号 / 选区起点 / 选区终点 / 纯数字简写。
 * 每次调用新建实例，避免全局匹配的 lastIndex 在多次解析间串扰。
 */
export function createAgentReferencePattern(): RegExp {
  return new RegExp(
    '@(?:节点[:：]([0-9a-fA-F-]{36})|卷\\s*(\\d+)|第\\s*(\\d+)\\s*章(?:\\s*第\\s*(\\d+)\\s*段)?|选段\\s*[:：]\\s*(\\d+)\\s*[:：]\\s*(\\d+)\\s*-\\s*(\\d+)|选中|(\\d+))',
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
        label: isReference ? (selectionReferenceLabel(segment) ?? segment) : segment
      }
    })
}
