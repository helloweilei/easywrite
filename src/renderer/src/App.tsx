import { useEffect } from 'react'
import { Layout } from './app/Layout'
import { useThemeStore } from './store/theme'
import { useAppStore } from './store/app'
import { ProjectHome } from './features/project/ProjectHome'
import { ModelSettings } from './features/settings/ModelSettings'
import { ChapterWorkspace } from './features/chapter/ChapterWorkspace'
import { OutlineView } from './features/outline/OutlineView'
import { PipelineView } from './features/pipeline/PipelineView'

export default function App() {
  const theme = useThemeStore((s) => s.theme)
  const view = useAppStore((s) => s.view)
  const projectId = useAppStore((s) => s.projectId)

  // 将主题同步到根节点 class，驱动 Tailwind 的 dark: 变体
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  const inProject = Boolean(projectId)

  return (
    <Layout>
      {view === 'home' && <ProjectHome />}
      {view === 'settings' && <ModelSettings />}
      {inProject && view === 'chapters' && <ChapterWorkspace />}
      {inProject && view === 'outline' && <OutlineView />}
      {inProject && view === 'pipeline' && <PipelineView />}
    </Layout>
  )
}
