import { describe, expect, it } from 'vitest'
import {
  CHOICE_TOOL_NAME,
  normalizeUserChoice,
  parseUserChoiceResult,
  parseUserChoiceResultObject,
  userChoiceInputSchema,
  USER_CHOICE_INPUT_MAX,
  USER_CHOICE_OPTION_MAX,
  USER_CHOICE_QUESTION_MAX
} from '../src/shared/choice'
import { agentChooseSchema } from '../src/shared/ipc-schema'
import { buildToolDefinitions, getTool } from '../src/main/agent/registry'
import {
  cancelPendingChoices,
  registerChoiceTool,
  resolveUserChoice
} from '../src/main/agent/tools/choice-tool'

const TASK_ID = '11111111-1111-4111-8111-111111111111'

describe('userChoiceInputSchema 校验', () => {
  it('只问问题、不传选项时默认允许自由输入', () => {
    const parsed = userChoiceInputSchema.safeParse({ question: '  你想要哪种开篇？ ' })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.question).toBe('你想要哪种开篇？')
      expect(parsed.data.allowInput).toBeUndefined()
    }
  })

  it('既没有选项又关闭自由输入时拒绝', () => {
    expect(
      userChoiceInputSchema.safeParse({ question: '选一个', allowInput: false }).success
    ).toBe(false)
    expect(
      userChoiceInputSchema.safeParse({ question: '选一个', options: [], allowInput: false }).success
    ).toBe(false)
  })

  it('拒绝空问题、超长问题、超量选项与空选项标签', () => {
    expect(userChoiceInputSchema.safeParse({ question: '   ' }).success).toBe(false)
    expect(
      userChoiceInputSchema.safeParse({ question: '问'.repeat(USER_CHOICE_QUESTION_MAX + 1) }).success
    ).toBe(false)
    const tooMany = Array.from({ length: USER_CHOICE_OPTION_MAX + 1 }, (_, index) => ({
      label: `选项${index + 1}`
    }))
    expect(userChoiceInputSchema.safeParse({ question: '选一个', options: tooMany }).success).toBe(
      false
    )
    expect(
      userChoiceInputSchema.safeParse({ question: '选一个', options: [{ label: '  ' }] }).success
    ).toBe(false)
  })
})

describe('normalizeUserChoice 规范化', () => {
  it('缺省在末尾追加自由输入项（空白选型）', () => {
    const prompt = normalizeUserChoice(
      userChoiceInputSchema.parse({
        question: ' 用哪个视角？ ',
        options: [
          { label: ' 第一人称 ', description: ' 更沉浸 ' },
          { id: 'third', label: '第三人称' }
        ]
      })
    )

    expect(prompt.question).toBe('用哪个视角？')
    expect(prompt.options).toEqual([
      {
        id: 'option-1',
        label: '第一人称',
        description: '更沉浸',
        isInput: false,
        placeholder: ''
      },
      {
        id: 'third',
        label: '第三人称',
        description: '',
        isInput: false,
        placeholder: ''
      },
      {
        id: 'custom',
        label: '其他（自行输入）',
        description: '输入你自己的答案',
        isInput: true,
        placeholder: '请输入你的想法…'
      }
    ])
  })

  it('allowInput=false 时不追加自由输入项', () => {
    const prompt = normalizeUserChoice(
      userChoiceInputSchema.parse({
        question: '选一个',
        options: [{ label: 'A' }, { label: 'B' }],
        allowInput: false
      })
    )
    expect(prompt.options).toHaveLength(2)
    expect(prompt.options.some((option) => option.isInput)).toBe(false)
  })

  it('重复 id 自动去重，避免自由输入项与普通选项撞 id', () => {
    const prompt = normalizeUserChoice(
      userChoiceInputSchema.parse({
        question: '选一个',
        options: [
          { id: 'a', label: 'A' },
          { id: 'a', label: 'A2' },
          { id: 'custom', label: '同名' }
        ]
      })
    )
    expect(prompt.options.map((option) => option.id)).toEqual(['a', 'a-2', 'custom', 'custom-2'])
  })

  it('支持自定义自由输入项标题与占位文案', () => {
    const prompt = normalizeUserChoice(
      userChoiceInputSchema.parse({
        question: '补充你的想法',
        inputLabel: ' 自定义答案 ',
        inputPlaceholder: ' 例如：赛博修仙 '
      })
    )
    expect(prompt.options).toHaveLength(1)
    expect(prompt.options[0]).toMatchObject({
      id: 'custom',
      label: '自定义答案',
      isInput: true,
      placeholder: '例如：赛博修仙'
    })
  })
})

describe('parseUserChoiceResult 结果解析', () => {
  it('解析已作答与已取消结果', () => {
    expect(parseUserChoiceResult('{"answered":true,"optionId":"a","label":"A"}')).toEqual({
      answered: true,
      optionId: 'a',
      label: 'A'
    })
    expect(
      parseUserChoiceResult('{"answered":true,"optionId":"custom","label":"自定义","text":"自由文本"}')
    ).toEqual({
      answered: true,
      optionId: 'custom',
      label: '自定义',
      text: '自由文本'
    })
    expect(parseUserChoiceResult('{"answered":false}')).toEqual({ answered: false })
  })

  it('非法输入返回 null', () => {
    expect(parseUserChoiceResult(null)).toBeNull()
    expect(parseUserChoiceResult('')).toBeNull()
    expect(parseUserChoiceResult('不是 JSON')).toBeNull()
    expect(parseUserChoiceResult('{"answered":true}')).toBeNull()
    expect(parseUserChoiceResultObject('text')).toBeNull()
    expect(parseUserChoiceResultObject({ answered: false })).toEqual({ answered: false })
  })
})

describe('user.choice 工具注册与挂起选择', () => {
  registerChoiceTool()

  const createContext = (stepId: string, taskId = TASK_ID, signal?: AbortSignal) => ({
    projectId: '',
    taskId,
    stepId,
    signal,
    recordChange: () => undefined
  })

  it('两个会话域都可见，且带 superRefine 的 schema 能生成工具定义', () => {
    expect(getTool(CHOICE_TOOL_NAME, 'project')).toBeDefined()
    expect(getTool(CHOICE_TOOL_NAME, 'global')).toBeDefined()
    const tool = getTool(CHOICE_TOOL_NAME, 'project')
    expect(tool?.risk).toBe('read')

    const definitions = buildToolDefinitions('project', { readOnly: true })
    const definition = definitions.find((item) => item.function.name === CHOICE_TOOL_NAME)
    expect(definition).toBeDefined()
    expect(definition?.function.parameters).toMatchObject({
      type: 'object',
      required: ['question']
    })
  })

  it('普通选项：提交后返回选项 id 与 label', async () => {
    const tool = getTool(CHOICE_TOOL_NAME)
    if (!tool) throw new Error('选项选择工具未注册')
    const stepId = crypto.randomUUID()
    const input = userChoiceInputSchema.parse({
      question: '选一个方向',
      options: [
        { id: 'easy', label: '轻松' },
        { id: 'dark', label: '黑暗' }
      ]
    })

    const pending = tool.run(input, createContext(stepId))
    const answer = resolveUserChoice(stepId, TASK_ID, 'easy')
    expect(answer).toEqual({ optionId: 'easy', label: '轻松' })
    await expect(pending).resolves.toEqual({
      answered: true,
      optionId: 'easy',
      label: '轻松'
    })
    // 同一张卡片不能重复作答
    expect(() => resolveUserChoice(stepId, TASK_ID, 'dark')).toThrow('该选项已失效或已被处理')
  })

  it('空白选型：必须输入非空文本，返回时去掉首尾空白', async () => {
    const tool = getTool(CHOICE_TOOL_NAME)
    if (!tool) throw new Error('选项选择工具未注册')
    const stepId = crypto.randomUUID()
    const input = userChoiceInputSchema.parse({ question: '你想写什么？' })

    const pending = tool.run(input, createContext(stepId))
    expect(() => resolveUserChoice(stepId, TASK_ID, 'custom', '   ')).toThrow('请输入内容后再提交')
    expect(() => resolveUserChoice(stepId, TASK_ID, 'not-exist')).toThrow('所选选项不存在')
    expect(() => resolveUserChoice(stepId, crypto.randomUUID(), 'custom', '文本')).toThrow(
      '该选项已失效或已被处理'
    )
    const answer = resolveUserChoice(stepId, TASK_ID, 'custom', '  末世种田  ')
    expect(answer).toEqual({
      optionId: 'custom',
      label: '其他（自行输入）',
      text: '末世种田'
    })
    await expect(pending).resolves.toMatchObject({
      answered: true,
      optionId: 'custom',
      text: '末世种田'
    })
  })

  it('任务停止或取消信号会唤醒挂起的选择，返回 answered=false', async () => {
    const tool = getTool(CHOICE_TOOL_NAME)
    if (!tool) throw new Error('选项选择工具未注册')

    const abortStepId = crypto.randomUUID()
    const controller = new AbortController()
    const aborted = tool.run(
      userChoiceInputSchema.parse({ question: '继续吗？', options: [{ label: '继续' }] }),
      createContext(abortStepId, TASK_ID, controller.signal)
    )
    controller.abort()
    await expect(aborted).resolves.toEqual({ answered: false })

    const cancelStepId = crypto.randomUUID()
    const cancelled = tool.run(userChoiceInputSchema.parse({ question: '继续吗？' }), createContext(cancelStepId))
    cancelPendingChoices(TASK_ID)
    await expect(cancelled).resolves.toEqual({ answered: false })
    expect(() => resolveUserChoice(cancelStepId, TASK_ID, 'custom', '文本')).toThrow(
      '该选项已失效或已被处理'
    )

    // 已取消的任务不能影响其它任务下的步骤
    const otherTaskId = crypto.randomUUID()
    const otherStepId = crypto.randomUUID()
    const other = tool.run(
      userChoiceInputSchema.parse({ question: '另一个任务' }),
      createContext(otherStepId, otherTaskId)
    )
    resolveUserChoice(otherStepId, otherTaskId, 'custom', '保留')
    await expect(other).resolves.toMatchObject({ answered: true, text: '保留' })
  })

  it('IPC 入参限制自由输入文本最大长度', () => {
    const base = {
      taskId: TASK_ID,
      stepId: crypto.randomUUID(),
      optionId: 'custom'
    }
    expect(
      agentChooseSchema.safeParse({ ...base, text: '文'.repeat(USER_CHOICE_INPUT_MAX) }).success
    ).toBe(true)
    expect(
      agentChooseSchema.safeParse({ ...base, text: '文'.repeat(USER_CHOICE_INPUT_MAX + 1) }).success
    ).toBe(false)
  })
})
