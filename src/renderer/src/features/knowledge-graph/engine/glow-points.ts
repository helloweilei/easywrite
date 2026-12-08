import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  type ColorRepresentation,
  Color
} from 'three'

// 发光点精灵：节点光晕、关系上的流动粒子、星尘都用它。
// 每个点自带颜色 / 尺寸 / 透明度属性，整批一次绘制；加色混合 + 不写深度，叠加后自然泛光。

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float alpha;
  uniform float uPixelScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    vAlpha = alpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    // 透视衰减：世界尺寸 → 像素尺寸，近大远小
    gl_PointSize = size * uPixelScale / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float distanceToCenter = length(gl_PointCoord - 0.5) * 2.0;
    if (distanceToCenter > 1.0) discard;
    // 中心亮核 + 外圈柔和衰减，模拟辉光
    float core = smoothstep(0.35, 0.0, distanceToCenter);
    float halo = pow(1.0 - distanceToCenter, 2.2);
    gl_FragColor = vec4(vColor * (halo + core * 0.8), (halo * 0.9 + core) * vAlpha);
  }
`

export interface GlowPoints {
  points: Points<BufferGeometry, ShaderMaterial>
  positions: Float32Array
  colors: Float32Array
  sizes: Float32Array
  alphas: Float32Array
  /** 修改数组后调用，标记需要上传 GPU */
  commit: (options?: { positions?: boolean; colors?: boolean; sizes?: boolean; alphas?: boolean }) => void
  /** 视口高度变化时更新像素缩放，保持点在不同窗口大小下的视觉尺寸 */
  setViewportHeight: (heightInPixels: number, fieldOfViewDegrees: number) => void
  dispose: () => void
}

export function createGlowPoints(count: number): GlowPoints {
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const alphas = new Float32Array(count).fill(1)

  const geometry = new BufferGeometry()
  const positionAttribute = new BufferAttribute(positions, 3)
  const colorAttribute = new BufferAttribute(colors, 3)
  const sizeAttribute = new BufferAttribute(sizes, 1)
  const alphaAttribute = new BufferAttribute(alphas, 1)
  geometry.setAttribute('position', positionAttribute)
  geometry.setAttribute('color', colorAttribute)
  geometry.setAttribute('size', sizeAttribute)
  geometry.setAttribute('alpha', alphaAttribute)

  const material = new ShaderMaterial({
    uniforms: { uPixelScale: { value: 400 } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending
  })

  const points = new Points(geometry, material)
  // 点位每帧都在变，包围球会过期；关闭视锥剔除比每帧重算包围球便宜
  points.frustumCulled = false

  return {
    points,
    positions,
    colors,
    sizes,
    alphas,
    commit: (options = { positions: true, colors: true, sizes: true, alphas: true }) => {
      if (options.positions) positionAttribute.needsUpdate = true
      if (options.colors) colorAttribute.needsUpdate = true
      if (options.sizes) sizeAttribute.needsUpdate = true
      if (options.alphas) alphaAttribute.needsUpdate = true
    },
    setViewportHeight: (heightInPixels, fieldOfViewDegrees) => {
      const halfFov = (fieldOfViewDegrees * Math.PI) / 360
      material.uniforms.uPixelScale.value = heightInPixels / (2 * Math.tan(halfFov))
    },
    dispose: () => {
      geometry.dispose()
      material.dispose()
    }
  }
}

/** 写入第 index 个点的颜色（复用 Color 对象避免每帧分配） */
const scratchColor = new Color()
export function writeColor(target: Float32Array, index: number, color: ColorRepresentation, intensity = 1): void {
  scratchColor.set(color)
  target[index * 3] = scratchColor.r * intensity
  target[index * 3 + 1] = scratchColor.g * intensity
  target[index * 3 + 2] = scratchColor.b * intensity
}
