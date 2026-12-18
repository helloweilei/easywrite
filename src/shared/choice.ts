import { z } from 'zod'

// 「选项选择」工具（user.choice）的共享契约与纯函数：
// 主进程校验模型入参、整理标准化选项并等待用户回答；渲染进程用同一套 schema 还原选项卡片。
// 每个问题默认附带一个「空白选型」（自由输入项），也可以显式关闭。

export const CHOICE_TOOL_NAME = 'user.choice'

export const USER_CHOICE_QUESTION_MAX = 240
export const USER_CHOICE_OPTION_MAX = 10
export const USER_CHOICE_INPUT_MAX = 2000

/** 普通选项的入参（id 可选，缺省按顺序生成） */
const userChoiceOptionSchema = z.object({
  id: z.string().trim().min(1).max(40).optional(),
  label: z.string().trim().min(1).max(80),
  description: z.string().trim().max(200).optional()
})

export const userChoiceInputSchema = z
  .object({
    question: z.string().trim().min(1).max(USER_CHOICE_QUESTION_MAX),
    options: z.array(userChoiceOptionSchema).max(USER_CHOICE_OPTION_MAX).optional(),
    /** 是否附加自由输入项（空白选型），缺省开启 */
    allowInput: z.boolean().optional(),
    /** 自由输入项的标题，缺省「其他（自行输入）」 */
    inputLabel: z.string().trim().max(40).optional(),
    /** 自由输入项的占位提示 */
    inputPlaceholder: z.string().trim().max(120).optional()
  })
  .superRefine((value, ctx) => {
    if ((value.options?.length ?? 0) > 0 || value.allowInput !== false) return
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: '至少提供一个选项，或允许用户自由输入'
    })
  })

export type UserChoiceInput = z.infer<typeof userChoiceInputSchema>

/** 标准化后的单个选项 */
export interface UserChoiceOption {
  id: string
  label: string
  description: string
  /** true = 空白选型：用户需要自行输入内容 */
  isInput: boolean
  placeholder: string
}

/** 展示给用户的问题与选项 */
export interface UserChoicePrompt {
  question: string
  options: UserChoiceOption[]
}

/** 用户作出的选择 */
export interface UserChoiceAnswer {
  optionId: string
  label: string
  /** 自由输入项的用户输入文本 */
  text?: string
}

/** 工具返回给模型的结果（取消时 answered=false） */
export type UserChoiceResult = ({ answered: true } & UserChoiceAnswer) | { answered: false }

function uniqueOptionId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

/** 把校验后的入参整理成界面可直接渲染的选项列表（纯函数，便于单测与渲染层共用） */
export function normalizeUserChoice(input: UserChoiceInput): UserChoicePrompt {
  const usedIds = new Set<string>()
  const options: UserChoiceOption[] = (input.options ?? []).map((option, index) => ({
    id: uniqueOptionId(option.id?.trim() || `option-${index + 1}`, usedIds),
    label: option.label.trim(),
    description: (option.description ?? '').trim(),
    isInput: false,
    placeholder: ''
  }))
  if (input.allowInput !== false) {
    options.push({
      id: uniqueOptionId('custom', usedIds),
      label: input.inputLabel?.trim() || '其他（自行输入）',
      description: '输入你自己的答案',
      isInput: true,
      placeholder: input.inputPlaceholder?.trim() || '请输入你的想法…'
    })
  }
  return { question: input.question.trim(), options }
}

/** 宽容解析工具结果（实时步骤与历史留痕共用）；无法解析时返回 null */
export function parseUserChoiceResult(payload: string | null | undefined): UserChoiceResult | null {
  if (!payload) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return null
  }
  return parseUserChoiceResultObject(parsed)
}

/** 从对象形态解析工具结果，供未序列化的步骤结果使用 */
export function parseUserChoiceResultObject(value: unknown): UserChoiceResult | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (record.answered === false) return { answered: false }
  if (record.answered !== true) return null
  if (typeof record.optionId !== 'string' || typeof record.label !== 'string') return null
  const text = typeof record.text === 'string' && record.text ? record.text : undefined
  return {
    answered: true,
    optionId: record.optionId,
    label: record.label,
    ...(text ? { text } : {})
  }
}
