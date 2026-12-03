import { useEffect, useRef, useState, type CSSProperties } from 'react'
import logo from '@renderer/assets/logo.png'
import { useAppStore } from '@renderer/store/app'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { set } from 'zod'

// WebkitAppRegion 不在 React 内联样式类型中，需断言；drag 区域整体可拖动窗口
const dragStyle = { WebkitAppRegion: 'drag' } as CSSProperties
const noDragStyle = { WebkitAppRegion: 'no-drag' } as CSSProperties

/**
 * 窗口顶栏：与系统标题栏融合（titleBarStyle hidden + titleBarOverlay），
 * 直接展示在窗口最顶端。全栏可拖拽移动窗口（双击最大化/还原为系统行为），
 * 左侧「编辑(E)」按钮（含 Alt+E 助记符）弹出原生菜单；右侧窗口控制按钮由系统 overlay 叠加，无需自绘。
 */
export function TitleBar() {
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const goHome = useAppStore((s) => s.goHome)
  const [isMenuPopup, setIsMenuPopup] = useState(false)

  const popupMenu = (): void => {
    const rect = editButtonRef.current?.getBoundingClientRect()
    if (!rect) return
    void window.api.window.menuPopup({ x: rect.left, y: rect.bottom + 4, type: 'edit' })
  }

  // Alt+E 打开编辑菜单：对齐菜单栏助记符（编辑(E)）的交互习惯
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.altKey && event.key.toLowerCase() === 'e') {
        event.preventDefault()
        popupMenu()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    return window.api.events.on(IPC_EVENTS.menuPopupChanged, (isOpen) => {
      setIsMenuPopup(isOpen as boolean)
    })
  }, [])

  return (
    <div className="flex h-9 shrink-0 items-center bg-border" style={ isMenuPopup ? { pointerEvents: 'none' } :dragStyle}>
      <img src={logo} alt="logo" style={noDragStyle} className="h-6 w-6 ml-2 cursor-pointer" onClick={goHome} />
      <button
        ref={editButtonRef}
        type="button"
        onClick={popupMenu}
        style={noDragStyle}
        className="rounded px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        编辑(E)
      </button>
    </div>
  )
}
