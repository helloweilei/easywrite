import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as contentRepo from '../db/content.repo'
import * as outlineRepo from '../db/outline.repo'
import * as projectRepo from '../db/project.repo'
import { buildChapterPlanMessages, extractJSON } from '../prompts'
import type { ChapterWithOutlineResult } from '@shared/types'

const UNTITLED_CHAPTER = '未命名章节'
/** 提供给模型参考的最近章节数：过多会稀释重点，过少则接不上前情 */
const RECENT_CHAPTER_COUNT = 5
const OUTLINE_EXCERPT_LENGTH = 120

/** 组装已有章节概要（标题 + 细纲摘录），让模型知道故事已经写到哪 */
function describeExistingChapters(projectId: string): string {
  const chapterNodes = outlineRepo
    .getOutline(projectId)
    .filter((node) => node.type === 'chapter')
  if (chapterNodes.length === 0) return '（暂无章节，这是本书的第一章）'

  return chapterNodes
    .slice(-RECENT_CHAPTER_COUNT)
    .map((node, index) => {
      const excerpt = node.content.replace(/\s+/g, ' ').slice(0, OUTLINE_EXCERPT_LENGTH)
      return `${index + 1}. ${node.title}${excerpt ? `：${excerpt}` : ''}`
    })
    .join('\n')
}

/** 让模型规划本章标题与细纲；无标题时由模型拟定 */
async function planChapter(
  projectId: string,
  titleHint: string
): Promise<{ title: string; outline: string }> {
  const model = getActiveModel()
  const project = projectRepo.getProject(projectId)
  const world = contentRepo
    .getWorld(projectId)
    .map((section) => `${section.title}\n${section.content}`)
    .join('\n\n')
  const characters = contentRepo
    .getCharacters(projectId)
    .map((character) => `${character.name}：${character.profile}`)
    .join('\n')

  const text = await streamChat({
    ...model,
    messages: buildChapterPlanMessages({
      idea: project.synopsis || project.name,
      world,
      characters,
      existingChapters: describeExistingChapters(projectId),
      titleHint
    }),
    // 输出是 JSON，界面上只用来显示「已生成多少字」，不直接渲染原文
    onDelta: (delta) => {
      if (delta) broadcast(IPC_EVENTS.draftDelta, { scope: 'chapterPlan', targetId: projectId, delta })
    }
  })
  const plan = extractJSON<{ title?: string; outline?: string }>(text)
  return { title: (plan.title ?? '').trim(), outline: (plan.outline ?? '').trim() }
}

/**
 * 新建章节：可选指定标题，由 AI 拟定标题（未指定时）并生成本章细纲，
 * 细纲写入大纲树并与章节建立关联，正文生成时据此精确取用。
 * 大纲生成失败不阻塞建章：仍创建空白章节并返回 warning，避免用户操作完全落空。
 */
export async function createChapterWithOutline(
  projectId: string,
  requestedTitle?: string
): Promise<ChapterWithOutlineResult> {
  let title = requestedTitle?.trim() ?? ''
  let outline = ''
  let warning: string | null = null

  try {
    const plan = await planChapter(projectId, title)
    title = title || plan.title
    outline = plan.outline
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    warning = `大纲生成失败，已创建空白章节：${message}`
  }

  const chapter = chapterRepo.createChapter({
    projectId,
    title: title || UNTITLED_CHAPTER
  })

  let nodeId: string | null = null
  if (outline) {
    const node = outlineRepo.createOutlineNode({
      projectId,
      title: chapter.title,
      content: outline,
      type: 'chapter'
    })
    outlineRepo.linkChapter(node.id, chapter.id)
    nodeId = node.id
  }

  broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
  if (nodeId) broadcast(IPC_EVENTS.outlineChanged, { projectId })

  return { chapterId: chapter.id, nodeId, warning }
}
