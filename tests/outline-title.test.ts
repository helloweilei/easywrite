import { describe, expect, it } from 'vitest'
import {
  defaultNodeTitle,
  formatOutlineTitle,
  normalizeOutlineTitle,
  stripOrdinalPrefix
} from '../src/shared/outline-title'
import type { OutlineNode } from '../src/shared/types'

function node(type: OutlineNode['type'], title: string): OutlineNode {
  return {
    id: 'n1',
    projectId: 'p1',
    parentId: null,
    type,
    title,
    content: '',
    order: 0,
    chapterId: null
  }
}

describe('stripOrdinalPrefix', () => {
  it('去掉常见的中文/阿拉伯数字序号前缀', () => {
    expect(stripOrdinalPrefix('第一章 雨夜')).toBe('雨夜')
    expect(stripOrdinalPrefix('第12章：雨夜')).toBe('雨夜')
    expect(stripOrdinalPrefix('第 3 节、雨夜')).toBe('雨夜')
    expect(stripOrdinalPrefix('第二卷 风起')).toBe('风起')
  })

  it('没有前缀时原样返回', () => {
    expect(stripOrdinalPrefix('青衫赘婿')).toBe('青衫赘婿')
    expect(stripOrdinalPrefix('第二天')).toBe('第二天')
  })

  it('整段都是前缀时回退为原标题，避免标题为空', () => {
    expect(stripOrdinalPrefix('第一章')).toBe('第一章')
  })
})

describe('formatOutlineTitle', () => {
  it('章节统一显示「第 N 章：标题」，并剥离重复序号', () => {
    expect(formatOutlineTitle(node('chapter', '第2章 青衫赘婿'), 2)).toEqual({
      text: '第 2 章：青衫赘婿'
    })
  })

  it('卷统一显示「第 N 卷：标题」，并剥离重复序号', () => {
    expect(formatOutlineTitle(node('volume', '第一卷 风起'), 1)).toEqual({
      text: '第 1 卷：风起'
    })
  })

  it('卷/章缺少编号时退回原标题并附类型词', () => {
    expect(formatOutlineTitle(node('chapter', '青衫赘婿'))).toEqual({
      text: '青衫赘婿',
      hint: '章'
    })
    expect(formatOutlineTitle(node('volume', '风起'))).toEqual({ text: '风起', hint: '卷' })
  })

  it('细纲与总纲不追加类型词', () => {
    expect(formatOutlineTitle(node('beat', '雨夜对峙'))).toEqual({ text: '雨夜对峙' })
    expect(formatOutlineTitle(node('root', '全书总纲'))).toEqual({ text: '全书总纲' })
  })
})

describe('defaultNodeTitle', () => {
  it('卷/章默认标题不重复「卷」「章」二字', () => {
    expect(defaultNodeTitle('chapter')).toBe('未命名')
    expect(defaultNodeTitle('volume')).toBe('未命名')
    expect(defaultNodeTitle('beat')).toBe('未命名细纲')
  })
})

describe('normalizeOutlineTitle', () => {
  it('抹平序号与空白，使大纲节点与章节标题可对齐', () => {
    expect(normalizeOutlineTitle('第4章 文典残页')).toBe('文典残页')
    expect(normalizeOutlineTitle('  文典残页 ')).toBe('文典残页')
    expect(normalizeOutlineTitle('第 4 章：文典 残页')).toBe('文典残页')
  })
})
