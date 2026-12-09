import { BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import { menuPopupSchema, openGraphWindowSchema, titleBarThemeSchema } from '@shared/ipc-schema'
import { applyTitleBarTheme, popupAppMenu } from '../utils/app-menu'
import { handle } from './shared'
import { open } from 'fs'
import { openKnowledgeGraphWindow } from '../windows/knowledge-graph-window'

/**
 * 取发起请求的窗口：应用有主窗口与知识图谱窗口，必须按 sender 定位，
 * 否则主窗口切主题时可能误改图谱窗口的标题栏；拿不到时退化为焦点窗口。
 */
const senderWindow = (event?: IpcMainInvokeEvent): BrowserWindow | undefined =>
  (event && BrowserWindow.fromWebContents(event.sender)) ?? BrowserWindow.getFocusedWindow() ?? undefined

/** 窗口 IPC：顶栏菜单弹出（含展开状态通知）与标题栏主题同步 */
export function registerWindowHandlers(): void {
  handle(IPC_CHANNELS.window.menuPopup, menuPopupSchema, (input, event) => {
    const win = senderWindow(event)
    if (!win) return
    event?.sender.send(IPC_EVENTS.menuPopupChanged, true)
    popupAppMenu(win, {
      ...input,
      callback: () => {
        event?.sender.send(IPC_EVENTS.menuPopupChanged, false)
      }
    })
  })
  handle(IPC_CHANNELS.window.setTheme, titleBarThemeSchema, ({ mode }, event) => {
    const win = senderWindow(event)
    if (win) applyTitleBarTheme(win, mode)
  })
  handle(IPC_CHANNELS.window.openGraphWindow, openGraphWindowSchema, ({ projectId }) => {
    openKnowledgeGraphWindow(projectId)
  })
}
