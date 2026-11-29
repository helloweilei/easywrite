import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { cn } from '@renderer/lib/utils'

interface ResizeHandleProps {
  /** 拖动过程中持续回调最新的鼠标 X 坐标（用于换算面板宽度） */
  onDrag: (clientX: number) => void
}

/** 竖向拖拽手柄：按住左右拖动以调节相邻面板宽度，拖拽中禁止文本选中并统一光标 */
export function ResizeHandle({ onDrag }: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false)
  // 用 ref 持有最新回调，避免拖拽中因父组件重渲染而重复绑定全局监听
  const onDragRef = useRef(onDrag)
  onDragRef.current = onDrag

  const handleMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault()
    setDragging(true)
  }

  useEffect(() => {
    if (!dragging) return
    const handleMove = (e: MouseEvent) => onDragRef.current(e.clientX)
    const handleUp = () => setDragging(false)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
  }, [dragging])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="拖动调节宽度"
      onMouseDown={handleMouseDown}
      className={cn(
        'w-[2px] h-full absolute top-0 left-0 shrink-0 cursor-col-resize self-stretch transition-colors',
        dragging ? 'bg-ring' : 'bg-transparent hover:bg-border'
      )}
    />
  )
}
