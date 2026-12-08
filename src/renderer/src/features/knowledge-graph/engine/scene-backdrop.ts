import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PolarGridHelper,
  RingGeometry,
  type Material
} from 'three'
import { SCENE_COLORS } from '../graph-palette'
import { createGlowPoints, writeColor, type GlowPoints } from './glow-points'
import { createRandom } from './force-layout'

// 科技感背景：深空星尘 + 脚下的极坐标网格 + 缓慢旋转的扫描光环。
// 全部是装饰层，不参与拾取，也不随图谱数据变化。

const STAR_COUNT = 1400
const STAR_FIELD_RADIUS = 900
const GRID_RADIUS = 260
const GRID_FLOOR_Y = -120
/** 星尘固定种子：每次打开星空形态一致 */
const STAR_SEED = 20261208

export interface SceneBackdrop {
  group: Group
  stars: GlowPoints
  /** 每帧推进装饰动画（光环旋转），elapsed 为秒 */
  update: (elapsed: number) => void
  dispose: () => void
}

function createStars(): GlowPoints {
  const stars = createGlowPoints(STAR_COUNT)
  const random = createRandom(STAR_SEED)
  for (let index = 0; index < STAR_COUNT; index++) {
    // 分布在一个厚球壳上，避免星星出现在图谱内部干扰阅读
    const radius = STAR_FIELD_RADIUS * (0.45 + random() * 0.55)
    const theta = random() * Math.PI * 2
    const phi = Math.acos(2 * random() - 1)
    stars.positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta)
    stars.positions[index * 3 + 1] = radius * Math.cos(phi)
    stars.positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)
    writeColor(stars.colors, index, SCENE_COLORS.star, 0.35 + random() * 0.65)
    stars.sizes[index] = 1.5 + random() * 3.5
    stars.alphas[index] = 0.25 + random() * 0.6
  }
  stars.commit()
  return stars
}

function createRing(innerRadius: number, outerRadius: number, opacity: number): Mesh {
  const ring = new Mesh(
    new RingGeometry(innerRadius, outerRadius, 128, 1, 0, Math.PI * 1.6),
    new MeshBasicMaterial({
      color: SCENE_COLORS.ring,
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide
    })
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = GRID_FLOOR_Y + 0.5
  return ring
}

export function createSceneBackdrop(): SceneBackdrop {
  const group = new Group()
  const stars = createStars()
  group.add(stars.points)

  const grid = new PolarGridHelper(GRID_RADIUS, 12, 8, 96, SCENE_COLORS.gridAccent, SCENE_COLORS.grid)
  grid.position.y = GRID_FLOOR_Y
  const gridMaterial = grid.material as Material
  gridMaterial.transparent = true
  gridMaterial.opacity = 0.28
  gridMaterial.depthWrite = false
  group.add(grid)

  const outerRing = createRing(GRID_RADIUS * 0.98, GRID_RADIUS, 0.55)
  const innerRing = createRing(GRID_RADIUS * 0.6, GRID_RADIUS * 0.605, 0.4)
  group.add(outerRing, innerRing)

  return {
    group,
    stars,
    update: (elapsed) => {
      outerRing.rotation.z = elapsed * 0.08
      innerRing.rotation.z = -elapsed * 0.12
      stars.points.rotation.y = elapsed * 0.004
    },
    dispose: () => {
      stars.dispose()
      grid.geometry.dispose()
      gridMaterial.dispose()
      for (const ring of [outerRing, innerRing]) {
        ring.geometry.dispose()
        ;(ring.material as Material).dispose()
      }
    }
  }
}
