import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createFingerprint } from '../src/main/agent/fingerprint'
import { truncateText, truncateToolResult } from '../src/main/agent/summary'
import { shouldConfirm } from '../src/main/agent/policy'
import { zodToJsonSchema } from '../src/main/agent/registry'
import {
  buildFinishToolDefinition,
  FINISH_TOOL_NAME,
  isToolsUnsupportedError,
  looksLikeToolCallLeak,
  normalizeTurn,
  parseReactResponse,
  stripProtocolMarkup,
  TEXT_OUTPUT_TOOL_NAME,
  tryParseDsmlToolCalls,
  tryParseJsonToolCall,
  tryParseXmlToolCalls
} from '../src/main/agent/protocol'

describe('createFingerprint', () => {
  it('去空白后取 sha1 前 8 位并附长度', () => {
    const fp = createFingerprint('hello world')
    expect(fp).toMatch(/^[0-9a-f]{8}:\d+$/)
    // 空白不影响指纹：同一段文字加空格换行后指纹一致
    expect(createFingerprint('hello world')).toBe(createFingerprint('hello   world'))
    expect(createFingerprint('hello world')).toBe(createFingerprint('hello\nworld'))
  })

  it('不同内容指纹不同', () => {
    expect(createFingerprint('abc')).not.toBe(createFingerprint('abd'))
  })
})

describe('truncateText', () => {
  it('短文本原样返回', () => {
    expect(truncateText('短文本', 10)).toBe('短文本')
  })

  it('长文本截断为前后各 keep 字', () => {
    const head = 'a'.repeat(5)
    const tail = 'b'.repeat(5)
    const middle = 'c'.repeat(100)
    const result = truncateText(head + middle + tail, 5)
    expect(result.startsWith(head)).toBe(true)
    expect(result.endsWith(tail)).toBe(true)
    expect(result).toContain('省略')
  })
})

describe('truncateToolResult', () => {
  it('对象中的长字符串字段被截断，短字段保留', () => {
    const long = 'x'.repeat(1000)
    const result = truncateToolResult({ title: '第3章', content: long }, 10)
    expect(result).toContain('第3章')
    expect(result).toContain('省略')
  })

  it('数组结构完整保留，中间项不被丢弃', () => {
    const chapters = Array.from({ length: 10 }, (_, i) => ({
      id: `id-${i}`,
      title: `第${i}章`,
      summary: `摘要${i}`
    }))
    const parsed = JSON.parse(truncateToolResult({ chapters })) as {
      chapters: { id: string }[]
    }
    expect(parsed.chapters).toHaveLength(10)
    expect(parsed.chapters[3].id).toBe('id-3')
  })

  it('超过上限的数组截断项数并注明省略数量', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ id: i }))
    const parsed = JSON.parse(truncateToolResult({ items })) as {
      items: { omittedCount: number; items: unknown[] }
    }
    expect(parsed.items.omittedCount).toBe(10)
    expect(parsed.items.items).toHaveLength(50)
  })

  it('字符串直接截断', () => {
    expect(truncateToolResult('short')).toBe('short')
  })
})

describe('shouldConfirm', () => {
  it('read 直接执行；delete 始终确认', () => {
    expect(shouldConfirm('read', 'none')).toBe(false)
    expect(shouldConfirm('delete', 'write')).toBe(true)
    expect(shouldConfirm('delete', 'none')).toBe(true)
  })

  it('write 依信任范围', () => {
    expect(shouldConfirm('write', 'none')).toBe(true)
    expect(shouldConfirm('write', 'write')).toBe(false)
  })
})

describe('zodToJsonSchema', () => {
  it('object 转 JSON Schema，optional 不进 required', () => {
    const schema = z.object({
      name: z.string().min(1),
      count: z.number().int().min(0).optional()
    })
    const json = zodToJsonSchema(schema)
    expect(json.type).toBe('object')
    expect(json.required).toEqual(['name'])
    expect((json.properties as Record<string, unknown>).name).toEqual({ type: 'string', minLength: 1 })
    expect((json.properties as Record<string, unknown>).count).toEqual({ type: 'integer', minimum: 0 })
  })

  it('枚举转 string + enum', () => {
    const json = zodToJsonSchema(z.enum(['a', 'b']))
    expect(json).toEqual({ type: 'string', enum: ['a', 'b'] })
  })
})

describe('isToolsUnsupportedError', () => {
  it('识别 HTTP 400/404 且报错与 tools 相关', () => {
    expect(
      isToolsUnsupportedError(new Error('模型请求失败（HTTP 400）："tools" is not supported'))
    ).toBe(true)
    expect(isToolsUnsupportedError(new Error('模型请求失败（HTTP 404）：unknown field tools'))).toBe(
      true
    )
  })

  it('与 tools 无关的 400（如上下文超长）不误判为不支持', () => {
    expect(
      isToolsUnsupportedError(new Error('模型请求失败（HTTP 400）：maximum context length exceeded'))
    ).toBe(false)
  })

  it('其它错误不判定为不支持', () => {
    expect(isToolsUnsupportedError(new Error('网络错误'))).toBe(false)
    expect(isToolsUnsupportedError(new Error('模型请求失败（HTTP 500）'))).toBe(false)
  })
})

describe('parseReactResponse', () => {
  it('解析工具调用 JSON', () => {
    const turn = parseReactResponse('{"thought":"查询","tool":"chapter.read","arguments":{"chapterId":"c1"}}')
    expect(turn.toolCalls).toHaveLength(1)
    expect(turn.toolCalls[0].name).toBe('chapter.read')
  })

  it('模型未按 JSON 输出时把原文当作说明，不抛错', () => {
    const turn = parseReactResponse('第三章讲述了主角觉醒的过程。')
    expect(turn.toolCalls).toHaveLength(0)
    expect(turn.content).toContain('第三章讲述了')
  })

  it('旧协议 {"final":...} 兼容为「输出文本 + 结束」两个调用', () => {
    const turn = parseReactResponse('{"thought":"总结","final":"三个方向"}')
    expect(turn.content).toBe('总结')
    expect(turn.toolCalls.map((call) => call.name)).toEqual([
      TEXT_OUTPUT_TOOL_NAME,
      FINISH_TOOL_NAME
    ])
  })
})

describe('looksLikeToolCallLeak', () => {
  it('识别 DSML 伪标记与 invoke name= 泄漏', () => {
    expect(looksLikeToolCallLeak('< | DSML | calls>')).toBe(true)
    expect(looksLikeToolCallLeak('<| DSML | invoke name="chapter.search">')).toBe(true)
    expect(looksLikeToolCallLeak('<|tool|>调用')).toBe(true)
  })

  it('正常中文回复与含 tool 词汇的正文不误判', () => {
    expect(looksLikeToolCallLeak('第三章讲述了主角觉醒，他使用了某种工具。')).toBe(false)
    expect(looksLikeToolCallLeak('我先查一下章节列表。')).toBe(false)
  })
})

describe('tryParseJsonToolCall', () => {
  it('解析文本形式的工具调用 JSON', () => {
    const turn = tryParseJsonToolCall(
      '{"thought":"先读正文","tool":"chapter.read","arguments":{"chapterId":"c1"}}'
    )
    expect(turn).not.toBeNull()
    expect(turn?.toolCalls[0].name).toBe('chapter.read')
    expect(turn?.toolCalls[0].arguments).toEqual({ chapterId: 'c1' })
    expect(turn?.content).toBe('先读正文')
  })

  it('容忍 markdown 代码块包裹', () => {
    const turn = tryParseJsonToolCall('```json\n{"tool":"chapter.read","arguments":{}}\n```')
    expect(turn?.toolCalls[0].name).toBe('chapter.read')
  })

  it('普通答复与无 tool 字段的 JSON 不误判', () => {
    expect(tryParseJsonToolCall('第三章讲述了主角觉醒的故事。')).toBeNull()
    expect(tryParseJsonToolCall('{"summary":"章节概要","note":"含大括号的正文"}')).toBeNull()
  })

  it('从混有伪造标记的文本中扫描提取 JSON 调用', () => {
    const text =
      '<system>工具结果：{"chapterId":"c1","content":"..."}</system>\n\n{"thought":"补读中段","tool":"chapter.read","arguments":{"chapterId":"c1","offset":330}}'
    const turn = tryParseJsonToolCall(text)
    expect(turn).not.toBeNull()
    expect(turn?.content).toBe('补读中段')
    expect(turn?.toolCalls[0].name).toBe('chapter.read')
    expect(turn?.toolCalls[0].arguments).toEqual({ chapterId: 'c1', offset: 330 })
  })

  it('扫描时跳过无 tool 字段的 JSON，继续找下一个', () => {
    const text = '前言 {"summary":"概要"} 后文 {"tool":"chapter.list","arguments":{}}'
    const turn = tryParseJsonToolCall(text)
    expect(turn?.toolCalls[0].name).toBe('chapter.list')
  })
})

describe('looksLikeToolCallLeak 扩展标记', () => {
  it('识别 XML 调用与 tool_result/thought/system 伪造标记', () => {
    expect(looksLikeToolCallLeak('<tool>chapter.read</tool>')).toBe(true)
    expect(looksLikeToolCallLeak('<arguments>{"a":1}</arguments>')).toBe(true)
    expect(looksLikeToolCallLeak('<tool_result>工具执行成功</tool_result>')).toBe(true)
    expect(looksLikeToolCallLeak('</tool_result>')).toBe(true)
    expect(looksLikeToolCallLeak('<thought>思考一下</thought>')).toBe(true)
    expect(looksLikeToolCallLeak('<system>工具结果：{"a":1}</system>')).toBe(true)
    expect(looksLikeToolCallLeak('{"thought":"补读","tool":"chapter.read","arguments":{}}')).toBe(true)
  })
})

describe('tryParseDsmlToolCalls', () => {
  it('从 DSML 伪标记还原调用，含嵌套参数', () => {
    const text =
      '<|DSML|> calls>\n<|DSML|> invoke name="chapter.read">\n<|DSML|> parameter name="arguments" {"chapterId":"c1","range":{"offset":0,"limit":700}}<|/DSML| parameter>'
    const turn = tryParseDsmlToolCalls(text)
    expect(turn).not.toBeNull()
    expect(turn?.toolCalls[0].name).toBe('chapter.read')
    expect(turn?.toolCalls[0].arguments).toEqual({
      chapterId: 'c1',
      range: { offset: 0, limit: 700 }
    })
  })

  it('无 invoke 标记的正常答复返回 null', () => {
    expect(tryParseDsmlToolCalls('第三章讲述了主角觉醒的故事。')).toBeNull()
  })
})

describe('tryParseXmlToolCalls', () => {
  it('从 XML 标记还原调用并提取 thought', () => {
    const text =
      '<thought>需要补读中段内容</thought>\n<tool>chapter.read</tool>\n<arguments>{"chapterId":"c1","offset":600}</arguments>'
    const turn = tryParseXmlToolCalls(text)
    expect(turn).not.toBeNull()
    expect(turn?.content).toBe('需要补读中段内容')
    expect(turn?.toolCalls[0].name).toBe('chapter.read')
    expect(turn?.toolCalls[0].arguments).toEqual({ chapterId: 'c1', offset: 600 })
  })

  it('参数不取 <tool_result> 里的 JSON，只认 <arguments> 标签', () => {
    const text =
      '<tool>chapter.read</tool>\n<arguments>{"chapterId":"c1"}</arguments>\n<tool_result>{"chapterId":"fake","content":"编造"}</tool_result>'
    const turn = tryParseXmlToolCalls(text)
    expect(turn?.toolCalls[0].arguments).toEqual({ chapterId: 'c1' })
  })

  it('无 <tool> 标记的正常答复返回 null', () => {
    expect(tryParseXmlToolCalls('第三章讲述了主角觉醒的故事。')).toBeNull()
  })
})

describe('stripProtocolMarkup', () => {
  it('剥离闭合与未闭合的协议标记块，保留正文', () => {
    expect(stripProtocolMarkup('前文<thought>内部思考</thought>后文')).toBe('前文后文')
    expect(stripProtocolMarkup('<tool_result>大量工具结果</tool_result>')).toBe('')
    expect(stripProtocolMarkup('<system>工具结果：{"a":1}</system>正文')).toBe('正文')
    expect(stripProtocolMarkup('正文前半<thought>被截断的思考')).toBe('正文前半')
  })
})

describe('buildFinishToolDefinition', () => {
  it('finish 工具名固定，调用即结束，不要求任何参数', () => {
    const definition = buildFinishToolDefinition()
    expect(definition.function.name).toBe(FINISH_TOOL_NAME)
    expect(definition.function.parameters.required).toBeUndefined()
  })

  it('参数只保留可选的 text，用于一步输出并结束', () => {
    const properties = buildFinishToolDefinition().function.parameters.properties as Record<
      string,
      unknown
    >
    expect(Object.keys(properties)).toEqual(['text'])
  })
})

describe('normalizeTurn', () => {
  const isKnownTool = (name: string): boolean => name === 'chapter.read'

  const turnOf = (calls: { id: string; name: string; arguments: Record<string, unknown> }[], content = '') =>
    normalizeTurn({ content, toolCalls: calls }, isKnownTool)

  it('text_output 的文本进入正文，finish 只置结束标志', () => {
    const turn = turnOf(
      [
        { id: '1', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: '第三章讲的是觉醒。' } },
        { id: '2', name: FINISH_TOOL_NAME, arguments: {} }
      ],
      '先看一下第三章'
    )
    expect(turn.text).toBe('第三章讲的是觉醒。')
    expect(turn.finished).toBe(true)
    expect(turn.finishText).toBe('')
    expect(turn.thought).toBe('先看一下第三章')
    expect(turn.toolCalls).toHaveLength(0)
  })

  it('finish 不带任何参数也算结束', () => {
    const turn = turnOf([{ id: '1', name: FINISH_TOOL_NAME, arguments: {} }])
    expect(turn.finished).toBe(true)
    expect(turn.text).toBe('')
    expect(turn.finishText).toBe('')
  })

  it('finish 的 text 参数可作为一步输出并结束', () => {
    const turn = turnOf([{ id: '1', name: FINISH_TOOL_NAME, arguments: { text: '答复' } }])
    expect(turn.finished).toBe(true)
    expect(turn.text).toBe('答复')
    expect(turn.finishText).toBe('答复')
  })

  it('多次 text_output 按调用顺序拼接', () => {
    const turn = turnOf([
      { id: '1', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: '第一段' } },
      { id: '2', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: '第二段' } }
    ])
    expect(turn.text).toBe('第一段第二段')
  })

  it('旧名 task.finish 属于未知工具，既不出结果也不结束任务', () => {
    const turn = turnOf([{ id: '1', name: 'task.finish', arguments: { answer: '收尾' } }])
    expect(turn.finished).toBe(false)
    expect(turn.toolCalls).toHaveLength(0)
    expect(turn.invalidTools).toEqual(['task.finish'])
  })

  it('业务工具保留，协议工具剥离', () => {
    const turn = turnOf([
      { id: '1', name: 'chapter.read', arguments: { chapterId: 'c1' } },
      { id: '2', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: '说明' } }
    ])
    expect(turn.toolCalls.map((call) => call.name)).toEqual(['chapter.read'])
    expect(turn.text).toBe('说明')
    expect(turn.finished).toBe(false)
  })
})

describe('normalizeTurn：finish 与 text_output 的正文', () => {
  it('finish 的 text 与 text_output 的正文按调用顺序输出，内容相近也不做去重', () => {
    const turn = normalizeTurn(
      {
        content: '',
        toolCalls: [
          { id: '1', name: TEXT_OUTPUT_TOOL_NAME, arguments: { text: '已完成第三章的对话补充。' } },
          { id: '2', name: FINISH_TOOL_NAME, arguments: { text: '已补充第三章的对话。' } }
        ]
      },
      (name) => name === 'chapter.read'
    )
    expect(turn.text).toBe('已完成第三章的对话补充。已补充第三章的对话。')
    expect(turn.finishText).toBe('已补充第三章的对话。')
    expect(turn.finished).toBe(true)
  })
})
