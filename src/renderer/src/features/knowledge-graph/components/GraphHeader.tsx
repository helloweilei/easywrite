import type { CSSProperties, ReactNode } from 'react'
import { BookOpenCheck, ChevronDown, Download, Orbit, Sparkles, Upload } from 'lucide-react'
import type { ProjectSummary } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { cn } from '@renderer/lib/utils'
import type { GraphActions } from '../hooks/use-graph-actions'
import { useKnowledgeGraphStore } from '../store'

// WebkitAppRegion 不在 React 内联样式类型中，需断言；顶栏整体可拖动窗口，按钮区域除外
const dragStyle = { WebkitAppRegion: 'drag' } as CSSProperties
const noDragStyle = { WebkitAppRegion: 'no-drag' } as CSSProperties

/** 右侧为系统窗口控制按钮（titleBarOverlay）预留的宽度 */
const WINDOW_CONTROLS_WIDTH = 140

interface GraphHeaderProps {
  projects: ProjectSummary[]
  actions: GraphActions
}

/**
 * 窗口顶栏：标题、作品切换器或数据来源（最近导入的文件名）与图谱级操作。
 * 从作品页进入时保留作品切换器；从工具菜单进入（无作品）时不显示切换器，
 * 只在该位置显示最近导入的文件名，未导入则为空。
 * 导入 / 导出始终可用；AI 构建与同步作品依赖作品资料，仅在关联作品后出现。
 */
export function GraphHeader({ projects, actions }: GraphHeaderProps) {
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
  const sourceFileName = useKnowledgeGraphStore((state) => state.sourceFileName)
  const setProjectId = useKnowledgeGraphStore((state) => state.setProjectId)
  const openDialog = useKnowledgeGraphStore((state) => state.openDialog)
  const isBusy = useKnowledgeGraphStore((state) => state.pendingTask !== null)
  const current = projects.find((project) => project.id === projectId)

  return (
    <header
      className="kg-header relative flex h-10 shrink-0 items-center gap-3 border-b border-primary/20 pl-3"
      style={{ ...dragStyle, paddingRight: WINDOW_CONTROLS_WIDTH }}
    >
      <div className="flex items-center gap-2">
        <Orbit size={18} className="kg-spin-slow text-primary" />
        <span className="kg-title text-sm font-semibold tracking-[0.2em]">知识图谱</span>
      </div>

      {projectId ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              style={noDragStyle}
              className="flex max-w-56 items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2 py-0.5 text-xs text-foreground transition-colors hover:border-primary/60 hover:bg-primary/10"
            >
              <span className="truncate">
                {current ? `《${current.name}》` : '选择作品'}
              </span>
              <ChevronDown size={12} className="shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            {projects.length === 0 && <DropdownMenuItem disabled>还没有作品</DropdownMenuItem>}
            {projects.map((project) => (
              <DropdownMenuItem
                key={project.id}
                onSelect={() => setProjectId(project.id)}
                className={cn(project.id === projectId && 'text-primary')}
              >
                {project.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        sourceFileName && (
          <span
            className="max-w-64 truncate font-mono text-xs text-muted-foreground"
            title={sourceFileName}
          >
            {sourceFileName}
          </span>
        )
      )}

      <div className="ml-auto flex items-center gap-1" style={noDragStyle}>
        {projectId && (
          <>
            <HeaderButton
              disabled={isBusy}
              onClick={() => openDialog({ kind: 'ai-build' })}
              highlight
            >
              <Sparkles size={14} />
              AI 构建
            </HeaderButton>
            <HeaderButton disabled={isBusy} onClick={() => void actions.syncFromProject()}>
              <BookOpenCheck size={14} />
              同步作品
            </HeaderButton>
          </>
        )}
        <HeaderButton disabled={isBusy} onClick={() => openDialog({ kind: 'import' })}>
          <Upload size={14} />
          导入
        </HeaderButton>
        <HeaderButton disabled={isBusy} onClick={() => void actions.exportFile()}>
          <Download size={14} />
          导出
        </HeaderButton>
      </div>
    </header>
  )
}

interface HeaderButtonProps {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  /** 主打操作（AI 构建）使用主色描边强调 */
  highlight?: boolean
}

function HeaderButton({ children, onClick, disabled, highlight }: HeaderButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'h-7 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground',
        highlight && 'kg-glow-border text-primary hover:text-primary'
      )}
    >
      {children}
    </Button>
  )
}
