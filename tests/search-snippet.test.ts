import { describe, expect, it } from 'vitest'
import { snippetOf } from '../src/renderer/src/lib/search'

describe('snippetOf', () => {
  it('短文本原样返回', () => {
    expect(snippetOf('顾清漪是顾家长女', '顾清漪')).toBe('顾清漪是顾家长女')
  })

  it('长文本保留关键词附近并两端省略', () => {
    const text = `${'前'.repeat(50)}关键词${'后'.repeat(50)}`
    expect(snippetOf(text, '关键词', 5)).toBe('…前前前前前关键词后后后后后…')
  })

  it('关键词在开头时省略尾部', () => {
    const text = `关键词${'后'.repeat(50)}`
    expect(snippetOf(text, '关键词', 5)).toBe('关键词后后后后后…')
  })

  it('未命中时取开头片段', () => {
    expect(snippetOf('一二三四五六', '不存在', 2)).toBe('一二三四')
  })

  it('空文本返回空串，换行折叠成空格', () => {
    expect(snippetOf('   ', '任意')).toBe('')
    expect(snippetOf('第一行\n第二行', '第二行')).toBe('第一行 第二行')
  })
})
