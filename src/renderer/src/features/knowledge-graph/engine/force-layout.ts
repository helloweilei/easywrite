// 三维力导向布局：节点互斥（库仑力）+ 关系弹簧（胡克力）+ 向心引力，速度衰减后逐步冷却收敛。
// 纯计算、不依赖 three，便于单测；规模在千级节点以内，O(N²) 斥力每帧耗时可接受。

export interface Vec3 {
  x: number
  y: number
  z: number
}

interface LayoutNode extends Vec3 {
  id: string
  vx: number
  vy: number
  vz: number
}

export interface ForceLayoutOptions {
  /** 斥力系数：越大节点越分散 */
  repulsion: number
  /** 关系弹簧的静止长度 */
  linkDistance: number
  /** 弹簧劲度 */
  linkStrength: number
  /** 向心力：防止孤立节点飘远 */
  centerStrength: number
  /** 每步保留的速度比例（0~1），越小越「黏」 */
  velocityRetention: number
  /** 每步温度衰减比例 */
  alphaDecay: number
  /** 低于该温度视为收敛，停止迭代 */
  alphaMin: number
}

export const DEFAULT_LAYOUT_OPTIONS: ForceLayoutOptions = {
  repulsion: 900,
  linkDistance: 28,
  linkStrength: 0.05,
  centerStrength: 0.01,
  velocityRetention: 0.6,
  alphaDecay: 0.022,
  alphaMin: 0.004
}

/** 两节点重合时的最小距离平方，避免除零产生 NaN */
const MIN_DISTANCE_SQUARED = 0.01
/** 新节点围绕已布局邻居的随机散布半径 */
const NEIGHBOR_SPAWN_RADIUS = 8

/** 字符串哈希（FNV-1a）：给每个节点稳定的随机种子，同一图谱每次打开初始形态一致 */
export function hashString(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** mulberry32 伪随机数生成器：输出 [0, 1) */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/** 球体内均匀随机点 */
function randomPointInSphere(random: () => number, radius: number): Vec3 {
  const theta = random() * Math.PI * 2
  const phi = Math.acos(2 * random() - 1)
  const distance = radius * Math.cbrt(random())
  return {
    x: distance * Math.sin(phi) * Math.cos(theta),
    y: distance * Math.sin(phi) * Math.sin(theta),
    z: distance * Math.cos(phi)
  }
}

export class ForceLayout {
  private nodes: LayoutNode[] = []
  private indexById = new Map<string, number>()
  private links: [number, number][] = []
  private alpha = 1
  private readonly options: ForceLayoutOptions

  constructor(options: Partial<ForceLayoutOptions> = {}) {
    this.options = { ...DEFAULT_LAYOUT_OPTIONS, ...options }
  }

  /**
   * 更新拓扑并保留已有节点的位置：只有新节点需要初始化坐标，
   * 有已布局邻居的新节点出生在邻居附近（「扩展」时新节点从中心节点长出来），否则随机落在球体内。
   */
  setGraph(ids: string[], links: [string, string][]): void {
    const previous = new Map(this.nodes.map((node) => [node.id, node]))
    const neighborIds = new Map<string, string[]>()
    for (const [source, target] of links) {
      neighborIds.set(source, [...(neighborIds.get(source) ?? []), target])
      neighborIds.set(target, [...(neighborIds.get(target) ?? []), source])
    }

    const spawnRadius = 18 * Math.cbrt(Math.max(ids.length, 1))
    const placed = new Map<string, LayoutNode>()
    for (const id of ids) {
      const existing = previous.get(id)
      if (existing) placed.set(id, existing)
    }

    this.nodes = ids.map((id) => {
      const existing = placed.get(id)
      if (existing) return existing
      const random = createRandom(hashString(id))
      const anchor = (neighborIds.get(id) ?? []).map((neighborId) => placed.get(neighborId)).find(Boolean)
      const offset = randomPointInSphere(random, anchor ? NEIGHBOR_SPAWN_RADIUS : spawnRadius)
      const node: LayoutNode = {
        id,
        x: (anchor?.x ?? 0) + offset.x,
        y: (anchor?.y ?? 0) + offset.y,
        z: (anchor?.z ?? 0) + offset.z,
        vx: 0,
        vy: 0,
        vz: 0
      }
      placed.set(id, node)
      return node
    })

    this.indexById = new Map(this.nodes.map((node, index) => [node.id, index]))
    this.links = links.flatMap(([source, target]) => {
      const sourceIndex = this.indexById.get(source)
      const targetIndex = this.indexById.get(target)
      return sourceIndex === undefined || targetIndex === undefined ? [] : [[sourceIndex, targetIndex]]
    })
    this.reheat()
  }

  /** 重新加温：拓扑变化后让布局再次运动到新的平衡 */
  reheat(alpha = 1): void {
    this.alpha = Math.max(this.alpha, alpha)
  }

  get isSettled(): boolean {
    return this.alpha < this.options.alphaMin
  }

  position(id: string): Vec3 | undefined {
    const index = this.indexById.get(id)
    return index === undefined ? undefined : this.nodes[index]
  }

  /** 推进一步；返回本步是否仍在运动（已收敛时直接返回 false，不做计算） */
  tick(): boolean {
    if (this.isSettled) return false
    const { repulsion, linkDistance, linkStrength, centerStrength, velocityRetention, alphaDecay } =
      this.options
    const alpha = this.alpha
    const nodes = this.nodes

    for (let first = 0; first < nodes.length; first++) {
      const nodeA = nodes[first]
      for (let second = first + 1; second < nodes.length; second++) {
        const nodeB = nodes[second]
        const dx = nodeA.x - nodeB.x
        const dy = nodeA.y - nodeB.y
        const dz = nodeA.z - nodeB.z
        const distanceSquared = Math.max(dx * dx + dy * dy + dz * dz, MIN_DISTANCE_SQUARED)
        const distance = Math.sqrt(distanceSquared)
        const force = (repulsion * alpha) / distanceSquared
        const fx = (dx / distance) * force
        const fy = (dy / distance) * force
        const fz = (dz / distance) * force
        nodeA.vx += fx
        nodeA.vy += fy
        nodeA.vz += fz
        nodeB.vx -= fx
        nodeB.vy -= fy
        nodeB.vz -= fz
      }
    }

    for (const [sourceIndex, targetIndex] of this.links) {
      const source = nodes[sourceIndex]
      const target = nodes[targetIndex]
      const dx = target.x - source.x
      const dy = target.y - source.y
      const dz = target.z - source.z
      const distance = Math.sqrt(Math.max(dx * dx + dy * dy + dz * dz, MIN_DISTANCE_SQUARED))
      // 弹簧力对两端各施一半，保持动量守恒，避免整体漂移
      const force = ((distance - linkDistance) / distance) * linkStrength * alpha * 0.5
      source.vx += dx * force
      source.vy += dy * force
      source.vz += dz * force
      target.vx -= dx * force
      target.vy -= dy * force
      target.vz -= dz * force
    }

    for (const node of nodes) {
      node.vx = (node.vx - node.x * centerStrength * alpha) * velocityRetention
      node.vy = (node.vy - node.y * centerStrength * alpha) * velocityRetention
      node.vz = (node.vz - node.z * centerStrength * alpha) * velocityRetention
      node.x += node.vx
      node.y += node.vy
      node.z += node.vz
    }

    this.alpha *= 1 - alphaDecay
    return true
  }
}
