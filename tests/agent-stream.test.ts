import { describe, expect, it } from 'vitest'
import { buildFinishToolDefinition, extractStreamedFinal } from '../src/main/agent/protocol'

describe('extractStreamedFinal：降级模式的逐字输出', () => {
  it('未闭合的 final 也能返回已生成部分', () => {
    expect(extractStreamedFinal('{"thought":"想一想","final":"你好，我是')).toBe('你好，我是')
  })

  it('完整 JSON 提取 final 文本', () => {
    expect(extractStreamedFinal('{"final":"三个方向：末世、种田、权谋"}')).toBe(
      '三个方向：末世、种田、权谋'
    )
  })

  it('工具调用 JSON 不返回内容（不能把调用参数当正文显示）', () => {
    expect(
      extractStreamedFinal('{"thought":"先读第三章","tool":"chapter.read","arguments":{"chapterId":"c1"}}')
    ).toBeNull()
    // 参数里恰好出现 final 字段也不能播出去
    expect(
      extractStreamedFinal('{"tool":"chapter.rewrite","arguments":{"final":"误判文本"}}')
    ).toBeNull()
  })

  it('普通文本不是 React 协议，返回 null 交给原有收尾逻辑', () => {
    expect(extractStreamedFinal('我建议把第三章的冲突提前')).toBeNull()
    expect(extractStreamedFinal('')).toBeNull()
  })

  it('解码常见转义与 \\u 编码', () => {
    expect(extractStreamedFinal('{"final":"第一行\\n第二行\\t\\"引号\\""}')).toBe(
      '第一行\n第二行\t"引号"'
    )
    expect(extractStreamedFinal('{"final":"\\u4e2d\\u6587"}')).toBe('中文')
  })

  it('转义被分片截断时先不显示该字符', () => {
    // 结尾是孤立反斜杠：无法判断转义类型，等下一段再解
    expect(extractStreamedFinal('{"final":"前面\\')).toBe('前面')
    // 结尾是半个 \\u 编码
    expect(extractStreamedFinal('{"final":"中\\u4e')).toBe('中')
  })
})

describe('finish 工具契约', () => {
  it('提示要求把答复写在正文（answer 只做收尾），避免整段一次性弹出', () => {
    const description = buildFinishToolDefinition().function.description ?? ''
    expect(description).toContain('正文')
    expect(description).toContain('answer')
  })
})
