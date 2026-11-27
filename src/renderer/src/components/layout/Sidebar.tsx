import { BookOpen, Folder, Library, Moon, Settings, Sparkles, Sun } from 'lucide-react'
import { useThemeStore } from '@renderer/store/theme'

// 主导航入口（阶段 0 为占位，路由切换在后续阶段接入）
const NAV_ITEMS = [
  { key: 'project', label: '项目', icon: Folder },
  { key: 'create', label: '创作', icon: Sparkles },
  { key: 'world', label: '设定', icon: Library },
  { key: 'chapter', label: '章节', icon: BookOpen }
]

const iconButton =
  'flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground'

export function Sidebar() {
  const { theme, toggle } = useThemeStore()

  return (
    <aside className="flex w-16 shrink-0 flex-col items-center border-r border-border py-4">
      <div className="mb-6 flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
        EW
      </div>

      <nav className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
          <button key={key} title={label} className={iconButton}>
            <Icon size={20} />
          </button>
        ))}
      </nav>

      <div className="flex flex-col gap-1">
        <button title="切换主题" onClick={toggle} className={iconButton}>
          {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
        </button>
        <button title="设置" className={iconButton}>
          <Settings size={20} />
        </button>
      </div>
    </aside>
  )
}
