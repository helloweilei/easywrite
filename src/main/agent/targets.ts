import { createFingerprint } from './fingerprint'
import { createAgentReferencePattern } from '@shared/agent-reference-token'
import type { AgentReferenceSnippet, AgentTarget } from '@shared/types'

/**
 * @ 引用的定位与解析（纯函数，便于单测）。
 * 支持语法：@第3章 / @3 / @第3章第2段 / @卷1 / @节点:<id> / @选中 / @选段:3:120-180
 * 只做「文本 → 结构化目标」的换算，不读写数据库；章节正文由调用方按需加载后传入。
 */

/** 解析所需的最小书籍快照：章节（正文可选，段落定位需要）与大纲节点 */
export interface BookSnapshot {
  chapters: { id: string; title: string; order: number; content?: string }[]
  nodes: { id: string; type: string; title: string; order: number; chapterId: string | null }[]
  /** 编辑器当前选区；提供后 @选中 才能解析 */
  selection?: { chapterId: string; start: number; end: number } | null
}

/**
 * 章节列表 + 需要正文的展示序号 -> 解析快照。
 * @ 引用里的章节序号从 1 开始，而库内 order 从 0 开始：
 * 第 N 章对应排序后的第 N 条（下标 N-1），不能直接用 order 命中。
 */
export function selectChapterContent(
  chapters: { id: string; title: string; order: number }[],
  orders: Set<number>,
  loadContent: (chapterId: string) => string | undefined
): BookSnapshot['chapters'] {
  return [...chapters]
    .sort((left, right) => left.order - right.order)
    .map((chapter, index) => {
      if (!orders.has(index + 1)) return { ...chapter }
      const content = loadContent(chapter.id)
      return content === undefined ? { ...chapter } : { ...chapter, content }
    })
}

/** 计算第 index 段（1 起）在正文中的字符区间与该段文本；空行分段与设计文档一致 */
function locateParagraph(
  content: string,
  index: number
): { start: number; end: number; text: string } | null {
  let cursor = 0
  let current = 1
  // 用带捕获组的分隔符切分，可在遍历时累计真实偏移
  const parts = content.split(/(\n{2,})/)
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i]
    if (text.trim()) {
      if (current === index) {
        const leading = text.length - text.trimStart().length
        const start = cursor + leading
        return { start, end: start + text.trim().length, text: text.trim() }
      }
      current += 1
    }
    cursor += text.length + (parts[i + 1]?.length ?? 0)
  }
  return null
}

/** 按展示序号（1 起）查找章节：库内 order 从 0 开始，序号取排序后的位置 */
function findChapter(
  book: BookSnapshot,
  order: number
): BookSnapshot['chapters'][number] | undefined {
  const ordered = [...book.chapters].sort((left, right) => left.order - right.order)
  return ordered[order - 1]
}

/** 章节在目录中的展示序号（1 起） */
function chapterNumberOf(
  book: BookSnapshot,
  chapterId?: string
): number {
  if (!chapterId) return 0
  const ordered = [...book.chapters].sort((left, right) => left.order - right.order)
  return ordered.findIndex((chapter) => chapter.id === chapterId) + 1
}

/** 去重：同一目标（同 kind + id/区间）只保留一次，避免重复注入提示 */
function dedupe(targets: AgentTarget[]): AgentTarget[] {
  const seen = new Set<string>()
  return targets.filter((target) => {
    const key = [
      target.kind,
      target.chapterId ?? '',
      target.nodeId ?? '',
      target.noteId ?? '',
      target.start ?? '',
      target.end ?? ''
    ].join(':')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * 把用户输入里的 @ 引用解析成结构化目标。
 * 无法定位的引用直接忽略（模型仍能看到原文），保证解析永不阻塞任务。
 */
export function parseAgentTargets(text: string, book: BookSnapshot): AgentTarget[] {
  const targets: AgentTarget[] = []

  for (const match of text.matchAll(createAgentReferencePattern())) {
    const [
      ,
      nodeId,
      volumeOrder,
      chapterOrder,
      paragraphOrder,
      rangeOrder,
      rangeStart,
      rangeEnd,
      bareOrder
    ] = match

    if (nodeId) {
      const node = book.nodes.find((item) => item.id.toLowerCase() === nodeId.toLowerCase())
      if (node) targets.push({ kind: 'node', nodeId: node.id })
      continue
    }

    if (volumeOrder) {
      // 卷按 order 升序编号（与 UI 展示一致）
      const volumes = book.nodes
        .filter((node) => node.type === 'volume')
        .sort((left, right) => left.order - right.order)
      const volume = volumes[Number(volumeOrder) - 1]
      if (volume) targets.push({ kind: 'volume', nodeId: volume.id })
      continue
    }

    if (rangeOrder) {
      const chapter = findChapter(book, Number(rangeOrder))
      if (!chapter) continue
      const start = Number(rangeStart)
      // 越界或反向区间说明选区已失效：退化为整章引用，避免指向错误片段
      const limit = chapter.content?.length
      const end = limit === undefined ? Number(rangeEnd) : Math.min(Number(rangeEnd), limit)
      if (end <= start) {
        targets.push({ kind: 'chapter', chapterId: chapter.id })
        continue
      }
      targets.push({
        kind: 'range',
        chapterId: chapter.id,
        start,
        end,
        // 写工具校验的是整章指纹：随定位结果一起给出，模型不必为了拿指纹再读一遍全章
        ...(chapter.content !== undefined
          ? { fingerprint: createFingerprint(chapter.content) }
          : {})
      })
      continue
    }

    const order = Number(chapterOrder ?? bareOrder)
    if (!order) continue
    const chapter = findChapter(book, order)
    if (!chapter) continue

    if (!paragraphOrder) {
      targets.push({
        kind: 'chapter',
        chapterId: chapter.id,
        ...(chapter.content !== undefined ? { fingerprint: createFingerprint(chapter.content) } : {})
      })
      continue
    }

    // 段落定位需要正文：调用方未加载时退化为整章引用，避免给出错误区间
    const paragraph = chapter.content ? locateParagraph(chapter.content, Number(paragraphOrder)) : null
    if (!paragraph) {
      targets.push({ kind: 'chapter', chapterId: chapter.id })
      continue
    }
    targets.push({
      kind: 'paragraph',
      chapterId: chapter.id,
      start: paragraph.start,
      end: paragraph.end,
      fingerprint: createFingerprint(paragraph.text)
    })
  }

  const selection = book.selection
  if (selection && text.includes('@选中') && selection.end > selection.start) {
    targets.push({
      kind: 'range',
      chapterId: selection.chapterId,
      start: selection.start,
      end: selection.end
    })
  }

  return dedupe(targets)
}

/**
 * 收集输入里选区引用（@选段）对应的原文，供消息落库与提示词直接使用。
 * 依赖快照里这些章节已加载正文（collectReferencedChapterOrders 会带上选区章号）；
 * 正文缺失或区间失效时跳过，避免把错误片段记进消息。
 */
export function collectSelectionReferences(
  text: string,
  book: BookSnapshot
): AgentReferenceSnippet[] {
  const references: AgentReferenceSnippet[] = []
  const seen = new Set<string>()

  for (const match of text.matchAll(createAgentReferencePattern())) {
    const rangeOrder = match[5]
    if (!rangeOrder) continue
    const chapter = findChapter(book, Number(rangeOrder))
    if (!chapter?.content) continue

    const start = Number(match[6])
    const end = Math.min(Number(match[7]), chapter.content.length)
    if (end <= start) continue

    const token = match[0]
    const key = `${token}:${start}-${end}`
    if (seen.has(key)) continue
    seen.add(key)

    references.push({
      token,
      chapterId: chapter.id,
      chapterNumber: Number(rangeOrder),
      start,
      end,
      text: chapter.content.slice(start, end)
    })
  }

  return references
}

/** 把解析结果渲染成系统提示里的「已定位引用」清单，供模型直接使用 id 与区间 */
export function describeAgentTargets(targets: AgentTarget[], book: BookSnapshot): string[] {
  const chapterOf = (chapterId?: string): BookSnapshot['chapters'][number] | undefined =>
    chapterId ? book.chapters.find((chapter) => chapter.id === chapterId) : undefined
  const nodeOf = (nodeId?: string): BookSnapshot['nodes'][number] | undefined =>
    nodeId ? book.nodes.find((node) => node.id === nodeId) : undefined

  return targets.map((target) => {
    if (target.kind === 'node') {
      const node = nodeOf(target.nodeId)
      return `- 大纲节点《${node?.title ?? '未知'}》（nodeId=${target.nodeId}）`
    }
    if (target.kind === 'volume') {
      const node = nodeOf(target.nodeId)
      return `- 卷《${node?.title ?? '未知'}》（nodeId=${target.nodeId}）`
    }
    const chapter = chapterOf(target.chapterId)
    const number = chapterNumberOf(book, target.chapterId) || '?'
    const position = `第${number}章《${chapter?.title ?? '未知'}》（chapterId=${target.chapterId}）`
    if (target.kind === 'paragraph') {
      return `- ${position} 第 ${target.start}-${target.end} 字符区间（段落引用）`
    }
    if (target.kind === 'range') {
      // 引用原文随定位结果一起给出：模型不必再整章检索一遍；指纹供直接写入时校验
      const quoted =
        chapter?.content && target.start !== undefined && target.end !== undefined
          ? chapter.content.slice(target.start, target.end)
          : ''
      return `- ${position} 第 ${target.start}-${target.end} 字符区间（选区引用${
        target.fingerprint ? `，fingerprint=${target.fingerprint}` : ''
      }）${quoted ? `，原文如下，可直接使用：\n${quoted}` : ''}`
    }
    return `- ${position} 整章${target.fingerprint ? `（fingerprint=${target.fingerprint}）` : ''}`
  })
}

/**
 * 从用户输入里粗略取出被 @ 提到的章节序号，供调用方决定只加载哪几章正文。
 * 解析本身不依赖它，仅用于减少一次性读取全书的开销。
 */
export function collectReferencedChapterOrders(text: string): number[] {
  const orders = new Set<number>()
  for (const match of text.matchAll(createAgentReferencePattern())) {
    // 分组顺序：章节序号 / 段落序号 / 选区章号 / 纯数字简写
    const order = Number(match[3] ?? match[5] ?? match[8])
    if (order > 0) orders.add(order)
  }
  return [...orders]
}
