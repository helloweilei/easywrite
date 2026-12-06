import * as chapterRepo from '../db/chapter.repo'

/**
 * 章节展示序号：对用户与模型统一从 1 开始（库内 sort_order 从 0 开始）。
 * 系统提示、工具返回与 @ 引用都使用这个序号，避免「第 1 章」错位到第二章。
 */
export function getChapterNumber(projectId: string, chapterId: string): number {
  const index = chapterRepo
    .listChapters(projectId)
    .findIndex((chapter) => chapter.id === chapterId)
  return index + 1
}
