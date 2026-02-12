# NanoClaw 规范文档

一个通过 WhatsApp 访问的个人 Claude 助手，具有每个对话的持久内存、定时任务和电子邮件集成。

---

## 目录

1. [架构](#架构)
2. [文件夹结构](#文件夹结构)
3. [配置](#配置)
4. [内存系统](#内存系统)
5. [会话管理](#会话管理)
6. [消息流程](#消息流程)
7. [命令](#命令)
8. [定时任务](#定时任务)
9. [MCP 服务器](#mcp-服务器)
10. [部署](#部署)
11. [安全注意事项](#安全注意事项)

---

## 架构

```
┌─────────────────────────────────────────────────────────────────────┐
│                        主机（macOS）                                  │
│                  （主 Node.js 进程）                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────────┐                     ┌────────────────────┐        │
│  │  WhatsApp    │────────────────────▶│   SQLite 数据库    │        │
│  │  （baileys） │◀────────────────────│   （messages.db）  │        │
│  └──────────────┘   存储/发送        └─────────┬──────────┘        │
│                                                  │                   │
│         ┌────────────────────────────────────────┘                   │
│         │                                                            │
│         ▼                                                            │
│  ┌──────────────────┐    ┌──────────────────┐    ┌───────────────┐  │
│  │  消息循环        │    │  调度器循环      │    │  IPC 观察器   │  │
│  │  （轮询 SQLite） │    │  （检查任务）    │    │  （基于文件） │  │
│  └────────┬─────────┘    └────────┬─────────┘    └───────────────┘  │
│           │                       │                                  │
│           └───────────┬───────────┘                                  │
│                       │ 生成容器                                      │
│                       ▼                                              │
├─────────────────────────────────────────────────────────────────────┤
│                  Apple Container（Linux 虚拟机）                      │
├─────────────────────────────────────────────────────────────────────┤
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                    代理运行器                                 │   │
│  │                                                                │   │
│  │  工作目录：/workspace/group（从主机挂载）                      │   │
│  │  卷挂载：                                                      │   │
│  │    • groups/{name}/ → /workspace/group                        │   │
│  │    • groups/global/ → /workspace/global/（仅非主群组）          │   │
│  │    • data/sessions/{group}/.claude/ → /home/node/.claude/     │   │
│  │    • 附加目录 → /workspace/extra/*                            │   │
│  │                                                                │   │
│  │  工具（所有群组）：                                             │   │
│  │    • Bash（安全——在容器内沙箱化！）                            │   │
│  │    • Read、Write、Edit、Glob、Grep（文件操作）                 │   │
│  │    • WebSearch、WebFetch（互联网访问）                         │   │
│  │    • agent-browser（浏览器自动化）                             │   │
│  │    • mcp__nanoclaw__*（通过 IPC 的调度工具）                   │   │
│  │                                                                │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

### 技术栈

| 组件 | 技术 | 用途 |
|------|------|------|
| WhatsApp 连接 | Node.js（@whiskeysockets/baileys） | 连接 WhatsApp，发送/接收消息 |
| 消息存储 | SQLite（better-sqlite3） | 存储消息用于轮询 |
| 容器运行时 | Apple Container | 隔离的 Linux 虚拟机用于代理执行 |
| 代理 | @anthropic-ai/claude-agent-sdk（0.2.29） | 使用工具和 MCP 服务器运行 Claude |
| 浏览器自动化 | agent-browser + Chromium | 网络交互和屏幕截图 |
| 运行时 | Node.js 20+ | 用于路由和调度的 host 进程 |

---

## 文件夹结构

```
nanoclaw/
├── CLAUDE.md                      # Claude Code 的项目上下文
├── docs/
│   ├── SPEC.md                    # 本规范文档
│   ├── REQUIREMENTS.md            # 架构决策
│   └── SECURITY.md                # 安全模型
├── README.md                      # 用户文档
├── package.json                   # Node.js 依赖
├── tsconfig.json                  # TypeScript 配置
├── .mcp.json                      # MCP 服务器配置（参考）
├── .gitignore
│
├── src/
│   ├── index.ts                   # 主应用程序（WhatsApp + 路由 + 消息循环）
│   ├── config.ts                  # 配置常量
│   ├── types.ts                   # TypeScript 接口
│   ├── logger.ts                  # Pino 日志器设置
│   ├── db.ts                      # SQLite 数据库初始化和查询
│   ├── group-queue.ts             # 具有全局并发限制的每群组队列
│   ├── mount-security.ts          # 容器的挂载白名单验证
│   ├── whatsapp-auth.ts           # 独立 WhatsApp 认证
│   ├── task-scheduler.ts          # 到期时运行定时任务
│   └── container-runner.ts        # 在 Apple 容器中生成代理
│
├── container/
│   ├── Dockerfile                 # 容器镜像（作为 'node' 用户运行，包含 Claude Code CLI）
│   ├── build.sh                   # 容器镜像构建脚本
│   ├── agent-runner/              # 在容器内运行的代码
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts           # 入口点（查询循环、IPC 轮询、会话恢复）
│   │       └── ipc-mcp-stdio.ts   # 基于 stdio 的 MCP 服务器用于主机通信
│   └── skills/
│       └── agent-browser.md       # 浏览器自动化技能
│
├── dist/                          # 编译后的 JavaScript（git 忽略）
│
├── .claude/
│   └── skills/
│       ├── setup/SKILL.md              # /setup - 首次安装
│       ├── customize/SKILL.md          # /customize - 添加功能
│       ├── debug/SKILL.md              # /debug - 容器调试
│       ├── add-telegram/SKILL.md       # /add-telegram - Telegram 通道
│       ├── add-gmail/SKILL.md          # /add-gmail - Gmail 集成
│       ├── add-voice-transcription/    # /add-voice-transcription - Whisper
│       ├── x-integration/SKILL.md      # /x-integration - X/Twitter
│       ├── convert-to-docker/SKILL.md  # /convert-to-docker - Docker 运行时
│       └── add-parallel/SKILL.md       # /add-parallel - 并行代理
│
├── groups/
│   ├── CLAUDE.md                  # 全局内存（所有群组读取）
│   ├── main/                      # 自聊天（主控制通道）
│   │   ├── CLAUDE.md              # 主通道内存
│   │   └── logs/                  # 任务执行日志
│   └── {群组名称}/                # 每群组文件夹（注册时创建）
│       ├── CLAUDE.md              # 群组特定内存
│       ├── logs/                  # 该群组的任务日志
│       └── *.md                   # 代理创建的文件
│
├── store/                         # 本地数据（git 忽略）
│   ├── auth/                      # WhatsApp 认证状态
│   └── messages.db                # SQLite 数据库（消息、聊天、定时任务、任务运行日志、已注册群组、会话、路由器状态）
│
├── data/                          # 应用程序状态（git 忽略）
│   ├── sessions/                  # 每群组会话数据（带有 JSONL 转录的 .claude/ 目录）
│   ├── env/env                    # .env 的副本用于容器挂载
│   └── ipc/                       # 容器 IPC（消息/、任务/）
│
├── logs/                          # 运行时日志（git 忽略）
│   ├── nanoclaw.log               # 主机 stdout
│   └── nanoclaw.error.log         # 主机 stderr
│   # 注意：每个容器的日志在 groups/{folder}/logs/container-*.log 中
│
└── launchd/
    └── com.nanoclaw.plist         # macOS 服务配置
```

---

## 配置

配置常量在 `src/config.ts` 中：

```typescript
import path from 'path';

export const ASSISTANT_NAME = process.env.ASSISTANT_NAME || 'Andy';
export const POLL_INTERVAL = 2000;
export const SCHEDULER_POLL_INTERVAL = 60000;

// 路径必须是绝对的（容器挂载需要）
const PROJECT_ROOT = process.cwd();
export const STORE_DIR = path.resolve(PROJECT_ROOT, 'store');
export const GROUPS_DIR = path.resolve(PROJECT_ROOT, 'groups');
export const DATA_DIR = path.resolve(PROJECT_ROOT, 'data');

// 容器配置
export const CONTAINER_IMAGE = process.env.CONTAINER_IMAGE || 'nanoclaw-agent:latest';
export const CONTAINER_TIMEOUT = parseInt(process.env.CONTAINER_TIMEOUT || '1800000', 10); // 默认 30 分钟
export const IPC_POLL_INTERVAL = 1000;
export const IDLE_TIMEOUT = parseInt(process.env.IDLE_TIMEOUT || '1800000', 10); // 30 分钟 — 保持容器在最后一个结果后存活
export const MAX_CONCURRENT_CONTAINERS = Math.max(1, parseInt(process.env.MAX_CONCURRENT_CONTAINERS || '5', 10) || 5);

export const TRIGGER_PATTERN = new RegExp(`^@${ASSISTANT_NAME}\\b`, 'i');
```

**注意：** 路径必须是绝对的，以便 Apple Container 卷挂载正常工作。

### 容器配置

群组可以通过 `containerConfig` 在 SQLite `registered_groups` 表中挂载附加目录（存储在 `container_config` 列中的 JSON）。注册示例：

```typescript
registerGroup("1234567890@g.us", {
  name: "Dev Team",
  folder: "dev-team",
  trigger: "@Andy",
  added_at: new Date().toISOString(),
  containerConfig: {
    additionalMounts: [
      {
        hostPath: "~/projects/webapp",
        containerPath: "webapp",
        readonly: false,
      },
    ],
    timeout: 600000,
  },
});
```

附加挂载出现在容器内的 `/workspace/extra/{containerPath}`。

**Apple Container 挂载语法注意：** 读写挂载使用 `-v host:container`，但只读挂载需要 `--mount "type=bind,source=...,target=...,readonly"`（`:ro` 后缀不起作用）。

### Claude 认证

在项目根目录的 `.env` 文件中配置认证。两个选项：

**选项 1：Claude 订阅（OAuth 令牌）**
```bash
CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...
```
如果已登录 Claude Code，可以从 `~/.claude/.credentials.json` 中提取令牌。

**选项 2：按使用量付费 API 密钥**
```bash
ANTHROPIC_API_KEY=sk-ant-api03-...
```

只有认证变量（`CLAUDE_CODE_OAUTH_TOKEN` 和 `ANTHROPIC_API_KEY`）从 `.env` 中提取并写入 `data/env/env`，然后挂载到容器内的 `/workspace/env-dir/env` 并由入口点脚本获取。这确保了 `.env` 中的其他环境变量不会暴露给代理。这个变通方法是必要的，因为 Apple Container 在使用 `-i`（带有管道 stdin 的交互模式）时会丢失 `-e` 环境变量。

### 更改助手名称

设置 `ASSISTANT_NAME` 环境变量：

```bash
ASSISTANT_NAME=Bot npm start
```

或在 `src/config.ts` 中编辑默认值。这会更改：
- 触发词模式（消息必须以 `@YourName` 开头）
- 响应前缀（自动添加 `YourName:`）

### launchd 中的占位符值

具有 `{{PLACEHOLDER}}` 值的文件需要配置：
- `{{PROJECT_ROOT}}` — 你的 nanoclaw 安装的绝对路径
- `{{NODE_PATH}}` — node 二进制文件的路径（通过 `which node` 检测）
- `{{HOME}}` — 用户的主目录

---

## 内存系统

NanoClaw 使用基于 CLAUDE.md 文件的分层内存系统。

### 内存层次

| 级别 | 位置 | 由谁读取 | 由谁写入 | 目的 |
|------|------|----------|----------|------|
| **全局** | `groups/CLAUDE.md` | 所有群组 | 仅主群组 | 跨所有对话共享的首选项、事实、上下文 |
| **群组** | `groups/{name}/CLAUDE.md` | 该群组 | 该群组 | 群组特定的上下文、对话内存 |
| **文件** | `groups/{name}/*.md` | 该群组 | 该群组 | 在对话过程中创建的笔记、研究、文档 |

### 内存工作原理

1. **代理上下文加载**
   - 代理运行在 `cwd` 设置为 `groups/{group-name}/` 的情况下
   - 带有 `settingSources: ['project']` 的 Claude Agent SDK 自动加载：
     - `../CLAUDE.md`（父目录 = 全局内存）
     - `./CLAUDE.md`（当前目录 = 群组内存）

2. **写入内存**
   - 当用户说「记住这个」时，代理写入 `./CLAUDE.md`
   - 当用户说「全局记住这个」（仅主通道）时，代理写入 `../CLAUDE.md`
   - 代理可以在群组文件夹中创建文件如 `notes.md`、`research.md`

3. **主通道特权**
   - 只有「main」群组（自聊天）可以写入全局内存
   - main 可以管理已注册的群组并为任何群组安排任务
   - main 可以为任何群组配置附加目录挂载
   - 所有群组都有 Bash 访问权限（因为它在容器内运行，所以是安全的）

---

## 会话管理

会话实现对话连续性 — Claude 记住你谈论的内容。

### 会话如何工作

1. 每个群组有一个存储在 SQLite 中的会话 ID（`sessions` 表，按 `group_folder` 索引）
2. 会话 ID 传递给 Claude Agent SDK 的 `resume` 选项
3. Claude 继续对话，保留完整上下文
4. 会话转录存储在 `data/sessions/{group}/.claude/` 中的 JSONL 文件中

---

## 消息流程

### 传入消息流程

```
1. 用户发送 WhatsApp 消息
   │
   ▼
2. Baileys 通过 WhatsApp Web 协议接收消息
   │
   ▼
3. 消息存储在 SQLite 中（store/messages.db）
   │
   ▼
4. 消息循环轮询 SQLite（每 2 秒）
   │
   ▼
5. 路由器检查：
   ├── chat_jid 在已注册的群组中（SQLite）吗？→ 否：忽略
   └── 消息匹配触发词模式吗？→ 否：存储但不处理
   │
   ▼
6. 路由器追赶对话：
   ├── 获取自上次代理交互以来的所有消息
   ├── 用时间戳和发送者名称格式化
   └── 用完整对话上下文构建提示
   │
   ▼
7. 路由器调用 Claude Agent SDK：
   ├── cwd: groups/{group-name}/
   ├── prompt: 对话历史 + 当前消息
   ├── resume: session_id（用于连续性）
   └── mcpServers: nanoclaw（调度器）
   │
   ▼
8. Claude 处理消息：
   ├── 读取 CLAUDE.md 文件获取上下文
   └── 根据需要使用工具（搜索、电子邮件等）
   │
   ▼
9. 路由器用助手名称前缀响应并通过 WhatsApp 发送
   │
   ▼
10. 路由器更新最后代理时间戳并保存会话 ID
```

### 触发词匹配

消息必须以触发词模式开头（默认：`@Andy`）：
- `@Andy 今天天气怎么样？` → ✅ 触发 Claude
- `@andy 帮助我` → ✅ 触发（不区分大小写）
- `嘿 @Andy` → ❌ 被忽略（触发词不在开头）
- `怎么了？` → ❌ 被忽略（没有触发词）

### 对话追赶

当触发消息到达时，代理接收自上次该聊天中它的交互以来的所有消息。每条消息用时间戳和发送者名称格式化：

```
[1 月 31 日 下午 2:32] John：嘿大家，今晚吃披萨怎么样？
[1 月 31 日 下午 2:33] Sarah：我觉得可以
[1 月 31 日 下午 2:35] John：@Andy 你推荐什么配料？
```

这允许代理理解对话上下文，即使它没有被提及在每条消息中。

---

## 命令

### 任何群组中可用的命令

| 命令 | 示例 | 效果 |
|------|------|------|
| `@Assistant [消息]` | `@Andy 今天天气怎么样？` | 与 Claude 对话 |

### 仅主通道可用的命令

| 命令 | 示例 | 效果 |
|------|------|------|
| `@Assistant add group "名称"` | `@Andy add group "家庭群聊"` | 注册新群组 |
| `@Assistant remove group "名称"` | `@Andy remove group "工作团队"` | 取消注册群组 |
| `@Assistant list groups` | `@Andy list groups` | 显示已注册的群组 |
| `@Assistant remember [事实]` | `@Andy remember 我更喜欢深色模式` | 添加到全局内存 |

---

## 定时任务

NanoClaw 有一个内置调度器，它在其群组的上下文中作为完整代理运行任务。

### 调度如何工作

1. **群组上下文**：在群组中创建的任务使用该群组的工作目录和内存运行
2. **完整代理能力**：定时任务可以访问所有工具（WebSearch、文件操作等）
3. **可选消息传递**：任务可以使用 `send_message` 工具向其群组发送消息，或静默完成
4. **主通道特权**：主通道可以为任何群组安排任务并查看所有任务

### 调度类型

| 类型 | 值格式 | 示例 |
|------|--------|------|
| `cron` | Cron 表达式 | `0 9 * * 1`（每周一上午 9 点） |
| `interval` | 毫秒 | `3600000`（每小时） |
| `once` | ISO 时间戳 | `2024-12-25T09:00:00Z` |

### 创建任务

```
用户：@Andy 提醒我每周一上午 9 点回顾每周指标

Claude：[调用 mcp__nanoclaw__schedule_task]
        {
          "prompt": "发送提醒回顾每周指标。要鼓励！",
          "schedule_type": "cron",
          "schedule_value": "0 9 * * 1"
        }

Claude：完成！我会每周一上午 9 点提醒你。
```

### 一次性任务

```
用户：@Andy 今天下午 5 点，发送给我今天电子邮件的摘要

Claude：[调用 mcp__nanoclaw__schedule_task]
        {
          "prompt": "搜索今天的电子邮件，摘要重要的那些，并将摘要发送到群组。",
          "schedule_type": "once",
          "schedule_value": "2024-01-31T17:00:00Z"
        }
```

### 管理任务

从任何群组：
- `@Andy list my scheduled tasks` — 查看该群组的任务
- `@Andy pause task [id]` — 暂停任务
- `@Andy resume task [id]` — 恢复暂停的任务
- `@Andy cancel task [id]` — 删除任务

从主通道：
- `@Andy list all tasks` — 查看所有群组的任务
- `@Andy schedule task for "家庭群聊": [prompt]` — 为另一个群组安排任务

---

## MCP 服务器

### NanoClaw MCP（内置）

`nanoclaw` MCP 服务器是根据当前群组动态为每个代理调用创建的。

**可用工具：**

| 工具 | 目的 |
|------|------|
| `schedule_task` | 安排重复性或一次性任务 |
| `list_tasks` | 显示任务（该群组的任务，或所有任务如果是主群组） |
| `get_task` | 获取任务详情和运行历史 |
| `update_task` | 修改任务提示或调度 |
| `pause_task` | 暂停任务 |
| `resume_task` | 恢复任务 |
| `cancel_task` | 删除任务 |
| `send_message` | 向群组发送 WhatsApp 消息 |

---

## 部署

NanoClaw 作为单个 macOS launchd 服务运行。

### 启动序列

当 NanoClaw 启动时，它：
1. **确保 Apple Container 系统运行** — 自动启动它如果需要；从之前的运行中杀死孤立的 NanoClaw 容器
2. 初始化 SQLite 数据库（如果存在则从 JSON 文件迁移）
3. 从 SQLite 加载状态（已注册的群组、会话、路由器状态）
4. 连接到 WhatsApp（在 `connection.open` 时）：
   - 启动调度器循环
   - 启动容器消息的 IPC 观察器
   - 使用 `processGroupMessages` 设置每群组队列
   - 恢复关闭前未处理的消息
   - 启动消息轮询循环

### 服务：com.nanoclaw

**launchd/com.nanoclaw.plist：**
```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "...">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.nanoclaw</string>
    <key>ProgramArguments</key>
    <array>
        <string>{{NODE_PATH}}</string>
        <string>{{PROJECT_ROOT}}/dist/index.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string>{{PROJECT_ROOT}}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>{{HOME}}/.local/bin:/usr/local/bin:/usr/bin:/bin</string>
        <key>HOME</key>
        <string>{{HOME}}</string>
        <key>ASSISTANT_NAME</key>
        <string>Andy</string>
    </dict>
    <key>StandardOutPath</key>
    <string>{{PROJECT_ROOT}}/logs/nanoclaw.log</string>
    <key>StandardErrorPath</key>
    <string>{{PROJECT_ROOT}}/logs/nanoclaw.error.log</string>
</dict>
</plist>
```

### 管理服务

```bash
# 安装服务
cp launchd/com.nanoclaw.plist ~/Library/LaunchAgents/

# 启动服务
launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist

# 停止服务
launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist

# 检查状态
launchctl list | grep nanoclaw

# 查看日志
tail -f logs/nanoclaw.log
```

---

## 安全注意事项

### 容器隔离

所有代理在 Apple Container（轻量级 Linux 虚拟机）内运行，提供：
- **文件系统隔离**：代理只能访问挂载的目录
- **安全的 Bash 访问**：命令在容器内运行，而不是在你的 Mac 上
- **网络隔离**：如需要可按容器配置
- **进程隔离**：容器进程无法影响主机
- **非 root 用户**：容器以非特权 `node` 用户运行（uid 1000）

### 提示注入风险

WhatsApp 消息可能包含试图操纵 Claude 行为的恶意指令。

**缓解措施：**
- 容器隔离限制爆炸半径
- 仅处理已注册的群组
- 需要触发词（减少意外处理）
- 代理只能访问其群组的挂载目录
- main 可以按群组配置附加目录
- Claude 的内置安全训练

**建议：**
- 仅注册受信任的群组
- 仔细审查附加目录挂载
- 定期审查定时任务
- 监控日志中异常活动

### 凭证存储

| 凭证 | 存储位置 | 备注 |
|------|----------|------|
| Claude CLI 认证 | data/sessions/{group}/.claude/ | 每群组隔离，挂载到 /home/node/.claude/ |
| WhatsApp 会话 | store/auth/ | 自动创建，持久化约 20 天 |

### 文件权限

groups/ 文件夹包含个人内存，应受保护：
```bash
chmod 700 groups/
```

---

## 故障排除

### 常见问题

| 问题 | 原因 | 解决方案 |
|------|------|----------|
| 没有响应消息 | 服务未运行 | 检查 `launchctl list | grep nanoclaw` |
| 「Claude Code 进程退出，代码为 1」 | Apple Container 启动失败 | 检查日志；NanoClaw 自动启动容器系统但可能失败 |
| 「Claude Code 进程退出，代码为 1」 | 会话挂载路径错误 | 确保挂载到 `/home/node/.claude/` 而不是 `/root/.claude/` |
| 会话未继续 | 会话 ID 未保存 | 检查 SQLite：`sqlite3 store/messages.db "SELECT * FROM sessions"` |
| 会话未继续 | 挂载路径不匹配 | 容器用户是 `node`，HOME=/home/node；会话必须在 `/home/node/.claude/` |
| 「二维码过期」 | WhatsApp 会话过期 | 删除 store/auth/ 并重启 |
| 「没有注册的群组」 | 未添加群组 | 在 main 中使用 `@Andy add group "名称"` |

### 日志位置

- `logs/nanoclaw.log` — stdout
- `logs/nanoclaw.error.log` — stderr

### 调试模式

手动运行以获取详细输出：
```bash
npm run dev
# 或者
node dist/index.js
```
