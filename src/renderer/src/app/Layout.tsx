import type { ReactNode } from 'react'
import { Sidebar } from '@renderer/components/layout/Sidebar'
import { TitleBar } from '@renderer/components/layout/TitleBar'
import { TopBar } from '@renderer/components/layout/TopBar'
import { AgentPanel } from '@renderer/features/agent/AgentPanel'
import { useLayoutStore } from '@renderer/store/layout'

/** 全局布局：顶端窗口栏（拖拽 + 编辑菜单）/ 左栏导航 / 中间工作区 / 右侧 Agent 面板（可折叠、可拖拽调宽） */
export function Layout({ children }: { children: ReactNode }) {
  const chatOpen = useLayoutStore((state) => state.chatOpen)
  const toggleChat = useLayoutStore((state) => state.toggleChat)

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <TitleBar />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar chatOpen={chatOpen} onToggleChat={toggleChat} />
          <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
        </div>
        {chatOpen && <AgentPanel />}
      </div>
    </div>
  )
}
