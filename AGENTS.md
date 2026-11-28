# EasyWrite — 项目代码规范（Agent / 开发者共同遵守）

本文件是项目的最高编码约定，任何新代码、重构、代码评审都必须遵循。目标是：**组织合理、可读性强、逻辑清晰、注释必要且易懂**。

## 1. 语言与通用风格

- 代码、标识符一律英文；注释、文档、提交说明使用简体中文。
- 全部使用 TypeScript 严格模式（`strict: true`），禁止 `any`，确有需要时用 `unknown` 并收窄。
- 统一 2 空格缩进、单引号、结尾不写分号之外的冗余符号；由 Prettier/ESLint 兜底（后续接入）。

## 2. 组织合理（分层与模块化）

- 严格遵循既定进程分层：`main/`（主进程）、`preload/`（安全桥）、`renderer/`（UI）、`shared/`（跨进程共享类型与 schema）。
- 渲染进程按「领域」组织：`features/<domain>` 内聚该领域的组件/钩子/逻辑；通用能力放 `components/`、`lib/`、`store/`。
- 单一职责：一个文件只承担一类职责；超过约 300 行考虑拆分；函数超过约 50 行考虑拆解。
- 依赖方向单向：`renderer → shared ← main`，禁止反向或跨层乱引，禁止出现循环依赖；UI 不直接触碰数据库/文件系统。
- UI 基础组件统一基于 Radix UI（shadcn 风格）封装，集中在 `components/ui/`；不重复自造按钮、弹窗等基础组件，新组件须复用既有封装与 `cn()`、cva 约定。
- 配色统一走语义化设计令牌（`background/foreground/card/muted/primary/accent/border/destructive` 等，见 `tailwind.config.js` 与 `styles/index.css`），禁止在组件里硬编码 `zinc-*`/`gray-*` 等具体色值或散落 `dark:` 前缀；前景/背景作用于 `body`，保证 Radix Portal（Dialog/Select/Popover 等）渲染到 body 时颜色仍正确。

## 3. 可读性强

- 命名达意：变量/函数用完整、可读的英文（如 `listProjects`、`toProject`），禁止使用单个字母变量名，避免缩写歧义；布尔值用 `is/has/can` 前缀。
- 控制嵌套：优先「早返回（early return）」与「卫语句」，避免超过 2 层的 if/循环嵌套。
- 用有名字的常量替代魔法值；枚举/字面量联合优于散落字符串。
- 保持 API 一致：同类操作命名与返回结构一致（如 IPC 一律返回 `IpcResult<T>`）。

## 4. 逻辑清晰

- 复杂流程（生成、续写、Agent 编排）拆成「可单测的纯函数 + 编排入口」，副作用集中在边界层。
- 异步统一 `async/await`，错误在边界统一捕获并转成可读信息，不吞异常、不静默失败。
- 状态变更尽量不可变；跨进程/跨面板状态用明确的 store 管理，避免隐式共享。

## 5. 注释：必要、清晰、解释「为什么」

- 注释解释**意图、原因、约束、坑**，不复述代码表面行为。
- **注释格式**：函数与类的文档注释一律用块级 JSDoc（`/** ... */`，单行亦如此）；行内解释、逻辑说明、TODO、模块顶部说明等单行注释用 `//`。不得用连续多行 `//` 充当函数/类文档。
- 公共导出函数、模块边界、非显然的算法/正则/并发处理，用简短 JSDoc 说明用途与关键约定。
- 对「为什么这么做」「这里为什么不能改」的决策点必须留注释。
- 删除过时注释；禁止注释掉的死代码入库。

## 6. 安全（Electron 红线）

- 必须 `contextIsolation: true`、`nodeIntegration: false`，通过 `preload` 的 `contextBridge` 暴露最小 API。
- IPC 通道白名单化，通道名统一在 `shared/ipc-channels.ts` 定义（`IPC_CHANNELS` / `IPC_EVENTS`），禁止在各进程硬编码字符串；所有跨进程入参用 zod 校验，返回统一 `IpcResult<T>`。
- 敏感信息（API Key）只存主进程/系统 keychain，绝不进入渲染进程或日志。

## 7. 类型与数据边界

- 跨进程共享类型集中在 `shared/`，zod schema 与 TS 类型保持同源推导。
- 数据库行（snake_case）与领域对象（camelCase）之间用显式 mapper 转换，不混用。

## 8. 测试与验证

- 数据层与纯逻辑（如提示词装配、技能渲染、Agent 规划）必须有单元测试。
- 改动后至少保证 `typecheck` 通过；涉及构建/进程的改动需 `build` 通过。

## 9. 提交规范

- 使用 Conventional Commits：`feat:` / `fix:` / `refactor:` / `docs:` / `chore:` / `test:`。
- 提交聚焦单一变更，附带简短中文说明。
