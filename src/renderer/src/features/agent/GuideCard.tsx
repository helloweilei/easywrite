import { BookPlus, Lightbulb, PenLine, Sparkles } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'

interface GuideCardProps {
  /** 点选入口：把预置指令填进输入框（可编辑后再发送） */
  onPickPrompt: (prompt: string) => void
  /** 直接新建作品：不经过对话，打开新建作品表单 */
  onCreateProject: () => void
}

/** 三个主入口（B1）：从一句话开始 / 帮我起个点子 / 直接新建作品 */
const PRIMARY_ENTRIES = [
  {
    id: 'sentence',
    icon: PenLine,
    label: '从一句话开始',
    hint: '说说你想写的故事，我来帮你补全设定',
    prompt: '我想写一个这样的故事：'
  },
  {
    id: 'idea',
    icon: Lightbulb,
    label: '帮我起个点子',
    hint: '给几个题材与冲突的组合',
    prompt: '帮我起个点子，随便聊聊你最近觉得有意思的方向'
  }
] as const

/** 次入口：灵感模式（C1–C3），点选后直接生成结果，不进入问卷 */
const QUICK_PROMPTS = [
  { label: '起书名', prompt: '帮我起几个书名，顺便说说适合的题材' },
  { label: '想主角', prompt: '帮我设计一个主角和对手，要有动机与缺陷' },
  { label: '试开篇', prompt: '写一段 300 字左右的开篇示例' }
] as const

/**
 * 全局向导的引导卡：没有作品、也没有消息时展示。
 * 所有按钮都等价于往输入框填一条预置指令，用户可以改完再发。
 */
export function GuideCard({ onPickPrompt, onCreateProject }: GuideCardProps) {
  return (
    <div className="mx-auto w-full max-w-md rounded-xl border border-border bg-card p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <Sparkles size={14} className="shrink-0 text-primary" />
        <span className="text-sm font-medium">从这里开始</span>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        还没有打开作品，你可以先和我聊聊想写什么，或者直接新建一部作品。
      </p>

      <div className="flex flex-col gap-1.5">
        {PRIMARY_ENTRIES.map((entry) => {
          const Icon = entry.icon
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onPickPrompt(entry.prompt)}
              className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-2 text-left transition-colors hover:border-ring hover:bg-accent/40"
            >
              <Icon size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block text-sm">{entry.label}</span>
                <span className="block text-xs text-muted-foreground">{entry.hint}</span>
              </span>
            </button>
          )
        })}

        <Button variant="outline" size="sm" onClick={onCreateProject} className="justify-start">
          <BookPlus size={14} /> 直接新建作品
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onPickPrompt(item.prompt)}
            className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}
