import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { useAppStore } from '@renderer/store/app'
import { GlobalSearch } from './GlobalSearch'

interface TopBarProps {
  chatOpen: boolean
  onToggleChat: () => void
}

export function TopBar({ chatOpen, onToggleChat }: TopBarProps) {
  const projectName = useAppStore((s) => s.projectName)

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
      <h1 className="text-sm font-semibold shrink-0">{projectName || '工作台'}</h1>

      <GlobalSearch />

      <button
        title={chatOpen ? '收起 AI 面板' : '展开 AI 面板'}
        onClick={onToggleChat}
        className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {chatOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
      </button>
    </header>
  )
}
