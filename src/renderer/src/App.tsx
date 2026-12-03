import { useEffect } from 'react'
import { Layout } from './app/Layout'
import { useThemeStore } from './store/theme'
import { useAppStore } from './store/app'
import { ProjectHome } from './features/project/ProjectHome'
import { ModelSettings } from './features/settings/ModelSettings'
import { ChapterWorkspace } from './features/chapter/ChapterWorkspace'
import { OutlineView } from './features/outline/OutlineView'
import { PipelineView } from './features/pipeline/PipelineView'
import { WorldView } from './features/world/WorldView'
import { CharactersView } from './features/characters/CharactersView'
import { SkillsView } from './features/skills/SkillsView'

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
    <Layout>
      {view === 'home' && <ProjectHome />}
      {view === 'settings' && <ModelSettings />}
      {/* 技能/文风是全局能力，不依赖具体项目 */}
      {view === 'skills' && <SkillsView />}
      {inProject && view === 'world' && <WorldView />}
      {inProject && view === 'characters' && <CharactersView />}
      {inProject && view === 'chapters' && <ChapterWorkspace />}
      {inProject && view === 'outline' && <OutlineView />}
      {inProject && view === 'pipeline' && <PipelineView />}
    </Layout>
  )
}
