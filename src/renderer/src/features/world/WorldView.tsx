import { useEffect, useState } from 'react'
import { PageShell } from '@renderer/components/ui/page-shell'
import { Pagination } from '@renderer/components/ui/pagination'
import { usePagination } from '@renderer/lib/use-pagination'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import type { WorldSection } from '@shared/types'

/** 世界观视图：只读展示已生成的世界设定分节（超 10 条分页），生成由「一键托管」负责 */
export function WorldView() {
  const projectId = useAppStore((s) => s.projectId)
  const [sections, setSections] = useState<WorldSection[]>([])
  const [error, setError] = useState<string | null>(null)
  const { page, pageCount, pageItems, setPage } = usePagination(sections)

  useEffect(() => {
    if (!projectId) return
    void (async () => {
      try {
        setSections(unwrap(await window.api.world.get(projectId)))
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    })()
  }, [projectId])

  return (
    <PageShell
      title="世界观设定"
      description="运行「一键托管」后，AI 生成的世界观会按分节展示在这里。"
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {sections.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有世界观设定。到「托管」运行一键托管，让 AI 自动生成。
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            {pageItems.map((section) => (
              <section key={section.id} className="rounded-lg border border-border bg-card p-5 shadow-sm">
                <h3 className="font-medium">{section.title}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {section.content}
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
