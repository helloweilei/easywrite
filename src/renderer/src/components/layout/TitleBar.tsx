import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import logo from '@renderer/assets/logo.png'
import { useAppStore } from '@renderer/store/app'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { MenuPopupInput } from '@shared/ipc-schema'

// WebkitAppRegion 不在 React 内联样式类型中，需断言；drag 区域整体可拖动窗口
const dragStyle = { WebkitAppRegion: 'drag' } as CSSProperties
const noDragStyle = { WebkitAppRegion: 'no-drag' } as CSSProperties

type MenuType = MenuPopupInput['type']

/** 顶栏菜单按钮：label 含助记符，mnemonic 为 Alt+? 快捷键字母 */
const MENU_BUTTONS: { type: MenuType; label: string; mnemonic: string }[] = [
  { type: 'edit', label: '编辑(E)', mnemonic: 'e' },
  { type: 'tools', label: '工具(T)', mnemonic: 't' }
]

/**
 * 窗口顶栏：与系统标题栏融合（titleBarStyle hidden + titleBarOverlay），
 * 直接展示在窗口最顶端。全栏可拖拽移动窗口（双击最大化/还原为系统行为），
 * 左侧「编辑(E)」「工具(T)」按钮（含 Alt 助记符）弹出原生菜单；右侧窗口控制按钮由系统 overlay 叠加，无需自绘。
 */
export function TitleBar() {
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const toolsButtonRef = useRef<HTMLButtonElement>(null)
  const goHome = useAppStore((s) => s.goHome)
  const [isMenuPopup, setIsMenuPopup] = useState(false)

  const buttonRefs: Record<MenuType, RefObject<HTMLButtonElement>> = {
    edit: editButtonRef,
    tools: toolsButtonRef
  }

  const popupMenu = (type: MenuType): void => {
    const rect = buttonRefs[type].current?.getBoundingClientRect()
    if (!rect) return
    // 工具菜单需要当前作品：知识图谱窗口据此默认打开这部作品；读最新值，避免闭包拿到旧 projectId
    const { projectId } = useAppStore.getState()
    void window.api.window.menuPopup({ x: rect.left, y: rect.bottom + 4, type, projectId })
  }

  // Alt+E / Alt+T 打开对应菜单：对齐菜单栏助记符的交互习惯
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey) return
      const target = MENU_BUTTONS.find((item) => item.mnemonic === event.key.toLowerCase())
      if (!target) return
      event.preventDefault()
      popupMenu(target.type)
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
    <div className="flex h-9 shrink-0 items-center bg-border" style={isMenuPopup ? { pointerEvents: 'none' } : dragStyle}>
      <img src={logo} alt="logo" style={noDragStyle} className="h-6 w-6 ml-2 cursor-pointer" onClick={goHome} />
      {MENU_BUTTONS.map(({ type, label }) => (
        <button
          key={type}
          ref={buttonRefs[type]}
          type="button"
          onClick={() => popupMenu(type)}
          style={noDragStyle}
          className="rounded px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          {label}
        </button>
      ))}
    </div>
  )
}
