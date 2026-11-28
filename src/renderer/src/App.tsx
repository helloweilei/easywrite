import { useEffect } from 'react'
import { Layout } from './app/Layout'
import { useThemeStore } from './store/theme'
import { ProjectHome } from './features/project/ProjectHome'

export default function App() {
  const theme = useThemeStore((state) => state.theme)

  // 将主题同步到根节点 class，驱动 Tailwind 的 dark: 变体
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  return (
    <Layout>
      <ProjectHome />
    </Layout>
  )
}
