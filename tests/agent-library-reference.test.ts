import { describe, expect, it } from 'vitest'
import {
  buildLibraryReferenceToken,
  extractLibraryReferenceIds,
  libraryReferenceLabel,
  parseLibraryReferenceToken,
  splitAgentReferenceText
} from '../src/shared/agent-reference-token'
import {
  LIBRARY_REFERENCE_MAX_CHARS,
  clampLibraryReferenceContent,
  collectLibraryReferences,
  describeLibraryReferences,
  type LibraryReferenceNote
} from '../src/main/agent/library-reference'

const NOTE_ONE = '11111111-1111-4111-8111-111111111111'
const NOTE_TWO = '22222222-2222-4222-8222-222222222222'

const NOTES: LibraryReferenceNote[] = [
  { id: NOTE_ONE, title: '边城摘抄', content: '第一章摘抄：\n\n河流安静地流着。' },
  { id: NOTE_TWO, title: '', content: '' }
]

describe('资料库引用 token', () => {
  it('生成的 token 可被解析、切分并带有可读文案', () => {
    const token = buildLibraryReferenceToken(NOTE_ONE)
    expect(token).toBe(`@资料:${NOTE_ONE}`)
    expect(parseLibraryReferenceToken(token)).toBe(NOTE_ONE)
    expect(libraryReferenceLabel(token)).toBe('资料库笔记')

    const segments = splitAgentReferenceText(`参考 ${token} 写一段开头`)
    const reference = segments.find((segment) => segment.isReference)
    expect(reference?.text).toBe(token)
    expect(reference?.label).toBe('资料库笔记')
    expect(segments[0].text).toBe('参考 ')
  })

  it('非资料库 token 不提供资料库文案', () => {
    expect(parseLibraryReferenceToken('@第3章')).toBeNull()
    expect(libraryReferenceLabel('@选段:1:0-5')).toBeNull()
  })

  it('提取并去重输入里的资料库笔记 id', () => {
    const text = `@资料:${NOTE_ONE} 和 @资料：${NOTE_TWO} 再提一次 @资料:${NOTE_ONE.toUpperCase()}`
    expect(extractLibraryReferenceIds(text)).toEqual([NOTE_ONE, NOTE_TWO])
    expect(extractLibraryReferenceIds('@第1章 没有资料引用')).toEqual([])
  })
})

describe('资料库引用内容整理', () => {
  it('正文去空白并按上限截断，超长时标注省略', () => {
    expect(clampLibraryReferenceContent('  内容  ')).toBe('内容')
    const long = '甲'.repeat(LIBRARY_REFERENCE_MAX_CHARS + 100)
    const clamped = clampLibraryReferenceContent(long)
    expect(clamped.length).toBeLessThan(long.length)
    expect(clamped).toContain('后续已省略')
  })

  it('生成提示词说明时包含标题、noteId 与正文', () => {
    const lines = describeLibraryReferences(NOTES)
    expect(lines[0]).toContain('《边城摘抄》')
    expect(lines[0]).toContain(`noteId=${NOTE_ONE}`)
    expect(lines[0]).toContain('河流安静地流着')
    expect(lines[1]).toContain('未命名笔记')
    expect(lines[1]).toContain('（空笔记）')
  })

  it('按 token 生成随消息落库的引用片段，忽略不存在的笔记', () => {
    const goal = `请参考 @资料:${NOTE_ONE} 和 @资料:${NOTE_TWO} 以及 @资料:33333333-3333-4333-8333-333333333333`
    const references = collectLibraryReferences(goal, NOTES)
    expect(references).toHaveLength(2)
    expect(references[0]).toEqual({
      token: `@资料:${NOTE_ONE}`,
      text: `《边城摘抄》\n\n第一章摘抄：\n\n河流安静地流着。`
    })
    expect(references[1].text).toBe('《未命名笔记》（空笔记）')
  })
})
