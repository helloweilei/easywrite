import { ChevronDown, History, PanelRight, PenLine, RefreshCw, Sparkles } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { GenerationSettings } from './GenerationSettings'

interface ChapterAiToolbarProps {
  stylePresetId: string | null
  skillIds: string[]
  hasSelection: boolean
  contextOpen: boolean
  onStyleChange: (id: string | null) => void
  onSkillToggle: (id: string) => void
  onToggleContext: () => void
  onOpenHistory: () => void
  onRequestGenerate: () => void
  onRequestContinue: () => void
  onRequestRewrite: () => void
}

/**
 * 编辑态下的 AI 工具条：文风/技能设置 + 生成、续写、改写入口。
 * 分组用分隔线区隔，避免与顶栏的主操作混在一行。
 */
export function ChapterAiToolbar({
  stylePresetId,
  skillIds,
  hasSelection,
  contextOpen,
  onStyleChange,
  onSkillToggle,
  onToggleContext,
  onOpenHistory,
  onRequestGenerate,
  onRequestContinue,
  onRequestRewrite
}: ChapterAiToolbarProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1.5">
      <span className="text-xs text-muted-foreground">AI 生成</span>
      <span className="h-4 w-px bg-border" />
      <Button
        size="sm"
        variant={contextOpen ? 'secondary' : 'ghost'}
        title="查看并裁剪 AI 生成时注入的上下文"
        onClick={onToggleContext}
      >
        <PanelRight size={14} /> 上下文
      </Button>
      <Button size="sm" variant="ghost" title="版本历史与回滚" onClick={onOpenHistory}>
        <History size={14} /> 历史
      </Button>
      <span className="h-4 w-px bg-border" />
      <GenerationSettings
        stylePresetId={stylePresetId}
        onStyleChange={onStyleChange}
        skillIds={skillIds}
        onSkillToggle={onSkillToggle}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" title="AI 生成 / 续写 / 改写">
            <Sparkles size={14} /> 扩展工具
            <ChevronDown size={12} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={onRequestGenerate}>
            <Sparkles size={14} /> 生成整章
            <span className="ml-auto text-xs text-muted-foreground">覆盖正文</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onRequestContinue}>
            <PenLine size={14} /> 续写
            <span className="ml-auto text-xs text-muted-foreground">末尾接着写</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onRequestRewrite}>
            <RefreshCw size={14} /> 改写
            <span className="ml-auto text-xs text-muted-foreground">
              {hasSelection ? '只改选中段落' : '选中段落或整章'}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
