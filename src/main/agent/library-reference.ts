import { buildLibraryReferenceToken, extractLibraryReferenceIds } from '@shared/agent-reference-token'
import { getLibraryNoteTitle } from '@shared/library'
import type { AgentReferenceSnippet } from '@shared/types'

// 资料库 @ 引用（@资料:<笔记id>）的纯逻辑：把笔记整理成提示词数据块与随消息落库的引用片段。
// 笔记内容截断上限避免单篇长笔记挤占对话上下文；读取数据库由调用方完成后传入。

/** 注入提示词与落库片段的单篇资料库笔记最大字符数 */
export const LIBRARY_REFERENCE_MAX_CHARS = 6000

export interface LibraryReferenceNote {
  id: string
  title: string
  content: string
}

/** 收缩笔记正文：去掉首尾空白并限制长度，超长时明确标注省略 */
export function clampLibraryReferenceContent(content: string): string {
  const trimmed = content.trim()
  if (trimmed.length <= LIBRARY_REFERENCE_MAX_CHARS) return trimmed
  return `${trimmed.slice(0, LIBRARY_REFERENCE_MAX_CHARS)}\n…（笔记内容过长，后续已省略）`
}

/** 生成给模型看的资料库引用说明（每篇一段，带 noteId 与标题） */
export function describeLibraryReferences(notes: readonly LibraryReferenceNote[]): string[] {
  return notes.map((note) => {
    const title = getLibraryNoteTitle(note.title)
    const body = clampLibraryReferenceContent(note.content)
    return `- 《${title}》（noteId=${note.id}）\n${body || '（空笔记）'}`
  })
}

/**
 * 把输入中 @资料:<id> 解析为随用户消息保存的引用片段。
 * 不存在的笔记直接忽略（模型仍能看到原文 token），不阻塞任务。
 */
export function collectLibraryReferences(
  goal: string,
  notes: readonly LibraryReferenceNote[]
): AgentReferenceSnippet[] {
  const noteById = new Map(notes.map((note) => [note.id.toLowerCase(), note]))
  const references: AgentReferenceSnippet[] = []
  for (const noteId of extractLibraryReferenceIds(goal)) {
    const note = noteById.get(noteId.toLowerCase())
    if (!note) continue
    const title = getLibraryNoteTitle(note.title)
    const body = clampLibraryReferenceContent(note.content)
    references.push({
      token: buildLibraryReferenceToken(note.id),
      text: body ? `《${title}》\n\n${body}` : `《${title}》（空笔记）`
    })
  }
  return references
}
