import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@renderer/lib/utils'

export interface ContextMenuItem {
  id: string
  label: string
  icon?: ReactNode
  /** 危险操作（删除类）标红提示 */
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

interface ContextMenuProps {
  /** 鼠标位置（视口坐标，来自 event.clientX / clientY） */
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

/** 菜单宽度固定，便于计算贴边位置（点击项都按单行排列） */
const MENU_WIDTH = 168
const ITEM_HEIGHT = 32
const VIEWPORT_PADDING = 8

/**
 * 轻量右键菜单：在鼠标位置渲染菜单项，超出视口时自动贴边。
 * 项目未引入 Radix ContextMenu，这里用 Portal + 受控渲染实现，只有「坐标 + 菜单项」两个输入，
 * 便于在会话 tab、历史列表等任意位置复用；Esc、点击空白处、再次右键都会关闭。
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const left = Math.max(VIEWPORT_PADDING, Math.min(x, window.innerWidth - MENU_WIDTH - VIEWPORT_PADDING))
  const menuHeight = items.length * ITEM_HEIGHT + VIEWPORT_PADDING
  const top = Math.max(
    VIEWPORT_PADDING,
    Math.min(y, window.innerHeight - menuHeight - VIEWPORT_PADDING)
  )

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      onPointerDown={onClose}
      onContextMenu={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div
        role="menu"
        style={{ left, top, width: MENU_WIDTH }}
        className="absolute rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
        // 阻止冒泡，否则点击菜单项会被遮罩层当成「点击空白处」关闭
        onPointerDown={(event) => event.stopPropagation()}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
            className={cn(
              'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50',
              item.danger && 'text-destructive hover:bg-destructive/10 hover:text-destructive'
            )}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body
  )
}
