import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { snippetOf } from '@renderer/lib/search'
import { unwrap } from '@renderer/lib/ipc'
import { useAppStore } from '@renderer/store/app'
import type { Chapter, Character, WorldSection } from '@shared/types'

/** 每类结果最多展示条数，避免下拉面板过长 */
const MAX_HITS_PER_KIND = 5
/** 失焦后延迟关闭面板，让结果的点击事件先完成 */
const CLOSE_DELAY_MS = 120

type SearchKind = 'chapter' | 'character' | 'world'

interface SearchHit {
  kind: SearchKind
  id: string
  title: string
  snippet: string
}

const KIND_LABEL: Record<SearchKind, string> = {
  chapter: '章节',
  character: '角色',
  world: '设定'
}

/**
 * 顶栏全局搜索：在当前作品内检索章节、角色与世界观设定。
 * 数据量小，按项目一次加载并在聚焦时刷新；章节直接打开，角色/设定跳到对应页面。
 */
export function GlobalSearch() {
  const projectId = useAppStore((s) => s.projectId)
  const openChapter = useAppStore((s) => s.openChapter)
  const setView = useAppStore((s) => s.setView)

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [characters, setCharacters] = useState<Character[]>([])
  const [worlds, setWorlds] = useState<WorldSection[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  /** 按项目加载检索数据；任一接口失败按空列表处理，搜索本身不阻塞 */
  const reload = useCallback(async (): Promise<void> => {
    if (!projectId) {
      setChapters([])
      setCharacters([])
      setWorlds([])
      return
    }
    const [chapterList, characterList, worldList] = await Promise.all([
      window.api.chapter.list(projectId).then(unwrap).catch(() => [] as Chapter[]),
      window.api.character.list(projectId).then(unwrap).catch(() => [] as Character[]),
      window.api.world.get(projectId).then(unwrap).catch(() => [] as WorldSection[])
    ])
    setChapters(chapterList)
    setCharacters(characterList)
    setWorlds(worldList)
  }, [projectId])

  useEffect(() => {
    void reload()
  }, [reload])

  const keyword = query.trim()

  const hits = useMemo<SearchHit[]>(() => {
    if (!keyword) return []
    const lower = keyword.toLowerCase()
    const matches = (text: string): boolean => text.toLowerCase().includes(lower)

    const chapterHits = chapters
      .filter((chapter) => matches(chapter.title) || matches(chapter.summary))
      .slice(0, MAX_HITS_PER_KIND)
      .map<SearchHit>((chapter) => ({
        kind: 'chapter',
        id: chapter.id,
        title: chapter.title,
        snippet: snippetOf(chapter.summary, keyword)
      }))

    const characterHits = characters
      .filter((character) => matches(character.name) || matches(character.profile))
      .slice(0, MAX_HITS_PER_KIND)
      .map<SearchHit>((character) => ({
        kind: 'character',
        id: character.id,
        title: character.name,
        snippet: snippetOf(character.profile, keyword)
      }))

    const worldHits = worlds
      .filter((section) => matches(section.title) || matches(section.content))
      .slice(0, MAX_HITS_PER_KIND)
      .map<SearchHit>((section) => ({
        kind: 'world',
        id: section.id,
        title: section.title,
        snippet: snippetOf(section.content, keyword)
      }))

    return [...chapterHits, ...characterHits, ...worldHits]
  }, [keyword, chapters, characters, worlds])

  // 关键词变化后把高亮重置到第一条，避免沿用上一次的选中位置
  useEffect(() => {
    setActiveIndex(0)
  }, [keyword])

  const navigate = (hit: SearchHit): void => {
    if (hit.kind === 'chapter') openChapter(hit.id)
    else if (hit.kind === 'character') setView('characters')
    else setView('world')
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }
    if (hits.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (index + 1) % hits.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => (index - 1 + hits.length) % hits.length)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const hit = hits[activeIndex] ?? hits[0]
      if (hit) navigate(hit)
    }
  }

  return (
    <div className="relative mx-auto w-full max-w-md">
      <div
        className={cn(
          'flex h-8 items-center gap-2 rounded-md border border-input px-3 text-sm',
          !projectId && 'opacity-60'
        )}
      >
        <Search size={14} className="shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          value={query}
          disabled={!projectId}
          placeholder="搜索章节、角色、设定…"
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => {
            setOpen(true)
            void reload()
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
          }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
      </div>

      {open && keyword && (
        <div className="absolute inset-x-0 top-9 z-40 max-h-80 overflow-y-auto rounded-md border border-border bg-card p-1 shadow-lg">
          {hits.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">未找到匹配内容</p>
          ) : (
            hits.map((hit, index) => (
              <button
                key={`${hit.kind}:${hit.id}`}
                type="button"
                // 阻止输入框失焦，保证点击能正常触发
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => navigate(hit)}
                className={cn(
                  'flex w-full items-start gap-2 rounded px-2 py-1.5 text-left transition-colors hover:bg-accent',
                  index === activeIndex && 'bg-accent'
                )}
              >
                <span className="mt-0.5 shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">
                  {KIND_LABEL[hit.kind]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{hit.title}</span>
                  {hit.snippet && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {hit.snippet}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
