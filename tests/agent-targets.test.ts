import { describe, expect, it } from 'vitest'
import {
  collectReferencedChapterOrders,
  collectSelectionReferences,
  describeAgentTargets,
  parseAgentTargets,
  selectChapterContent,
  type BookSnapshot
} from '../src/main/agent/targets'
import { createFingerprint } from '../src/main/agent/fingerprint'

const NODE_ID = '11111111-1111-4111-8111-111111111111'
const VOLUME_ONE = '22222222-2222-4222-8222-222222222222'
const VOLUME_TWO = '33333333-3333-4333-8333-333333333333'

// 库内 order 从 0 开始，@ 引用与展示序号从 1 开始（第 N 章 = 排序后的第 N 条）
const BOOK: BookSnapshot = {
  chapters: [
    { id: 'c1', title: '开端', order: 0, content: '第一段内容\n\n第二段内容' },
    { id: 'c2', title: '发展', order: 1 },
    { id: 'c3', title: '高潮', order: 2 }
  ],
  nodes: [
    { id: VOLUME_ONE, type: 'volume', title: '第一卷', order: 0, chapterId: null },
    { id: VOLUME_TWO, type: 'volume', title: '第二卷', order: 1, chapterId: null },
    { id: NODE_ID, type: 'chapter', title: '细纲', order: 2, chapterId: 'c3' }
  ]
}

describe('parseAgentTargets', () => {
  it('按章节序号定位章节引用', () => {
    expect(parseAgentTargets('看下 @第3章', BOOK)).toEqual([{ kind: 'chapter', chapterId: 'c3' }])
  })

  it('支持省略「章」的简写 @3', () => {
    expect(parseAgentTargets('@3 讲了什么', BOOK)).toEqual([{ kind: 'chapter', chapterId: 'c3' }])
  })

  it('已加载正文时附带整章指纹', () => {
    const [target] = parseAgentTargets('@第1章', BOOK)
    expect(target.fingerprint).toBe(createFingerprint('第一段内容\n\n第二段内容'))
  })

  it('段落引用换算为字符区间与段落指纹', () => {
    const [target] = parseAgentTargets('把 @第1章第2段 写细一点', BOOK)
    expect(target.kind).toBe('paragraph')
    expect(target.chapterId).toBe('c1')
    expect(target.start).toBe(7)
    expect(target.end).toBe(12)
    expect(target.fingerprint).toBe(createFingerprint('第二段内容'))
  })

  it('卷引用按卷的展示顺序定位', () => {
    expect(parseAgentTargets('@卷2 的结构', BOOK)).toEqual([{ kind: 'volume', nodeId: VOLUME_TWO }])
  })

  it('节点引用支持完整 id', () => {
    expect(parseAgentTargets(`@节点:${NODE_ID}`, BOOK)).toEqual([{ kind: 'node', nodeId: NODE_ID }])
  })

  it('@选中 需要外部传入选区', () => {
    const withSelection: BookSnapshot = {
      ...BOOK,
      selection: { chapterId: 'c1', start: 0, end: 5 }
    }
    expect(parseAgentTargets('压缩 @选中', withSelection)).toEqual([
      { kind: 'range', chapterId: 'c1', start: 0, end: 5 }
    ])
    expect(parseAgentTargets('压缩 @选中', BOOK)).toEqual([])
  })

  it('选区引用按章节序号与字符区间定位', () => {
    expect(parseAgentTargets('改一下 @选段:3:12-40', BOOK)).toEqual([
      { kind: 'range', chapterId: 'c3', start: 12, end: 40 }
    ])
  })

  it('选区引用在已加载正文时附带整章指纹并裁剪越界区间', () => {
    const [target] = parseAgentTargets('@选段:1:7-999', BOOK)
    expect(target).toMatchObject({ kind: 'range', chapterId: 'c1', start: 7, end: 12 })
    expect(target.fingerprint).toBe(createFingerprint('第一段内容\n\n第二段内容'))
  })

  it('空区间退化为整章引用', () => {
    expect(parseAgentTargets('@选段:3:12-12', BOOK)).toEqual([{ kind: 'chapter', chapterId: 'c3' }])
  })

  it('无正文时段落引用退化为整章引用', () => {
    expect(parseAgentTargets('@第2章第1段', BOOK)).toEqual([{ kind: 'chapter', chapterId: 'c2' }])
  })

  it('忽略不存在的章节并去重重复引用', () => {
    expect(parseAgentTargets('@第9章 与 @第3章 和 @第3章', BOOK)).toEqual([
      { kind: 'chapter', chapterId: 'c3' }
    ])
  })

  it('资料库笔记引用不干扰章节引用解析', () => {
    expect(
      parseAgentTargets(
        '@资料:11111111-1111-4111-8111-111111111111 与 @第3章',
        BOOK
      )
    ).toEqual([{ kind: 'chapter', chapterId: 'c3' }])
    expect(collectReferencedChapterOrders('@资料:11111111-1111-4111-8111-111111111111')).toEqual([])
  })
})

describe('describeAgentTargets', () => {
  it('渲染出可直接使用的 id 与区间', () => {
    const lines = describeAgentTargets(parseAgentTargets('@第1章第2段', BOOK), BOOK)
    expect(lines[0]).toContain('chapterId=c1')
    expect(lines[0]).toContain('7-12')
  })

  it('选区引用把原文一并交给模型，避免再次检索', () => {
    const lines = describeAgentTargets(parseAgentTargets('@选段:1:7-12', BOOK), BOOK)
    expect(lines[0]).toContain('选区引用')
    expect(lines[0]).toContain('第二段内容')
  })
})

describe('selectChapterContent', () => {
  it('按展示序号（1 起）决定加载哪几章正文', () => {
    const chapters = [
      { id: 'c1', title: '开端', order: 0 },
      { id: 'c2', title: '发展', order: 1 }
    ]
    const loaded: string[] = []
    const result = selectChapterContent(chapters, new Set([2]), (chapterId) => {
      loaded.push(chapterId)
      return `${chapterId} 正文`
    })
    expect(loaded).toEqual(['c2'])
    expect(result[0].content).toBeUndefined()
    expect(result[1].content).toBe('c2 正文')
  })

  it('正文读取失败时该章保持无正文', () => {
    const [chapter] = selectChapterContent(
      [{ id: 'c1', title: '开端', order: 0 }],
      new Set([1]),
      () => undefined
    )
    expect(chapter.content).toBeUndefined()
  })
})

describe('collectSelectionReferences', () => {
  it('把选区 token 还原成章内原文与定位信息', () => {
    expect(collectSelectionReferences('改一下 @选段:1:7-12', BOOK)).toEqual([
      {
        token: '@选段:1:7-12',
        chapterId: 'c1',
        chapterNumber: 1,
        start: 7,
        end: 12,
        text: '第二段内容'
      }
    ])
  })

  it('正文未加载、区间越界或为空时不记录', () => {
    expect(collectSelectionReferences('@选段:3:0-5', BOOK)).toEqual([])
    expect(collectSelectionReferences('@选段:1:12-12', BOOK)).toEqual([])
  })

  it('重复引用只记录一次', () => {
    const references = collectSelectionReferences('@选段:1:7-12 与 @选段:1:7-12', BOOK)
    expect(references).toHaveLength(1)
  })
})

describe('collectReferencedChapterOrders', () => {
  it('收集被提到的章节序号并去重', () => {
    expect(collectReferencedChapterOrders('@第3章 与 @1、@3')).toEqual([3, 1])
  })

  it('选区引用也计入需要加载正文的章节', () => {
    expect(collectReferencedChapterOrders('@选段:2:0-3')).toEqual([2])
  })
})
