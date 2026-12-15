import type { KeyboardEvent, RefObject } from 'react'
import {
  Check,
  ChevronDown,
  Filter as FilterIcon,
  Lightbulb,
  Loader2,
  Plus,
  Redo2,
  Search,
  Undo2,
  X
} from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Tag } from '@renderer/components/ui/tag'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { cn } from '@renderer/lib/utils'
import {
  CLUE_CARD_TYPE_HINTS,
  CLUE_CARD_TYPE_LABELS,
  CLUE_CARD_TYPES,
  type ClueCardType
} from '@shared/clues'
import type { ClueSaveStatus } from '../hooks/use-clue-board'
import { CLUE_CARD_VISUALS } from '../clue-style'

export type ClueTypeFilter = ClueCardType | 'all'

interface ClueToolbarProps {
  nodeCount: number
  search: string
  onSearchChange: (value: string) => void
  onSearchKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  searchInputRef: RefObject<HTMLInputElement>
  typeFilter: ClueTypeFilter
  onTypeFilterChange: (value: ClueTypeFilter) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onCreate: (type: ClueCardType) => void
  saveStatus: ClueSaveStatus
  saveError: string | null
}

/** 线索板顶部工具条：新增卡片、撤销重做、搜索定位、类型筛选与保存状态 */
export function ClueToolbar({
  nodeCount,
  search,
  onSearchChange,
  onSearchKeyDown,
  searchInputRef,
  typeFilter,
  onTypeFilterChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCreate,
  saveStatus,
  saveError
}: ClueToolbarProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card/40 px-4 py-2.5">
      <div className="flex items-center gap-1.5">
        <Lightbulb size={16} className="text-primary" />
        <h1 className="text-sm font-semibold">线索板</h1>
        <Tag variant="neutral">{nodeCount}</Tag>
        {saveStatus === 'saving' && (
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Loader2 size={11} className="animate-spin" /> 保存中…
          </span>
        )}
        {saveStatus === 'saved' && (
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Check size={11} /> 已保存
          </span>
        )}
        {saveStatus === 'error' && (
          <span className="text-[11px] text-destructive" title={saveError ?? undefined}>
            保存失败
          </span>
        )}
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="h-8 gap-1 px-2.5 text-xs">
                <Plus size={14} /> 新增卡片 <ChevronDown size={12} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {CLUE_CARD_TYPES.map((type) => {
                const Icon = CLUE_CARD_VISUALS[type].icon
                return (
                  <DropdownMenuItem key={type} onSelect={() => onCreate(type)}>
                    <Icon size={14} className={cn('shrink-0', CLUE_CARD_VISUALS[type].iconClass)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium">{CLUE_CARD_TYPE_LABELS[type]}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {CLUE_CARD_TYPE_HINTS[type]}
                      </span>
                    </span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon"
            title="撤销（Ctrl+Z）"
            disabled={!canUndo}
            onClick={onUndo}
            className="h-8 w-8 text-muted-foreground"
          >
            <Undo2 size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="重做（Ctrl+Shift+Z）"
            disabled={!canRedo}
            onClick={onRedo}
            className="h-8 w-8 text-muted-foreground"
          >
            <Redo2 size={15} />
          </Button>
        </div>
        <div className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder="搜索卡片（回车定位）"
            className="h-8 w-48 pl-7 pr-7 text-xs"
          />
          {search && (
            <button
              type="button"
              title="清空搜索"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1 px-2.5 text-xs">
              <FilterIcon size={13} />
              {typeFilter === 'all' ? '全部类型' : CLUE_CARD_TYPE_LABELS[typeFilter]}
              <ChevronDown size={12} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {(['all', ...CLUE_CARD_TYPES] as const).map((value) => {
              const active = typeFilter === value
              const visual = value === 'all' ? null : CLUE_CARD_VISUALS[value]
              const Icon = visual?.icon
              return (
                <DropdownMenuItem key={value} onSelect={() => onTypeFilterChange(value)}>
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {active && <Check size={14} />}
                  </span>
                  {Icon && visual && <Icon size={13} className={visual.iconClass} />}
                  <span className="text-xs">
                    {value === 'all' ? '全部类型' : CLUE_CARD_TYPE_LABELS[value]}
                  </span>
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
