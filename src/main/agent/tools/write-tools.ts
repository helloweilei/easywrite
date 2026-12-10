import { z } from 'zod'
import { registerTool } from '../registry'
import { createFingerprint } from '../fingerprint'
import { diffLines } from '../diff'
import { acquireChapterWriteLock } from '../write-lock'
import { broadcast } from '../../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { streamChat } from '../../llm/client'
import { getActiveModel } from '../../db/model.repo'
import { buildContext } from '../../services/context'
import { buildRewriteMessages } from '../../prompts'
import { applyRewrite } from '../../services/rewrite-range'
import type { ChapterWithContent } from '@shared/types'
import * as chapterRepo from '../../db/chapter.repo'
import * as versionRepo from '../../db/chapter-version.repo'

// 迭代 2 的 3 个写工具：精确区间替换 / 末尾追加 / 区间改写。
// 共同约定：
// - fingerprint 一律校验「整章正文」指纹（read 返回的也是整章指纹），防止期间用户改动导致区间错位；
// - 写前在写锁内执行，与手动生成互斥；写后更新摘要并快照 pre-ai / ai 版本；
// - 改动快照通过 ctx.recordChange 落库（任务级撤销依据）。

const rangeSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0)
})

const chapterReplaceRangeSchema = z.object({
  chapterId: z.string().min(1),
  range: rangeSchema,
  text: z.string().min(1).max(20000),
  /** 读取正文时返回的整章指纹，写入前校验防止定位漂移 */
  fingerprint: z.string().min(8).max(64),
  reason: z.string().max(200).optional()
})

const chapterAppendSchema = z.object({
  chapterId: z.string().min(1),
  text: z.string().min(1).max(20000),
  fingerprint: z.string().min(8).max(64)
})

const chapterRewriteRangeSchema = z.object({
  chapterId: z.string().min(1),
  range: rangeSchema,
  instruction: z.string().min(2).max(300),
  fingerprint: z.string().min(8).max(64)
})

/** 读取章节并校验归属，避免跨项目越权 */
function loadChapter(projectId: string, chapterId: string): ChapterWithContent {
  const chapter = chapterRepo.getChapter(chapterId)
  if (chapter.projectId !== projectId) throw new Error('章节不属于当前项目')
  return chapter
}

/** 校验整章正文指纹：不符说明正文已被用户改动，区间可能错位 */
function assertFingerprint(content: string, fingerprint: string): void {
  if (createFingerprint(content) !== fingerprint) {
    throw new Error('章节正文已被修改，请重新读取该章后再试')
  }
}

/** 严格校验区间：越界或空区间直接报错，让模型用正确区间自我修正 */
function assertRange(range: { start: number; end: number }, length: number): { start: number; end: number } {
  if (range.start < 0 || range.end > length || range.start >= range.end) {
    throw new Error(`区间越界（正文长度 ${length}）`)
  }
  return range
}

/** 更新摘要的简化实现（与生成流水线一致：去空白取前 200 字） */
function summarize(content: string): string {
  return content.replace(/\s+/g, '').slice(0, 200)
}

/** 写前 pre-ai 快照 -> 保存新正文 -> 写后 ai 快照 -> 广播章节变更 */
function applyChapterWrite(chapterId: string, newContent: string): void {
  versionRepo.createVersion(chapterId, 'pre-ai')
  chapterRepo.saveChapter({ id: chapterId, content: newContent, summary: summarize(newContent) })
  versionRepo.createVersion(chapterId, 'ai')
  broadcast(IPC_EVENTS.chapterChanged, { chapterId })
}

/** 改写区间生成的正文缓存：preview 阶段生成，run 阶段复用（避免二次调用模型） */
const rewriteCache = new Map<string, string>()

async function generateRewrite(
  projectId: string,
  chapterId: string,
  target: string,
  instruction: string,
  signal?: AbortSignal,
  onDelta?: (delta: string) => void
): Promise<string> {
  const model = getActiveModel()
  const ctx = buildContext(projectId, chapterId)
  return streamChat({
    ...model,
    messages: buildRewriteMessages(ctx, target, instruction, ''),
    signal,
    onDelta
  })
}

export function registerWriteTools(): void {
  registerTool({
    name: 'chapter.replace_range',
    description: '用给定文本精确替换章节的某个字符区间（区间以正文偏移表示）。改写前需先 chapter.read 拿到整章 fingerprint。',
    inputSchema: chapterReplaceRangeSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      const chapter = loadChapter(ctx.projectId, input.chapterId)
      assertFingerprint(chapter.content, input.fingerprint)
      const range = assertRange(input.range, chapter.content.length)
      const before = chapter.content.slice(range.start, range.end)
      return {
        entity: 'chapter',
        entityId: input.chapterId,
        label: `${chapter.title} · 区间替换`,
        before,
        after: input.text,
        diff: diffLines(before, input.text)
      }
    },
    run: async (input, ctx) => {
      const release = await acquireChapterWriteLock(input.chapterId)
      try {
        const chapter = loadChapter(ctx.projectId, input.chapterId)
        // 确认期间用户可能改动正文，写锁内必须再次校验指纹
        assertFingerprint(chapter.content, input.fingerprint)
        const range = assertRange(input.range, chapter.content.length)
        const newContent =
          chapter.content.slice(0, range.start) + input.text + chapter.content.slice(range.end)
        ctx.recordChange({
          entity: 'chapter',
          entityId: input.chapterId,
          before: chapter.content,
          after: newContent
        })
        applyChapterWrite(input.chapterId, newContent)
        return { chapterId: input.chapterId, replacedRange: [range.start, range.end], newLength: newContent.length }
      } finally {
        release()
      }
    }
  })

  registerTool({
    name: 'chapter.append',
    description: '在章节末尾追加正文（续写补充）。改写前需先 chapter.read 拿到整章 fingerprint。',
    inputSchema: chapterAppendSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      const chapter = loadChapter(ctx.projectId, input.chapterId)
      assertFingerprint(chapter.content, input.fingerprint)
      // 只展示末尾上下文 + 新增内容，避免整章 diff 噪音
      const tail = chapter.content.slice(-120)
      return {
        entity: 'chapter',
        entityId: input.chapterId,
        label: `${chapter.title} · 末尾追加`,
        before: tail,
        after: tail + input.text,
        diff: diffLines(tail, tail + input.text)
      }
    },
    run: async (input, ctx) => {
      const release = await acquireChapterWriteLock(input.chapterId)
      try {
        const chapter = loadChapter(ctx.projectId, input.chapterId)
        assertFingerprint(chapter.content, input.fingerprint)
        const newContent = chapter.content + input.text
        ctx.recordChange({
          entity: 'chapter',
          entityId: input.chapterId,
          before: chapter.content,
          after: newContent
        })
        applyChapterWrite(input.chapterId, newContent)
        return { chapterId: input.chapterId, newLength: newContent.length }
      } finally {
        release()
      }
    }
  })

  registerTool({
    name: 'chapter.rewrite_range',
    description: '按指令改写章节的某个字符区间（如「写得更紧张」）。会先调用模型生成改写稿供用户确认，确认后才应用。改写前需先 chapter.read 拿到整章 fingerprint。',
    inputSchema: chapterRewriteRangeSchema,
    risk: 'write',
    category: 'write',
    // 改写稿由模型逐字生成，声明后可在步骤卡片里实时展示
    stream: true,
    preview: async (input, ctx) => {
      const chapter = loadChapter(ctx.projectId, input.chapterId)
      assertFingerprint(chapter.content, input.fingerprint)
      const range = assertRange(input.range, chapter.content.length)
      const before = chapter.content.slice(range.start, range.end)
      const after = await generateRewrite(
        ctx.projectId,
        input.chapterId,
        before,
        input.instruction,
        ctx.signal,
        ctx.emitStream
      )
      rewriteCache.set(ctx.stepId, after)
      return {
        entity: 'chapter',
        entityId: input.chapterId,
        label: `${chapter.title} · 区间改写`,
        before,
        after,
        diff: diffLines(before, after)
      }
    },
    run: async (input, ctx) => {
      // 确认流程走 preview 时已有缓存；「本任务内信任」会跳过 preview，此时在这里补生成
      let after = rewriteCache.get(ctx.stepId)
      if (after === undefined) {
        const chapter = loadChapter(ctx.projectId, input.chapterId)
        assertFingerprint(chapter.content, input.fingerprint)
        const range = assertRange(input.range, chapter.content.length)
        const before = chapter.content.slice(range.start, range.end)
        after = await generateRewrite(
          ctx.projectId,
          input.chapterId,
          before,
          input.instruction,
          ctx.signal,
          ctx.emitStream
        )
      } else {
        rewriteCache.delete(ctx.stepId)
      }

      const release = await acquireChapterWriteLock(input.chapterId)
      try {
        const chapter = loadChapter(ctx.projectId, input.chapterId)
        assertFingerprint(chapter.content, input.fingerprint)
        const range = assertRange(input.range, chapter.content.length)
        const newContent = applyRewrite(chapter.content, range, after)
        ctx.recordChange({
          entity: 'chapter',
          entityId: input.chapterId,
          before: chapter.content,
          after: newContent
        })
        applyChapterWrite(input.chapterId, newContent)
        return { chapterId: input.chapterId, rewrittenRange: [range.start, range.end], newLength: newContent.length }
      } finally {
        release()
      }
    }
  })
}
