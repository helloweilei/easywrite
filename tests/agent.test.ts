import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createFingerprint } from '../src/main/agent/fingerprint'
import { truncateText, truncateToolResult } from '../src/main/agent/summary'
import { shouldConfirm } from '../src/main/agent/policy'
import { zodToJsonSchema } from '../src/main/agent/registry'
import {
  isToolsUnsupportedError,
  looksLikeToolCallLeak,
  looksLikeUnfinishedPlan,
  parseReactResponse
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

  it('模型未按 JSON 输出时把原文当作答复，不抛错', () => {
    const turn = parseReactResponse('第三章讲述了主角觉醒的过程。')
    expect(turn.toolCalls).toHaveLength(0)
    expect(turn.content).toContain('第三章讲述了')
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

describe('looksLikeUnfinishedPlan', () => {
  it('识别只说计划不发起调用的短回复', () => {
    expect(looksLikeUnfinishedPlan('中间省略了 2777 字，我需要补读关键字段再作答。')).toBe(true)
    expect(looksLikeUnfinishedPlan('让我继续读取该章的结尾部分。')).toBe(true)
  })

  it('完整的最终答复不误判', () => {
    const fullAnswer =
      '第三章讲述了主角在书坊的一下午经历，遇到了几位关键人物，与伙伴们的互动推动了情节发展，章末还留下了悬念。如需了解更多细节请告诉我。'
    expect(looksLikeUnfinishedPlan(fullAnswer)).toBe(false)
    expect(looksLikeUnfinishedPlan('第三章讲述了主角觉醒的故事。')).toBe(false)
  })
})
