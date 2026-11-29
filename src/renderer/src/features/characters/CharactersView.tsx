import { useEffect, useState } from 'react'
import { PageShell } from '@renderer/components/ui/page-shell'
import { Pagination } from '@renderer/components/ui/pagination'
import { usePagination } from '@renderer/lib/use-pagination'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import type { Character } from '@shared/types'

/** 角色视图：只读展示已生成的主要角色与人设（超 10 个分页），生成由「一键托管」负责 */
export function CharactersView() {
  const projectId = useAppStore((s) => s.projectId)
  const [characters, setCharacters] = useState<Character[]>([])
  const [error, setError] = useState<string | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(characters)

  useEffect(() => {
    if (!projectId) return
    void (async () => {
      try {
        setCharacters(unwrap(await window.api.character.list(projectId)))
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    })()
  }, [projectId])

  return (
    <PageShell
      title="角色设定"
      description="运行「一键托管」后，AI 生成的主要角色会展示在这里。"
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {characters.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有角色设定。到「托管」运行一键托管，让 AI 自动生成。
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {pageItems.map((character) => (
              <section key={character.id} className="rounded-lg border border-border bg-card p-5 shadow-sm">
                <h3 className="font-medium">{character.name}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {character.profile}
                </p>
              </section>
            ))}
          </div>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="mt-6" />
        </>
      )}
    </PageShell>
  )
}
