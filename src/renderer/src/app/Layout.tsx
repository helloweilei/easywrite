import { useCallback, useState, type ReactNode } from 'react'
import { Sidebar } from '@renderer/components/layout/Sidebar'
import { TopBar } from '@renderer/components/layout/TopBar'
import { ChatPanel } from '@renderer/components/layout/ChatPanel'
import { ResizeHandle } from '@renderer/components/layout/ResizeHandle'
import { useLayoutStore } from '@renderer/store/layout'

/** 全局三栏布局：左栏导航 / 中间工作区 / 右侧 Agent 面板（可折叠、可拖拽调宽） */
export function Layout({ children }: { children: ReactNode }) {
  const [chatOpen, setChatOpen] = useState(true)
  const chatWidth = useLayoutStore((s) => s.chatWidth)
  const setChatWidth = useLayoutStore((s) => s.setChatWidth)

  // 手柄位于聊天面板左缘，面板宽度 = 视口右缘 - 鼠标 X
  const handleDrag = useCallback(
    (clientX: number) => setChatWidth(window.innerWidth - clientX),
    [setChatWidth]
  )

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar chatOpen={chatOpen} onToggleChat={() => setChatOpen((v) => !v)} />
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
      {chatOpen && (
        <>
          <ResizeHandle onDrag={handleDrag} />
          <ChatPanel width={chatWidth} />
        </>
      )}
    </div>
  )
}
