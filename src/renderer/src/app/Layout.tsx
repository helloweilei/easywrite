import { useState, type ReactNode } from 'react'
import { Sidebar } from '@renderer/components/layout/Sidebar'
import { TopBar } from '@renderer/components/layout/TopBar'
import { ChatPanel } from '@renderer/components/layout/ChatPanel'

/** 全局三栏布局：左栏导航 / 中间工作区 / 右侧 Agent 面板（可折叠、可拖拽调宽） */
export function Layout({ children }: { children: ReactNode }) {
  const [chatOpen, setChatOpen] = useState(true)

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar chatOpen={chatOpen} onToggleChat={() => setChatOpen((v) => !v)} />
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
      {chatOpen && (
        <ChatPanel />
      )}
    </div>
  )
}
