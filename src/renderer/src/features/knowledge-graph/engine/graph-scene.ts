import {
  ACESFilmicToneMapping,
  Clock,
  Color,
  FogExp2,
  HalfFloatType,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { SCENE_COLORS } from '../graph-palette'
import { CameraFlight } from './camera-flight'
import { EdgeLayer } from './edge-layer'
import { computeEmphasis } from './emphasis'
import { ForceLayout } from './force-layout'
import { NodeLayer } from './node-layer'
import { NodeMarkers } from './node-markers'
import { createSceneBackdrop, type SceneBackdrop } from './scene-backdrop'
import type { GraphSceneCallbacks, SceneEdge, SceneNode } from './scene-types'

// 知识图谱 3D 场景的编排入口：渲染器 / 后期 / 镜头 / 交互 / 帧循环都在这里，
// 节点、关系、标记、背景各自是独立图层。React 层只通过公开方法驱动它，不直接接触 three 对象。

const FIELD_OF_VIEW = 50
/** 像素比上限：3x 屏渲染 2.25 倍像素却几乎看不出差别 */
const MAX_PIXEL_RATIO = 2
/** 指针按下到抬起的位移阈值（像素），超过视为拖拽旋转而不是点击 */
const CLICK_MOVE_TOLERANCE = 5
/** 定位时镜头与节点的基础距离：太近时光晕铺满画面、辉光过曝，也看不到周围的关系 */
const FOCUS_DISTANCE = 80
// UnrealBloomPass 的 5 级 mip 是逐级累进的模糊：末两级在屏幕上会摊成 1/8～1/3 屏宽的光雾，
// 节点看着就会挤成一团（低分辨率 mip 上采样还会带出方块感）。因此只保留前三级并压低第三级，
// 把辉光收回节点附近，辐射范围约为原来的 1/4，形状仍是圆的。
const BLOOM = { strength: 0.75, radius: 0, threshold: 0.2 } as const
/** 覆盖 mip 权重：radius 置 0 后混合系数即数组本身，后两级权重归零即不再产生光雾 */
const BLOOM_MIP_FACTORS = [1, 0.8, 0.22, 0, 0]
const AUTO_ROTATE_SPEED = 0.35

export interface SceneFocusState {
  selectedId: string | null
  visibleIds: ReadonlySet<string> | null
}

export class KnowledgeGraphScene {
  private readonly renderer: WebGLRenderer
  private readonly labelRenderer = new CSS2DRenderer()
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 4000)
  private readonly controls: OrbitControls
  private readonly composer: EffectComposer
  private readonly bloomPass: UnrealBloomPass
  private readonly flight: CameraFlight
  private readonly clock = new Clock()
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()
  private readonly layout = new ForceLayout()
  private readonly nodeLayer = new NodeLayer()
  private readonly edgeLayer = new EdgeLayer()
  private readonly markers = new NodeMarkers()
  private readonly backdrop: SceneBackdrop
  private readonly resizeObserver: ResizeObserver
  private readonly reducedMotion: boolean

  private edges: SceneEdge[] = []
  private focusState: SceneFocusState = { selectedId: null, visibleIds: null }
  private hoveredId: string | null = null
  private isPointerInside = false
  private isHoverDirty = false
  private needsRender = true
  private pointerDownAt: { x: number; y: number } | null = null
  private frameId = 0

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: GraphSceneCallbacks
  ) {
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // 抗锯齿交给后期合成器的多重采样：开启后期后画布自带的 MSAA 不再生效
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    container.appendChild(this.renderer.domElement)

    // 标签层叠在画布上方但不拦截指针，旋转 / 缩放 / 拾取都由画布处理
    const labelElement = this.labelRenderer.domElement
    labelElement.classList.add('kg-label-layer')
    container.appendChild(labelElement)

    this.scene.background = new Color(SCENE_COLORS.background)
    this.scene.fog = new FogExp2(SCENE_COLORS.fog, 0.0018)
    this.camera.position.set(0, 70, 240)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.minDistance = 12
    this.controls.maxDistance = 900
    this.controls.autoRotate = !this.reducedMotion
    this.controls.autoRotateSpeed = AUTO_ROTATE_SPEED
    this.flight = new CameraFlight(this.camera, this.controls)

    this.composer = new EffectComposer(
      this.renderer,
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 })
    )
    this.bloomPass = new UnrealBloomPass(new Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
    // 依赖 three 的 UnrealBloomPass 内部 uniform：换版本时需重新确认 bloomFactors 是否仍生效
    this.bloomPass.compositeMaterial.uniforms.bloomFactors.value = [...BLOOM_MIP_FACTORS]
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.composer.addPass(this.bloomPass)
    // 色调映射与 sRGB 转换放在最后一步，泛光在线性空间里叠加才自然
    this.composer.addPass(new OutputPass())

    this.backdrop = createSceneBackdrop()
    this.scene.add(this.backdrop.group, this.edgeLayer.group, this.nodeLayer.group, this.markers.group)

    this.bindPointerEvents()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.frameId = requestAnimationFrame(this.frame)
  }

  /** 更新图谱数据：保留已有节点位置，新节点从邻居附近长出，然后重新加温布局 */
  setGraph(nodes: SceneNode[], edges: SceneEdge[]): void {
    this.edges = edges
    this.layout.setGraph(
      nodes.map((node) => node.id),
      edges.map((edge) => [edge.sourceId, edge.targetId])
    )
    this.nodeLayer.setNodes(nodes)
    this.edgeLayer.setEdges(edges, (id) => this.nodeLayer.colorOf(id))
    this.resize()
    this.applyEmphasis()
  }

  setFocusState(state: SceneFocusState): void {
    this.focusState = state
    const { selectedId } = state
    this.markers.setSelected(selectedId, selectedId ? this.nodeLayer.colorOf(selectedId) : undefined)
    this.applyEmphasis()
  }

  /** 定位：镜头飞到节点前方并触发冲击波 */
  focusNode(nodeId: string): void {
    const position = this.layout.position(nodeId)
    if (!position) return
    const elapsed = this.clock.getElapsedTime()
    const distance = FOCUS_DISTANCE + this.nodeLayer.radiusOf(nodeId) * 4
    this.flight.flyTo(new Vector3(position.x, position.y, position.z), distance, elapsed, this.reducedMotion)
    this.markers.triggerPulse(nodeId, elapsed, this.nodeLayer.colorOf(nodeId))
    this.needsRender = true
  }

  /** 重置视角：把可见节点整体收进画面 */
  resetView(): void {
    const ids = this.collectVisibleIds()
    const center = new Vector3()
    const points = ids.flatMap((id) => {
      const position = this.layout.position(id)
      return position ? [new Vector3(position.x, position.y, position.z)] : []
    })
    for (const point of points) center.add(point)
    if (points.length > 0) center.divideScalar(points.length)
    const radius = points.reduce((max, point) => Math.max(max, point.distanceTo(center)), 0)
    const distance = Math.max(radius * 2.6, 80)
    this.flight.flyTo(center, distance, this.clock.getElapsedTime(), this.reducedMotion)
    this.needsRender = true
  }

  setAutoRotate(isEnabled: boolean): void {
    this.controls.autoRotate = isEnabled && !this.reducedMotion
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId)
    this.resizeObserver.disconnect()
    this.unbindPointerEvents()
    this.controls.dispose()
    this.nodeLayer.dispose()
    this.edgeLayer.dispose()
    this.markers.dispose()
    this.backdrop.dispose()
    this.bloomPass.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
    this.labelRenderer.domElement.remove()
  }

  private collectVisibleIds(): string[] {
    const { visibleIds } = this.focusState
    return visibleIds ? [...visibleIds] : this.nodeLayer.ids()
  }

  private applyEmphasis(): void {
    const emphasis = computeEmphasis({
      edges: this.edges,
      visibleIds: this.focusState.visibleIds,
      focusId: this.hoveredId ?? this.focusState.selectedId
    })
    this.nodeLayer.setEmphasis(emphasis.node)
    this.edgeLayer.setEmphasis(emphasis.edge)
    this.needsRender = true
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.setSize(width, height)
    this.labelRenderer.setSize(width, height)
    // 点精灵尺寸以设备像素计，需要乘像素比才能与网格尺寸匹配
    const deviceHeight = height * this.renderer.getPixelRatio()
    this.nodeLayer.setViewportHeight(deviceHeight, FIELD_OF_VIEW)
    this.edgeLayer.setViewportHeight(deviceHeight, FIELD_OF_VIEW)
    this.backdrop.stars.setViewportHeight(deviceHeight, FIELD_OF_VIEW)
    this.needsRender = true
  }

  private readonly frame = (): void => {
    this.frameId = requestAnimationFrame(this.frame)
    const elapsed = this.clock.getElapsedTime()
    const isLayoutMoving = this.layout.tick()
    const isFlying = this.flight.update(elapsed)
    const hasControlsChanged = this.controls.update()
    if (this.isHoverDirty) this.updateHover()

    // 减少动态效果时没有持续动画：画面静止就跳过合成，省电也省 GPU
    const isIdle =
      this.reducedMotion &&
      !isLayoutMoving &&
      !isFlying &&
      !hasControlsChanged &&
      !this.markers.isAnimating(elapsed) &&
      !this.needsRender
    if (isIdle) return
    this.needsRender = false

    const animationTime = this.reducedMotion ? 0 : elapsed
    const positionOf = (id: string) => this.layout.position(id)
    this.nodeLayer.update(positionOf, animationTime)
    this.edgeLayer.update(positionOf, animationTime)
    this.markers.update(positionOf, (id) => this.nodeLayer.radiusOf(id), this.camera, elapsed)
    this.backdrop.update(animationTime)
    this.composer.render()
    this.labelRenderer.render(this.scene, this.camera)
  }

  private updateHover(): void {
    this.isHoverDirty = false
    const hoveredId = this.isPointerInside ? this.pick() : null
    if (hoveredId === this.hoveredId) return
    this.hoveredId = hoveredId
    this.renderer.domElement.style.cursor = hoveredId ? 'pointer' : ''
    this.applyEmphasis()
  }

  private pick(): string | null {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    return this.nodeLayer.pick(this.raycaster)
  }

  private updatePointer(event: PointerEvent | MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    )
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    this.isPointerInside = true
    this.updatePointer(event)
    this.isHoverDirty = true
  }

  private readonly handlePointerLeave = (): void => {
    this.isPointerInside = false
    this.isHoverDirty = true
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.pointerDownAt = { x: event.clientX, y: event.clientY }
  }

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const start = this.pointerDownAt
    this.pointerDownAt = null
    if (!start || event.button !== 0) return
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y)
    if (moved > CLICK_MOVE_TOLERANCE) return
    this.updatePointer(event)
    this.callbacks.onSelect(this.pick())
  }

  private readonly handleDoubleClick = (event: MouseEvent): void => {
    this.updatePointer(event)
    const nodeId = this.pick()
    if (nodeId) this.callbacks.onActivate(nodeId)
  }

  /** 用户开始拖拽 / 缩放时打断镜头飞行，避免与手动操作抢控制权 */
  private readonly handleControlsStart = (): void => {
    this.flight.cancel()
  }

  private bindPointerEvents(): void {
    const canvas = this.renderer.domElement
    canvas.addEventListener('pointermove', this.handlePointerMove)
    canvas.addEventListener('pointerleave', this.handlePointerLeave)
    canvas.addEventListener('pointerdown', this.handlePointerDown)
    canvas.addEventListener('pointerup', this.handlePointerUp)
    canvas.addEventListener('dblclick', this.handleDoubleClick)
    this.controls.addEventListener('start', this.handleControlsStart)
  }

  private unbindPointerEvents(): void {
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointermove', this.handlePointerMove)
    canvas.removeEventListener('pointerleave', this.handlePointerLeave)
    canvas.removeEventListener('pointerdown', this.handlePointerDown)
    canvas.removeEventListener('pointerup', this.handlePointerUp)
    canvas.removeEventListener('dblclick', this.handleDoubleClick)
    this.controls.removeEventListener('start', this.handleControlsStart)
  }
}
