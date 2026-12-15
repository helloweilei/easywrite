import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { useAppStore } from '@renderer/store/app'
import type { ClueCardType, ClueNode } from '@shared/clues'
import { useClueBoard } from './hooks/use-clue-board'
import { ClueCanvas, type ClueCanvasHandle } from './components/ClueCanvas'
import { ClueToolbar, type ClueTypeFilter } from './components/ClueToolbar'

/** 线索板页面：装配状态管理、顶部工具条与画布，承载项目级灵感与脉络整理 */
export function ClueView() {
  const projectId = useAppStore((s) => s.projectId)
  if (!projectId) return null
  return <ClueWorkspace projectId={projectId} />
}

function ClueWorkspace({ projectId }: { projectId: string }) {
  const {
    board,
    loading,
    error,
    saveStatus,
    saveError,
    canUndo,
    canRedo,
    mutate,
    previewSet,
    commitPreview,
    undo,
    redo,
    updateViewport
  } = useClueBoard(projectId)
  const canvasRef = useRef<ClueCanvasHandle>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<ClueTypeFilter>('all')

  const keyword = search.trim().toLowerCase()
  const isNodeVisible = useCallback(
    (node: ClueNode): boolean => {
      if (typeFilter !== 'all' && node.type !== typeFilter) return false
      if (!keyword) return true
      return `${node.title}\n${node.content}`.toLowerCase().includes(keyword)
    },
    [typeFilter, keyword]
  )

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setSearch('')
      searchInputRef.current?.blur()
      return
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    const target = board.nodes.find(isNodeVisible)
    if (target) canvasRef.current?.focusNode(target.id)
  }

  const handleCreate = (type: ClueCardType): void => {
    canvasRef.current?.createCardAtCenter(type)
  }

  // Ctrl/⌘+F 聚焦搜索框（仅线索板挂载期间生效）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
      event.preventDefault()
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="flex h-full flex-col">
      <ClueToolbar
        nodeCount={board.nodes.length}
        search={search}
        onSearchChange={setSearch}
        onSearchKeyDown={handleSearchKeyDown}
        searchInputRef={searchInputRef}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onCreate={handleCreate}
        saveStatus={saveStatus}
        saveError={saveError}
      />

      {error && (
        <p className="shrink-0 border-b border-destructive/30 bg-destructive/5 px-4 py-1.5 text-xs text-destructive">
          线索板加载失败：{error}
        </p>
      )}

      <div className="relative min-h-0 flex-1">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={15} className="animate-spin" /> 正在加载线索板…
          </div>
        ) : (
          <ClueCanvas
            ref={canvasRef}
            board={board}
            mutate={mutate}
            previewSet={previewSet}
            commitPreview={commitPreview}
            updateViewport={updateViewport}
            undo={undo}
            redo={redo}
            isNodeVisible={isNodeVisible}
          />
        )}
      </div>
    </div>
  )
}
