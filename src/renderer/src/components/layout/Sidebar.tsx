import {
  BookOpen,
  Folder,
  Globe,
  ListTree,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Users,
  Wrench
} from 'lucide-react'
import { useThemeStore } from '@renderer/store/theme'
import { useAppStore, type AppView } from '@renderer/store/app'
import { Logo } from '@renderer/components/brand/Logo'
import { cn } from '@renderer/lib/utils'

const iconButton =
  'flex h-10 w-10 items-center justify-center rounded-lg transition-colors'

/** 左侧主导航：项目 / 世界观 / 角色 / 大纲 / 创作 / 托管 / 技能 + 底部主题与设置 */
export function Sidebar() {
  const { theme, toggle } = useThemeStore()
  const view = useAppStore((s) => s.view)
  const projectId = useAppStore((s) => s.projectId)
  const setView = useAppStore((s) => s.setView)
  const goHome = useAppStore((s) => s.goHome)

  // 项目内视图在未打开项目时禁用
  const items: { key: AppView; label: string; icon: typeof Folder; disabled?: boolean }[] = [
    { key: 'home', label: '项目', icon: Folder },
    { key: 'world', label: '世界观', icon: Globe, disabled: !projectId },
    { key: 'characters', label: '角色', icon: Users, disabled: !projectId },
    { key: 'outline', label: '大纲', icon: ListTree, disabled: !projectId },
    { key: 'chapters', label: '创作', icon: BookOpen, disabled: !projectId },
    { key: 'pipeline', label: '托管', icon: Sparkles, disabled: !projectId },
    // 技能/文风为全局能力（跨项目复用），未打开项目也可管理
    { key: 'skills', label: '技能', icon: Wrench }
  ]

  return (
    <aside className="flex w-16 shrink-0 flex-col items-center border-r border-border py-4">
      <button className="mb-6" title="返回首页" onClick={goHome}>
        <Logo size={36} />
      </button>

      <nav className="flex flex-1 flex-col gap-1">
        {items.map(({ key, label, icon: Icon, disabled }) => (
          <button
            key={key}
            title={label}
            disabled={disabled}
            onClick={() => (key === 'home' ? goHome() : setView(key))}
            className={cn(
              iconButton,
              disabled
                ? 'cursor-not-allowed text-muted-foreground/40'
                : view === key
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            )}
          >
            <Icon size={20} />
          </button>
        ))}
      </nav>

      <div className="flex flex-col gap-1">
        <button title="切换主题" onClick={toggle} className={cn(iconButton, 'text-muted-foreground hover:bg-accent')}>
          {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
        </button>
        <button
          title="设置"
          onClick={() => setView('settings')}
          className={cn(
            iconButton,
            view === 'settings' ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent'
          )}
        >
          <Settings size={20} />
        </button>
      </div>
    </aside>
  )
}
