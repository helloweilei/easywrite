import { BrowserWindow } from 'electron'

/**
 * 向所有窗口广播事件。渲染进程通过 `api.events.on(channel, cb)` 订阅。
 * 后续流式生成（chat:delta）、Agent 步骤（agent:step）等也复用该机制。
 */
export function broadcast(channel: string, payload?: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload)
  }
}
