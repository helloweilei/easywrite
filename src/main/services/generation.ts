import { broadcast } from '../events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as projectRepo from '../db/project.repo'
import * as contentRepo from '../db/content.repo'
import * as outlineRepo from '../db/outline.repo'
import {
  buildChapterMessages,
  buildContinueMessages,
  buildRewriteMessages,
  type ChapterContext
} from '../prompts'
import type { ChatMessage } from '../llm/client'

// 进行中的生成任务：chapterId -> AbortController，用于「停止」
const controllers = new Map<string, AbortController>()

/** 取消某章的生成/续写/改写 */
export function stopGeneration(chapterId: string): void {
  controllers.get(chapterId)?.abort()
  controllers.delete(chapterId)
}

/** 生成后更新摘要：取正文前若干字作为滚动摘要的简化实现（后续可替换为模型摘要） */
function summarize(content: string): string {
  return content.replace(/\s+/g, '').slice(0, 200)
}

/** 组装生成某章所需的上下文（世界观 + 角色 + 大纲 + 前情摘要） */
function buildContext(projectId: string, chapterId: string): ChapterContext {
  const project = projectRepo.getProject(projectId)
  const world = contentRepo
    .getWorld(projectId)
    .map((w) => `## ${w.title}\n${w.content}`)
    .join('\n\n')
  const characters = contentRepo
    .getCharacters(projectId)
    .map((c) => `${c.name}：${c.profile}`)
    .join('\n')
  const outline = outlineRepo.getOutline(projectId)
  const chapter = chapterRepo.getChapter(chapterId)
  // 优先按 chapter_id 精确关联；旧数据未关联时回退标题匹配
  const chapterOutline =
    outline.find((o) => o.chapterId === chapterId)?.content ??
    outline.find((o) => o.title === chapter.title)?.content ??
    ''

  // 前情提要：拼接本章之前各章摘要（滚动摘要的简化版）
  const prevSummary = chapterRepo
    .listChapters(projectId)
    .filter((c) => c.order < chapter.order && c.summary)
    .map((c) => c.summary)
    .join('\n')

  return {
    projectName: project.name,
    synopsis: project.synopsis,
    world,
    characters,
    chapterTitle: chapter.title,
    chapterOutline,
    prevSummary
  }
}

/**
 * 统一流式执行：转发增量、落库、广播完成/失败。
 * 取消时安静结束；真实错误会广播后继续抛出（供流水线中断）。
 */
async function runStream(
  chapterId: string,
  messages: ChatMessage[],
  onDone: (full: string) => void | Promise<void>
): Promise<void> {
  const model = getActiveModel()
  const controller = new AbortController()
  controllers.set(chapterId, controller)

  try {
    const full = await streamChat({
      ...model,
      messages,
      signal: controller.signal,
      onDelta: (delta) => broadcast(IPC_EVENTS.chapterDelta, { chapterId, delta })
    })
    await onDone(full)
    broadcast(IPC_EVENTS.chapterDone, { chapterId })
    broadcast(IPC_EVENTS.chapterChanged, { chapterId })
  } catch (err) {
    if (controller.signal.aborted) {
      broadcast(IPC_EVENTS.chapterDone, { chapterId })
      return
    }
    const message = err instanceof Error ? err.message : String(err)
    broadcast(IPC_EVENTS.chapterError, { chapterId, error: message })
    throw err
  } finally {
    controllers.delete(chapterId)
  }
}

/** 整章生成：完成后覆盖本章正文 */
export async function generateChapter(projectId: string, chapterId: string): Promise<void> {
  const ctx = buildContext(projectId, chapterId)
  await runStream(chapterId, buildChapterMessages(ctx), (full) => {
    chapterRepo.saveChapter({ id: chapterId, content: full, summary: summarize(full) })
  })
}

/** 续写：完成后把新内容追加到已有正文 */
export async function continueChapter(projectId: string, chapterId: string): Promise<void> {
  const chapter = chapterRepo.getChapter(chapterId)
  const ctx = buildContext(projectId, chapterId)
  await runStream(chapterId, buildContinueMessages(ctx, chapter.content), (full) => {
    const content = chapter.content + full
    chapterRepo.saveChapter({ id: chapterId, content, summary: summarize(content) })
  })
}

/** 改写：有选区则替换选区，否则替换整章 */
export async function rewriteChapter(
  projectId: string,
  chapterId: string,
  instruction: string,
  selection?: string
): Promise<void> {
  const chapter = chapterRepo.getChapter(chapterId)
  const ctx = buildContext(projectId, chapterId)
  const hasSelection = Boolean(selection?.trim())
  const target = hasSelection ? (selection as string) : chapter.content

  await runStream(chapterId, buildRewriteMessages(ctx, target, instruction), (full) => {
    const content = hasSelection ? chapter.content.replace(selection as string, full) : full
    chapterRepo.saveChapter({ id: chapterId, content, summary: summarize(content) })
  })
}

/**
 * 从大纲节点创建（或复用）对应章节并建立关联：
 * 只创建空白章节，不在此处自动生成正文——生成统一在章节编辑器中由用户显式触发，
 * 避免「大纲一点即生成」这类无确认的隐式修改。返回章节 id 供前端跳转定位。
 */
export async function createChapterFromOutline(
  projectId: string,
  nodeId: string
): Promise<string> {
  const node = outlineRepo.getOutlineNode(nodeId)
  if (node.projectId !== projectId) throw new Error('大纲节点不属于当前项目')

  let chapterId = node.chapterId
  if (!chapterId) {
    const chapter = chapterRepo.createChapter({ projectId, title: node.title })
    chapterId = chapter.id
    outlineRepo.linkChapter(nodeId, chapterId)
    broadcast(IPC_EVENTS.outlineChanged, { projectId })
  }

  return chapterId
}
