import { describe, expect, it } from 'vitest'
import {
  buildSelectionReferenceToken,
  selectionReferenceLabel,
  splitAgentReferenceText
} from '../src/shared/agent-reference-token'
import { parseAgentTargets, type BookSnapshot } from '../src/main/agent/targets'
import {
  countOccurrences,
  locateSelectionInContent
} from '../src/renderer/src/features/chapter/selection-range'

const BOOK: BookSnapshot = {
  chapters: [
    { id: 'c1', title: '开端', order: 0 },
    { id: 'c2', title: '发展', order: 1 },
    { id: 'c3', title: '高潮', order: 2 }
  ],
  nodes: []
}

describe('选区引用 token', () => {
  it('生成的 token 同时被渲染层切分与主进程解析', () => {
    const token = buildSelectionReferenceToken(3, 12, 40)
    expect(token).toBe('@选段:3:12-40')

    // 渲染层：能被识别成引用 chip，并给出可读文案
    const segments = splitAgentReferenceText(`把 ${token} 写细一点`)
    const reference = segments.find((segment) => segment.isReference)
    expect(reference?.text).toBe(token)
    expect(reference?.label).toBe('第3章 · 选段（28 字）')

    // 主进程：同一 token 解析成章节内的字符区间
    expect(parseAgentTargets(`把 ${token} 写细一点`, BOOK)).toEqual([
      { kind: 'range', chapterId: 'c3', start: 12, end: 40 }
    ])
  })

  it('区间反转时按起点收敛，避免生成无效区间', () => {
    expect(buildSelectionReferenceToken(2, 40, 12)).toBe('@选段:2:40-40')
    expect(selectionReferenceLabel('@选段:2:40-40')).toBe('第2章 · 选段（0 字）')
  })

  it('非选区引用不提供专属文案', () => {
    expect(selectionReferenceLabel('@第3章')).toBeNull()
    expect(splitAgentReferenceText('@第3章')[0].label).toBe('@第3章')
  })
})

describe('阅读态选区映射', () => {
  const content = '他说走吧。\n\n她点头。\n\n他说走吧。'

  it('重复片段按出现次序落到对应位置', () => {
    const first = content.indexOf('他说走吧。')
    const second = content.indexOf('他说走吧。', first + '他说走吧。'.length)
    expect(locateSelectionInContent(content, '他说走吧。', 0)).toEqual({
      start: first,
      end: first + 5
    })
    expect(locateSelectionInContent(content, '他说走吧。', 1)).toEqual({
      start: second,
      end: second + 5
    })
  })

  it('找不到选区文本时返回 null', () => {
    expect(locateSelectionInContent(content, '不存在的句子', 0)).toBeNull()
    expect(locateSelectionInContent(content, '   ', 0)).toBeNull()
  })

  it('统计渲染文本中的出现次数', () => {
    expect(countOccurrences('他说走吧。她点头。他说走吧。', '他说走吧。')).toBe(2)
    expect(countOccurrences('任意文本', '')).toBe(0)
  })
})
