import { Bot, Send } from 'lucide-react'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { useLayoutStore } from '@renderer/store/layout'
import { useCallback } from 'react'


export function ChatPanel() {
  const chatWidth = useLayoutStore((s) => s.chatWidth)
  const setChatWidth = useLayoutStore((s) => s.setChatWidth)

  // 手柄位于聊天面板左缘，面板宽度 = 视口右缘 - 鼠标 X
  const handleDrag = useCallback(
    (clientX: number) => setChatWidth(window.innerWidth - clientX),
    [setChatWidth]
  )
  return (
    <aside style={{ width: chatWidth }} className="relative flex shrink-0 flex-col border-l border-border">
      <ResizeHandle onDrag={handleDrag} />
      <div className="flex h-12 items-center gap-2 border-b border-border px-4">
        <Bot size={16} />
        <span className="text-sm font-medium">创作助手</span>
      </div>

      <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
        <p>和 AI 讨论剧情、打磨文字，或直接让它修改设定与章节。</p>
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-center gap-2 rounded-lg border border-input px-3 py-2">
          <input
            disabled
            placeholder="输入你的想法…（即将上线）"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <Send size={16} className="text-muted-foreground" />
        </div>
      </div>
    </aside>
  )
}
