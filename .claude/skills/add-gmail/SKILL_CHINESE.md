---
name: add-gmail
description: 为 NanoClaw 添加 Gmail 集成。可以配置为工具（仅当从 WhatsApp 触发时，Agent 才能读取/发送邮件）或完整的频道（邮件可以触发 Agent，安排任务并接收回复）。引导完成 GCP OAuth 设置并实施集成。
---

# 添加 Gmail 集成

此技能为 NanoClaw 添加 Gmail 功能。可以配置为两种模式：

1.  **工具模式 (Tool Mode)** - Agent 可以读取/发送邮件，但仅当从 WhatsApp 触发时（例如，“@Andy 检查我的邮件”或“@Andy 发送邮件给...”）。
2.  **频道模式 (Channel Mode)** - 邮件可以触发 Agent，安排任务，并接收邮件回复。

## 初始问题

询问用户：

> 您希望如何将 Gmail 与 NanoClaw 一起使用？
>
> **选项 1：工具模式 (Tool Mode)**
> - Agent 可以在您要求时读取和发送邮件
> - 仅从 WhatsApp 触发（例如，“@Andy 检查我的邮件”或“@Andy 发送邮件给...”）
> - 设置较简单，无需邮件轮询
>
> **选项 2：频道模式 (Channel Mode)**
> - 包含工具模式的所有功能，加上：
> - 发送到特定地址/标签的邮件会触发 Agent
> - Agent 通过邮件回复（而不是 WhatsApp）
> - 可以通过邮件安排任务
> - 需要邮件轮询基础设施

保存他们的选择并继续进行相应的部分。

---

## 先决条件（两种模式都需要）

### 1. 检查现有的 Gmail 设置

首先，检查 Gmail 是否已经配置：

```bash
ls -la ~/.gmail-mcp/ 2>/dev/null || echo "No Gmail config found"
```

如果存在 `credentials.json`，请跳至下方的“验证 Gmail 访问权限”。

### 2. 创建 Gmail 配置目录

```bash
mkdir -p ~/.gmail-mcp
```

### 3. GCP 项目设置

**需要用户操作**

告诉用户：

> 我需要您设置 Google Cloud OAuth 凭据。我会一步步指导您：
>
> 1. 在浏览器中打开 https://console.cloud.google.com
> 2. 创建一个新项目（或选择现有的）- 点击顶部的项目下拉菜单

等待用户确认，然后继续：

> 3. 现在启用 Gmail API：
>    - 在左侧边栏中，转到 **APIs & Services (API 和服务) → Library (库)**
>    - 搜索 "Gmail API"
>    - 点击它，然后点击 **Enable (启用)**

等待用户确认，然后继续：

> 4. 现在创建 OAuth 凭据：
>    - 转到 **APIs & Services (API 和服务) → Credentials (凭据)**（在左侧边栏中）
>    - 点击顶部的 **+ CREATE CREDENTIALS (+ 创建凭据)**
>    - 选择 **OAuth client ID (OAuth 客户端 ID)**
>    - 如果提示配置同意屏幕，选择 "External" (外部)，填写应用名称（例如 "NanoClaw"）、您的邮箱并保存
>    - 对于应用类型，选择 **Desktop app (桌面应用)**
>    - 随便起个名字（例如 "NanoClaw Gmail"）
>    - 点击 **Create (创建)**

等待用户确认，然后继续：

> 5. 下载凭据：
>    - 点击弹出窗口上的 **DOWNLOAD JSON (下载 JSON)**（或在凭据列表中找到它并点击下载图标）
>    - 将其保存为 `gcp-oauth.keys.json`
>
> 您把文件保存在哪里了？（请给我完整路径，或者直接把文件内容粘贴在这里）

如果用户提供路径，复制它：

```bash
cp "/path/user/provided/gcp-oauth.keys.json" ~/.gmail-mcp/gcp-oauth.keys.json
```

如果用户粘贴 JSON 内容，直接写入：

```bash
cat > ~/.gmail-mcp/gcp-oauth.keys.json << 'EOF'
{在此处粘贴 JSON}
EOF
```

验证文件是否为有效的 JSON：

```bash
cat ~/.gmail-mcp/gcp-oauth.keys.json | head -5
```

### 4. OAuth 授权

**需要用户操作**

告诉用户：

> 我将运行 Gmail 授权。浏览器窗口将打开，要求您登录 Google 并授予访问权限。
>
> **重要提示：** 如果您看到应用未经验证的警告，请点击 "Advanced" (高级)，然后点击 "Go to [应用名称] (unsafe)" (转到 [应用名称] (不安全)) - 对于个人 OAuth 应用，这是正常的。

运行授权：

```bash
npx -y @gongrzhe/server-gmail-autoauth-mcp auth
```

如果不起作用（某些版本没有 auth 子命令），运行它并让它提示：

```bash
timeout 60 npx -y @gongrzhe/server-gmail-autoauth-mcp || true
```

告诉用户：
> 在浏览器中完成授权。完成后窗口应自动关闭。授权完成后请告诉我。

### 5. 验证 Gmail 访问权限

检查凭据是否已保存：

```bash
if [ -f ~/.gmail-mcp/credentials.json ]; then
  echo "Gmail authorization successful!"
  ls -la ~/.gmail-mcp/
else
  echo "ERROR: credentials.json not found - authorization may have failed"
fi
```

通过列出标签来测试连接（快速健全性检查）：

```bash
echo '{"method": "tools/list"}' | timeout 10 npx -y @gongrzhe/server-gmail-autoauth-mcp 2>/dev/null | head -20 || echo "MCP responded (check output above)"
```

如果一切正常，请继续执行实施。

---

## 工具模式实施 (Tool Mode Implementation)

对于工具模式，将 Gmail MCP 集成到 Agent 运行器中。直接执行这些更改。

### 第 1 步：将 Gmail MCP 添加到 Agent 运行器

读取 `container/agent-runner/src/index.ts` 并在 `query()` 调用中找到 `mcpServers` 配置。

将 `gmail` 添加到 `mcpServers` 对象：

```typescript
gmail: { command: 'npx', args: ['-y', '@gongrzhe/server-gmail-autoauth-mcp'] }
```

找到 `allowedTools` 数组并添加 Gmail 工具：

```typescript
'mcp__gmail__*'
```

结果应如下所示：

```typescript
mcpServers: {
  nanoclaw: ipcMcp,
  gmail: { command: 'npx', args: ['-y', '@gongrzhe/server-gmail-autoauth-mcp'] }
},
allowedTools: [
  'Bash',
  'Read', 'Write', 'Edit', 'Glob', 'Grep',
  'WebSearch', 'WebFetch',
  'mcp__nanoclaw__*',
  'mcp__gmail__*'
],
```

### 第 2 步：在容器中挂载 Gmail 凭据

读取 `src/container-runner.ts` 并找到 `buildVolumeMounts` 函数。

添加此挂载块（在 `.claude` 挂载之后是一个好位置）：

```typescript
// Gmail credentials directory
const gmailDir = path.join(homeDir, '.gmail-mcp');
if (fs.existsSync(gmailDir)) {
  mounts.push({
    hostPath: gmailDir,
    containerPath: '/home/node/.gmail-mcp',
    readonly: false  // MCP may need to refresh tokens
  });
}
```

### 第 3 步：更新群组记忆

追加到 `groups/CLAUDE.md`（全局记忆文件）：

```markdown

## Email (Gmail)

You have access to Gmail via MCP tools:
- `mcp__gmail__search_emails` - Search emails with query
- `mcp__gmail__get_email` - Get full email content by ID
- `mcp__gmail__send_email` - Send an email
- `mcp__gmail__draft_email` - Create a draft
- `mcp__gmail__list_labels` - List available labels

Example: "Check my unread emails from today" or "Send an email to john@example.com about the meeting"
```

同时将相同部分追加到 `groups/main/CLAUDE.md`。

### 第 4 步：重建并重启

运行这些命令：

```bash
cd container && ./build.sh
```

等待容器构建完成，然后：

```bash
cd .. && npm run build
```

等待 TypeScript 编译，然后重启服务：

```bash
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

检查它是否已启动：

```bash
sleep 2 && launchctl list | grep nanoclaw
```

### 第 5 步：测试 Gmail 集成

告诉用户：

> Gmail集成已设置完成！请在您的 WhatsApp 主频道发送此消息进行测试：
>
> `@Andy check my recent emails`
>
> 或者：
>
> `@Andy list my Gmail labels`

观察日志是否有任何错误：

```bash
tail -f logs/nanoclaw.log
```

---

## 频道模式实施 (Channel Mode Implementation)

频道模式包括工具模式的所有内容，加上邮件轮询和路由。

### 频道模式的额外问题

询问用户：

> 邮件应该如何触发 Agent？
>
> **选项 A：特定标签 (Specific Label)**
> - 创建一个 Gmail 标签（例如 "NanoClaw"）
> - 带有此标签的邮件会触发 Agent
> - 您手动标记邮件或设置 Gmail 过滤器
>
> **选项 B：邮件地址模式 (Email Address Pattern)**
> - 发送到特定地址模式的邮件（例如 andy+task@gmail.com）
> - 使用 Gmail 的加号地址功能
>
> **选项 C：主题前缀 (Subject Prefix)**
> - 主题以关键字开头的邮件（例如 "[Andy]"）
> - 任何人都可以通过使用前缀触发 Agent

还要问：

> 邮件对话应该如何分组？
>
> **选项 A：按邮件线程 (Per Email Thread)**
> - 每个邮件线程都有自己的对话上下文
> - Agent 记住线程历史
>
> **选项 B：按发件人 (Per Sender)**
> - 来自同一发件人的所有邮件共享上下文
> - Agent 记住与该人的所有互动
>
> **选项 C：单一上下文 (Single Context)**
> - 所有邮件共享主群组上下文
> - 就像主频道的额外输入一样

保存他们的选择以进行实施。

### 第 1 步：首先完成工具模式

在继续之前完成上面的所有工具模式步骤。通过让用户测试 `@Andy check my recent emails` 来验证 Gmail 工具是否工作。

### 第 2 步：添加邮件轮询配置

读取 `src/types.ts` 并添加此接口：

```typescript
export interface EmailChannelConfig {
  enabled: boolean;
  triggerMode: 'label' | 'address' | 'subject';
  triggerValue: string;  // Label name, address pattern, or subject prefix
  contextMode: 'thread' | 'sender' | 'single';
  pollIntervalMs: number;
  replyPrefix?: string;  // Optional prefix for replies
}
```

读取 `src/config.ts` 并添加此配置（根据用户之前的回答自定义值）：

```typescript
export const EMAIL_CHANNEL: EmailChannelConfig = {
  enabled: true,
  triggerMode: 'label',  // or 'address' or 'subject'
  triggerValue: 'NanoClaw',  // the label name, address pattern, or prefix
  contextMode: 'thread',
  pollIntervalMs: 60000,  // Check every minute
  replyPrefix: '[Andy] '
};
```

### 第 3 步：添加邮件状态跟踪

读取 `src/db.ts` 并添加这些函数来跟踪已处理的邮件：

```typescript
// Track processed emails to avoid duplicates
export function initEmailTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS processed_emails (
      message_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      subject TEXT,
      processed_at TEXT NOT NULL,
      response_sent INTEGER DEFAULT 0
    )
  `);
}

export function isEmailProcessed(messageId: string): boolean {
  const row = db.prepare('SELECT 1 FROM processed_emails WHERE message_id = ?').get(messageId);
  return !!row;
}

export function markEmailProcessed(messageId: string, threadId: string, sender: string, subject: string): void {
  db.prepare(`
    INSERT OR REPLACE INTO processed_emails (message_id, thread_id, sender, subject, processed_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(messageId, threadId, sender, subject, new Date().toISOString());
}

export function markEmailResponded(messageId: string): void {
  db.prepare('UPDATE processed_emails SET response_sent = 1 WHERE message_id = ?').run(messageId);
}
```

还要在 `src/db.ts` 中找到 `initDatabase()` 函数，并添加对 `initEmailTable()` 的调用。

### 第 4 步：创建邮件频道模块

创建新文件 `src/email-channel.ts`，内容如下：

```typescript
import { EMAIL_CHANNEL } from './config.js';
import { isEmailProcessed, markEmailProcessed, markEmailResponded } from './db.js';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: { target: 'pino-pretty', options: { colorize: true } }
});

interface EmailMessage {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  body: string;
  date: string;
}

// Gmail MCP client functions (call via subprocess or import the MCP directly)
// These would invoke the Gmail MCP tools

export async function checkForNewEmails(): Promise<EmailMessage[]> {
  // Build query based on trigger mode
  let query: string;
  switch (EMAIL_CHANNEL.triggerMode) {
    case 'label':
      query = `label:${EMAIL_CHANNEL.triggerValue} is:unread`;
      break;
    case 'address':
      query = `to:${EMAIL_CHANNEL.triggerValue} is:unread`;
      break;
    case 'subject':
      query = `subject:${EMAIL_CHANNEL.triggerValue} is:unread`;
      break;
  }

  // This requires calling Gmail MCP's search_emails tool
  // Implementation depends on how you want to invoke MCP from Node
  // Option 1: Use @anthropic-ai/claude-agent-sdk with just gmail MCP
  // Option 2: Run npx gmail MCP as subprocess and parse output
  // Option 3: Import gmail-autoauth-mcp directly

  // Placeholder - implement based on preference
  return [];
}

export async function sendEmailReply(
  threadId: string,
  to: string,
  subject: string,
  body: string
): Promise<void> {
  // Call Gmail MCP's send_email tool with in_reply_to for threading
  // Prefix subject with replyPrefix if configured
  const replySubject = subject.startsWith('Re:')
    ? subject
    : `Re: ${subject}`;

  const prefixedBody = EMAIL_CHANNEL.replyPrefix
    ? `${EMAIL_CHANNEL.replyPrefix}${body}`
    : body;

  // Implementation: invoke Gmail MCP send_email
}

export function getContextKey(email: EmailMessage): string {
  switch (EMAIL_CHANNEL.contextMode) {
    case 'thread':
      return `email-thread-${email.threadId}`;
    case 'sender':
      return `email-sender-${email.from.toLowerCase()}`;
    case 'single':
      return 'email-main';
  }
}
```

### 第 5 步：将邮件轮询添加到主循环

读取 `src/index.ts` 并添加邮件轮询基础设施。首先，在顶部添加这些导入：

```typescript
import { checkForNewEmails, sendEmailReply, getContextKey } from './email-channel.js';
import { EMAIL_CHANNEL } from './config.js';
import { isEmailProcessed, markEmailProcessed, markEmailResponded } from './db.js';

async function startEmailLoop(): Promise<void> {
  if (!EMAIL_CHANNEL.enabled) {
    logger.info('Email channel disabled');
    return;
  }

  logger.info(`Email channel running (trigger: ${EMAIL_CHANNEL.triggerMode}:${EMAIL_CHANNEL.triggerValue})`);

  while (true) {
    try {
      const emails = await checkForNewEmails();

      for (const email of emails) {
        if (isEmailProcessed(email.id)) continue;

        logger.info({ from: email.from, subject: email.subject }, 'Processing email');
        markEmailProcessed(email.id, email.threadId, email.from, email.subject);

        // Determine which group/context to use
        const contextKey = getContextKey(email);

        // Build prompt with email content
        const prompt = `<email>
<from>${email.from}</from>
<subject>${email.subject}</subject>
<body>${email.body}</body>
</email>

Respond to this email. Your response will be sent as an email reply.`;

        // Run agent with email context
        // You'll need to create a registered group for email or use a special handler
        const response = await runEmailAgent(contextKey, prompt, email);

        if (response) {
          await sendEmailReply(email.threadId, email.from, email.subject, response);
          markEmailResponded(email.id);
          logger.info({ to: email.from }, 'Email reply sent');
        }
      }
    } catch (err) {
      logger.error({ err }, 'Error in email loop');
    }

    await new Promise(resolve => setTimeout(resolve, EMAIL_CHANNEL.pollIntervalMs));
  }
}
```

然后找到 `connectWhatsApp` 函数，并在 `startMessageLoop()` 之后添加 `startEmailLoop()` 调用：

```typescript
// In the connection === 'open' block, after startMessageLoop():
startEmailLoop();
```

### 第 6 步：实施邮件 Agent 运行器

将此函数添加到 `src/index.ts`（如果愿意，也可以创建单独的 `src/email-agent.ts`）：

```typescript
async function runEmailAgent(
  contextKey: string,
  prompt: string,
  email: EmailMessage
): Promise<string | null> {
  // Email uses either:
  // 1. A dedicated "email" group folder
  // 2. Or dynamic folders per thread/sender

  const groupFolder = EMAIL_CHANNEL.contextMode === 'single'
    ? 'main'  // Use main group context
    : `email/${contextKey}`;  // Isolated email context

  // Ensure folder exists
  const groupDir = path.join(GROUPS_DIR, groupFolder);
  fs.mkdirSync(groupDir, { recursive: true });

  // Create minimal registered group for email
  const emailGroup: RegisteredGroup = {
    name: contextKey,
    folder: groupFolder,
    trigger: '',  // No trigger for email
    added_at: new Date().toISOString()
  };

  // Use existing runContainerAgent
  const output = await runContainerAgent(emailGroup, {
    prompt,
    sessionId: sessions[groupFolder],
    groupFolder,
    chatJid: `email:${email.from}`,  // Use email: prefix for JID
    isMain: false,
    isScheduledTask: false
  });

  if (output.newSessionId) {
    sessions[groupFolder] = output.newSessionId;
    saveJson(path.join(DATA_DIR, 'sessions.json'), sessions);
  }

  return output.status === 'success' ? output.result : null;
}
```

### 第 7 步：更新 IPC 以获取邮件回复（可选）

如果您希望 Agent 能够在会话中主动发送邮件，请读取 `container/agent-runner/src/ipc-mcp.ts` 并添加此工具：

```typescript
// Add to the MCP tools
{
  name: 'send_email_reply',
  description: 'Send an email reply in the current thread',
  inputSchema: {
    type: 'object',
    properties: {
      body: { type: 'string', description: 'Email body content' }
    },
    required: ['body']
  }
}
```

然后在 `src/index.ts` 的 `processTaskIpc` 函数中添加处理，或者为邮件操作创建一个新的 IPC 处理程序。

### 第 8 步：创建邮件群组记忆

创建邮件群组目录和记忆文件：

```bash
mkdir -p groups/email
```

写入 `groups/email/CLAUDE.md`：

```markdown
# Email Channel

You are responding to emails. Your responses will be sent as email replies.

## Guidelines

- Be professional and clear
- Keep responses concise but complete
- Use proper email formatting (greetings, sign-off)
- If the email requires action you can't take, explain what the user should do

## Context

Each email thread or sender (depending on configuration) has its own conversation history.
```

### 第 9 步：重建和测试

重建容器（必需，因为 agent-runner 已更改）：

```bash
cd container && ./build.sh
```

等待构建完成，然后编译 TypeScript：

```bash
cd .. && npm run build
```

重启服务：

```bash
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

验证它是否已启动，并检查邮件频道启动消息：

```bash
sleep 3 && tail -20 logs/nanoclaw.log | grep -i email
```

告诉用户：

> 邮件频道现已激活！通过发送符合您触发条件的邮件进行测试：
> - **标签模式：** 将 "${triggerValue}" 标签应用到任何邮件
> - **地址模式：** 发送邮件到 ${triggerValue}
> - **主题模式：** 发送主题以 "${triggerValue}" 开头的邮件
>
> Agent 应该在一分钟内处理并发送回复。

监控测试：

```bash
tail -f logs/nanoclaw.log | grep -E "(email|Email)"
```

---

## 故障排除

### Gmail MCP 无响应
```bash
# Test Gmail MCP directly
npx -y @gongrzhe/server-gmail-autoauth-mcp
```

### OAuth 令牌过期
```bash
# Re-authorize
rm ~/.gmail-mcp/credentials.json
npx -y @gongrzhe/server-gmail-autoauth-mcp
```

### 未检测到邮件
- 检查触发配置是否与您的测试邮件匹配
- 验证标签是否存在（针对标签模式）
- 检查 `processed_emails` 表中是否包含已处理的邮件

### 容器无法访问 Gmail
- 验证 `~/.gmail-mcp` 是否已挂载到容器中
- 检查容器日志：`cat groups/main/logs/container-*.log | tail -50`

---

## 移除 Gmail 集成

要完全移除 Gmail：

1. 从 `container/agent-runner/src/index.ts` 中移除：
   - 从 `mcpServers` 中删除 `gmail`
   - 从 `allowedTools` 中移除 `mcp__gmail__*`

2. 从 `src/container-runner.ts` 中移除：
   - 删除 `~/.gmail-mcp` 挂载块

3. 从 `src/index.ts` 中移除（仅限频道模式）：
   - 删除 `startEmailLoop()` 调用
   - 删除与邮件相关的导入

4. 删除 `src/email-channel.ts`（如果已创建）

5. 从 `groups/*/CLAUDE.md` 中移除 Gmail 部分

6. 重建：
   ```bash
   cd container && ./build.sh && cd ..
   npm run build
   launchctl kickstart -k gui/$(id -u)/com.nanoclaw
   ```
