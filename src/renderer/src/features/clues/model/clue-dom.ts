// 画布相关的 DOM 判定工具：集中处理事件目标与卡片命中，避免在各交互回调里重复实现。

/** 事件目标是否处于表单控件中：空格平移时不要拦截按钮/输入框默认行为 */
export function isFormTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, button, a, [contenteditable="true"]'))
}

/** 事件目标是否正在编辑文字：编辑中把快捷键让给原生输入行为 */
export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'))
}

/** 主动结束当前文字编辑（触发失焦保存），用于点击画布其它区域或开始拖拽前 */
export function blurActiveEditing(): void {
  const active = document.activeElement
  if (active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
    active.blur()
  }
}

/** 从屏幕坐标解析指针下的卡片 id，用于连线落点判定 */
export function resolveCardIdAt(clientX: number, clientY: number): string | null {
  const element = document.elementFromPoint(clientX, clientY)
  if (!(element instanceof HTMLElement)) return null
  const card = element.closest<HTMLElement>('[data-clue-node-id]')
  return card?.dataset.clueNodeId ?? null
}
