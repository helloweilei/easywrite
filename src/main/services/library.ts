import { app, dialog } from 'electron'
import { basename, extname, join } from 'node:path'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import {
  LIBRARY_NOTE_CONTENT_MAX,
  LIBRARY_NOTE_TITLE_MAX,
  buildMarkdownExport,
  getLibraryNoteTitle,
  sanitizeLibraryFileName,
  type LibraryExportNotesResult,
  type SaveLibraryExportFileInput
} from '@shared/library'
import * as libraryRepo from '../db/library.repo'

// 资料库文件服务：文件导入与导出磁盘写入。
// 所有路径来自系统文件对话框，写入前统一校验大小并清理文件名。

const IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024
const EXPORT_FILTERS: Record<string, { name: string; extensions: string[] }> = {
  '.md': { name: 'Markdown', extensions: ['md'] },
  '.txt': { name: '纯文本', extensions: ['txt'] },
  '.html': { name: 'HTML 网页', extensions: ['html'] }
}

/** 通过文件对话框导入 .md / .txt 到资料库，返回导入数量；取消返回 null */
export async function importLibraryNotes(folderId: string | null): Promise<number | null> {
  const result = await dialog.showOpenDialog({
    title: '导入到资料库',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Markdown / 文本', extensions: ['md', 'markdown', 'txt'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null

  let imported = 0
  for (const filePath of result.filePaths) {
    const name = basename(filePath)
    const stats = statSync(filePath)
    if (stats.size > IMPORT_MAX_FILE_BYTES) {
      throw new Error(`文件「${name}」过大，单个文件不能超过 5MB`)
    }
    const content = readFileSync(filePath, 'utf-8')
    if (content.length > LIBRARY_NOTE_CONTENT_MAX) {
      throw new Error(`文件「${name}」内容超过单篇笔记字数上限`)
    }
    const title = basename(filePath, extname(filePath)).slice(0, LIBRARY_NOTE_TITLE_MAX)
    libraryRepo.createNoteWithContent(folderId, title, content)
    imported += 1
  }
  return imported
}

/** 选择导出目录，将多篇笔记分别写为 Markdown 文件；取消返回 null */
export async function exportLibraryNotes(
  noteIds: readonly string[]
): Promise<LibraryExportNotesResult | null> {
  const notes = libraryRepo.getNotesByIds(noteIds)
  const result = await dialog.showOpenDialog({
    title: '选择导出目录',
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const directory = result.filePaths[0]
  const usedNames = new Set<string>()
  for (const note of notes) {
    const baseName = sanitizeLibraryFileName(getLibraryNoteTitle(note.title))
    let fileName = `${baseName}.md`
    let suffix = 2
    while (usedNames.has(fileName.toLowerCase()) || existsSync(join(directory, fileName))) {
      fileName = `${baseName} (${suffix}).md`
      suffix += 1
    }
    usedNames.add(fileName.toLowerCase())
    writeFileSync(join(directory, fileName), buildMarkdownExport(note.title, note.content), 'utf-8')
  }
  return { directory, count: notes.length }
}

/** 单篇笔记导出：弹出保存对话框并把渲染好的内容写入磁盘；取消返回 null */
export async function saveLibraryExportFile(
  input: SaveLibraryExportFileInput
): Promise<string | null> {
  const extension = extname(input.fileName).toLowerCase()
  const filter = EXPORT_FILTERS[extension] ?? EXPORT_FILTERS['.md']
  const result = await dialog.showSaveDialog({
    title: '导出笔记',
    defaultPath: join(app.getPath('documents'), input.fileName),
    filters: [filter]
  })
  if (result.canceled || !result.filePath) return null
  const filePath = extname(result.filePath) ? result.filePath : `${result.filePath}${extension}`
  writeFileSync(filePath, input.content, 'utf-8')
  return filePath
}
