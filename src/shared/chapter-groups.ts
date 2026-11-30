import { buildTree, type TreeNode } from './outline-tree'
import { stripOrdinalPrefix } from './outline-title'
import type { Chapter, OutlineNode } from './types'

/** 未归属任何卷的章节落到这个固定分组（全书无卷时全部在此） */
export const UNGROUPED_VOLUME_KEY = '__ungrouped__'
export const UNGROUPED_VOLUME_TITLE = '默认卷'

export interface ChapterListItem {
  chapter: Chapter
  /** 全书连续序号，与阅读顺序一致；卷内不重新从 1 开始 */
  ordinal: number
}

export interface ChapterGroup {
  /** 卷节点 id；默认卷使用 UNGROUPED_VOLUME_KEY */
  key: string
  /** 展示标题，形如「第 1 卷：风起」；默认卷直接用「默认卷」 */
  title: string
  items: ChapterListItem[]
}

/**
 * 把扁平的章节列表按大纲的卷/章结构分组，用于左侧列表的两级展示。
 *
 * - 归属关系来自大纲：chapter 节点的 chapterId 指向章节，最近的 volume 祖先即所属卷；
 * - 组顺序跟随大纲树的卷顺序，卷内顺序跟随 chapter 表顺序（即原有列表顺序）；
 * - 没有卷、或章节未挂到任何卷下时，统一进入「默认卷」，保证章节不会凭空消失。
 */
export function groupChaptersByVolume(
  chapters: Chapter[],
  nodes: OutlineNode[]
): ChapterGroup[] {
  const volumes: { key: string; title: string }[] = []
  const volumeKeyByChapterId = new Map<string, string>()

  const walk = (list: TreeNode[], currentVolumeKey: string | null) => {
    for (const item of list) {
      const { node } = item
      let volumeKey = currentVolumeKey
      if (node.type === 'volume') {
        volumeKey = node.id
        volumes.push({ key: node.id, title: node.title })
      } else if (node.type === 'chapter' && node.chapterId) {
        volumeKeyByChapterId.set(node.chapterId, volumeKey ?? UNGROUPED_VOLUME_KEY)
      }
      walk(item.children, volumeKey)
    }
  }
  walk(buildTree(nodes), null)

  const groups = volumes.map((volume, index) => ({
    key: volume.key,
    title: `第 ${index + 1} 卷：${stripOrdinalPrefix(volume.title)}`,
    items: [] as ChapterListItem[]
  }))
  const groupByKey = new Map(groups.map((group) => [group.key, group]))
  const ungrouped: ChapterListItem[] = []

  chapters.forEach((chapter, index) => {
    const item: ChapterListItem = { chapter, ordinal: index + 1 }
    const group = groupByKey.get(volumeKeyByChapterId.get(chapter.id) ?? '')
    if (group) group.items.push(item)
    else ungrouped.push(item)
  })

  if (ungrouped.length > 0) {
    groups.push({ key: UNGROUPED_VOLUME_KEY, title: UNGROUPED_VOLUME_TITLE, items: ungrouped })
  }
  return groups
}
