import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { useAppStore } from '@renderer/store/app'
import { unwrap } from '@renderer/lib/ipc'
import { countWords } from '@renderer/lib/format'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Chapter } from '@shared/types'

type StreamMode = 'generate' | 'continue' | 'rewrite' | null

/** 章节工作区：左侧章节列表 + 右侧编辑器（自动保存 / 字数统计 / AI 生成·续写·改写） */
export function ChapterWorkspace() {
  const projectId = useAppStore((s) => s.projectId)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [mode, setMode] = useState<StreamMode>(null)
  const [error, setError] = useState<string | null>(null)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 用 ref 跟踪当前章节与流式模式，供事件回调读取最新值而不重复绑定监听
  const modeRef = useRef<StreamMode>(null)
  modeRef.current = mode
  const currentIdRef = useRef<string | null>(null)
  currentIdRef.current = currentId
  const titleRef = useRef(title)
  titleRef.current = title

  const loadChapters = useCallback(async () => {
    if (!projectId) return [] as Chapter[]
    const list = unwrap(await window.api.chapter.list(projectId))
    setChapters(list)
    return list
  }, [projectId])

  const openChapter = useCallback(async (id: string) => {
    const ch = unwrap(await window.api.chapter.get(id))
    setCurrentId(id)
    setTitle(ch.title)
    setContent(ch.content)
  }, [])

  // 初始化：加载章节并打开第一章
  useEffect(() => {
    void (async () => {
      const list = await loadChapters()
      if (list.length > 0) await openChapter(list[0].id)
      else {
        setCurrentId(null)
        setTitle('')
        setContent('')
      }
    })()
  }, [loadChapters, openChapter])

  // 订阅流式与变更事件
  useEffect(() => {
    const offDelta = window.api.events.on(IPC_EVENTS.chapterDelta, (payload) => {
      const { chapterId, delta } = payload as { chapterId: string; delta: string }
      if (chapterId === currentIdRef.current) setContent((prev) => prev + delta)
    })
    const finish = (chapterId: string) => {
      setMode(null)
      void openChapter(chapterId)
    }
    const offDone = window.api.events.on(IPC_EVENTS.chapterDone, (payload) => {
      const { chapterId } = payload as { chapterId: string }
      if (chapterId === currentIdRef.current) finish(chapterId)
    })
    const offError = window.api.events.on(IPC_EVENTS.chapterError, (payload) => {
      const { chapterId, error } = payload as { chapterId: string; error: string }
      if (chapterId === currentIdRef.current) {
        setError(error)
        finish(chapterId)
      }
    })
    const offChanged = window.api.events.on(IPC_EVENTS.chapterChanged, () => void loadChapters())
    return () => {
      offDelta()
      offDone()
      offError()
      offChanged()
    }
  }, [loadChapters, openChapter])

  /** 编辑后防抖自动保存（流式期间不自动保存，避免与生成写入冲突） */
  const scheduleSave = (id: string, nextContent: string) => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      void window.api.chapter
        .save({ id, title: titleRef.current, content: nextContent })
        .catch(() => {})
    }, 600)
  }

  const onContentChange = (value: string) => {
    setContent(value)
    if (currentId && !modeRef.current) scheduleSave(currentId, value)
  }

  const onTitleChange = (value: string) => {
    setTitle(value)
    if (currentId) scheduleSave(currentId, content)
  }

  const run = (nextMode: Exclude<StreamMode, null>, invoke: () => Promise<unknown>) => {
    if (!projectId || !currentId) return
    setError(null)
    // 生成/改写为新文本，先清空；续写保留原文
    if (nextMode !== 'continue') setContent('')
    setMode(nextMode)
    void invoke().catch(() => {})
  }

  const startGenerate = () =>
    run('generate', () => window.api.chapter.generate({ projectId: projectId!, chapterId: currentId! }))

  const startContinue = () =>
    run('continue', () => window.api.chapter.continue({ projectId: projectId!, chapterId: currentId! }))

  const startRewrite = () => {
    const instruction = window.prompt('改写要求（针对整章）', '润色文字，增强画面感与节奏')
    if (!instruction) return
    run('rewrite', () =>
      window.api.chapter.rewrite({ projectId: projectId!, chapterId: currentId!, instruction })
    )
  }

  const stop = () => {
    if (currentId) void window.api.chapter.stop(currentId).catch(() => {})
    setMode(null)
  }

  const createChapter = async () => {
    if (!projectId) return
    const ch = unwrap(
      await window.api.chapter.create({ projectId, title: `第 ${chapters.length + 1} 章` })
    )
    await loadChapters()
    await openChapter(ch.id)
  }

  const removeChapter = async (id: string) => {
    if (!window.confirm('确定删除该章节吗？')) return
    unwrap(await window.api.chapter.remove(id))
    const list = await loadChapters()
    if (id === currentId) {
      if (list.length > 0) await openChapter(list[0].id)
      else {
        setCurrentId(null)
        setTitle('')
        setContent('')
      }
    }
  }

  const streaming = mode !== null

  return (
    <div className="flex h-full">
      {/* 章节列表 */}
      <div className="flex w-56 shrink-0 flex-col border-r border-border">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-medium">章节</span>
          <Button variant="ghost" size="sm" onClick={() => void createChapter()}>
            新建
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {chapters.map((c) => (
            <div
              key={c.id}
              className={
                'group flex cursor-pointer items-center justify-between px-3 py-2 text-sm ' +
                (c.id === currentId ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50')
              }
              onClick={() => void openChapter(c.id)}
            >
              <span className="truncate">{c.title}</span>
              <button
                className="hidden text-muted-foreground hover:text-destructive group-hover:block"
                onClick={(e) => {
                  e.stopPropagation()
                  void removeChapter(c.id)
                }}
              >
                删
              </button>
            </div>
          ))}
          {chapters.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              暂无章节，点击「新建」或运行一键托管
            </p>
          )}
        </div>
      </div>

      {/* 编辑器 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {currentId ? (
          <>
            <div className="flex items-center gap-2 border-b border-border px-4 py-2">
              <Input value={title} onChange={(e) => onTitleChange(e.target.value)} className="max-w-xs" />
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{countWords(content)} 字</span>
                <Button size="sm" variant="outline" disabled={streaming} onClick={startGenerate}>
                  生成
                </Button>
                <Button size="sm" variant="outline" disabled={streaming} onClick={startContinue}>
                  续写
                </Button>
                <Button size="sm" variant="outline" disabled={streaming} onClick={startRewrite}>
                  改写
                </Button>
                {streaming && (
                  <Button size="sm" variant="danger" onClick={stop}>
                    停止
                  </Button>
                )}
              </div>
            </div>
            {error && <p className="px-4 py-2 text-sm text-destructive">{error}</p>}
            {streaming && (
              <p className="px-4 py-1 text-xs text-muted-foreground">
                AI 正在{mode === 'continue' ? '续写' : mode === 'rewrite' ? '改写' : '生成'}…
              </p>
            )}
            <textarea
              value={content}
              onChange={(e) => onContentChange(e.target.value)}
              readOnly={streaming}
              placeholder="开始写作，或点击「生成」让 AI 创作本章…"
              className="flex-1 resize-none bg-transparent px-8 py-6 text-base leading-8 outline-none placeholder:text-muted-foreground"
            />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            新建一个章节，或到「一键托管」让 AI 自动成书
          </div>
        )}
      </div>
    </div>
  )
}
