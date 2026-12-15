import type { Point } from '../model/geometry'

interface ClueConnectionPreviewProps {
  from: Point
  to: Point
}

/** 连线拖拽中的临时虚线箭头预览（世界坐标） */
export function ClueConnectionPreview({ from, to }: ClueConnectionPreviewProps) {
  return (
    <svg
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      width={1}
      height={1}
      aria-hidden="true"
    >
      <defs>
        <marker
          id="clue-arrow-temp"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(var(--primary))" />
        </marker>
      </defs>
      <path
        d={`M ${from.x} ${from.y} L ${to.x} ${to.y}`}
        fill="none"
        stroke="hsl(var(--primary))"
        strokeWidth={1.5}
        strokeDasharray="5 4"
        markerEnd="url(#clue-arrow-temp)"
      />
    </svg>
  )
}
