import { describe, expect, it } from 'vitest'
import {
  buildFinishToolDefinition,
  buildProtocolInstruction,
  buildTextOutputToolDefinition,
  extractJsonStringField,
  FINISH_TOOL_NAME,
  TEXT_OUTPUT_TOOL_NAME
} from '../src/main/agent/protocol'
import { parseStreamDelta } from '../src/main/llm/client'

describe('extractJsonStringField：通用增量字段提取', () => {
  it('未闭合的字段也能返回已生成部分', () => {
    expect(extractJsonStringField('{"text":"你好，我是', 'text')).toBe('你好，我是')
  })

  it('完整 JSON 返回字段全文，其余字段不干扰', () => {
    expect(
      extractJsonStringField('{"thought":"说明","tool":"tool.text_output","arguments":{"text":"正文"}}', 'text')
    ).toBe('正文')
  })

  it('解码转义，转义被分片截断时先停在已确定处', () => {
    expect(extractJsonStringField('{"text":"第一行\\n第二行"}', 'text')).toBe('第一行\n第二行')
    expect(extractJsonStringField('{"text":"前面\\', 'text')).toBe('前面')
    expect(extractJsonStringField('{"text":"中\\u4e', 'text')).toBe('中')
  })

  it('字段不存在、非 JSON 或空串都返回 null', () => {
    expect(extractJsonStringField('{"other":"值"}', 'text')).toBeNull()
    expect(extractJsonStringField('普通文本', 'text')).toBeNull()
    expect(extractJsonStringField('', 'text')).toBeNull()
  })
})

describe('协议工具契约', () => {
  it('finish 调用即结束，不要求任何参数', () => {
    const definition = buildFinishToolDefinition()
    expect(definition.function.parameters.required).toBeUndefined()
    expect(definition.function.description).toContain('结束')
  })

  it('text_output 是正文通道，text 为必填', () => {
    const definition = buildTextOutputToolDefinition()
    expect(definition.function.name).toBe(TEXT_OUTPUT_TOOL_NAME)
    expect(definition.function.parameters.required).toEqual(['text'])
  })
})

describe('buildProtocolInstruction', () => {
  it('react 协议说明包含 thought、展示给用户与目的依据', () => {
    const text = buildProtocolInstruction('react', [])
    expect(text).toContain('thought')
    expect(text).toContain('展示给用户')
    expect(text).toContain('目的')
  })

  it('react 与 native 都要求通过 text_output 输出正文、finish 结束', () => {
    for (const mode of ['native', 'react'] as const) {
      const text = buildProtocolInstruction(mode, [])
      expect(text).toContain(TEXT_OUTPUT_TOOL_NAME)
      expect(text).toContain(FINISH_TOOL_NAME)
    }
  })

  it('结束前要求用 text_output 输出简短收尾总结', () => {
    for (const mode of ['native', 'react'] as const) {
      const text = buildProtocolInstruction(mode, [])
      expect(text).toContain('收尾')
      expect(text).toContain(TEXT_OUTPUT_TOOL_NAME)
    }
  })

  it('降级说明不再暴露旧协议的 final 结束方式', () => {
    expect(buildProtocolInstruction('react', [])).not.toContain('"final"')
  })
})

describe('parseStreamDelta：思考过程与正文分流', () => {
  const chunk = (delta: Record<string, unknown>): string =>
    JSON.stringify({ choices: [{ delta }] })

  it('解析 DeepSeek 的 reasoning_content，不混入正文', () => {
    expect(parseStreamDelta(chunk({ reasoning_content: '先判断用户意图' }))).toEqual({
      content: '',
      reasoning: '先判断用户意图'
    })
  })

  it('兼容 reasoning 字段', () => {
    expect(parseStreamDelta(chunk({ reasoning: '另一种字段名' }))).toEqual({
      content: '',
      reasoning: '另一种字段名'
    })
  })

  it('正文与思考同时出现时分别返回', () => {
    expect(parseStreamDelta(chunk({ content: '答复', reasoning_content: '思考' }))).toEqual({
      content: '答复',
      reasoning: '思考'
    })
  })

  it('普通内容、结束标记与非法载荷都安全降级', () => {
    expect(parseStreamDelta(chunk({ content: '你好' }))).toEqual({ content: '你好', reasoning: '' })
    expect(parseStreamDelta('[DONE]')).toEqual({ content: '', reasoning: '' })
    expect(parseStreamDelta('{"choices":[]}')).toEqual({ content: '', reasoning: '' })
    expect(parseStreamDelta('not json')).toEqual({ content: '', reasoning: '' })
  })
})
