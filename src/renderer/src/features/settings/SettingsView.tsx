import { useState } from 'react'
import { HardDrive, Palette, Plug, Wrench, type LucideIcon } from 'lucide-react'
import { PageShell } from '@renderer/components/ui/page-shell'
import { cn } from '@renderer/lib/utils'
import { ModelPanel } from './ModelPanel'
import { PromptBlockPanel } from './PromptBlockPanel'
import { StoragePanel } from './StoragePanel'

type SettingsTab = 'model' | 'skill' | 'style' | 'storage'

/** 设置项分栏：模型配置、提示词素材与存储管理平级 */
const TABS: { key: SettingsTab; label: string; icon: LucideIcon }[] = [
  { key: 'model', label: '模型与 API', icon: Plug },
  { key: 'skill', label: '写作技巧', icon: Wrench },
  { key: 'style', label: '文风预设', icon: Palette },
  { key: 'storage', label: '存储管理', icon: HardDrive }
]

/**
 * 设置页：左侧 Tab 导航快速定位，右侧为对应配置面板。
 * 写作技巧与文风预设原为侧边栏独立入口，统一收拢到设置中，避免主功能导航被配置项挤占。
 */
export function SettingsView() {
  const [tab, setTab] = useState<SettingsTab>('model')

  return (
    <PageShell
      title="设置"
      description="管理模型与 API、写作技巧、文风预设与本地存储。"
      contentClassName="max-w-5xl"
    >
      <div className="flex gap-8">
        <nav className="flex w-36 shrink-0 flex-col gap-1" aria-label="设置分栏">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors',
                  active
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                <Icon size={15} />
                {label}
              </button>
            )
          })}
        </nav>

        <div className="min-w-0 flex-1">
          {tab === 'model' && <ModelPanel />}
          {tab === 'skill' && <PromptBlockPanel kind="skill" />}
          {tab === 'style' && <PromptBlockPanel kind="style" />}
          {tab === 'storage' && <StoragePanel />}
        </div>
      </div>
    </PageShell>
  )
}
