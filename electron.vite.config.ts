import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// electron-vite 将工程拆为三段构建：主进程 / 预加载脚本 / 渲染进程。
// externalizeDepsPlugin 让 better-sqlite3 等原生依赖在运行时 require，而非打包进 bundle。
export default defineConfig({
  main: {
    resolve: {
      alias: { '@shared': resolve(__dirname, 'src/shared') }
    },
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } }
    }
  },
  preload: {
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer/src'),
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    plugins: [react()],
    build: {
      // 多页面：主窗口 + 知识图谱独立窗口（入口名需与主进程 RendererPage 保持一致）
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          'knowledge-graph': resolve(__dirname, 'src/renderer/knowledge-graph.html')
        }
      }
    }
  }
})
