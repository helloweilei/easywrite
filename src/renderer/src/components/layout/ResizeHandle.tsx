import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { cn } from '@renderer/lib/utils'

interface ResizeHandleProps {
  /** 拖动过程中持续回调最新的鼠标坐标（vertical 取 clientX 换算面板宽度，horizontal 取 clientY 换算面板高度） */
  onDrag: (clientX: number) => void
  /** vertical = 竖条贴容器左缘（左右拖调宽度）；horizontal = 横条贴容器顶部（上下拖调高度） */
  orientation?: 'vertical' | 'horizontal'
}

/** 拖拽手柄：按住拖动以调节相邻面板尺寸，拖拽中禁止文本选中并统一光标 */
export function ResizeHandle({ onDrag, orientation = 'vertical' }: ResizeHandleProps) {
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
    const handleMove = (e: MouseEvent) => {
      onDragRef.current(orientation === 'horizontal' ? e.clientY : e.clientX)
    }
    const handleUp = () => setDragging(false)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = orientation === 'horizontal' ? 'row-resize' : 'col-resize'
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
  }, [dragging, orientation])

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      title="拖动调节大小"
      onMouseDown={handleMouseDown}
      className={cn(
        'absolute shrink-0 transition-colors',
        orientation === 'horizontal'
          ? 'left-0 top-0 h-[3px] w-full cursor-row-resize'
          : 'left-0 top-0 h-full w-[2px] cursor-col-resize',
        dragging ? 'bg-ring' : 'bg-transparent hover:bg-border'
      )}
    />
  )
}
