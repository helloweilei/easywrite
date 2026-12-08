import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Vector3,
  type Color
} from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { createGlowPoints, type GlowPoints } from './glow-points'
import type { Vec3 } from './force-layout'
import type { NodeEmphasis, SceneEdge } from './scene-types'

// 关系层：两端节点颜色渐变的连线（一次绘制）+ 沿方向流动的光点（表达 source → target 的方向），
// 关系名标签只在与当前焦点节点相连时显示，避免满屏文字。

/** 每条关系上流动的光点数 */
const PARTICLES_PER_EDGE = 2
/** 光点走完一条关系所需秒数 */
const FLOW_PERIOD_SECONDS = 3.2
const PARTICLE_SIZE = 2.6

const LINE_ALPHA: Record<NodeEmphasis, number> = {
  normal: 0.32,
  active: 0.95,
  dim: 0.05,
  hidden: 0
}

const PARTICLE_ALPHA: Record<NodeEmphasis, number> = {
  normal: 0.65,
  active: 1,
  dim: 0.06,
  hidden: 0
}

interface EdgeSlot {
  edge: SceneEdge
  emphasis: NodeEmphasis
  label: CSS2DObject
}

const scratchSource = new Vector3()
const scratchTarget = new Vector3()

function createRelationLabel(relation: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = 'kg-relation'
  element.textContent = relation
  const label = new CSS2DObject(element)
  label.visible = false
  return label
}

export class EdgeLayer {
  readonly group = new Group()
  private slots: EdgeSlot[] = []
  private lines: LineSegments<BufferGeometry, LineBasicMaterial> | null = null
  private particles: GlowPoints | null = null
  private linePositions = new Float32Array(0)
  private lineColors = new Float32Array(0)

  /** 关系集合变化时重建缓冲；colorOf 提供两端节点颜色用于渐变 */
  setEdges(edges: SceneEdge[], colorOf: (nodeId: string) => Color): void {
    this.disposeBuffers()
    this.slots = edges.map((edge) => {
      const label = createRelationLabel(edge.relation)
      this.group.add(label)
      return { edge, emphasis: 'normal', label }
    })
    if (edges.length === 0) return

    this.linePositions = new Float32Array(edges.length * 6)
    // 4 分量颜色：three 检测到 itemSize 为 4 会启用逐顶点透明度，用于按强调状态淡入淡出
    this.lineColors = new Float32Array(edges.length * 8)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(this.linePositions, 3))
    geometry.setAttribute('color', new BufferAttribute(this.lineColors, 4))
    this.lines = new LineSegments(
      geometry,
      new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false
      })
    )
    this.lines.frustumCulled = false
    this.group.add(this.lines)

    const particles = createGlowPoints(edges.length * PARTICLES_PER_EDGE)
    this.particles = particles
    this.group.add(particles.points)

    edges.forEach((edge, index) => {
      const sourceColor = colorOf(edge.sourceId)
      const targetColor = colorOf(edge.targetId)
      this.lineColors.set([sourceColor.r, sourceColor.g, sourceColor.b, 1], index * 8)
      this.lineColors.set([targetColor.r, targetColor.g, targetColor.b, 1], index * 8 + 4)
      for (let particle = 0; particle < PARTICLES_PER_EDGE; particle++) {
        const pointIndex = index * PARTICLES_PER_EDGE + particle
        // 光点用终点色：越靠近目标越像被「吸」过去，方向感更强
        particles.colors.set([targetColor.r, targetColor.g, targetColor.b], pointIndex * 3)
        particles.sizes[pointIndex] = PARTICLE_SIZE
      }
    })
    particles.commit({ colors: true, sizes: true })
    this.applyEmphasis()
  }

  setEmphasis(emphasisOf: (edge: SceneEdge) => NodeEmphasis): void {
    for (const slot of this.slots) slot.emphasis = emphasisOf(slot.edge)
    this.applyEmphasis()
  }

  private applyEmphasis(): void {
    const { lines, particles } = this
    if (!lines || !particles) return
    this.slots.forEach((slot, index) => {
      const lineAlpha = LINE_ALPHA[slot.emphasis]
      this.lineColors[index * 8 + 3] = lineAlpha
      this.lineColors[index * 8 + 7] = lineAlpha
      for (let particle = 0; particle < PARTICLES_PER_EDGE; particle++) {
        particles.alphas[index * PARTICLES_PER_EDGE + particle] = PARTICLE_ALPHA[slot.emphasis]
      }
      slot.label.visible = slot.emphasis === 'active'
    })
    lines.geometry.getAttribute('color').needsUpdate = true
    particles.commit({ alphas: true })
  }

  /**
   * 每帧同步连线端点与光点位置。
   * flowTime 为光点动画时间（秒）；减少动态效果时传固定值，光点静止在连线上。
   */
  update(positionOf: (id: string) => Vec3 | undefined, flowTime: number): void {
    const { lines, particles } = this
    if (!lines || !particles) return
    this.slots.forEach((slot, index) => {
      const source = positionOf(slot.edge.sourceId)
      const target = positionOf(slot.edge.targetId)
      if (!source || !target) return
      scratchSource.set(source.x, source.y, source.z)
      scratchTarget.set(target.x, target.y, target.z)
      this.linePositions.set([source.x, source.y, source.z, target.x, target.y, target.z], index * 6)

      for (let particle = 0; particle < PARTICLES_PER_EDGE; particle++) {
        const progress = (flowTime / FLOW_PERIOD_SECONDS + particle / PARTICLES_PER_EDGE + index * 0.137) % 1
        const pointIndex = index * PARTICLES_PER_EDGE + particle
        particles.positions[pointIndex * 3] = source.x + (target.x - source.x) * progress
        particles.positions[pointIndex * 3 + 1] = source.y + (target.y - source.y) * progress
        particles.positions[pointIndex * 3 + 2] = source.z + (target.z - source.z) * progress
      }
      if (slot.label.visible) slot.label.position.copy(scratchSource.lerp(scratchTarget, 0.5))
    })
    lines.geometry.getAttribute('position').needsUpdate = true
    particles.commit({ positions: true })
  }

  setViewportHeight(height: number, fov: number): void {
    this.particles?.setViewportHeight(height, fov)
  }

  private disposeBuffers(): void {
    for (const slot of this.slots) {
      slot.label.element.remove()
      this.group.remove(slot.label)
    }
    if (this.lines) {
      this.group.remove(this.lines)
      this.lines.geometry.dispose()
      this.lines.material.dispose()
    }
    if (this.particles) {
      this.group.remove(this.particles.points)
      this.particles.dispose()
    }
    this.lines = null
    this.particles = null
  }

  dispose(): void {
    this.disposeBuffers()
  }
}
