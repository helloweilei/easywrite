import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import type { ClueNode, ClueViewport } from '@shared/clues'
import {
  centerViewportOnNode,
  fitViewport,
  zoomViewportAt,
  type NodeHeights,
  type Point
} from '../model/geometry'
import { isFormTarget } from '../model/clue-dom'

// 画布视口控制器：容器尺寸测量、滚轮缩放、空格平移模式、缩放按钮与小地图跳转。
// 所有视口变更都通过 updateViewport 提交（不进入撤销栈，由上层做防抖保存）。

export interface ClueViewportController {
  containerRef: RefObject<HTMLDivElement>
  size: { width: number; height: number }
  sizeRef: MutableRefObject<{ width: number; height: number }>
  spaceHeld: boolean
  spaceHeldRef: MutableRefObject<boolean>
  panning: boolean
  setPanning: (value: boolean) => void
  fitToContent: (nodes: readonly ClueNode[], heights: NodeHeights) => void
  zoomAtCenter: (factor: number) => void
  resetZoom: () => void
  navigateMinimap: (worldPoint: Point) => void
  centerOnNode: (node: ClueNode, height: number) => void
}

interface ViewportOptions {
  getViewport: () => ClueViewport
  updateViewport: (viewport: ClueViewport) => void
}

export function useClueViewport({ getViewport, updateViewport }: ViewportOptions): ClueViewportController {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const sizeRef = useRef(size)
  sizeRef.current = size
  const updateViewportRef = useRef(updateViewport)
  updateViewportRef.current = updateViewport
  const getViewportRef = useRef(getViewport)
  getViewportRef.current = getViewport

  const [spaceHeld, setSpaceHeld] = useState(false)
  const spaceHeldRef = useRef(false)
  const [panning, setPanning] = useState(false)

  // 容器尺寸：用于适应画布、小地图与连线落点
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const update = (): void => setSize({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // 滚轮默认以指针为锚缩放画布（与按住 Ctrl/⌘ 等效），不再用滚轮平移；输入框内的普通滚轮保留原生滚动
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const onWheel = (event: WheelEvent): void => {
      const isOverTextInput =
        event.target instanceof HTMLElement && Boolean(event.target.closest('textarea, input'))
      if (isOverTextInput && !event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const viewport = getViewportRef.current()
      const factor = Math.exp(-event.deltaY * 0.0015)
      updateViewportRef.current(zoomViewportAt(viewport, anchor, viewport.zoom * factor))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  // 空格键：按住进入画布平移模式；在输入框/按钮上不拦截，保证原有输入与激活行为
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || isFormTarget(event.target)) return
      if (!spaceHeldRef.current) {
        spaceHeldRef.current = true
        setSpaceHeld(true)
      }
      event.preventDefault()
    }
    const release = (): void => {
      if (!spaceHeldRef.current) return
      spaceHeldRef.current = false
      setSpaceHeld(false)
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') release()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', release)
    }
  }, [])

  const fitToContent = useCallback((nodes: readonly ClueNode[], heights: NodeHeights): void => {
    updateViewportRef.current(fitViewport(nodes, heights, sizeRef.current))
  }, [])

  const zoomAtCenter = useCallback((factor: number): void => {
    const viewport = getViewportRef.current()
    updateViewportRef.current(
      zoomViewportAt(
        viewport,
        { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 },
        viewport.zoom * factor
      )
    )
  }, [])

  const resetZoom = useCallback((): void => {
    const viewport = getViewportRef.current()
    updateViewportRef.current(
      zoomViewportAt(
        viewport,
        { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 },
        1
      )
    )
  }, [])

  const navigateMinimap = useCallback((worldPoint: Point): void => {
    const viewport = getViewportRef.current()
    updateViewportRef.current({
      ...viewport,
      x: sizeRef.current.width / 2 - worldPoint.x * viewport.zoom,
      y: sizeRef.current.height / 2 - worldPoint.y * viewport.zoom
    })
  }, [])

  const centerOnNode = useCallback((node: ClueNode, height: number): void => {
    updateViewportRef.current(
      centerViewportOnNode(getViewportRef.current(), node, height, sizeRef.current)
    )
  }, [])

  return {
    containerRef,
    size,
    sizeRef,
    spaceHeld,
    spaceHeldRef,
    panning,
    setPanning,
    fitToContent,
    zoomAtCenter,
    resetZoom,
    navigateMinimap,
    centerOnNode
  }
}
