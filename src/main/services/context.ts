import * as chapterRepo from '../db/chapter.repo'
import * as projectRepo from '../db/project.repo'
import * as contentRepo from '../db/content.repo'
import * as outlineRepo from '../db/outline.repo'
import type { ContextConfig, ContextPreview } from '@shared/types'

/**
 * 组装生成某章所需的上下文（世界观 + 角色 + 大纲 + 前情摘要）。
 * config 为空（或字段为 null）时注入全部——与旧版行为完全一致；
 * 数组则按 id 白名单裁剪，空数组等价于不注入（渲染端「上下文面板」的勾选结果）。
 */
export function buildContext(
  projectId: string,
  chapterId: string,
  config?: ContextConfig
): {
  projectName: string
  synopsis: string
  world: string
  characters: string
  chapterTitle: string
  chapterOutline: string
  prevSummary: string
} {
  const project = projectRepo.getProject(projectId)

  const worldFilter = config?.worldSectionIds ?? null
  const world = contentRepo
    .getWorld(projectId)
    .filter((w) => !worldFilter || worldFilter.includes(w.id))
    .map((w) => `## ${w.title}\n${w.content}`)
    .join('\n\n')

  const characterFilter = config?.characterIds ?? null
  const characters = contentRepo
    .getCharacters(projectId)
    .filter((c) => !characterFilter || characterFilter.includes(c.id))
    .map((c) => `${c.name}：${c.profile}`)
    .join('\n')

  const outline = outlineRepo.getOutline(projectId)
  const chapter = chapterRepo.getChapter(chapterId)
  const chapterOutline = findChapterOutline(outline, chapterId, chapter.title)

  // 前情提要：拼接本章之前各章摘要（滚动摘要的简化版）
  const includePrevSummary = config?.includePrevSummary ?? true
  const prevSummary = includePrevSummary
    ? chapterRepo
        .listChapters(projectId)
        .filter((c) => c.order < chapter.order && c.summary)
        .map((c) => c.summary)
        .join('\n')
    : ''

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
 * 取某章的细纲文本：优先按 chapter_id 精确关联（旧数据未关联时回退标题匹配）；
 * 树形大纲下若章节节点带细纲子节点（beat），拼接为完整细纲。
 */
function findChapterOutline(
  nodes: { id: string; chapterId: string | null; type: string; title: string; content: string; parentId: string | null }[],
  chapterId: string,
  chapterTitle: string
): string {
  const linked =
    nodes.find((o) => o.chapterId === chapterId) ?? nodes.find((o) => o.title === chapterTitle)
  if (!linked) return ''

  const beats = nodes.filter((o) => o.parentId === linked.id && o.type === 'beat')
  if (beats.length === 0) return linked.content
  // 章节级说明 + 逐条细纲，保持既有「细纲为一段文本」的提示词形态
  const beatText = beats.map((b, i) => `${i + 1}. ${b.content || b.title}`).join('\n')
  return [linked.content, beatText].filter(Boolean).join('\n')
}

/** 上下文预览：返回生成时实际会注入的条目（全量），勾选状态由渲染端管理 */
export function getContextPreview(projectId: string, chapterId: string): ContextPreview {
  const chapter = chapterRepo.getChapter(chapterId)
  const outline = outlineRepo.getOutline(projectId)

  return {
    worldSections: contentRepo.getWorld(projectId).map((w) => ({
      id: w.id,
      title: w.title,
      content: w.content
    })),
    characters: contentRepo.getCharacters(projectId).map((c) => ({
      id: c.id,
      name: c.name,
      profile: c.profile
    })),
    prevSummary: chapterRepo
      .listChapters(projectId)
      .filter((c) => c.order < chapter.order && c.summary)
      .map((c) => c.summary)
      .join('\n'),
    chapterOutline: findChapterOutline(outline, chapterId, chapter.title)
  }
}
