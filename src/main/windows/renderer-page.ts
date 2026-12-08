import type { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'

/** 渲染进程的 HTML 入口，需与 electron.vite.config.ts 中 renderer 的 rollup input 保持一致 */
export type RendererPage = 'index' | 'knowledge-graph'

/**
 * 加载渲染进程页面：开发环境走 vite dev server（HMR），生产环境加载打包产物。
 * query 以 URL 查询参数传给页面（如知识图谱窗口的初始作品 id）。
 */
export function loadRendererPage(
  window: BrowserWindow,
  page: RendererPage,
  query: Record<string, string> = {}
): void {
  const fileName = `${page}.html`
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (is.dev && devServerUrl) {
    const url = new URL(fileName, devServerUrl.endsWith('/') ? devServerUrl : `${devServerUrl}/`)
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
    void window.loadURL(url.toString())
    return
  }
  void window.loadFile(join(__dirname, `../renderer/${fileName}`), { query })
}
