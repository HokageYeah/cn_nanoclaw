---
name: x-integration
description: NanoClaw 的 X (Twitter) 集成。发布推文、点赞、回复、转发和引用。用于设置、测试或故障排除 X 功能。触发词：“setup x”、“x integration”、“twitter”、“post tweet”、“tweet”。
---

# X (Twitter) 集成

通过 WhatsApp 进行 X 交互的浏览器自动化。

> **兼容性：** NanoClaw v1.0.0。目录结构可能会在未来版本中更改。

## 功能

| 动作           | 工具        | 描述           |
| -------------- | ----------- | -------------- |
| 发布 (Post)    | `x_post`    | 发布新推文     |
| 点赞 (Like)    | `x_like`    | 点赞任何推文   |
| 回复 (Reply)   | `x_reply`   | 回复推文       |
| 转发 (Retweet) | `x_retweet` | 无评论转发     |
| 引用 (Quote)   | `x_quote`   | 带评论引用推文 |

## 先决条件

在使用此技能之前，请确保：

1. **NanoClaw 已安装并运行** - WhatsApp 已连接，服务处于活动状态
2. **已安装依赖项**：
   ```bash
   npm ls playwright dotenv-cli || npm install playwright dotenv-cli
   ```
3. **在 `.env` 中配置了 `CHROME_PATH`**（如果 Chrome 不在默认位置）：
   ```bash
   # Find your Chrome path
   mdfind "kMDItemCFBundleIdentifier == 'com.google.Chrome'" 2>/dev/null | head -1
   # Add to .env
   CHROME_PATH=/path/to/Google Chrome.app/Contents/MacOS/Google Chrome
   ```

## 快速开始

```bash
# 1. Setup authentication (interactive)
npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/setup.ts
# Verify: data/x-auth.json should exist after successful login

# 2. Rebuild container to include skill
./container/build.sh
# Verify: Output shows "COPY .claude/skills/x-integration/agent.ts"

# 3. Rebuild host and restart service
npm run build
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
# Verify: launchctl list | grep nanoclaw shows PID and exit code 0
```

## 配置

### 环境变量

| 变量            | 默认值                                                         | 描述                                |
| --------------- | -------------------------------------------------------------- | ----------------------------------- |
| `CHROME_PATH`   | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` | Chrome 可执行文件路径               |
| `NANOCLAW_ROOT` | `process.cwd()`                                                | 项目根目录                          |
| `LOG_LEVEL`     | `info`                                                         | 日志级别 (debug, info, warn, error) |

在 `.env` 文件中设置（运行时通过 `dotenv-cli` 加载）：

```bash
# .env
CHROME_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome
```

### 配置文件

编辑 `lib/config.ts` 以修改默认值：

```typescript
export const config = {
    // Browser viewport
    viewport: { width: 1280, height: 800 },

    // Timeouts (milliseconds)
    timeouts: {
        navigation: 30000,    // Page navigation
        elementWait: 5000,    // Wait for element
        afterClick: 1000,     // Delay after click
        afterFill: 1000,      // Delay after form fill
        afterSubmit: 3000,    // Delay after submit
        pageLoad: 3000,       // Initial page load
    },

    // Tweet limits
    limits: {
        tweetMaxLength: 280,
    },
};
```

### 数据目录

相对于项目根目录的路径：

| 路径                      | 用途                          | Git  |
| ------------------------- | ----------------------------- | ---- |
| `data/x-browser-profile/` | 带有 X 会话的 Chrome 配置文件 | 忽略 |
| `data/x-auth.json`        | 身份验证状态标记              | 忽略 |
| `logs/nanoclaw.log`       | 服务日志（包含 X 操作日志）   | 忽略 |

## 架构

```
┌─────────────────────────────────────────────────────────────┐
│  Container (Linux VM)                                       │
│  └── agent.ts → MCP tool definitions (x_post, etc.)    │
│      └── Writes IPC request to /workspace/ipc/tasks/       │
└──────────────────────┬──────────────────────────────────────┘
                       │ IPC (file system)
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  Host (macOS)                                               │
│  └── src/index.ts → processTaskIpc()                       │
│      └── host.ts → handleXIpc()                         │
│          └── spawn subprocess → scripts/*.ts               │
│              └── Playwright → Chrome → X Website           │
└─────────────────────────────────────────────────────────────┘
```

### 为什么这样设计？

- **API 昂贵** - X 官方 API 发布推文需要付费订阅（$100+/月）
- **机器人浏览器被封锁** - X 检测并禁止无头浏览器和常见的自动化指纹
- **必须使用用户的真实浏览器** - 复用主机上用户的实际 Chrome 和真实浏览器指纹以避免检测
- **一次性授权** - 用户手动登录一次，会话保留在 Chrome 配置文件中以供将来使用

### 文件结构

```
.claude/skills/x-integration/
├── SKILL.md          # This documentation
├── host.ts           # Host-side IPC handler
├── agent.ts          # Container-side MCP tool definitions
├── lib/
│   ├── config.ts     # Centralized configuration
│   └── browser.ts    # Playwright utilities
└── scripts/
    ├── setup.ts      # Interactive login
    ├── post.ts       # Post tweet
    ├── like.ts       # Like tweet
    ├── reply.ts      # Reply to tweet
    ├── retweet.ts    # Retweet
    └── quote.ts      # Quote tweet
```

### 集成点

要将此技能集成到 NanoClaw，请进行以下修改：

---

**1. 主机端：`src/index.ts`**

在其他本地导入之后添加导入（查找 `import { loadJson, saveJson, acquirePidLock } from './utils.js';`）：
```typescript
import { handleXIpc } from '../.claude/skills/x-integration/host.js';
```

修改 `processTaskIpc` 函数的 switch 语句 default case：
```typescript
// Find:
default:
logger.warn({ type: data.type }, 'Unknown IPC task type');

// Replace with:
default:
const handled = await handleXIpc(data, sourceGroup, isMain, DATA_DIR);
if (!handled) {
    logger.warn({ type: data.type }, 'Unknown IPC task type');
}
```

---

**2. 容器端：`container/agent-runner/src/ipc-mcp.ts`**

在 `cron-parser` 导入之后添加导入：
```typescript
// @ts-ignore - Copied during Docker build from .claude/skills/x-integration/
import { createXTools } from './skills/x-integration/agent.js';
```

添加到工具数组的末尾（在结束 `]` 之前）：
```typescript
    ...createXTools({ groupFolder, isMain })
```

---

**3. 构建脚本：`container/build.sh`**

将构建上下文从 `container/` 更改为项目根目录（访问 `.claude/skills/` 所需）：
```bash
# Find:
container build -t "${IMAGE_NAME}:${TAG}" .

# Replace with:
cd "$SCRIPT_DIR/.."
container build -t "${IMAGE_NAME}:${TAG}" -f container/Dockerfile .
```

---

**4. Dockerfile: `container/Dockerfile`**

首先，更新构建上下文路径（从项目根目录访问 `.claude/skills/` 所需）：
```dockerfile
# Find:
COPY agent-runner/package*.json ./
...
COPY agent-runner/ ./

# Replace with:
COPY container/agent-runner/package*.json ./
...
COPY container/agent-runner/ ./
```

然后在 `COPY container/agent-runner/ ./` 之后和 `RUN npm run build` 之前添加 COPY 行：
```dockerfile
# Copy skill MCP tools
COPY .claude/skills/x-integration/agent.ts ./src/skills/x-integration/
```

## 设置

以下所有路径均相对于项目根目录 (`NANOCLAW_ROOT`)。

### 1. 检查 Chrome 路径

```bash
# Check if Chrome exists at configured path
cat .env | grep CHROME_PATH
ls -la "$(grep CHROME_PATH .env | cut -d= -f2)" 2>/dev/null || \
echo "Chrome not found - update CHROME_PATH in .env"
```

### 2. 运行身份验证

```bash
npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/setup.ts
```

这将打开 Chrome 进行手动 X 登录。会话保存到 `data/x-browser-profile/`。

**验证成功：**
```bash
cat data/x-auth.json  # Should show {"authenticated": true, ...}
```

### 3. 重建容器

```bash
./container/build.sh
```

**验证成功：**
```bash
./container/build.sh 2>&1 | grep -i "agent.ts"  # Should show COPY line
```

### 4. 重启服务

```bash
npm run build
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

**验证成功：**
```bash
launchctl list | grep nanoclaw  # Should show PID and exit code 0 or -
```

## 通过 WhatsApp 使用

将 `@Assistant` 替换为您配置的触发器名称（`.env` 中的 `ASSISTANT_NAME`）：

```
@Assistant post a tweet: Hello world!

@Assistant like this tweet https://x.com/user/status/123

@Assistant reply to https://x.com/user/status/123 with: Great post!

@Assistant retweet https://x.com/user/status/123

@Assistant quote https://x.com/user/status/123 with comment: Interesting
```

**注意：** 只有主群组可以使用 X 工具。其他群组将收到错误。

## 测试

脚本需要来自 `.env` 的环境变量。使用 `dotenv-cli` 加载它们：

### 检查身份验证状态

```bash
# Check if auth file exists and is valid
cat data/x-auth.json 2>/dev/null && echo "Auth configured" || echo "Auth not configured"

# Check if browser profile exists
ls -la data/x-browser-profile/ 2>/dev/null | head -5
```

### 重新验证（如果过期）

```bash
npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/setup.ts
```

### 测试发布（实际发布）

```bash
echo '{"content":"Test tweet - please ignore"}' | npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/post.ts
```

### 测试点赞

```bash
echo '{"tweetUrl":"https://x.com/user/status/123"}' | npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/like.ts
```

或者在运行前手动导出 `CHROME_PATH`：

```bash
export CHROME_PATH="/path/to/chrome"
echo '{"content":"Test"}' | npx tsx .claude/skills/x-integration/scripts/post.ts
```

## 故障排除

### 身份验证过期

```bash
npx dotenv -e .env -- npx tsx .claude/skills/x-integration/scripts/setup.ts
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

### 浏览器锁定文件

如果 Chrome 无法启动：

```bash
rm -f data/x-browser-profile/SingletonLock
rm -f data/x-browser-profile/SingletonSocket
rm -f data/x-browser-profile/SingletonCookie
```

### 检查日志

```bash
# Host logs (relative to project root)
grep -i "x_post\|x_like\|x_reply\|handleXIpc" logs/nanoclaw.log | tail -20

# Script errors
grep -i "error\|failed" logs/nanoclaw.log | tail -20
```

### 脚本超时

默认超时为 2 分钟（120秒）。在 `host.ts` 中增加：

```typescript
const timer = setTimeout(() => {
  proc.kill('SIGTERM');
  resolve({ success: false, message: 'Script timed out (120s)' });
}, 120000);  // ← Increase this value
```

### X UI 选择器更改

如果 X 更新了其 UI，脚本中的选择器可能会中断。当前选择器：

| 元素            | 选择器                               |
| --------------- | ------------------------------------ |
| Tweet input     | `[data-testid="tweetTextarea_0"]`    |
| Post button     | `[data-testid="tweetButtonInline"]`  |
| Reply button    | `[data-testid="reply"]`              |
| Like            | `[data-testid="like"]`               |
| Unlike          | `[data-testid="unlike"]`             |
| Retweet         | `[data-testid="retweet"]`            |
| Unretweet       | `[data-testid="unretweet"]`          |
| Confirm retweet | `[data-testid="retweetConfirm"]`     |
| Modal dialog    | `[role="dialog"][aria-modal="true"]` |
| Modal submit    | `[data-testid="tweetButton"]`        |

### 容器构建问题

如果在容器中找不到 MCP 工具：

```bash
# Verify build copies skill
./container/build.sh 2>&1 | grep -i skill

# Check container has the file
container run nanoclaw-agent ls -la /app/src/skills/
```

## 安全性

- `data/x-browser-profile/` - 包含 X 会话 cookie（在 `.gitignore` 中）
- `data/x-auth.json` - 身份验证状态标记（在 `.gitignore` 中）
- 只有主群组可以使用 X 工具（在 `agent.ts` 和 `host.ts` 中强制执行）
- 脚本作为具有受限环境的子进程运行
