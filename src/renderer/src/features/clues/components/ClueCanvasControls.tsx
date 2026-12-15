import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'

interface ClueCanvasControlsProps {
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onResetZoom: () => void
  onFitToContent: () => void
}

/** 画布右下角缩放与适应画布控件；阻止指针/双击冒泡，避免触发画布框选或新建卡片 */
export function ClueCanvasControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitToContent
}: ClueCanvasControlsProps) {
  return (
    <div
      className="absolute bottom-4 right-4 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Button
        variant="ghost"
        size="icon"
        title="缩小"
        className="h-7 w-7 text-muted-foreground"
        onClick={onZoomOut}
      >
        <ZoomOut size={14} />
      </Button>
      <button
        type="button"
        title="重置为 100%"
        onClick={onResetZoom}
        className="min-w-12 rounded px-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {Math.round(zoom * 100)}%
      </button>
      <Button
        variant="ghost"
        size="icon"
        title="放大"
        className="h-7 w-7 text-muted-foreground"
        onClick={onZoomIn}
      >
        <ZoomIn size={14} />
      </Button>
      <span className="mx-0.5 h-4 w-px bg-border" />
      <Button
        variant="ghost"
        size="icon"
        title="适应画布（Shift+1）"
        className="h-7 w-7 text-muted-foreground"
        onClick={onFitToContent}
      >
        <Maximize2 size={14} />
      </Button>
    </div>
  )
}
