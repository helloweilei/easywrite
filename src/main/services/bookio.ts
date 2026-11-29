import { BrowserWindow, dialog } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import * as chapterRepo from '../db/chapter.repo'
import * as projectRepo from '../db/project.repo'
import { splitImportedChapters } from './chapter-split'
import type { Chapter } from '@shared/types'

// 导入文件大小上限：10MB（约千万字级文本），防御性拒绝异常大文件拖垮内存
const MAX_IMPORT_BYTES = 10 * 1024 * 1024

export type ExportFormat = 'md' | 'txt'

/** 聚焦窗口（无则不设父窗口），对话框保持模态于当前应用 */
function parentWindow(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? undefined
}

/** 弹保存框：有聚焦窗口时挂为模态，否则独立弹出 */
async function saveDialog(
  title: string,
  defaultPath: string,
  format: ExportFormat
): Promise<string | null> {
  const options = { title, defaultPath, filters: formatFilters(format) }
  const win = parentWindow()
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options)
  return result.canceled || !result.filePath ? null : result.filePath
}

function formatFilters(format: ExportFormat): Electron.FileFilter[] {
  return format === 'md'
    ? [{ name: 'Markdown', extensions: ['md'] }]
    : [{ name: '纯文本', extensions: ['txt'] }]
}

function assembleChapter(chapter: Chapter, content: string, format: ExportFormat, index: number): string {
  const number = `第 ${index + 1} 章 ${chapter.title}`
  if (format === 'md') return `## ${number}\n\n${content}`
  return `${number}\n\n${content}`
}

/** 组装整本书内容：书名 + 简介 + 各章正文 */
function buildBookContent(
  project: { name: string; synopsis: string },
  chapters: { meta: Chapter; content: string }[],
  format: ExportFormat
): string {
  const head =
    format === 'md'
      ? `# ${project.name}\n\n${project.synopsis}\n`
      : `${project.name}\n\n${project.synopsis}\n`
  const body = chapters
    .map((c, i) => assembleChapter(c.meta, c.content, format, i))
    .join('\n\n---\n\n')
  return `${head}\n${body}\n`
}

/** 导出整本书（Markdown / TXT）：弹出保存对话框，返回写入路径；用户取消返回 null */
export async function exportBook(projectId: string, format: ExportFormat): Promise<string | null> {
  const project = projectRepo.getProject(projectId)
  const chapters = chapterRepo.listChapters(projectId).map((meta) => ({
    meta,
    content: chapterRepo.getChapter(meta.id).content
  }))

  const filePath = await saveDialog('导出全书', `${sanitizeFileName(project.name)}.${format}`, format)
  if (!filePath) return null

  writeFileSync(filePath, buildBookContent(project, chapters, format), 'utf-8')
  return filePath
}

/** 导出单章正文 */
export async function exportChapter(
  chapterId: string,
  format: ExportFormat
): Promise<string | null> {
  const chapter = chapterRepo.getChapter(chapterId)
  const index = chapterRepo
    .listChapters(chapter.projectId)
    .findIndex((c) => c.id === chapterId)

  const filePath = await saveDialog(
    '导出章节',
    `${sanitizeFileName(chapter.title)}.${format}`,
    format
  )
  if (!filePath) return null

  writeFileSync(
    filePath,
    assembleChapter(chapter, chapter.content, format, Math.max(0, index)),
    'utf-8'
  )
  return filePath
}

/** 文件名非法字符替换（Windows 保留字符集） */
function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名'
}

/** 导入 TXT/MD 并按章节标题拆分为多章，返回新章节的标题列表（取消返回 null） */
export async function importChapters(projectId: string): Promise<string[] | null> {
  const options: Electron.OpenDialogOptions = {
    title: '导入文稿',
    properties: ['openFile'],
    filters: [{ name: '文本文档', extensions: ['txt', 'md', 'markdown'] }]
  }
  const win = parentWindow()
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null

  const file = result.filePaths[0]
  const raw = readFileSync(file, 'utf-8')
  if (raw.length > MAX_IMPORT_BYTES) throw new Error('文件过大（超过 10MB），请拆分后导入')

  const fallbackTitle = sanitizeFileName(basename(file, '.txt').replace(/\.md(own)?$/, ''))
  const sections = splitImportedChapters(raw).map((section) => ({
    title: section.title === '前言' && fallbackTitle ? `前言 · ${fallbackTitle}` : section.title,
    content: section.content.trim()
  }))

  const created: string[] = []
  for (const section of sections) {
    const chapter = chapterRepo.createChapter({
      projectId,
      title: section.title || '未命名章节'
    })
    chapterRepo.saveChapter({ id: chapter.id, content: section.content })
    created.push(chapter.title)
  }
  return created
}
