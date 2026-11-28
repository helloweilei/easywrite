import { app } from 'electron'
import { dirname, join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'

/** 章节正文文件路径：<userData>/projects/<projectId>/chapters/<chapterId>.md */
export function chapterFilePath(projectId: string, chapterId: string): string {
  return join(app.getPath('userData'), 'projects', projectId, 'chapters', `${chapterId}.md`)
}

/** 读取章节正文；文件不存在时返回空串 */
export function readChapterContent(projectId: string, chapterId: string): string {
  const file = chapterFilePath(projectId, chapterId)
  if (!existsSync(file)) return ''
  return readFileSync(file, 'utf-8')
}

/** 写入章节正文（自动创建目录） */
export function writeChapterContent(projectId: string, chapterId: string, content: string): void {
  const file = chapterFilePath(projectId, chapterId)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf-8')
}

/** 删除章节正文文件（若存在） */
export function deleteChapterContent(projectId: string, chapterId: string): void {
  const file = chapterFilePath(projectId, chapterId)
  if (existsSync(file)) unlinkSync(file)
}
