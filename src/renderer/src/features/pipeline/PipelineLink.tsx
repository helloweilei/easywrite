import { useAppStore } from '@renderer/store/app'

/**
 * 内联「一键托管」跳转链接：供各页空状态文案复用，点击切到托管页。
 * 用按钮而非链接，避免渲染进程内的 hash/href 导航绕开应用视图状态。
 */
export function PipelineLink() {
  const setView = useAppStore((s) => s.setView)

  return (
    <button
      type="button"
      onClick={() => setView('pipeline')}
      className="font-medium text-primary underline-offset-2 transition-colors hover:underline"
    >
      一键托管
    </button>
  )
}
