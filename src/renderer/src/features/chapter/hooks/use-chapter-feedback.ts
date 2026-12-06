import { useCallback, useEffect, useRef, useState } from 'react'

/** 「已保存」提示的展示时长 */
const SAVED_VISIBLE_MS = 2000

export interface ChapterFeedback {
  saved: boolean
  flashSaved: () => void
}

/**
 * 章节编辑区的瞬态反馈：「已保存」。
 * 计时器集中管理并在卸载时清理，避免用 setTimeout 散落在各处造成泄漏。
 * 导出等较长信息改由全局轻提示展示，不再进入本 hook。
 */
export function useChapterFeedback(): ChapterFeedback {
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flashSaved = useCallback(() => {
    setSaved(true)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), SAVED_VISIBLE_MS)
  }, [])

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current)
    },
    []
  )

  return { saved, flashSaved }
}
