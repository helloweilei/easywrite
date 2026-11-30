import { describe, expect, it } from 'vitest'
import {
  UNGROUPED_VOLUME_KEY,
  groupChaptersByVolume
} from '../src/shared/chapter-groups'
import type { Chapter, OutlineNode } from '../src/shared/types'

function chapter(id: string, title: string): Chapter {
  return {
    id,
    projectId: 'p1',
    title,
    order: 0,
    summary: '',
    status: 'draft',
    createdAt: '',
    updatedAt: ''
  }
}

function node(partial: Partial<OutlineNode> & Pick<OutlineNode, 'id' | 'type' | 'title'>): OutlineNode {
  return {
    projectId: 'p1',
    parentId: null,
    content: '',
    order: 0,
    chapterId: null,
    ...partial
  }
}

describe('groupChaptersByVolume', () => {
  it('全书没有卷时，所有章节都进入默认卷', () => {
    const chapters = [chapter('c1', '青衫赘婿'), chapter('c2', '诗鬼簿')]
    const nodes = [
      node({ id: 'n1', type: 'chapter', title: '青衫赘婿', chapterId: 'c1' }),
      node({ id: 'n2', type: 'chapter', title: '诗鬼簿', chapterId: 'c2' })
    ]

    const groups = groupChaptersByVolume(chapters, nodes)
    expect(groups).toHaveLength(1)
    expect(groups[0].key).toBe(UNGROUPED_VOLUME_KEY)
    expect(groups[0].title).toBe('默认卷')
    expect(groups[0].items.map((item) => item.chapter.id)).toEqual(['c1', 'c2'])
  })

  it('按卷分组，组顺序跟随大纲，序号全书连续', () => {
    const chapters = [chapter('c1', '起'), chapter('c2', '承'), chapter('c3', '转')]
    const nodes = [
      node({ id: 'v1', type: 'volume', title: '第一卷 风起' }),
      node({ id: 'n1', type: 'chapter', title: '起', parentId: 'v1', chapterId: 'c1' }),
      node({ id: 'v2', type: 'volume', title: '第二卷 云涌' }),
      node({ id: 'n2', type: 'chapter', title: '承', parentId: 'v2', chapterId: 'c2' }),
      node({ id: 'n3', type: 'chapter', title: '转', parentId: 'v2', chapterId: 'c3' })
    ]

    const groups = groupChaptersByVolume(chapters, nodes)
    expect(groups.map((group) => group.title)).toEqual([
      '第 1 卷：风起',
      '第 2 卷：云涌'
    ])
    expect(groups[0].items.map((item) => item.ordinal)).toEqual([1])
    // 卷内不重新编号，保持全书连续
    expect(groups[1].items.map((item) => item.ordinal)).toEqual([2, 3])
  })

  it('未挂到大纲上的章节归入默认卷，且默认卷排在最后', () => {
    const chapters = [chapter('c1', '起'), chapter('c9', '未关联')]
    const nodes = [
      node({ id: 'v1', type: 'volume', title: '风起' }),
      node({ id: 'n1', type: 'chapter', title: '起', parentId: 'v1', chapterId: 'c1' })
    ]

    const groups = groupChaptersByVolume(chapters, nodes)
    expect(groups.map((group) => group.key)).toEqual(['v1', UNGROUPED_VOLUME_KEY])
    expect(groups[1].items.map((item) => item.chapter.id)).toEqual(['c9'])
  })

  it('空卷也会出现，便于往里添加章节', () => {
    const groups = groupChaptersByVolume([], [
      node({ id: 'v1', type: 'volume', title: '风起' })
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].items).toEqual([])
  })
})
