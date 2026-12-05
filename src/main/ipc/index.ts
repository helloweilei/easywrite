import { registerReadTools } from '../agent/tools/read-tools'
import { registerWriteTools } from '../agent/tools/write-tools'
import { registerProjectHandlers } from './project'
import { registerModelHandlers } from './model'
import { registerChapterHandlers } from './chapter'
import { registerOutlineHandlers } from './outline'
import { registerContentHandlers } from './content'
import { registerPromptHandlers } from './prompt'
import { registerContextHandlers } from './context'
import { registerIoHandlers } from './io'
import { registerPipelineHandlers } from './pipeline'
import { registerAgentHandlers } from './agent'
import { registerWindowHandlers } from './window'

/**
 * IPC 注册总入口：按领域分发到各 handler 文件，本文件只做编排。
 * 统一的 zod 校验与 IpcResult 包装在 shared.ts 的 handle 中，各领域文件只关心自己的业务逻辑。
 */
export function registerIpcHandlers(): void {
  // Agent 工具注册（幂等）：读工具（迭代 1）+ 写工具（迭代 2）
  registerReadTools()
  registerWriteTools()

  registerProjectHandlers()
  registerModelHandlers()
  registerChapterHandlers()
  registerOutlineHandlers()
  registerContentHandlers()
  registerPromptHandlers()
  registerContextHandlers()
  registerIoHandlers()
  registerPipelineHandlers()
  registerAgentHandlers()
  registerWindowHandlers()
}
