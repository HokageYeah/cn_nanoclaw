---
name: debug
description: 调试容器 Agent 问题。当出现故障、容器失败、身份验证问题或想要了解容器系统的工作原理时使用。涵盖日志、环境变量、挂载和常见问题。
---

# NanoClaw 容器调试

本指南涵盖了容器化 Agent 执行系统的调试。

## 架构概述

```
Host (macOS)                          Container (Linux VM)
─────────────────────────────────────────────────────────────
src/container-runner.ts               container/agent-runner/
    │                                      │
    │ spawns Apple Container               │ runs Claude Agent SDK
    │ with volume mounts                   │ with MCP servers
    │                                      │
    ├── data/env/env ──────────────> /workspace/env-dir/env
    ├── groups/{folder} ───────────> /workspace/group
    ├── data/ipc/{folder} ────────> /workspace/ipc
    ├── data/sessions/{folder}/.claude/ ──> /home/node/.claude/ (isolated per-group)
    └── (main only) project root ──> /workspace/project
```

**重要提示：** 容器以用户 `node` 运行，`HOME=/home/node`。会话文件必须挂载到 `/home/node/.claude/`（而不是 `/root/.claude/`）才能使会话恢复工作。

## 日志位置

| 日志             | 位置                                   | 内容                                 |
| ---------------- | -------------------------------------- | ------------------------------------ |
| **主应用日志**   | `logs/nanoclaw.log`                    | 主机端 WhatsApp、路由、容器生成      |
| **主应用错误**   | `logs/nanoclaw.error.log`              | 主机端错误                           |
| **容器运行日志** | `groups/{folder}/logs/container-*.log` | 每次运行：输入、挂载、stderr、stdout |
| **Claude 会话**  | `~/.claude/projects/`                  | Claude Code 会话历史                 |

## 启用调试日志

设置 `LOG_LEVEL=debug` 以获取详细输出：

```bash
# For development
LOG_LEVEL=debug npm run dev

# For launchd service, add to plist EnvironmentVariables:
<key>LOG_LEVEL</key>
<string>debug</string>
```

调试级别显示：
- 完整的挂载配置
- 容器命令参数
- 实时容器 stderr

## 常见问题

### 1. "Claude Code process exited with code 1"

**检查容器日志文件** `groups/{folder}/logs/container-*.log`

常见原因：

#### 缺少身份验证
```
Invalid API key · Please run /login
```
**修复：** 确保 `.env` 文件存在并且包含 OAuth 令牌或 API 密钥：
```bash
cat .env  # Should show one of:
# CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...  (subscription)
# ANTHROPIC_API_KEY=sk-ant-api03-...        (pay-per-use)
```

#### Root 用户限制
```
--dangerously-skip-permissions cannot be used with root/sudo privileges
```
**修复：** 容器必须以非 root 用户运行。检查 Dockerfile 是否有 `USER node`。

### 2. 环境变量未传递

**Apple Container 错误：** 使用 `-i`（交互式/管道 stdin）时，通过 `-e` 传递的环境变量会丢失。

**变通方法：** 系统仅从 `.env` 中提取身份验证变量（`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`）并将其挂载以在容器内获取。其他环境变量不会公开。

要验证环境变量是否到达容器：
```bash
echo '{}' | container run -i \
  --mount type=bind,source=$(pwd)/data/env,target=/workspace/env-dir,readonly \
  --entrypoint /bin/bash nanoclaw-agent:latest \
  -c 'export $(cat /workspace/env-dir/env | xargs); echo "OAuth: ${#CLAUDE_CODE_OAUTH_TOKEN} chars, API: ${#ANTHROPIC_API_KEY} chars"'
```

### 3. 挂载问题

**Apple Container 怪癖：**
- 仅挂载目录，不挂载单个文件
- `-v` 语法不支持 `:ro` 后缀 - 使用 `--mount` 进行只读：
  ```bash
  # Readonly: use --mount
  --mount "type=bind,source=/path,target=/container/path,readonly"

  # Read-write: use -v
  -v /path:/container/path
  ```

要检查容器内挂载了什么：
```bash
container run --rm --entrypoint /bin/bash nanoclaw-agent:latest -c 'ls -la /workspace/'
```

预期结构：
```
/workspace/
├── env-dir/env           # Environment file (CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY)
├── group/                # Current group folder (cwd)
├── project/              # Project root (main channel only)
├── global/               # Global CLAUDE.md (non-main only)
├── ipc/                  # Inter-process communication
│   ├── messages/         # Outgoing WhatsApp messages
│   ├── tasks/            # Scheduled task commands
│   ├── current_tasks.json    # Read-only: scheduled tasks visible to this group
│   └── available_groups.json # Read-only: WhatsApp groups for activation (main only)
└── extra/                # Additional custom mounts
```

### 4. 权限问题

容器以用户 `node` (uid 1000) 运行。检查所有权：
```bash
container run --rm --entrypoint /bin/bash nanoclaw-agent:latest -c '
  whoami
  ls -la /workspace/
  ls -la /app/
'
```

所有 `/workspace/` 和 `/app/` 都应归 `node` 所有。

### 5. 会话未恢复 / "Claude Code process exited with code 1"

如果会话没有恢复（每次都是新的会话 ID），或者 Claude Code 在恢复时以代码 1 退出：

**根本原因：** SDK 在 `$HOME/.claude/projects/` 查找会话。在容器内，`HOME=/home/node`，所以它查找 `/home/node/.claude/projects/`。

**检查挂载路径：**
```bash
# In container-runner.ts, verify mount is to /home/node/.claude/, NOT /root/.claude/
grep -A3 "Claude sessions" src/container-runner.ts
```

**验证会话是否可访问：**
```bash
container run --rm --entrypoint /bin/bash \
  -v ~/.claude:/home/node/.claude \
  nanoclaw-agent:latest -c '
echo "HOME=$HOME"
ls -la $HOME/.claude/projects/ 2>&1 | head -5
'
```

**修复：** 确保 `container-runner.ts` 挂载到 `/home/node/.claude/`：
```typescript
mounts.push({
  hostPath: claudeDir,
  containerPath: '/home/node/.claude',  // NOT /root/.claude
  readonly: false
});
```

### 6. MCP 服务器故障

如果 MCP 服务器无法启动，Agent 可能会退出。检查容器日志以获取 MCP 初始化错误。

## 手动容器测试

### 测试完整的 Agent 流程：
```bash
# Set up env file
mkdir -p data/env groups/test
cp .env data/env/env

# Run test query
echo '{"prompt":"What is 2+2?","groupFolder":"test","chatJid":"test@g.us","isMain":false}' | \
  container run -i \
  --mount "type=bind,source=$(pwd)/data/env,target=/workspace/env-dir,readonly" \
  -v $(pwd)/groups/test:/workspace/group \
  -v $(pwd)/data/ipc:/workspace/ipc \
  nanoclaw-agent:latest
```

### 直接测试 Claude Code：
```bash
container run --rm --entrypoint /bin/bash \
  --mount "type=bind,source=$(pwd)/data/env,target=/workspace/env-dir,readonly" \
  nanoclaw-agent:latest -c '
  export $(cat /workspace/env-dir/env | xargs)
  claude -p "Say hello" --dangerously-skip-permissions --allowedTools ""
'
```

### 容器内的交互式 shell：
```bash
container run --rm -it --entrypoint /bin/bash nanoclaw-agent:latest
```

## SDK 选项参考

agent-runner 使用这些 Claude Agent SDK 选项：

```typescript
query({
  prompt: input.prompt,
  options: {
    cwd: '/workspace/group',
    allowedTools: ['Bash', 'Read', 'Write', ...],
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,  // Required with bypassPermissions
    settingSources: ['project'],
    mcpServers: { ... }
  }
})
```

**重要提示：** 使用 `permissionMode: 'bypassPermissions'` 时必须设置 `allowDangerouslySkipPermissions: true`。否则，Claude Code 将以代码 1 退出。

## 更改后重建

```bash
# Rebuild main app
npm run build

# Rebuild container (use --no-cache for clean rebuild)
./container/build.sh

# Or force full rebuild
container builder prune -af
./container/build.sh
```

## 检查容器镜像

```bash
# List images
container images

# Check what's in the image
container run --rm --entrypoint /bin/bash nanoclaw-agent:latest -c '
  echo "=== Node version ==="
  node --version

  echo "=== Claude Code version ==="
  claude --version

  echo "=== Installed packages ==="
  ls /app/node_modules/
'
```

## 会话持久性

Claude 会话存储在每个群组的 `data/sessions/{group}/.claude/` 中，以实现安全性隔离。每个群组都有自己的会话目录，防止跨群组访问会话历史记录。

**关键：** 挂载路径必须匹配容器用户的 HOME 目录：
- 容器用户：`node`
- 容器 HOME：`/home/node`
- 挂载目标：`/home/node/.claude/`（不是 `/root/.claude/`）

要清除会话：

```bash
# Clear all sessions for all groups
rm -rf data/sessions/

# Clear sessions for a specific group
rm -rf data/sessions/{groupFolder}/.claude/

# Also clear the session ID from NanoClaw's tracking
echo '{}' > data/sessions.json
```

要验证会话恢复是否正常工作，请检查日志中跨消息的相同会话 ID：
```bash
grep "Session initialized" logs/nanoclaw.log | tail -5
# Should show the SAME session ID for consecutive messages in the same group
```

## IPC 调试

容器通过 `/workspace/ipc/` 中的文件与主机通信：

```bash
# Check pending messages
ls -la data/ipc/messages/

# Check pending task operations
ls -la data/ipc/tasks/

# Read a specific IPC file
cat data/ipc/messages/*.json

# Check available groups (main channel only)
cat data/ipc/main/available_groups.json

# Check current tasks snapshot
cat data/ipc/{groupFolder}/current_tasks.json
```

**IPC 文件类型：**
- `messages/*.json` - Agent 写入：传出的 WhatsApp 消息
- `tasks/*.json` - Agent 写入：任务操作（调度、暂停、恢复、取消、刷新群组）
- `current_tasks.json` - 主机写入：此群组可见的计划任务的只读快照
- `available_groups.json` - 主机写入：用于激活的 WhatsApp 群组只读列表（仅限主频道）

## 快速诊断脚本

运行此脚本以检查常见问题：

```bash
echo "=== Checking NanoClaw Container Setup ==="

echo -e "\n1. Authentication configured?"
[ -f .env ] && (grep -q "CLAUDE_CODE_OAUTH_TOKEN=sk-" .env || grep -q "ANTHROPIC_API_KEY=sk-" .env) && echo "OK" || echo "MISSING - add CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY to .env"

echo -e "\n2. Env file copied for container?"
[ -f data/env/env ] && echo "OK" || echo "MISSING - will be created on first run"

echo -e "\n3. Apple Container system running?"
container system status &>/dev/null && echo "OK" || echo "NOT RUNNING - NanoClaw should auto-start it; check logs"

echo -e "\n4. Container image exists?"
echo '{}' | container run -i --entrypoint /bin/echo nanoclaw-agent:latest "OK" 2>/dev/null || echo "MISSING - run ./container/build.sh"

echo -e "\n5. Session mount path correct?"
grep -q "/home/node/.claude" src/container-runner.ts 2>/dev/null && echo "OK" || echo "WRONG - should mount to /home/node/.claude/, not /root/.claude/"

echo -e "\n6. Groups directory?"
ls -la groups/ 2>/dev/null || echo "MISSING - run setup"

echo -e "\n7. Recent container logs?"
ls -t groups/*/logs/container-*.log 2>/dev/null | head -3 || echo "No container logs yet"

echo -e "\n8. Session continuity working?"
SESSIONS=$(grep "Session initialized" logs/nanoclaw.log 2>/dev/null | tail -5 | awk '{print $NF}' | sort -u | wc -l)
[ "$SESSIONS" -le 2 ] && echo "OK (recent sessions reusing IDs)" || echo "CHECK - multiple different session IDs, may indicate resumption issues"
```
