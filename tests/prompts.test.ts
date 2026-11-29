import { describe, expect, it } from 'vitest'
import { composeGuidance, extractJSON } from '../src/main/prompts'

describe('composeGuidance', () => {
  it('文风与技能同时存在时分为两段并带小标题', () => {
    const guidance = composeGuidance('语言简洁', ['多用短句', '避免排比'])
    expect(guidance).toContain('【文风要求】\n语言简洁')
    expect(guidance).toContain('【写作技巧】\n- 多用短句\n- 避免排比')
  })

  it('空文风只输出技能段', () => {
    const guidance = composeGuidance(null, ['多用短句'])
    expect(guidance).not.toContain('【文风要求】')
    expect(guidance).toContain('【写作技巧】')
  })

  it('空白片段被过滤，不产生空条目', () => {
    const guidance = composeGuidance('   ', ['  ', '有效片段'])
    expect(guidance).toContain('- 有效片段')
    expect(guidance).not.toContain('-   ')
  })

  it('全部为空时返回空串（退化为原始系统提示）', () => {
    expect(composeGuidance(undefined, [])).toBe('')
    expect(composeGuidance('', [''])).toBe('')
  })
})

describe('extractJSON', () => {
  it('容忍 ```json 代码块包裹', () => {
    expect(extractJSON<{ a: 1 }>('```json\n{"a":1}\n```')).toEqual({ a: 1 })
  })

  it('容忍前后多余说明文字', () => {
    expect(extractJSON<{ ok: boolean }>('好的，结果如下：{"ok":true} 请查收')).toEqual({ ok: true })
  })

  it('无 JSON 时抛出可读错误', () => {
    expect(() => extractJSON('完全没有大括号')).toThrow('JSON')
  })
})
