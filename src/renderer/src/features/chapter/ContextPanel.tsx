import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Globe, RotateCcw, Users } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { unwrap } from '@renderer/lib/ipc'
import type { ContextPreview } from '@shared/types'

/** 勾选结果：null 表示「全部注入」（默认），与主进程装配语义一致 */
export interface ContextSelection {
  worldIds: Set<string>
  characterIds: Set<string>
  includeSummary: boolean
}

interface ContextPanelProps {
  projectId: string
  chapterId: string
  selection: ContextSelection | null
  onChange: (selection: ContextSelection | null) => void
  className?: string
}

/**
 * 上下文面板（CTX-03）：写作时查看将被注入的世界观/角色/前情摘要，
 * 并可勾选裁剪。默认全量注入；一旦取消勾选即进入显式选择模式，
 * 「恢复全量」回到默认（与 buildContext 的 null 语义对应）。
 */
export function ContextPanel({ projectId, chapterId, selection, onChange, className }: ContextPanelProps) {
  const [preview, setPreview] = useState<ContextPreview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setPreview(unwrap(await window.api.context.preview(projectId, chapterId)))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId, chapterId])

  useEffect(() => {
    void load()
  }, [load])

  // 选择集引用的条目可能已被删除（如世界观页面删除某分节），提交时由主进程过滤

  /** 从「全量默认」切入显式选择：以当前预览的全部条目为初始勾选 */
  const ensureSelection = (): Required<ContextSelection> => {
    if (selection) return selection
    return {
      worldIds: new Set(preview?.worldSections.map((w) => w.id) ?? []),
      characterIds: new Set(preview?.characters.map((c) => c.id) ?? []),
      includeSummary: true
    }
  }

  const toggleWorld = (id: string) => {
    const next = ensureSelection()
    const worldIds = new Set(next.worldIds)
    if (worldIds.has(id)) worldIds.delete(id)
    else worldIds.add(id)
    onChange({ ...next, worldIds })
  }

  const toggleCharacter = (id: string) => {
    const next = ensureSelection()
    const characterIds = new Set(next.characterIds)
    if (characterIds.has(id)) characterIds.delete(id)
    else characterIds.add(id)
    onChange({ ...next, characterIds })
  }

  const toggleSummary = () => {
    const next = ensureSelection()
    onChange({ ...next, includeSummary: !next.includeSummary })
  }

  const isWorldChecked = (id: string) => (selection ? selection.worldIds.has(id) : true)
  const isCharacterChecked = (id: string) =>
    selection ? selection.characterIds.has(id) : true
  const isSummaryChecked = () => selection?.includeSummary ?? true

  return (
    <aside
      className={cn(
        // shrink 让面板在窄窗口下先收缩，避免把编辑列挤到无法使用；
        // bg-background 保证面板不透明，下方内容不会“透”出来
        'flex w-64 min-w-[204px] shrink flex-col border-l border-border bg-background',
        className
      )}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-medium">上下文注入</span>
        <button
          title="恢复全量注入（默认）"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => onChange(null)}
        >
          <RotateCcw size={12} /> 恢复全量
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm">
        {error && <p className="text-xs text-destructive">{error}</p>}
        {!preview && !error && <p className="text-xs text-muted-foreground">加载中…</p>}

        {preview && (
          <>
            <section className="mb-4">
              <h4 className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Globe size={12} /> 世界观（{selection ? selection.worldIds.size : preview.worldSections.length}
                /{preview.worldSections.length}）
              </h4>
              {preview.worldSections.length === 0 && (
                <p className="text-xs text-muted-foreground">暂无设定，可到「世界观」页补充</p>
              )}
              {preview.worldSections.map((section) => (
                <label
                  key={section.id}
                  className="flex cursor-pointer items-center gap-2 py-0.5"
                  title={section.content}
                >
                  <input
                    type="checkbox"
                    checked={isWorldChecked(section.id)}
                    onChange={() => toggleWorld(section.id)}
                    className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                  />
                  <span className="truncate">{section.title || '未命名设定'}</span>
                </label>
              ))}
            </section>

            <section className="mb-4">
              <h4 className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Users size={12} /> 角色（{selection ? selection.characterIds.size : preview.characters.length}
                /{preview.characters.length}）
              </h4>
              {preview.characters.length === 0 && (
                <p className="text-xs text-muted-foreground">暂无角色，可到「角色」页补充</p>
              )}
              {preview.characters.map((character) => (
                <label
                  key={character.id}
                  className="flex cursor-pointer items-center gap-2 py-0.5"
                  title={character.profile}
                >
                  <input
                    type="checkbox"
                    checked={isCharacterChecked(character.id)}
                    onChange={() => toggleCharacter(character.id)}
                    className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                  />
                  <span className="truncate">{character.name}</span>
                </label>
              ))}
            </section>

            <section className="mb-4">
              <label className="flex cursor-pointer items-center gap-2 py-0.5">
                <input
                  type="checkbox"
                  checked={isSummaryChecked()}
                  onChange={toggleSummary}
                  className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                />
                <span>前情摘要（此前各章梗概）</span>
              </label>
              {preview.prevSummary && (
                <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">
                  {preview.prevSummary}
                </p>
              )}
            </section>

            <section>
              <h4 className="mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <BookOpen size={12} /> 本章细纲（自动注入，不可裁剪）
              </h4>
              <p className="whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
                {preview.chapterOutline || '未找到关联细纲，生成时将依据整体设定自由发挥'}
              </p>
            </section>

            <p className="mt-4 border-t border-border pt-2 text-xs text-muted-foreground">
              勾选结果将注入下一次「生成 / 续写 / 改写」。
            </p>
          </>
        )}
      </div>
    </aside>
  )
}
