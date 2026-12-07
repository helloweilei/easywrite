import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as contentRepo from '../db/content.repo'
import * as outlineRepo from '../db/outline.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as projectRepo from '../db/project.repo'
import { generateChapter, stopGeneration } from '../services/generation'
import type { PipelineRunInput } from '@shared/ipc-schema'
import {
  buildCharactersMessages,
  buildOutlineMessages,
  buildWorldMessages,
  extractJSON
} from '../prompts'
import type { DraftScope, PipelineStage } from '@shared/types'

/** 运行中的流水线：控制器 + 当前正在生成的章节（中止时需单独停止章节生成） */
interface RunningPipeline {
  controller: AbortController
  chapterId: string | null
}

const running = new Map<string, RunningPipeline>()

/**
 * 停止某项目的流水线：中断阶段请求，并同时停止当前正在生成的章节。
 * 逐章生成使用独立 AbortController（见 generation.runStream），只 abort 流水线控制器无法中断它。
 */
export function stopPipeline(projectId: string): void {
  const entry = running.get(projectId)
  if (!entry) return
  entry.controller.abort()
  if (entry.chapterId) stopGeneration(entry.chapterId)
  running.delete(projectId)
}

/** 把项目已有世界观拼成文本，供跳过的阶段作为上下文续用 */
function existingWorldText(projectId: string): string {
  return contentRepo
    .getWorld(projectId)
    .map((section) => `${section.title}\n${section.content}`)
    .join('\n\n')
}

/** 把项目已有角色拼成文本，供跳过角色阶段时作为大纲阶段上下文 */
function existingCharactersText(projectId: string): string {
  return contentRepo
    .getCharacters(projectId)
    .map((character) => `${character.name}：${character.profile}`)
    .join('\n')
}

function progress(
  projectId: string,
  stage: PipelineStage,
  message: string,
  current: number,
  total: number
): void {
  broadcast(IPC_EVENTS.pipelineProgress, { projectId, stage, message, current, total })
}

/**
 * 流水线阶段的流式增量：界面用末尾文字展示「模型正在写什么」，
 * 阶段切换时由界面按 stage 变化清空，避免把上一阶段的文本接到下一阶段。
 */
function streamStageDraft(projectId: string, scope: DraftScope): (delta: string) => void {
  return (delta) => {
    if (delta) broadcast(IPC_EVENTS.draftDelta, { scope, targetId: projectId, delta })
  }
}

/**
 * 一键托管流水线：世界观 -> 角色 -> 大纲 -> 逐章正文。
 * 创作依据取自作品本身（简介 + 补充描述，缺省用书名），不再要求用户重新输入创意；
 * 世界观与大纲可按勾选跳过并沿用已有数据；逐章生成注入所选写作技巧与项目统一文风。
 */
export async function runPipeline(projectId: string, options: PipelineRunInput): Promise<void> {
  const model = getActiveModel()
  const controller = new AbortController()
  const entry: RunningPipeline = { controller, chapterId: null }
  running.set(projectId, entry)

  // 作品信息已在项目上：简介 + 补充描述作为创作依据，都为空时回退书名
  const project = projectRepo.getProject(projectId)
  const idea =
    [project.synopsis, options.note].filter((part) => part && part.trim()).join('\n\n') ||
    project.name

  try {
    // 1. 世界观（可选）：跳过时沿用已有设定，作为后续阶段的上下文
    let worldText = existingWorldText(projectId)
    if (options.generateWorld) {
      progress(projectId, 'world', '正在生成世界观设定…', 0, 4)
      worldText = await streamChat({
        ...model,
        messages: buildWorldMessages(idea),
        signal: controller.signal,
        onDelta: streamStageDraft(projectId, 'pipeline')
      })
      const world = extractJSON<{ sections: { title: string; content: string }[] }>(worldText)
      contentRepo.replaceWorld(projectId, world.sections)
      broadcast(IPC_EVENTS.worldChanged, { projectId })
    }

    // 2. 角色（可选）：跳过时沿用已有角色，作为大纲阶段的上下文
    let charText = existingCharactersText(projectId)
    if (options.generateCharacters) {
      progress(projectId, 'characters', '正在生成主要角色…', 1, 4)
      charText = await streamChat({
        ...model,
        messages: buildCharactersMessages(idea, worldText),
        signal: controller.signal,
        onDelta: streamStageDraft(projectId, 'pipeline')
      })
      const chars = extractJSON<{ characters: { name: string; profile: string }[] }>(charText)
      contentRepo.replaceCharacters(projectId, chars.characters)
      broadcast(IPC_EVENTS.charactersChanged, { projectId })
    }

    // 3. 大纲（可选）：跳过时沿用已有大纲；没有大纲则无法逐章创作，直接给出可读错误
    let nodes = outlineRepo.getOutline(projectId)
    if (options.generateOutline) {
      progress(projectId, 'outline', '正在规划章节大纲…', 2, 4)
      const outlineText = await streamChat({
        ...model,
        messages: buildOutlineMessages(idea, worldText, charText),
        signal: controller.signal,
        onDelta: streamStageDraft(projectId, 'pipeline')
      })
      const outline = extractJSON<{ chapters: { title: string; content: string }[] }>(outlineText)
      outlineRepo.replaceOutline(projectId, outline.chapters)
      // 重新读取以获得稳定的大纲节点 id 与顺序，用于后续回写章节关联
      nodes = outlineRepo.getOutline(projectId)
      broadcast(IPC_EVENTS.outlineChanged, { projectId })
    } else if (nodes.length === 0) {
      throw new Error('当前项目还没有大纲，请勾选「生成大纲」后重试，或先在大纲页生成')
    }

    // 4. 逐章正文（串行，保证前情摘要递进）
    const total = nodes.length
    for (let i = 0; i < total; i++) {
      if (controller.signal.aborted) break
      const node = nodes[i]
      progress(projectId, 'chapters', `正在创作第 ${i + 1}/${total} 章：${node.title}`, i, total)
      const chapter = chapterRepo.createChapter({ projectId, title: node.title })
      outlineRepo.linkChapter(node.id, chapter.id)
      // 记录当前章节：停止流水线时同步中断这一章的生成
      entry.chapterId = chapter.id
      await generateChapter(projectId, chapter.id, { skillIds: options.skillIds })
      entry.chapterId = null
      // 章节被单独停止（abort 被流式层静默吞掉）时也要退出循环
      if (controller.signal.aborted) break
    }

    if (controller.signal.aborted) {
      broadcast(IPC_EVENTS.pipelineDone, { projectId })
      return
    }
    progress(projectId, 'done', '全部章节创作完成', total, total)
    broadcast(IPC_EVENTS.pipelineDone, { projectId })
  } catch (err) {
    if (controller.signal.aborted) {
      broadcast(IPC_EVENTS.pipelineDone, { projectId })
      return
    }
    const message = err instanceof Error ? err.message : String(err)
    broadcast(IPC_EVENTS.pipelineError, { projectId, error: message })
  } finally {
    running.delete(projectId)
  }
}

/** 仅生成/重新生成大纲（基于已有世界观与角色），供大纲视图「AI 生成」使用 */
export async function generateOutlineOnly(projectId: string): Promise<void> {
  const model = getActiveModel()
  const project = projectRepo.getProject(projectId)
  const world = contentRepo
    .getWorld(projectId)
    .map((w) => `${w.title}\n${w.content}`)
    .join('\n\n')
  const chars = contentRepo
    .getCharacters(projectId)
    .map((c) => `${c.name}：${c.profile}`)
    .join('\n')
  const idea = project.synopsis || project.name
  const text = await streamChat({
    ...model,
    messages: buildOutlineMessages(idea, world, chars),
    // 大纲页据此显示「已生成 N 字」，避免点击后面板长时间没有任何反应
    onDelta: streamStageDraft(projectId, 'outline')
  })
  const outline = extractJSON<{ chapters: { title: string; content: string }[] }>(text)
  outlineRepo.replaceOutline(projectId, outline.chapters)
  broadcast(IPC_EVENTS.outlineChanged, { projectId })
}
