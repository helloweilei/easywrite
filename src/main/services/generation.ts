import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'
import * as versionRepo from '../db/chapter-version.repo'
import * as promptRepo from '../db/prompt-block.repo'
import * as projectRepo from '../db/project.repo'
import { buildContext } from './context'
import {
  applyRewrite,
  normalizeSelection,
  sliceTarget,
  type TextRange
} from './rewrite-range'
import {
  buildChapterMessages,
  buildContinueMessages,
  buildRewriteMessages,
  composeGuidance
} from '../prompts'
import { acquireChapterWriteLock } from '../agent/write-lock'
import { shouldApplyCharacterNaming } from '../prompts/auto-skills'
import {
  CHARACTER_NAMING_SKILL_ID,
  CHARACTER_NAMING_SKILL_PROMPT
} from '../prompts/skill-presets'
import type { GenerationOptions } from '@shared/types'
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

/**
 * 解析生成选项为系统提示附加段：项目文风 + 写作技巧列表。
 * 文风是项目属性（同一项目统一使用），从项目记录读取而非请求参数；
 * 预设/技巧被删除时静默降级（只跳过该片段），不让一次生成因此失败。
 *
 * context 用于「涉及角色时自动应用角色起名技巧」：本章上下文里有角色，
 * 或标题/细纲/改写指令提到角色，就把内置技巧追加到技巧列表末尾（已手动选中则不重复）。
 */
function resolveGuidance(
  projectId: string,
  options?: GenerationOptions,
  context?: { hasCharacters?: boolean; hintText?: string }
): string {
  try {
    const project = projectRepo.getProject(projectId)
    const stylePresetId = project.stylePresetId
    const stylePrompt = stylePresetId
      ? promptRepo.listStyles().find((s) => s.id === stylePresetId)?.prompt
      : undefined
    // 未显式指定技巧时回退项目默认（Agent 可通过 skill.apply 批量应用）
    const skillIds = options?.skillIds?.length ? options.skillIds : project.skillIds
    const skills = promptRepo.listSkills()
    const skillPrompts = skills.filter((s) => skillIds.includes(s.id)).map((s) => s.prompt)

    if (
      shouldApplyCharacterNaming(context?.hintText ?? '', { hasCharacters: context?.hasCharacters })
    ) {
      // 优先用数据库里的版本（内置技巧可编辑），读不到时回退内置文案
      const loaded = skills.find((s) => s.id === CHARACTER_NAMING_SKILL_ID)?.prompt
      const namingPrompt = (loaded || CHARACTER_NAMING_SKILL_PROMPT).trim()
      if (namingPrompt && !skillPrompts.includes(namingPrompt)) {
        skillPrompts.push(namingPrompt)
      }
    }

    return composeGuidance(stylePrompt, skillPrompts)
  } catch {
    return ''
  }
}

/** 生成上下文的角色提及文本：章节标题 + 细纲，用于判断是否涉及角色 */
function characterHintText(ctx: { chapterTitle: string; chapterOutline: string }): string {
  return `${ctx.chapterTitle}\n${ctx.chapterOutline}`
}

/**
 * 统一流式执行：转发增量、落库、广播完成/失败。
 * 版本快照策略：流式开始前对当前正文存 pre-ai 快照（AI 覆盖前的手动成果），
 * 成功后对新正文存 ai 快照——用户可随时在版本历史中回滚任一节点。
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

  // 与 Agent 写工具共用同一把章节写入锁：同一章的生成/改写串行，避免互相覆盖
  const release = await acquireChapterWriteLock(chapterId)

  // AI 即将覆盖/追加正文，先把当前状态存档（内容未变化时 repo 会自动跳过）
  try {
    versionRepo.createVersion(chapterId, 'pre-ai')
  } catch {
    // 快照失败不阻塞生成：版本历史是辅助能力，主流程优先
  }

  try {
    const full = await streamChat({
      ...model,
      messages,
      signal: controller.signal,
      onDelta: (delta) => broadcast(IPC_EVENTS.chapterDelta, { chapterId, delta })
    })
    await onDone(full)
    try {
      versionRepo.createVersion(chapterId, 'ai')
    } catch {
      // 同上：快照失败不影响生成结果
    }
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
    release()
    controllers.delete(chapterId)
  }
}

/** 整章生成：完成后覆盖本章正文 */
export async function generateChapter(
  projectId: string,
  chapterId: string,
  options?: GenerationOptions
): Promise<void> {
  const ctx = buildContext(projectId, chapterId, options?.context)
  const guidance = resolveGuidance(projectId, options, {
    hasCharacters: Boolean(ctx.characters),
    hintText: characterHintText(ctx)
  })
  await runStream(chapterId, buildChapterMessages(ctx, guidance), (full) => {
    chapterRepo.saveChapter({ id: chapterId, content: full, summary: summarize(full) })
  })
}

/** 续写：完成后把新内容追加到已有正文 */
export async function continueChapter(
  projectId: string,
  chapterId: string,
  options?: GenerationOptions
): Promise<void> {
  const chapter = chapterRepo.getChapter(chapterId)
  const ctx = buildContext(projectId, chapterId, options?.context)
  const guidance = resolveGuidance(projectId, options, {
    hasCharacters: Boolean(ctx.characters),
    hintText: characterHintText(ctx)
  })
  await runStream(chapterId, buildContinueMessages(ctx, chapter.content, guidance), (full) => {
    const content = chapter.content + full
    chapterRepo.saveChapter({ id: chapterId, content, summary: summarize(content) })
  })
}

/** 改写：有选区则只改写选中区间（按偏移精确替换），否则改写整章 */
export async function rewriteChapter(
  projectId: string,
  chapterId: string,
  instruction: string,
  options?: GenerationOptions,
  selectionRange?: TextRange
): Promise<void> {
  const chapter = chapterRepo.getChapter(chapterId)
  const ctx = buildContext(projectId, chapterId, options?.context)
  const guidance = resolveGuidance(projectId, options, {
    hasCharacters: Boolean(ctx.characters),
    // 改写指令本身也可能要求「给这个新角色起个名」
    hintText: `${characterHintText(ctx)}\n${instruction}`
  })
  // 以落库正文为基准偏移，夹取越界值；空/纯空白选区回退为整章
  const range = normalizeSelection(chapter.content, selectionRange)

  await runStream(
    chapterId,
    buildRewriteMessages(ctx, sliceTarget(chapter.content, range), instruction, guidance),
    (full) => {
      const content = applyRewrite(chapter.content, range, full)
      chapterRepo.saveChapter({ id: chapterId, content, summary: summarize(content) })
    }
  )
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
  // 只有章节级节点能对应正文章节；细纲/卷/总纲无独立正文的语义
  if (node.type !== 'chapter') throw new Error('只有章节级大纲节点可以创建章节')

  let chapterId = node.chapterId
  // 历史数据可能残留指向已删章节的关联：读不到就当作未关联，重建章节并覆盖关联
  if (chapterId) {
    try {
      chapterRepo.getChapter(chapterId)
    } catch {
      chapterId = null
    }
  }

  if (!chapterId) {
    const chapter = chapterRepo.createChapter({ projectId, title: node.title })
    chapterId = chapter.id
    outlineRepo.linkChapter(nodeId, chapterId)
    broadcast(IPC_EVENTS.outlineChanged, { projectId })
    broadcast(IPC_EVENTS.chapterChanged, { chapterId })
  }

  return chapterId
}
