import {
  AdditiveBlending,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Euler,
  Vector3,
  type Raycaster
} from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { KG_TYPE_COLORS } from '../graph-palette'
import { createGlowPoints, writeColor, type GlowPoints } from './glow-points'
import { hashString, type Vec3 } from './force-layout'
import type { NodeEmphasis, SceneNode } from './scene-types'

// 节点层：实例化的发光内核 + 线框外壳 + 光晕点精灵，三类图元各一次绘制，
// 节点再多 draw call 也不涨；名称标签用 CSS2D（DOM），中文清晰且不参与泛光。

const BASE_RADIUS = 1.8
const RADIUS_PER_DEGREE = 0.28
const MAX_RADIUS = 5
const SHELL_SCALE = 1.75
/**
 * 光晕直径 / 节点半径：只保留贴着球体的一圈圆形柔光。
 * 定位后镜头贴得很近，原值 4.6 会晕成一大片光雾，干扰标签与连线；
 * 收到 2.3 后辐射面积约为原来的 1/4（着色器仍按圆形径向衰减，不会变成方块）。
 */
const HALO_SCALE = 2.3
/** 内核颜色放大倍数：超过 1 才能被泛光通道提取出辉光，过高会过曝成一大团 */
const CORE_INTENSITY = 1.45
const DIM_INTENSITY = 0.16

const EMPHASIS_INTENSITY: Record<NodeEmphasis, number> = {
  normal: 1,
  active: 1.45,
  dim: DIM_INTENSITY,
  hidden: 0
}

const HALO_ALPHA: Record<NodeEmphasis, number> = {
  normal: 0.45,
  active: 0.65,
  dim: 0.08,
  hidden: 0
}

interface NodeSlot {
  node: SceneNode
  radius: number
  color: Color
  /** 外壳自转相位，让各节点转动不同步，更有生气 */
  phase: number
  emphasis: NodeEmphasis
  label: CSS2DObject
}

const scratchMatrix = new Matrix4()
const scratchPosition = new Vector3()
const scratchScale = new Vector3()
const scratchQuaternion = new Quaternion()
const scratchEuler = new Euler()
const identityQuaternion = new Quaternion()
const scratchColor = new Color()

export function nodeRadius(degree: number): number {
  return Math.min(BASE_RADIUS + degree * RADIUS_PER_DEGREE, MAX_RADIUS)
}

function createLabel(node: SceneNode, color: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = 'kg-label'
  element.textContent = node.name
  element.style.setProperty('--kg-label-color', color)
  const label = new CSS2DObject(element)
  label.center.set(0.5, -0.6)
  return label
}

export class NodeLayer {
  readonly group = new Group()
  private slots: NodeSlot[] = []
  private indexById = new Map<string, number>()
  private cores: InstancedMesh | null = null
  private shells: InstancedMesh | null = null
  private halos: GlowPoints | null = null
  private readonly coreGeometry = new IcosahedronGeometry(1, 3)
  private readonly shellGeometry = new IcosahedronGeometry(1, 1)
  private readonly coreMaterial = new MeshBasicMaterial({ color: 0xffffff })
  private readonly shellMaterial = new MeshBasicMaterial({
    color: 0xffffff,
    wireframe: true,
    transparent: true,
    opacity: 0.35,
    blending: AdditiveBlending,
    depthWrite: false
  })

  /** 节点集合变化时整体重建实例缓冲（节点数通常在百级，重建成本可忽略） */
  setNodes(nodes: SceneNode[]): void {
    this.disposeBuffers()
    this.slots = nodes.map((node) => {
      const color = KG_TYPE_COLORS[node.type]
      const label = createLabel(node, color)
      this.group.add(label)
      return {
        node,
        radius: nodeRadius(node.degree),
        color: new Color(color),
        phase: (hashString(node.id) % 628) / 100,
        emphasis: 'normal',
        label
      }
    })
    this.indexById = new Map(nodes.map((node, index) => [node.id, index]))
    if (nodes.length === 0) return

    this.cores = new InstancedMesh(this.coreGeometry, this.coreMaterial, nodes.length)
    this.shells = new InstancedMesh(this.shellGeometry, this.shellMaterial, nodes.length)
    this.halos = createGlowPoints(nodes.length)
    for (const mesh of [this.cores, this.shells]) {
      // 实例位置每帧更新，包围体会过期，关闭剔除避免节点「闪没」
      mesh.frustumCulled = false
      this.group.add(mesh)
    }
    this.group.add(this.halos.points)
    this.applyEmphasisColors()
  }

  /** 节点强调状态：选中 / 悬停的邻域高亮，其余变暗，筛选掉的隐藏 */
  setEmphasis(emphasisById: (id: string) => NodeEmphasis): void {
    for (const slot of this.slots) slot.emphasis = emphasisById(slot.node.id)
    this.applyEmphasisColors()
  }

  private applyEmphasisColors(): void {
    const { cores, shells, halos } = this
    if (!cores || !shells || !halos) return
    this.slots.forEach((slot, index) => {
      const intensity = EMPHASIS_INTENSITY[slot.emphasis]
      scratchColor.copy(slot.color).multiplyScalar(CORE_INTENSITY * intensity)
      cores.setColorAt(index, scratchColor)
      scratchColor.copy(slot.color).multiplyScalar(intensity)
      shells.setColorAt(index, scratchColor)
      writeColor(halos.colors, index, slot.color)
      halos.alphas[index] = HALO_ALPHA[slot.emphasis]
      slot.label.visible = slot.emphasis !== 'hidden'
      slot.label.element.dataset.emphasis = slot.emphasis
    })
    if (cores.instanceColor) cores.instanceColor.needsUpdate = true
    if (shells.instanceColor) shells.instanceColor.needsUpdate = true
    halos.commit({ colors: true, alphas: true })
  }

  /** 每帧同步位置与外壳自转；隐藏节点缩放为 0，既不可见也不会被射线拾取 */
  update(positionOf: (id: string) => Vec3 | undefined, elapsed: number): void {
    const { cores, shells, halos } = this
    if (!cores || !shells || !halos) return
    this.slots.forEach((slot, index) => {
      const position = positionOf(slot.node.id)
      if (!position) return
      const isHidden = slot.emphasis === 'hidden'
      const radius = isHidden ? 0 : slot.radius
      scratchPosition.set(position.x, position.y, position.z)

      scratchScale.setScalar(radius)
      scratchMatrix.compose(scratchPosition, identityQuaternion, scratchScale)
      cores.setMatrixAt(index, scratchMatrix)

      const spin = elapsed * 0.35 + slot.phase
      scratchEuler.set(spin * 0.6, spin, 0)
      scratchQuaternion.setFromEuler(scratchEuler)
      scratchScale.setScalar(radius * SHELL_SCALE)
      scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale)
      shells.setMatrixAt(index, scratchMatrix)

      halos.positions.set([position.x, position.y, position.z], index * 3)
      // 光晕轻微呼吸，避免画面过于静止
      halos.sizes[index] = radius * HALO_SCALE * (1 + Math.sin(elapsed * 1.6 + slot.phase) * 0.06)
      slot.label.position.copy(scratchPosition)
    })
    cores.instanceMatrix.needsUpdate = true
    shells.instanceMatrix.needsUpdate = true
    halos.commit({ positions: true, sizes: true })
  }

  /** 射线拾取：返回命中的节点 id */
  pick(raycaster: Raycaster): string | null {
    if (!this.cores) return null
    const hit = raycaster.intersectObject(this.cores, false)[0]
    if (hit?.instanceId === undefined) return null
    return this.slots[hit.instanceId]?.node.id ?? null
  }

  ids(): string[] {
    return this.slots.map((slot) => slot.node.id)
  }

  radiusOf(id: string): number {
    const index = this.indexById.get(id)
    return index === undefined ? BASE_RADIUS : this.slots[index].radius
  }

  colorOf(id: string): Color {
    const index = this.indexById.get(id)
    return index === undefined ? new Color(0xffffff) : this.slots[index].color
  }

  setViewportHeight(height: number, fov: number): void {
    this.halos?.setViewportHeight(height, fov)
  }

  private disposeBuffers(): void {
    for (const slot of this.slots) {
      slot.label.element.remove()
      this.group.remove(slot.label)
    }
    for (const mesh of [this.cores, this.shells]) {
      if (!mesh) continue
      this.group.remove(mesh)
      mesh.dispose()
    }
    if (this.halos) {
      this.group.remove(this.halos.points)
      this.halos.dispose()
    }
    this.cores = null
    this.shells = null
    this.halos = null
  }

  dispose(): void {
    this.disposeBuffers()
    this.coreGeometry.dispose()
    this.shellGeometry.dispose()
    this.coreMaterial.dispose()
    this.shellMaterial.dispose()
  }
}
