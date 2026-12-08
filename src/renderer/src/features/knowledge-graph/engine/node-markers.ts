import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  type Camera,
  type Color
} from 'three'
import { SCENE_COLORS } from '../graph-palette'
import type { Vec3 } from './force-layout'

// 节点标记：选中节点的双层瞄准环（始终面向镜头），以及「定位」时扩散的冲击波。

const PULSE_DURATION_SECONDS = 1.4
/** 冲击波最终半径 = 节点半径 × (1 + 该值)；控制在邻近节点之内，避免扫过整片画面 */
const PULSE_MAX_SCALE = 2.2
const PULSE_START_OPACITY = 0.75

function createRingMesh(
  inner: number,
  outer: number,
  thetaLength = Math.PI * 2
): Mesh<RingGeometry, MeshBasicMaterial> {
  return new Mesh(
    new RingGeometry(inner, outer, 64, 1, 0, thetaLength),
    new MeshBasicMaterial({
      color: SCENE_COLORS.ring,
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide
    })
  )
}

export class NodeMarkers {
  readonly group = new Group()
  private readonly selection = new Group()
  private readonly selectionOuter = createRingMesh(1.55, 1.65, Math.PI * 1.5)
  private readonly selectionInner = createRingMesh(1.3, 1.36)
  private readonly pulse = createRingMesh(0.92, 1)
  private selectedId: string | null = null
  private pulseNodeId: string | null = null
  private pulseStartedAt = -Infinity

  constructor() {
    this.selection.add(this.selectionOuter, this.selectionInner)
    this.selection.visible = false
    this.pulse.visible = false
    this.group.add(this.selection, this.pulse)
  }

  setSelected(nodeId: string | null, color?: Color): void {
    this.selectedId = nodeId
    this.selection.visible = Boolean(nodeId)
    if (color) {
      this.selectionOuter.material.color.copy(color)
      this.selectionInner.material.color.copy(color)
    }
  }

  /** 在节点处触发一次冲击波（定位时调用） */
  triggerPulse(nodeId: string, elapsed: number, color?: Color): void {
    this.pulseNodeId = nodeId
    this.pulseStartedAt = elapsed
    if (color) this.pulse.material.color.copy(color)
    else this.pulse.material.color.set(SCENE_COLORS.pulse)
  }

  /** 是否有进行中的动画（减少动态效果模式下据此决定是否需要继续渲染） */
  isAnimating(elapsed: number): boolean {
    return elapsed - this.pulseStartedAt < PULSE_DURATION_SECONDS
  }

  update(
    positionOf: (id: string) => Vec3 | undefined,
    radiusOf: (id: string) => number,
    camera: Camera,
    elapsed: number
  ): void {
    const selectedPosition = this.selectedId ? positionOf(this.selectedId) : undefined
    this.selection.visible = Boolean(selectedPosition)
    if (this.selectedId && selectedPosition) {
      const radius = radiusOf(this.selectedId)
      this.selection.position.set(selectedPosition.x, selectedPosition.y, selectedPosition.z)
      this.selection.quaternion.copy(camera.quaternion)
      this.selection.scale.setScalar(radius * 1.6)
      this.selectionOuter.rotation.z = elapsed * 1.2
      this.selectionInner.rotation.z = -elapsed * 0.6
    }

    const progress = (elapsed - this.pulseStartedAt) / PULSE_DURATION_SECONDS
    const pulsePosition = this.pulseNodeId ? positionOf(this.pulseNodeId) : undefined
    this.pulse.visible = progress >= 0 && progress < 1 && Boolean(pulsePosition)
    if (!this.pulse.visible || !this.pulseNodeId || !pulsePosition) return
    const eased = 1 - Math.pow(1 - progress, 3)
    this.pulse.position.set(pulsePosition.x, pulsePosition.y, pulsePosition.z)
    this.pulse.quaternion.copy(camera.quaternion)
    this.pulse.scale.setScalar(radiusOf(this.pulseNodeId) * (1 + eased * PULSE_MAX_SCALE))
    this.pulse.material.opacity = PULSE_START_OPACITY * (1 - progress)
  }

  dispose(): void {
    for (const ring of [this.selectionOuter, this.selectionInner, this.pulse]) {
      ring.geometry.dispose()
      ring.material.dispose()
    }
  }
}
