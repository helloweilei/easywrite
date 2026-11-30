import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as contentRepo from '../db/content.repo'
import * as outlineRepo from '../db/outline.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as projectRepo from '../db/project.repo'
import { generateChapter } from '../services/generation'
import {
  buildCharactersMessages,
  buildOutlineMessages,
  buildWorldMessages,
  extractJSON
} from '../prompts'
import type { PipelineStage } from '@shared/types'

// 运行中的流水线：projectId -> AbortController
const running = new Map<string, AbortController>()

/** 停止某项目的流水线 */
export function stopPipeline(projectId: string): void {
  running.get(projectId)?.abort()
  running.delete(projectId)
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
 * 一键托管流水线：世界观 -> 角色 -> 大纲 -> 逐章正文。
 * 每阶段产物即时落库；逐章复用单章生成服务，串行执行。
 */
export async function runPipeline(projectId: string, idea: string): Promise<void> {
  const model = getActiveModel()
  const controller = new AbortController()
  running.set(projectId, controller)

  try {
    // 1. 世界观
    progress(projectId, 'world', '正在生成世界观设定…', 0, 4)
    const worldText = await streamChat({
      ...model,
      messages: buildWorldMessages(idea),
      signal: controller.signal
    })
    const world = extractJSON<{ sections: { title: string; content: string }[] }>(worldText)
    contentRepo.replaceWorld(projectId, world.sections)
    broadcast(IPC_EVENTS.worldChanged, { projectId })

    // 2. 角色
    progress(projectId, 'characters', '正在生成主要角色…', 1, 4)
    const charText = await streamChat({
      ...model,
      messages: buildCharactersMessages(idea, worldText),
      signal: controller.signal
    })
    const chars = extractJSON<{ characters: { name: string; profile: string }[] }>(charText)
    contentRepo.replaceCharacters(projectId, chars.characters)
    broadcast(IPC_EVENTS.charactersChanged, { projectId })

    // 3. 大纲
    progress(projectId, 'outline', '正在规划章节大纲…', 2, 4)
    const outlineText = await streamChat({
      ...model,
      messages: buildOutlineMessages(idea, worldText, charText),
      signal: controller.signal
    })
    const outline = extractJSON<{ chapters: { title: string; content: string }[] }>(outlineText)
    outlineRepo.replaceOutline(projectId, outline.chapters)
    // 重新读取以获得稳定的大纲节点 id 与顺序，用于后续回写章节关联
    const nodes = outlineRepo.getOutline(projectId)
    broadcast(IPC_EVENTS.outlineChanged, { projectId })

    // 4. 逐章正文（串行，保证前情摘要递进）
    const total = nodes.length
    for (let i = 0; i < total; i++) {
      const node = nodes[i]
      progress(projectId, 'chapters', `正在创作第 ${i + 1}/${total} 章：${node.title}`, i, total)
      const chapter = chapterRepo.createChapter({ projectId, title: node.title })
      outlineRepo.linkChapter(node.id, chapter.id)
      await generateChapter(projectId, chapter.id)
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
  const text = await streamChat({ ...model, messages: buildOutlineMessages(idea, world, chars) })
  const outline = extractJSON<{ chapters: { title: string; content: string }[] }>(text)
  outlineRepo.replaceOutline(projectId, outline.chapters)
  broadcast(IPC_EVENTS.outlineChanged, { projectId })
}
