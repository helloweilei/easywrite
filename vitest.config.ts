import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// 单测运行在 Node 环境：补齐与 electron-vite 一致的路径别名，
// 这样测试可以直接引用主进程模块与 shared 层（含值导入，而不只是类型）。
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
})
