# easywrite

基于 Electron 的小说创作 Agent：以「创作自由度谱系」适配从新手到资深作者，支持一键托管、精细创作与可复用的写作技能。

## 技术栈

Electron · electron-vite · React 18 · TypeScript · Tailwind CSS · Zustand · better-sqlite3 · zod

## 快速开始

```bash
npm install      # 安装依赖（postinstall 会为 Electron 重新编译 better-sqlite3）
npm run dev      # 开发模式启动（HMR）
npm run typecheck# 主进程 + 渲染进程类型检查
npm run build    # 构建主/预加载/渲染产物
npm run dist     # 打包安装包
```

> Windows 首次安装若卡在 better-sqlite3 编译，请确保已安装 Visual Studio Build Tools（C++ 工作负载）。

## 目录结构

```
src/
├─ main/        # 主进程：窗口、SQLite、IPC、事件
├─ preload/     # contextBridge 安全桥 + 事件订阅
├─ renderer/    # React 应用：三栏布局、主题、项目 CRUD
└─ shared/      # 跨进程共享类型与 zod schema
docs/           # 产品规划文档
```

## 约定

- 编码规范见根目录 `AGENTS.md`（所有改动须遵守）。
- 产品/功能/UI/数据模型/开发计划见 `docs/`。

## 当前进度

- 阶段 0：工程骨架（窗口、布局、暗/亮主题、SQLite 项目 CRUD、IPC + zod 校验、事件订阅）。
