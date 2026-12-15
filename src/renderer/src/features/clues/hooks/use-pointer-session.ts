import { useCallback, useEffect, useRef } from 'react'

// 通用指针会话：在 window 上监听指针移动与抬起，保证拖出画布/跨元素也能正确收尾。
// 键盘事件或新会话开始时可主动 cancel，清理监听避免残留。

export interface PointerSession {
  start: (onMove: (event: PointerEvent) => void, onEnd: (event: PointerEvent) => void) => void
  cancel: () => void
}

export function usePointerSession(): PointerSession {
  const cleanupRef = useRef<(() => void) | null>(null)

  const cancel = useCallback((): void => {
    cleanupRef.current?.()
    cleanupRef.current = null
  }, [])

  const start = useCallback(
    (onMove: (event: PointerEvent) => void, onEnd: (event: PointerEvent) => void): void => {
      cancel()
      const finish = (event: PointerEvent): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
        cleanupRef.current = null
        onEnd(event)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
      cleanupRef.current = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
      }
    },
    [cancel]
  )

  useEffect(() => cancel, [cancel])

  return { start, cancel }
}
