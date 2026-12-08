import { useEffect } from 'react'
import { Toaster } from '@renderer/components/ui/toaster'
import { GraphCanvas } from './components/GraphCanvas'
import { GraphDialogs } from './components/GraphDialogs'
import { GraphHeader } from './components/GraphHeader'
import { GraphHud } from './components/GraphHud'
import { GraphSidebar } from './components/GraphSidebar'
import { NodeInspector } from './components/NodeInspector'
import { useGraphActions } from './hooks/use-graph-actions'
import { useGraphData, useGraphProjects } from './hooks/use-graph-data'
import { useKnowledgeGraphStore } from './store'

/**
 * 知识图谱独立窗口的根组件：顶栏 + 左侧筛选 + 中央 3D 画布 + 右侧详情。
 * 窗口固定使用暗色主题（科技感场景），不跟随主窗口的亮 / 暗切换。
 */
export function KnowledgeGraphApp() {
  const projects = useGraphProjects()
  useGraphData()
  const actions = useGraphActions()
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
  const hasSelection = useKnowledgeGraphStore((state) => state.selectedNodeId !== null)

  useEffect(() => {
    const project = projects.find((item) => item.id === projectId)
    document.title = project ? `知识图谱 · ${project.name}` : '知识图谱'
  }, [projects, projectId])

  // Esc：先关详情，再退出探索，符合「逐层返回」的直觉。
  // 弹窗 / 下拉菜单（Radix）会先在 document 上消费 Esc 并 preventDefault，此时这里不能再处理，
  // 否则一次 Esc 会同时关掉弹窗和详情面板
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const state = useKnowledgeGraphStore.getState()
      if (state.dialog) return
      if (state.selectedNodeId) state.select(null)
      else if (state.explore) state.stopExplore()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="kg-root flex h-full flex-col">
      <GraphHeader projects={projects} actions={actions} />
      <div className="flex min-h-0 flex-1">
        <GraphSidebar />
        <main className="relative min-w-0 flex-1">
          <GraphCanvas />
          <GraphHud actions={actions} />
        </main>
        {hasSelection && <NodeInspector actions={actions} />}
      </div>
      <GraphDialogs actions={actions} />
      <Toaster />
    </div>
  )
}
