import { normalizeOutlineTitle } from '@shared/outline-title'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'

/** 默认标题没有辨识度，按标题匹配会把章节错配到随机的「未命名」节点上，必须排除 */
const PLACEHOLDER_TITLES = new Set(['未命名', '未命名章节', '未命名卷'])

/**
 * 修复「章节 ↔ 大纲节点」的关联，幂等执行，在大纲读取前调用。
 *
 * 两件事：
 * 1. 清理悬空关联：节点指向的章节已被删除时解除关联，让按钮回到「创建章节」；
 * 2. 按标题回填：手动建章、流水线建章等路径只写 chapter 表，不会写 outline_node.chapter_id，
 *    大纲页因此把已有正文的章节误显示为「创建章节」。仅当标题规范化后唯一匹配时才关联，
 *    存在歧义（多个同名章节）一律跳过，宁缺毋滥。
 *
 * @returns 是否发生了改动（调用方据此决定是否广播大纲变更）
 */
export function linkChaptersByTitle(projectId: string): boolean {
  const nodes = outlineRepo.getOutline(projectId)
  if (nodes.length === 0) return false

  const chapters = chapterRepo.listChapters(projectId)
  const validChapterIds = new Set(chapters.map((chapter) => chapter.id))
  let changed = false

  for (const node of nodes) {
    if (node.chapterId && !validChapterIds.has(node.chapterId)) {
      outlineRepo.unlinkChapterNode(node.id)
      node.chapterId = null
      changed = true
    }
  }

  const pendingNodes = nodes.filter((node) => node.type === 'chapter' && !node.chapterId)
  if (pendingNodes.length === 0) return changed

  // 已被任一节点关联的章节不再参与匹配，避免一个章节被挂到多个大纲节点上
  const linkedChapterIds = new Set(nodes.map((node) => node.chapterId).filter(Boolean))

  for (const node of pendingNodes) {
    const titleKey = normalizeOutlineTitle(node.title)
    if (!titleKey || PLACEHOLDER_TITLES.has(titleKey)) continue

    const candidates = chapters.filter(
      (chapter) =>
        !linkedChapterIds.has(chapter.id) && normalizeOutlineTitle(chapter.title) === titleKey
    )
    if (candidates.length !== 1) continue

    outlineRepo.linkChapter(node.id, candidates[0].id)
    linkedChapterIds.add(candidates[0].id)
    changed = true
  }

  return changed
}
