import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import {
  chapterActionSchema,
  chapterIdSchema,
  createChapterSchema,
  createChapterWithOutlineSchema,
  projectIdSchema,
  restoreChapterVersionSchema,
  rewriteSchema,
  saveChapterSchema,
  saveChapterVersionSchema
} from '@shared/ipc-schema'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'
import * as versionRepo from '../db/chapter-version.repo'
import { broadcast } from '../utils/events'
import {
  continueChapter,
  createChapterFromOutline,
  generateChapter,
  rewriteChapter,
  stopGeneration
} from '../services/generation'
import { createChapterWithOutline } from '../services/chapter-plan'
import { handle } from './shared'

/** 章节 IPC：章节本体、版本历史、生成/续写/改写 */
export function registerChapterHandlers(): void {
  // ---------- 章节本体 ----------
  handle(IPC_CHANNELS.chapter.list, projectIdSchema, (projectId) => chapterRepo.listChapters(projectId))
  handle(IPC_CHANNELS.chapter.get, chapterIdSchema, (id) => chapterRepo.getChapter(id))
  handle(IPC_CHANNELS.chapter.create, createChapterSchema, (input) => {
    const chapter = chapterRepo.createChapter(input)
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
    return chapter
  })
  // 新建章节并可同步生成大纲（AI 一键生成的第一步）：建章与细纲一起落库
  handle(IPC_CHANNELS.chapter.createWithOutline, createChapterWithOutlineSchema, ({ projectId, title }) =>
    createChapterWithOutline(projectId, title)
  )
  handle(IPC_CHANNELS.chapter.save, saveChapterSchema, (input) => chapterRepo.saveChapter(input))
  handle(IPC_CHANNELS.chapter.remove, chapterIdSchema, (id) => {
    chapterRepo.deleteChapter(id)
    // 章节删除后必须解绑大纲节点，否则大纲页会残留指向已删章节的「前往章节」
    for (const projectId of outlineRepo.unlinkChapter(id)) {
      broadcast(IPC_EVENTS.outlineChanged, { projectId })
    }
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: id })
  })

  // 生成/续写/改写：后台流式执行，立即返回；结果通过 chapter:* 事件推送
  handle(IPC_CHANNELS.chapter.generate, chapterActionSchema, ({ projectId, chapterId, options }) => {
    void generateChapter(projectId, chapterId, options).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.continue, chapterActionSchema, ({ projectId, chapterId, options }) => {
    void continueChapter(projectId, chapterId, options).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.rewrite, rewriteSchema, ({ projectId, chapterId, instruction, selectionRange, options }) => {
    void rewriteChapter(projectId, chapterId, instruction, options, selectionRange).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.stop, chapterIdSchema, (chapterId) => stopGeneration(chapterId))

  // ---------- 版本历史 ----------
  handle(IPC_CHANNELS.chapter.versions, chapterIdSchema, (chapterId) =>
    versionRepo.listVersions(chapterId)
  )
  handle(IPC_CHANNELS.chapter.saveVersion, saveChapterVersionSchema, ({ chapterId, source }) => {
    const version = versionRepo.createVersion(chapterId, source ?? 'manual')
    broadcast(IPC_EVENTS.chapterChanged, { chapterId })
    return version
  })
  handle(IPC_CHANNELS.chapter.restoreVersion, restoreChapterVersionSchema, ({ versionId }) => {
    const chapter = versionRepo.restoreVersion(versionId)
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
    return chapter
  })
}
