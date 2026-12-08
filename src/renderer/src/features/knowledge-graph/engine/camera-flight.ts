import { Vector3, type PerspectiveCamera } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

// 镜头飞行：缓入缓出地同时移动机位与注视点，中段抬升形成弧线，
// 避免直线插值时穿过其他节点、观感生硬（参考 threejs-scene skill 的 flyTo 做法）。

const DEFAULT_DURATION_SECONDS = 1.2
/** 中段抬升高度占飞行距离的比例 */
const ARC_LIFT_RATIO = 0.18

function easeInOutCubic(progress: number): number {
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2
}

interface Flight {
  fromPosition: Vector3
  toPosition: Vector3
  fromTarget: Vector3
  toTarget: Vector3
  lift: number
  startedAt: number
  duration: number
}

export class CameraFlight {
  private flight: Flight | null = null

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly controls: OrbitControls
  ) {}

  get isFlying(): boolean {
    return this.flight !== null
  }

  /**
   * 飞向目标：注视 target，机位落在 target 沿当前视线方向后退 distance 处，
   * 保持用户当前的观察角度，只拉近距离。instant 为真时直接跳转（减少动态效果）。
   */
  flyTo(target: Vector3, distance: number, elapsed: number, instant = false): void {
    const direction = this.camera.position.clone().sub(this.controls.target)
    if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1)
    direction.normalize()
    const toPosition = target.clone().addScaledVector(direction, distance)

    if (instant) {
      this.flight = null
      this.camera.position.copy(toPosition)
      this.controls.target.copy(target)
      this.controls.update()
      return
    }

    this.flight = {
      fromPosition: this.camera.position.clone(),
      toPosition,
      fromTarget: this.controls.target.clone(),
      toTarget: target.clone(),
      lift: this.camera.position.distanceTo(toPosition) * ARC_LIFT_RATIO,
      startedAt: elapsed,
      duration: DEFAULT_DURATION_SECONDS
    }
    this.controls.enabled = false
  }

  /** 用户开始拖拽等交互时中止飞行，把控制权交还给用户 */
  cancel(): void {
    if (!this.flight) return
    this.flight = null
    this.controls.enabled = true
  }

  /** 推进飞行；返回本帧是否仍在飞行 */
  update(elapsed: number): boolean {
    const flight = this.flight
    if (!flight) return false
    const progress = Math.min((elapsed - flight.startedAt) / flight.duration, 1)
    const eased = easeInOutCubic(progress)
    this.camera.position.lerpVectors(flight.fromPosition, flight.toPosition, eased)
    this.camera.position.y += Math.sin(Math.PI * progress) * flight.lift
    this.controls.target.lerpVectors(flight.fromTarget, flight.toTarget, eased)
    if (progress >= 1) {
      this.flight = null
      this.controls.enabled = true
    }
    return true
  }
}
