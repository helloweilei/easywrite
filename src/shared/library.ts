import { z } from 'zod'

// 资料库领域模型：独立于作品的全局 Markdown 笔记空间（类似备忘录）。
// 类型与 zod schema 同源推导，主进程（落库/导出）与渲染进程（列表/编辑）共用。
// 纯函数集中在此处，便于单元测试与跨进程复用。

export const LIBRARY_FOLDER_NAME_MAX = 60
export const LIBRARY_NOTE_TITLE_MAX = 200
export const LIBRARY_NOTE_CONTENT_MAX = 200_000
export const LIBRARY_NOTE_EXCERPT_MAX = 140

export const LIBRARY_SORTS = ['updated', 'created', 'title'] as const

/** 粘贴图片素材的自定义协议与单张大小上限 */
export const LIBRARY_ASSET_SCHEME = 'easywrite-asset'
export const LIBRARY_IMAGE_MAX_BYTES = 10 * 1024 * 1024

export const librarySortSchema = z.enum(LIBRARY_SORTS)

export type LibrarySort = z.infer<typeof librarySortSchema>

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  updated: '最近更新',
  created: '最近创建',
  title: '按标题'
}

export const LIBRARY_EXPORT_FORMATS = ['md', 'txt', 'html'] as const

export type LibraryExportFormat = (typeof LIBRARY_EXPORT_FORMATS)[number]

export interface LibraryFolder {
  id: string
  name: string
  sortOrder: number
  /** 文件夹内未删除笔记数，用于侧栏计数展示 */
  noteCount: number
  createdAt: string
  updatedAt: string
}

/** 列表摘要：不含正文，避免一次加载全部大文本 */
export interface LibraryNoteSummary {
  id: string
  folderId: string | null
  folderName: string | null
  title: string
  excerpt: string
  pinned: boolean
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

/** 笔记详情：摘要 + Markdown 原文 */
export interface LibraryNote extends LibraryNoteSummary {
  content: string
}

// ---------------- IPC 入参 ----------------

export const libraryFolderIdSchema = z.string().uuid()

export const libraryNoteIdSchema = z.string().uuid()

export const saveLibraryFolderSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, '请输入文件夹名称').max(LIBRARY_FOLDER_NAME_MAX)
})

export type SaveLibraryFolderInput = z.infer<typeof saveLibraryFolderSchema>

export const listLibraryNotesSchema = z.object({
  /** undefined 表示全部笔记，null 表示未分类，字符串为指定文件夹 */
  folderId: z.string().uuid().nullable().optional(),
  trashed: z.boolean().default(false),
  pinnedOnly: z.boolean().default(false),
  keyword: z.string().max(100).default(''),
  sort: librarySortSchema.default('updated')
})

export type ListLibraryNotesInput = z.infer<typeof listLibraryNotesSchema>

export const createLibraryNoteSchema = z.object({
  folderId: z.string().uuid().nullable().default(null)
})

export type CreateLibraryNoteInput = z.infer<typeof createLibraryNoteSchema>

export const saveLibraryNoteSchema = z.object({
  id: z.string().uuid(),
  title: z.string().max(LIBRARY_NOTE_TITLE_MAX).default(''),
  content: z.string().max(LIBRARY_NOTE_CONTENT_MAX).default('')
})

export type SaveLibraryNoteInput = z.infer<typeof saveLibraryNoteSchema>

export const setLibraryNotePinnedSchema = z.object({
  id: z.string().uuid(),
  pinned: z.boolean()
})

export type SetLibraryNotePinnedInput = z.infer<typeof setLibraryNotePinnedSchema>

export const moveLibraryNoteSchema = z.object({
  id: z.string().uuid(),
  folderId: z.string().uuid().nullable().default(null)
})

export type MoveLibraryNoteInput = z.infer<typeof moveLibraryNoteSchema>

export const importLibraryFilesSchema = z.object({
  folderId: z.string().uuid().nullable().default(null)
})

export type ImportLibraryFilesInput = z.infer<typeof importLibraryFilesSchema>

export const exportLibraryNotesSchema = z.object({
  noteIds: z.array(z.string().uuid()).min(1).max(2000)
})

export type ExportLibraryNotesInput = z.infer<typeof exportLibraryNotesSchema>

/** 导出文件名不允许路径分隔符与系统非法字符，由渲染进程按标题生成后交给主进程落盘 */
export const saveLibraryExportFileSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((name) => !/[\\/:*?"<>|\u0000-\u001f]/.test(name), '文件名包含非法字符')
    .refine((name) => /\.(md|txt|html)$/i.test(name), '导出文件名格式不正确'),
  content: z.string().max(5_000_000)
})

export type SaveLibraryExportFileInput = z.infer<typeof saveLibraryExportFileSchema>

/** 粘贴图片：渲染进程把剪贴板位图转成 data URL，主进程落盘到本地素材目录 */
export const saveLibraryImageSchema = z.object({
  dataUrl: z
    .string()
    .min(1)
    .max(Math.ceil(LIBRARY_IMAGE_MAX_BYTES * 1.4))
    .regex(/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i, '仅支持 PNG / JPEG / WebP / GIF 图片')
})

export type SaveLibraryImageInput = z.infer<typeof saveLibraryImageSchema>

export interface LibraryExportNotesResult {
  directory: string
  count: number
}

// ---------------- 纯函数 ----------------

/** 列表与导出使用的显示标题：空标题回退为「未命名笔记」 */
export function getLibraryNoteTitle(title: string): string {
  const trimmed = title.trim()
  return trimmed || '未命名笔记'
}

/** 去掉常见 Markdown 标记得到近似纯文本，供摘要与 TXT 导出使用 */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}([-*+]|\d+\.)\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s{0,3}([-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s{0,3}([-*_]\s*){3,}$/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*\|?([^\n]*)\|?\s*$/gm, (line) => {
      // 表格行：去掉分隔线与竖线，保留单元格文本
      if (!line.includes('|')) return line
      if (/^\s*\|?\s*:?-{2,}/.test(line)) return ''
      return line
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' ')
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

/** 构造 SQL LIKE 模糊匹配模式（转义通配符） */
export function toLibraryLikePattern(keyword: string): string {
  return `%${escapeLikePattern(keyword.trim())}%`
}

/**
 * 生成列表摘要：优先定位搜索关键词上下文，否则取正文开头；保留省略号提示。
 */
export function buildLibraryNoteExcerpt(
  content: string,
  keyword = '',
  maxLength = LIBRARY_NOTE_EXCERPT_MAX
): string {
  const plain = markdownToPlainText(content).replace(/\s+/g, ' ').trim()
  if (!plain) return ''
  if (plain.length <= maxLength) return plain
  const needle = keyword.trim().toLowerCase()
  if (needle) {
    const index = plain.toLowerCase().indexOf(needle)
    if (index >= 0) {
      const lead = Math.max(0, Math.min(index - 24, plain.length - maxLength))
      const slice = plain.slice(lead, lead + maxLength)
      return `${lead > 0 ? '…' : ''}${slice}${lead + maxLength < plain.length ? '…' : ''}`
    }
  }
  return `${plain.slice(0, maxLength)}…`
}

/** 导出 Markdown：标题作为一级标题写在正文前 */
export function buildMarkdownExport(title: string, content: string): string {
  const body = content.trim()
  return `# ${getLibraryNoteTitle(title)}\n\n${body}\n`
}

/** 导出纯文本：标题 + 去除 Markdown 标记后的正文 */
export function buildPlainTextExport(title: string, content: string): string {
  const body = markdownToPlainText(content)
  return `${getLibraryNoteTitle(title)}\n\n${body}\n`
}

/** 预览前把 Markdown 中的原始 HTML 标签转义为普通文本，避免预览注入脚本与事件属性（不改动已存正文） */
export function escapeRawHtmlForPreview(markdown: string): string {
  return markdown.replace(/<(?=\/?[a-zA-Z!])/g, '&lt;')
}

/** 从剪贴板等无标题文本中提取首行作为笔记标题：去掉常见 Markdown 前缀并限长 */
export function deriveLibraryNoteTitleFromContent(content: string): string {
  const firstLine = content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  if (!firstLine) return ''
  const cleaned = markdownToPlainText(firstLine)
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 40).trim() || firstLine.slice(0, 40).trim()
}

/** 清理文件名中的非法字符并限制长度，避免导出/批量导出时路径异常 */
export function sanitizeLibraryFileName(name: string, fallback = '未命名笔记'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80)
    .trim()
  return cleaned || fallback
}

/** 格式化资料库时间：同年显示月日时分，跨年补年份；非法时间返回空串 */
export function formatLibraryTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number): string => String(value).padStart(2, '0')
  const monthDayTime = `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  return date.getFullYear() === now.getFullYear()
    ? monthDayTime
    : `${date.getFullYear()}-${monthDayTime}`
}
