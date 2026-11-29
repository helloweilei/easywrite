import { describe, expect, it } from 'vitest'
import { splitImportedChapters } from '../src/main/services/chapter-split'

describe('splitImportedChapters', () => {
  it('按中文章节标题拆分并保留正文', () => {
    const raw = '第1章 起点\n林凡睁开眼。\n\n第2章 觉醒\n体内的力量苏醒了。'
    const sections = splitImportedChapters(raw)
    expect(sections).toHaveLength(2)
    expect(sections[0].title).toBe('第1章 起点')
    expect(sections[0].content).toContain('林凡睁开眼')
    expect(sections[1].title).toBe('第2章 觉醒')
  })

  it('支持汉字数字与回/卷等量词', () => {
    const raw = '第十二回 旧事\n内容A\n第三卷 风起\n内容B'
    const sections = splitImportedChapters(raw)
    expect(sections.map((s) => s.title)).toEqual(['第十二回 旧事', '第三卷 风起'])
  })

  it('支持 Markdown 标题拆分（1-3 级）', () => {
    const raw = '# 序章\n开头\n## 第一章 入门\n正文'
    const sections = splitImportedChapters(raw)
    expect(sections.map((s) => s.title)).toEqual(['序章', '第一章 入门'])
  })

  it('支持英文 Chapter 标题', () => {
    const raw = 'Chapter 1 Begin\nSomething happens.\nChapter 2 End\nThe end.'
    const sections = splitImportedChapters(raw)
    expect(sections).toHaveLength(2)
    expect(sections[0].title).toBe('Chapter 1 Begin')
  })

  it('首个标题前的内容归入「前言」章节', () => {
    const raw = '这是卷首语。\n第一章 开始\n正文'
    const sections = splitImportedChapters(raw)
    expect(sections[0].title).toBe('前言')
    expect(sections[0].content).toBe('这是卷首语。')
  })

  it('无任何标题时返回单章', () => {
    const raw = '纯正文内容，没有任何标题。'
    const sections = splitImportedChapters(raw)
    expect(sections).toHaveLength(1)
    expect(sections[0].content).toBe(raw)
  })

  it('连续标题之间的空章节被丢弃', () => {
    const raw = '第一章 A\n正文A\n第二章 B\n第三章 C\n正文C'
    const sections = splitImportedChapters(raw)
    expect(sections.map((s) => s.title)).toEqual(['第一章 A', '第三章 C'])
  })

  it('兼容 CRLF 换行', () => {
    const raw = '第1章 A\r\n正文\r\n\r\n第2章 B\r\n正文二'
    const sections = splitImportedChapters(raw)
    expect(sections).toHaveLength(2)
    expect(sections[0].content).not.toContain('\r')
  })
})
