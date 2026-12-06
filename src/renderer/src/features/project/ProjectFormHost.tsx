import { useProjectFormStore } from '@renderer/store/project-form'
import { ProjectFormModal } from './ProjectFormModal'

/**
 * 新建/编辑作品弹窗的挂载点：放在应用根部渲染，
 * 使首页的「新建作品」与右侧向导的「用此方案新建作品」共用同一个弹窗。
 */
export function ProjectFormHost() {
  const open = useProjectFormStore((state) => state.open)
  const editing = useProjectFormStore((state) => state.editing)
  const prefill = useProjectFormStore((state) => state.prefill)
  const autoOpen = useProjectFormStore((state) => state.autoOpen)
  const close = useProjectFormStore((state) => state.close)

  return (
    <ProjectFormModal
      open={open}
      project={editing}
      prefill={prefill}
      autoOpen={autoOpen}
      onClose={close}
    />
  )
}
