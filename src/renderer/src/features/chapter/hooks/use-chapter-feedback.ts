import { useCallback, useEffect, useRef, useState } from 'react'

/** 「已保存」提示的展示时长 */
const SAVED_VISIBLE_MS = 2000
/** 就地提示（导出路径等）的展示时长 */
const NOTICE_VISIBLE_MS = 6000

export interface ChapterFeedback {
  saved: boolean
  notice: string | null
  flashSaved: () => void
  flashNotice: (message: string) => void
}

/**
 * 章节编辑区的瞬态反馈：「已保存」与就地提示。
 * 计时器集中管理并在卸载时清理，避免用 setTimeout 散落在各处造成泄漏。
 */
export function useChapterFeedback(): ChapterFeedback {
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flashSaved = useCallback(() => {
    setSaved(true)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), SAVED_VISIBLE_MS)
  }, [])

  const flashNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_VISIBLE_MS)
  }, [])

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current)
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
    },
    []
  )

  return { saved, notice, flashSaved, flashNotice }
}
