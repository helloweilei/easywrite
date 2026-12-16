import { useEffect } from 'react'
import { Toaster } from '@renderer/components/ui/toaster'
import { Layout } from './app/Layout'
import { useThemeStore } from './store/theme'
import { useAppStore } from './store/app'
import { ProjectHome } from './features/project/ProjectHome'
import { ProjectFormHost } from './features/project/ProjectFormHost'
import { SettingsView } from './features/settings/SettingsView'
import { ChapterWorkspace } from './features/chapter/ChapterWorkspace'
import { OutlineView } from './features/outline/OutlineView'
import { PipelineView } from './features/pipeline/PipelineView'
import { WorldView } from './features/world/WorldView'
import { CharactersView } from './features/characters/CharactersView'
import { ClueView } from './features/clues/ClueView'
import { LibraryView } from './features/library/LibraryView'

export default function App() {
  const theme = useThemeStore((s) => s.theme)
  const view = useAppStore((s) => s.view)
  const projectId = useAppStore((s) => s.projectId)

  // 将主题同步到根节点 class，驱动 Tailwind 的 dark: 变体；同时供 Markdown 编辑器读取配色模式
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.dataset.colorMode = theme
    // 同步 Windows 标题栏 overlay 配色，避免系统窗口控制区域与主题背景不一致
    void window.api.window.setTheme({ mode: theme })
  }, [theme])

  const inProject = Boolean(projectId)

  return (
    <>
      <Layout>
        {view === 'home' && <ProjectHome />}
        {view === 'library' && <LibraryView />}
        {view === 'settings' && <SettingsView />}
        {inProject && view === 'world' && <WorldView />}
        {inProject && view === 'clues' && <ClueView />}
        {inProject && view === 'characters' && <CharactersView />}
        {inProject && view === 'chapters' && <ChapterWorkspace />}
        {inProject && view === 'outline' && <OutlineView />}
        {inProject && view === 'pipeline' && <PipelineView />}
      </Layout>
      {/* 新建/编辑作品弹窗挂在根部：首页与右侧向导共用同一个弹窗 */}
      <ProjectFormHost />
      {/* 轻提示浮层与主布局并列，使用 fixed 定位，不挤占任何内容空间 */}
      <Toaster />
    </>
  )
}
