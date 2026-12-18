import {
  CHOICE_TOOL_NAME,
  normalizeUserChoice,
  userChoiceInputSchema,
  type UserChoiceAnswer,
  type UserChoiceInput,
  type UserChoicePrompt
} from '@shared/choice'
import { registerTool } from '../registry'

// 选项选择工具：调用时挂起等待用户点选（或自由输入），用户提交后再把结果回喂模型继续任务。
// 挂起表放在模块内，运行时停止任务时通过 cancelPendingChoices 统一唤醒，避免任务卡死。

interface PendingChoice {
  taskId: string
  prompt: UserChoicePrompt
  resolve: (answer: UserChoiceAnswer | null) => void
}

const pendingChoices = new Map<string, PendingChoice>()

/** 提交用户对某个选项步骤的选择；无效或已处理时抛错由 IPC 层返回给界面 */
export function resolveUserChoice(
  stepId: string,
  taskId: string,
  optionId: string,
  text?: string
): UserChoiceAnswer {
  const pending = pendingChoices.get(stepId)
  if (!pending || pending.taskId !== taskId) throw new Error('该选项已失效或已被处理')
  const option = pending.prompt.options.find((item) => item.id === optionId)
  if (!option) throw new Error('所选选项不存在')

  let answer: UserChoiceAnswer
  if (option.isInput) {
    const value = (text ?? '').trim()
    if (!value) throw new Error('请输入内容后再提交')
    answer = { optionId: option.id, label: option.label, text: value }
  } else {
    answer = { optionId: option.id, label: option.label }
  }

  pendingChoices.delete(stepId)
  pending.resolve(answer)
  return answer
}

/** 取消某个任务下所有挂起的选项等待（任务停止/失败时调用，避免 Promise 永久挂起） */
export function cancelPendingChoices(taskId: string): void {
  for (const [stepId, pending] of pendingChoices) {
    if (pending.taskId !== taskId) continue
    pendingChoices.delete(stepId)
    pending.resolve(null)
  }
}

/** 注册选项选择工具：项目会话与全局向导都可用，不读写任何数据，只等待用户选择 */
export function registerChoiceTool(): void {
  registerTool<UserChoiceInput>({
    name: CHOICE_TOOL_NAME,
    description:
      '向用户展示一道选择题并等待用户选择（或自由输入）。需要用户在几个方案中做决定、确认偏好，或希望用户补充自由文本时调用：提供 question 与 options（每项含 label，可选 description / id）；默认 allowInput=true 会在末尾追加一个自由输入项（空白选型），可用 inputLabel / inputPlaceholder 定制文案。提交后返回用户选择的 optionId、label 以及自由输入文本（若有）。一次只问一个清晰的问题，选项控制在 2–6 个；不要用它询问你能自行判断的琐事，也不要重复询问用户已经回答过的问题。',
    inputSchema: userChoiceInputSchema,
    risk: 'read',
    category: 'read',
    availableIn: ['project', 'global'],
    run: async (input, ctx) => {
      const prompt = normalizeUserChoice(input)
      const answer = await new Promise<UserChoiceAnswer | null>((resolve) => {
        const finish = (value: UserChoiceAnswer | null): void => {
          ctx.signal?.removeEventListener('abort', onAbort)
          resolve(value)
        }
        const onAbort = (): void => {
          if (pendingChoices.delete(ctx.stepId)) finish(null)
        }
        pendingChoices.set(ctx.stepId, { taskId: ctx.taskId, prompt, resolve: finish })
        if (ctx.signal?.aborted) {
          if (pendingChoices.delete(ctx.stepId)) finish(null)
          return
        }
        ctx.signal?.addEventListener('abort', onAbort, { once: true })
      })
      if (!answer) return { answered: false }
      return { answered: true, ...answer }
    }
  })
}
