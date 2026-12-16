import {
  getLibraryNoteTitle,
  sanitizeLibraryFileName,
  type LibraryExportFormat,
  type LibraryNote,
  type LibraryNoteSummary,
  type LibrarySort,
  type ListLibraryNotesInput
} from '@shared/library'

// 资料库视图层的纯逻辑：分类作用域到查询参数的映射、摘要排序、导出文件名等。
// 不依赖 React 与 IPC，便于复用和推理。

export type LibraryScope =
  | { kind: 'all' }
  | { kind: 'pinned' }
  | { kind: 'trash' }
  | { kind: 'uncategorized' }
  | { kind: 'folder'; folderId: string }

export function isTrashedScope(scope: LibraryScope): boolean {
  return scope.kind === 'trash'
}

/** 新建/导入时落到的文件夹：文件夹作用域落到该文件夹，其余一律未分类 */
export function resolveCreateFolderId(scope: LibraryScope): string | null {
  if (scope.kind === 'folder') return scope.folderId
  if (scope.kind === 'trash' || scope.kind === 'pinned') return null
  return null
}

export function buildListInput(
  scope: LibraryScope,
  keyword: string,
  sort: LibrarySort
): ListLibraryNotesInput {
  const base: ListLibraryNotesInput = {
    trashed: scope.kind === 'trash',
    pinnedOnly: scope.kind === 'pinned',
    keyword,
    sort
  }
  if (scope.kind === 'folder') return { ...base, folderId: scope.folderId }
  if (scope.kind === 'uncategorized') return { ...base, folderId: null }
  return base
}

function compareNotes(first: LibraryNoteSummary, second: LibraryNoteSummary, sort: LibrarySort): number {
  if (first.pinned !== second.pinned) return first.pinned ? -1 : 1
  if (sort === 'title') {
    return getLibraryNoteTitle(first.title).localeCompare(getLibraryNoteTitle(second.title), 'zh-Hans-CN')
  }
  const firstTime = sort === 'created' ? first.createdAt : first.updatedAt
  const secondTime = sort === 'created' ? second.createdAt : second.updatedAt
  return secondTime.localeCompare(firstTime)
}

/** 按「置顶优先 + 当前排序」重排列表，返回新数组以保持状态不可变 */
export function sortNoteSummaries(
  notes: readonly LibraryNoteSummary[],
  sort: LibrarySort
): LibraryNoteSummary[] {
  return [...notes].sort((first, second) => compareNotes(first, second, sort))
}

/** 把笔记详情投影为列表摘要，供保存/置顶/移动后就地更新列表项 */
export function toNoteSummary(note: LibraryNote): LibraryNoteSummary {
  return {
    id: note.id,
    folderId: note.folderId,
    folderName: note.folderName,
    title: note.title,
    excerpt: note.excerpt,
    pinned: note.pinned,
    deletedAt: note.deletedAt,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  }
}

/** 标题与正文都是空白（含仅输入空白字符）时视为空笔记 */
export function isBlankNote(note: { title: string; content: string }): boolean {
  return !note.title.trim() && !note.content.trim()
}

/** 单篇导出文件名：标题清理后拼上对应扩展名 */
export function buildExportFileName(title: string, format: LibraryExportFormat): string {
  return `${sanitizeLibraryFileName(getLibraryNoteTitle(title))}.${format}`
}
