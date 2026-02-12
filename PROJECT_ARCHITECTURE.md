# NanoClaw 项目架构深度解析

本文档旨在全面解析 NanoClaw 项目的架构、技术栈、模块功能以及 Claude Agent SDK 的集成原理。

## 1. 项目架构总览 (Architecture Overview)

NanoClaw 是一个轻量级、安全、支持 Agent Swarm（智能体集群）的个人 AI 助手。其核心架构设计理念是 **"宿主-容器隔离"** 模型：

*   **宿主 (Host)**: 一个单进程的 Node.js 应用，负责处理 I/O（WhatsApp 消息收发）、任务调度、数据库管理以及 Agent 容器的生命周期管理。
*   **容器 (Container)**: 每个 Agent 运行在独立的 Linux 容器（Docker 或 Apple Container）中。容器内运行着 Claude Agents SDK，负责实际的逻辑推理、工具调用和代码执行。
*   **通信 (IPC)**: 宿主与容器之间通过文件系统挂载（Mounts）进行通信。宿主将消息写入共享目录，容器读取并处理，反之亦然。

### 数据流向

```mermaid
graph LR
    A[WhatsApp (User)] -->|Message| B(Host: src/index.ts)
    B -->|Persist| C[(SQLite DB)]
    B -->|Manage| D[Group Queue]
    D -->|Spawn| E[Container Runner]
    E -->|IPC (Filesystem)| F[Agent Container]
    F -->|Claude SDK| G{Anthropic API}
    G -->|Response| F
    F -->|IPC| E
    E -->|Send| A
```

## 2. 技术栈解构 (Technologies Used)

### 核心运行时
*   **Node.js**: 项目的主要运行环境（Host 和 Container 内部均为 Node.js）。
*   **TypeScript**: 项目的主要开发语言，提供类型安全。

### 宿主层 (Host Layer)
*   **@whiskeysockets/baileys**: 用于连接 WhatsApp Web API 的核心库。
*   **better-sqlite3**: 高性能的同步 SQLite 驱动，用于存储消息、会话状态和任务。
*   **pino**: 低开销的日志记录库。
*   **cron-parser**: 解析 Cron 表达式，用于计划任务。
*   **Apple Container / Docker**: 容器化技术，用于隔离 Agent 的执行环境。

### 容器层 (Container Layer)
*   **@anthropic-ai/claude-agent-sdk**: Anthropic 官方的 Agent SDK，用于构建和运行 AI 智能体。
*   **@modelcontextprotocol/sdk**: 模型上下文协议 (MCP) SDK，用于标准化工具和资源的交互。
*   **agent-browser**: 无头浏览器工具，允许 Agent 进行网页浏览和交互。
*   **Chromium**: 容器内集成的浏览器环境。

### 开发与工具
*   **Claude Code (CLI)**: Anthropic 提供的命令行工具，用于项目的安装、配置和开发辅助。
*   **tsx**: 用于直接运行 TypeScript 文件。
*   **Prettier**: 代码格式化。

## 3. 目录与功能模块解析 (Directory Structure & Modules)

### 根目录结构

| 目录/文件    | 功能描述                                                                        | 技术关键词                   |
| :----------- | :------------------------------------------------------------------------------ | :--------------------------- |
| `src/`       | **宿主核心逻辑**。负责 WhatsApp 连接、容器调度、IPC 通信。                      | Node.js, TypeScript, Baileys |
| `container/` | **容器构建资源**。包含 Dockerfile 和容器内运行的代码。                          | Docker, Bash, Agent SDK      |
| `.claude/`   | **Claude Code 配置**。包含 Skill 定义（如 `/setup`）。                          | XML/Markdown (Prompts)       |
| `groups/`    | **用户数据存储**。每个 WhatsApp 群组/会话对应一个子目录，存储独立的记忆和日志。 | Filesystem, Markdown         |
| `data/`      | **运行时数据**。存储 IPC 通信文件、SQLite 数据库、Session 信息。                | JSON, SQLite                 |
| `docs/`      | 项目文档。                                                                      | Markdown                     |

### 功能模块深度解析

#### 1. 宿主核心 (`src/`)
*   **入口 (`index.ts`)**: 启动 WhatsApp 连接，监听消息事件，初始化数据库。
*   **容器运行器 (`container-runner.ts`)**: 
    *   **核心功能**: 负责组装 `docker run` 或 `container run` 命令。
    *   **关键技术**: `child_process.spawn`用于启动进程；复杂的文件挂载逻辑（Mounts）确保每个 Agent 只能访问其对应的 `groups/{name}` 目录，实现安全隔离。
*   **队列管理 (`group-queue.ts`)**: 这是一套并发控制机制，确保同一个群组的消息按顺序处理，同时控制全局并发容器数量。
*   **任务调度 (`task-scheduler.ts`)**: 基于 `cron-parser` 轮询数据库中的定时任务，触发 Agent 执行。

#### 2. Agent 运行时 (`container/agent-runner/`)
位于 `container/agent-runner` 目录，这是运行在 **容器内部** 的代码。
*   **入口 (`src/index.ts`)**: 
    *   这是容器的 Entrypoint。
    *   它初始化 `Claude Agent SDK`。
    *   **核心循环**: 它从标准输入 (Stdin) 读取初始 Prompt，然后进入一个循环，轮询 `/workspace/ipc/input` 目录以获取宿主发来的后续消息。
    *   **输出**: 将 Agent 的思考过程和结果通过标准输出 (Stdout) 打印，并用特定的标记符（`---NANOCLAW_OUTPUT_START---`）包裹，供宿主解析。

#### 3. 技能系统 (`.claude/skills/`)
*   **定义**: 这里定义的不是传统代码函数，而是给 **Claude Code CLI** 阅读的 "操作手册" (Markdown 文件)。
*   **示例**: `/setup` 命令实际上是指向 `.claude/skills/setup/SKILL.md`。

## 4. Claude Agent SDK 集成原理

### 运行机制
NanoClaw 并不直接在宿主 Node.js 进程中调用 SDK，而是采用了一种 **"沙箱代理"** 模式：

1.  **宿主 (Host)** 收到消息。
2.  **宿主** 准备 JSON 输入（包含 Prompt、SessionID、上下文）。
3.  **宿主** 启动一个新的 Linux 容器，将 `container/agent-runner` 代码挂载进去。
4.  **容器内** 的 `index.ts` 启动，并调用 SDK：
    ```typescript
    // container/agent-runner/src/index.ts 片段
    import { query } from '@anthropic-ai/claude-agent-sdk';
    
    // ...
    for await (const message of query({
      prompt: stream, // 消息流
      options: {
        allowedTools: ['Bash', 'Read', 'Write', ...], // 赋予 Agent 的工具权限
        // ...
      }
    })) {
      // 处理流式响应
    }
    ```
5.  **SDK** 连接 Anthropic API，执行推理，如果需要执行 Bash 命令或读写文件，它是在 **容器内** 执行的，从而保护了宿主机的安全。

## 5. `/setup` 安装及运行原理

用户提到的 *"在 claude 中运行 /setup 就能安装"*，其背后的魔法在于 **Claude Code (CLI) 的 Skill 系统**。

### 原理流程

1.  **用户操作**: 用户在终端安装并运行 `claude` (Anthropic 的 CLI 工具)，然后输入 `/setup`。
2.  **CLI 解析**: `claude` 工具检测到 `/setup` 命令，它会查找项目根目录下 `.claude/skills/setup/SKILL.md` 文件。
3.  **AI 驱动执行**: 文件内容是一份 **Markdown 格式的操作指南** (Prompt)。`claude` 工具会像阅读说明书一样阅读这个文件，文件里明确写了安装步骤的 Bash 代码块。
    *   *例如 SKILL.md 中写道： "1. Install Dependencies... Run `npm install`"*
    *   `claude` 会识别这个指令，并自动在用户终端执行 `npm install`。
4.  **交互式安装**: 在需要选择（如选择 Docker 还是 Apple Container）时，`SKILL.md` 指导 AI 询问用户，根据用户的回答执行不同的分支逻辑。

**总结**: `/setup` 不是一个编译好的二进制程序，而是一份 **"写给 AI 看的安装脚本"**。Claude Code CLI 充当了执行器，一边阅读文档，一边并在用户的机器上执行命令，从而完成了复杂的环境配置、鉴权和构建过程。
