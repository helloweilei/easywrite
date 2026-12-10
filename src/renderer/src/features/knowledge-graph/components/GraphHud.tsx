import type { ReactNode } from 'react'
import {
  BookOpenCheck,
  Focus,
  Loader2,
  Minus,
  Network,
  Plus,
  RotateCw,
  Sparkles,
  Upload,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'
import type { GraphActions } from '../hooks/use-graph-actions'
import { EXPLORE_MAX_DEPTH, EXPLORE_MIN_DEPTH } from '../graph-visibility'
import { useKnowledgeGraphStore } from '../store'

/** 画布上的悬浮层：取景框角标、统计、探索控制、视角控制、空状态与 AI 处理中遮罩 */
export function GraphHud({ actions }: { actions: GraphActions }) {
  const graph = useKnowledgeGraphStore((state) => state.graph)
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
  const isLoading = useKnowledgeGraphStore((state) => state.isLoading)
  const pendingTask = useKnowledgeGraphStore((state) => state.pendingTask)

  const isEmpty = !isLoading && graph.nodes.length === 0

  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="kg-frame" aria-hidden />

      <div className="absolute left-4 top-3 flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.25em] text-primary/70">
        <span>NODES {String(graph.nodes.length).padStart(3, '0')}</span>
        <span>LINKS {String(graph.edges.length).padStart(3, '0')}</span>
      </div>

      <ExploreBar />
      <ViewControls />

      <p className="absolute bottom-3 left-4 text-[11px] text-muted-foreground/70">
        左键旋转 · 右键平移 · 滚轮缩放 · 单击选中 · 双击定位
      </p>

      {isEmpty && !pendingTask && <EmptyState actions={actions} hasProject={Boolean(projectId)} />}
      {pendingTask && <ScanningOverlay text={pendingTask} />}
    </div>
  )
}

function ExploreBar() {
  const explore = useKnowledgeGraphStore((state) => state.explore)
  const rootName = useKnowledgeGraphStore(
    (state) => state.graph.nodes.find((node) => node.id === state.explore?.rootId)?.name
  )
  const changeExploreDepth = useKnowledgeGraphStore((state) => state.changeExploreDepth)
  const stopExplore = useKnowledgeGraphStore((state) => state.stopExplore)
  const requestResetView = useKnowledgeGraphStore((state) => state.requestResetView)
  if (!explore) return null

  const changeDepth = (delta: number): void => {
    changeExploreDepth(delta)
    // 展开 / 收拢后子图范围变化，重新取景
    setTimeout(requestResetView, 50)
  }

  return (
    <div className="kg-glass pointer-events-auto absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-xs">
      <Network size={13} className="text-primary" />
      <span className="text-muted-foreground">探索</span>
      <span className="max-w-40 truncate font-medium">{rootName}</span>
      <span className="h-3 w-px bg-primary/30" />
      <HudIconButton
        label="收拢一层"
        disabled={explore.depth <= EXPLORE_MIN_DEPTH}
        onClick={() => changeDepth(-1)}
      >
        <Minus size={12} />
      </HudIconButton>
      <span className="font-mono text-primary">{explore.depth} 跳</span>
      <HudIconButton
        label="展开一层"
        disabled={explore.depth >= EXPLORE_MAX_DEPTH}
        onClick={() => changeDepth(1)}
      >
        <Plus size={12} />
      </HudIconButton>
      <HudIconButton label="退出探索" onClick={stopExplore}>
        <X size={12} />
      </HudIconButton>
    </div>
  )
}

function ViewControls() {
  const isAutoRotate = useKnowledgeGraphStore((state) => state.isAutoRotate)
  const toggleAutoRotate = useKnowledgeGraphStore((state) => state.toggleAutoRotate)
  const requestResetView = useKnowledgeGraphStore((state) => state.requestResetView)
  return (
    <div className="kg-glass pointer-events-auto absolute bottom-3 right-3 flex items-center gap-1 rounded-lg p-1">
      <HudIconButton label="全景取景" onClick={requestResetView}>
        <Focus size={14} />
      </HudIconButton>
      <HudIconButton label={isAutoRotate ? '停止自动旋转' : '自动旋转'} isActive={isAutoRotate} onClick={toggleAutoRotate}>
        <RotateCw size={14} className={cn(isAutoRotate && 'kg-spin-slow')} />
      </HudIconButton>
    </div>
  )
}

interface HudIconButtonProps {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  isActive?: boolean
}

function HudIconButton({ label, children, onClick, disabled, isActive }: HudIconButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground disabled:pointer-events-none disabled:opacity-30',
        isActive && 'text-primary'
      )}
    >
      {children}
    </button>
  )
}

function EmptyState({ actions, hasProject }: { actions: GraphActions; hasProject: boolean }) {
  const openDialog = useKnowledgeGraphStore((state) => state.openDialog)
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="kg-glass pointer-events-auto w-[26rem] rounded-xl p-6 text-center">
        <h3 className="kg-title text-base font-semibold tracking-widest">构建你的故事宇宙</h3>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {hasProject
            ? '用知识图谱梳理人物关系、世界观与伏笔线索。可以让 AI 通读设定自动生成，也可以从作品同步后手工连线。'
            : '不关联任何作品，也不会自动保存：手工新建节点，或用导入 / 导出 JSON 文件保存与分享。'}
        </p>
        <div className={cn('mt-5 grid gap-2', hasProject ? 'grid-cols-2' : 'grid-cols-1')}>
          {hasProject && (
            <>
              <Button size="sm" onClick={() => openDialog({ kind: 'ai-build' })}>
                <Sparkles size={14} />
                AI 构建
              </Button>
              <Button size="sm" variant="outline" onClick={() => void actions.syncFromProject()}>
                <BookOpenCheck size={14} />
                同步角色与世界观
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => openDialog({ kind: 'node' })}>
            <Plus size={14} />
            手工新建节点
          </Button>
          <Button size="sm" variant="outline" onClick={() => openDialog({ kind: 'import' })}>
            <Upload size={14} />
            导入图谱文件
          </Button>
        </div>
      </div>
    </div>
  )
}

function ScanningOverlay({ text }: { text: string }) {
  return (
    <div className="kg-scanning absolute inset-0 flex items-center justify-center">
      <div className="kg-glass flex items-center gap-2 rounded-full px-4 py-2 text-sm">
        <Loader2 size={16} className="animate-spin text-primary" />
        {text}
      </div>
    </div>
  )
}
