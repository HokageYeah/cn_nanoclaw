---
name: add-telegram-swarm
description: 将 Agent Swarm (Teams) 支持添加到 Telegram。每个子 Agent 在群组中都有自己的机器人身份。需要先设置 Telegram 频道（使用 /add-telegram）。触发词：“agent swarm”、“agent teams telegram”、“telegram swarm”、“bot pool”。
---

# 将 Agent Swarm 添加到 Telegram

此技能将 Agent Teams (Swarm) 支持添加到现有的 Telegram 频道。团队中的每个子 Agent 在 Telegram 群组中都有自己的机器人身份，因此用户可以直观地区分哪个 Agent 正在发言。

**先决条件**：必须已通过 `/add-telegram` 技能设置了 Telegram。如果 `src/telegram.ts` 不存在或未配置 `TELEGRAM_BOT_TOKEN`，请告诉用户先运行 `/add-telegram`。

## 工作原理

- **主机器人 (Main Bot)** 接收消息并发送主 Agent 的响应（由 `/add-telegram` 设置）。
- **池机器人 (Pool Bots)** 仅用于发送——每个都获得一个 Grammy `Api` 实例（无轮询）。
- 当子 Agent 调用带有 `sender` 参数的 `send_message` 时，主机会分配一个池机器人并将其重命名以匹配发送者的角色。
- 消息在 Telegram 中显示为来自不同的机器人身份。

```
Subagent calls send_message(text: "Found 3 results", sender: "Researcher")
  → MCP writes IPC file with sender field
  → Host IPC watcher picks it up
  → Assigns pool bot #2 to "Researcher" (round-robin, stable per-group)
  → Renames pool bot #2 to "Researcher" via setMyName
  → Sends message via pool bot #2's Api instance
  → Appears in Telegram from "Researcher" bot
```

## 先决条件

### 1. 创建池机器人

告诉用户：

> 我需要您创建 3-5 个 Telegram 机器人作为 Agent 池。这些将被动态重命名以匹配 Agent 的角色。
>
> 1. 打开 Telegram 并搜索 `@BotFather`
> 2. 为每个机器人发送 `/newbot`：
>    - 给它们任何占位符名称（例如 "Bot 1", "Bot 2"）
>    - 用户名如 `myproject_swarm_1_bot`, `myproject_swarm_2_bot` 等
> 3. 复制所有令牌
> 4. 将所有机器人添加到您希望拥有 Agent 团队的 Telegram 群组中

等待用户提供令牌。

### 2. 为池机器人禁用群组隐私

告诉用户：

> **重要提示**：每个池机器人都需要禁用群组隐私，以便它可以在群组中发送消息。
>
> 对于 `@BotFather` 中的每个池机器人：
> 1. 发送 `/mybots` 并选择机器人
> 2. 转到 **Bot Settings (机器人设置)** > **Group Privacy (群组隐私)** > **Turn off (关闭)**
>
> 然后将所有池机器人添加到您的 Telegram 群组中。

## 实施

### 第 1 步：更新配置

读取 `src/config.ts` 并在其他 Telegram 导出附近添加机器人池配置：

```typescript
export const TELEGRAM_BOT_POOL = (process.env.TELEGRAM_BOT_POOL || '')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
```

### 第 2 步：将机器人池添加到 Telegram 模块

读取 `src/telegram.ts` 并添加以下内容：

1.  **更新导入** — 将 `Api` 添加到 Grammy 导入：

```typescript
import { Api, Bot } from 'grammy';
```

2.  **添加池状态** — 在现有的 `let bot` 声明之后：

```typescript
// Bot pool for agent teams: send-only Api instances (no polling)
const poolApis: Api[] = [];
// Maps "{groupFolder}:{senderName}" → pool Api index for stable assignment
const senderBotMap = new Map<string, number>();
let nextPoolIndex = 0;
```

3.  **添加池函数** — 将这些放在 `isTelegramConnected` 函数之前：

```typescript
/**
 * Initialize send-only Api instances for the bot pool.
 * Each pool bot can send messages but doesn't poll for updates.
 */
export async function initBotPool(tokens: string[]): Promise<void> {
  for (const token of tokens) {
    try {
      const api = new Api(token);
      const me = await api.getMe();
      poolApis.push(api);
      logger.info(
        { username: me.username, id: me.id, poolSize: poolApis.length },
        'Pool bot initialized',
      );
    } catch (err) {
      logger.error({ err }, 'Failed to initialize pool bot');
    }
  }
  if (poolApis.length > 0) {
    logger.info({ count: poolApis.length }, 'Telegram bot pool ready');
  }
}

/**
 * Send a message via a pool bot assigned to the given sender name.
 * Assigns bots round-robin on first use; subsequent messages from the
 * same sender in the same group always use the same bot.
 * On first assignment, renames the bot to match the sender's role.
 */
export async function sendPoolMessage(
  chatId: string,
  text: string,
  sender: string,
  groupFolder: string,
): Promise<void> {
  if (poolApis.length === 0) {
    // No pool bots — fall back to main bot
    await sendTelegramMessage(chatId, text);
    return;
  }

  const key = `${groupFolder}:${sender}`;
  let idx = senderBotMap.get(key);
  if (idx === undefined) {
    idx = nextPoolIndex % poolApis.length;
    nextPoolIndex++;
    senderBotMap.set(key, idx);
    // Rename the bot to match the sender's role, then wait for Telegram to propagate
    try {
      await poolApis[idx].setMyName(sender);
      await new Promise((r) => setTimeout(r, 2000));
      logger.info({ sender, groupFolder, poolIndex: idx }, 'Assigned and renamed pool bot');
    } catch (err) {
      logger.warn({ sender, err }, 'Failed to rename pool bot (sending anyway)');
    }
  }

  const api = poolApis[idx];
  try {
    const numericId = chatId.replace(/^tg:/, '');
    const MAX_LENGTH = 4096;
    if (text.length <= MAX_LENGTH) {
      await api.sendMessage(numericId, text);
    } else {
      for (let i = 0; i < text.length; i += MAX_LENGTH) {
        await api.sendMessage(numericId, text.slice(i, i + MAX_LENGTH));
      }
    }
    logger.info({ chatId, sender, poolIndex: idx, length: text.length }, 'Pool message sent');
  } catch (err) {
    logger.error({ chatId, sender, err }, 'Failed to send pool message');
  }
}
```

### 第 3 步：添加 sender 参数到 MCP 工具

读取 `container/agent-runner/src/ipc-mcp-stdio.ts` 并更新 `send_message` 工具以接受可选的 `sender` 参数：

将工具的 schema 从：
```typescript
{ text: z.string().describe('The message text to send') },
```

更改为：
```typescript
{
  text: z.string().describe('The message text to send'),
  sender: z.string().optional().describe('Your role/identity name (e.g. "Researcher"). When set, messages appear from a dedicated bot in Telegram.'),
},
```

并更新处理程序以将 `sender` 包含在 IPC 数据中：

```typescript
async (args) => {
    const data: Record<string, string | undefined> = {
      type: 'message',
      chatJid,
      text: args.text,
      sender: args.sender || undefined,
      groupFolder,
      timestamp: new Date().toISOString(),
    };

    writeIpcFile(MESSAGES_DIR, data);

    return { content: [{ type: 'text' as const, text: 'Message sent.' }] };
  },
```

### 第 4 步：更新主机 IPC 路由

读取 `src/index.ts` 并进行以下更改：

1.  **添加导入** — 将 `sendPoolMessage` 和 `initBotPool` 添加到 Telegram 导入，并将 `TELEGRAM_BOT_POOL` 添加到配置导入。

2.  **更新 IPC 消息路由** — 在 `startIpcWatcher` / `processIpcFiles` 函数中，找到发送 IPC 消息的位置：

```typescript
await sendMessage(
  data.chatJid,
  `${ASSISTANT_NAME}: ${data.text}`,
);
```

替换为：

```typescript
if (data.sender && data.chatJid.startsWith('tg:')) {
  await sendPoolMessage(
    data.chatJid,
    data.text,
    data.sender,
    sourceGroup,
  );
} else {
  // Telegram bots already show their name — skip prefix for tg: chats
  const prefix = data.chatJid.startsWith('tg:') ? '' : `${ASSISTANT_NAME}: `;
  await sendMessage(
    data.chatJid,
    `${prefix}${data.text}`,
  );
}
```

3.  **在 `main()` 中初始化池** — 在 `connectTelegram()` 调用之后，添加：

```typescript
if (TELEGRAM_BOT_POOL.length > 0) {
  await initBotPool(TELEGRAM_BOT_POOL);
}
```

### 第 5 步：更新 CLAUDE.md 文件

#### 5a. 添加全局消息格式规则

读取 `groups/global/CLAUDE.md` 并添加消息格式部分：

```markdown
## Message Formatting

NEVER use markdown. Only use WhatsApp/Telegram formatting:
- *single asterisks* for bold (NEVER **double asterisks**)
- _underscores_ for italic
- • bullet points
- ```triple backticks``` for code

No ## headings. No [links](url). No **double stars**.
```

#### 5b. 更新现有群组 CLAUDE.md 标题

在任何具有“WhatsApp Formatting”部分的群组 CLAUDE.md（例如 `groups/main/CLAUDE.md`）中，重命名标题以反映多频道支持：

```
## WhatsApp Formatting (and other messaging apps)
```

#### 5c. 将 Agent Teams 说明添加到 Telegram 群组

对于每个将使用 Agent Teams 的 Telegram 群组，创建或使用以下说明更新其 `groups/{folder}/CLAUDE.md`。先读取现有的 CLAUDE.md（或以 `groups/global/CLAUDE.md` 为基础）并添加 Agent Teams 部分：

```markdown
## Agent Teams

When creating a team to tackle a complex task, follow these rules:

### CRITICAL: Follow the user's prompt exactly

Create *exactly* the team the user asked for — same number of agents, same roles, same names. Do NOT add extra agents, rename roles, or use generic names like "Researcher 1". If the user says "a marine biologist, a physicist, and Alexander Hamilton", create exactly those three agents with those exact names.

### Team member instructions

Each team member MUST be instructed to:

1. *Share progress in the group* via `mcp__nanoclaw__send_message` with a `sender` parameter matching their exact role/character name (e.g., `sender: "Marine Biologist"` or `sender: "Alexander Hamilton"`). This makes their messages appear from a dedicated bot in the Telegram group.
2. *Also communicate with teammates* via `SendMessage` as normal for coordination.
3. Keep group messages *short* — 2-4 sentences max per message. Break longer content into multiple `send_message` calls. No walls of text.
4. Use the `sender` parameter consistently — always the same name so the bot identity stays stable.
5. NEVER use markdown formatting. Use ONLY WhatsApp/Telegram formatting: single *asterisks* for bold (NOT **double**), _underscores_ for italic, • for bullets, ```backticks``` for code. No markdown or ## headings, no [links](url), no **double asterisks**.

### Example team creation prompt

When creating a teammate, include instructions like:

\```
You are the Marine Biologist. When you have findings or updates for the user, send them to the group using mcp__nanoclaw__send_message with sender set to "Marine Biologist". Keep each message short (2-4 sentences max). Use emojis for strong reactions. ONLY use single *asterisks* for bold (never **double**), _underscores_ for italic, • for bullets. No markdown. Also communicate with teammates via SendMessage.
\```

### Lead agent behavior

As the lead agent who created the team:

- You do NOT need to react to or relay every teammate message. The user sees those directly from the teammate bots.
- Send your own messages only to comment, share thoughts, synthesize, or direct the team.
- When processing an internal update from a teammate that doesn't need a user-facing response, wrap your *entire* output in `<internal>` tags.
- Focus on high-level coordination and the final synthesis.
```

### 第 6 步：更新环境

将池令牌添加到 `.env`：

```bash
TELEGRAM_BOT_POOL=TOKEN1,TOKEN2,TOKEN3,...
```

**重要**：同步到所有需要的位置：

```bash
cp .env data/env/env
```

如果使用 launchd，还要将 `TELEGRAM_BOT_POOL` 添加到 launchd plist (`~/Library/LaunchAgents/com.nanoclaw.plist`) 的 `EnvironmentVariables` 字典中。

### 第 7 步：重建和重启

```bash
npm run build
./container/build.sh  # Required — MCP tool changed
launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist
launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist
```

必须使用 `unload/load`（而不仅仅是 `kickstart`），因为 plist 环境变量已更改。

### 第 8 步：测试

告诉用户：

> 在您的 Telegram 群组中发送一条消息，要求执行多 Agent 任务，例如：
> "Assemble a team of a researcher and a coder to build me a hello world app"
>
> 这里的 “team” 就是指 Agent Swarm (集群/团队)。
>
> 您应该看到：
> - 主 Agent（主机器人）确认并建立团队
> - 每个子 Agent 使用不同的机器人发送消息，并重命名为其角色
> - 每个 Agent 的消息简短且易于阅读
>
> 检查日志：`tail -f logs/nanoclaw.log | grep -i pool`

## 架构说明

- 池机器人使用 Grammy 的 `Api` 类——轻量级，无轮询，仅发送
- 机器人名称通过 `setMyName` 设置——更改对机器人是全局的，而不是针对特定聊天的
- `setMyName` 之后 2 秒的延迟允许 Telegram 在第一条消息之前传播名称更改
- 发送者→机器人映射在一个群组内是稳定的（键为 `{groupFolder}:{senderName}`）
- 映射在服务重启时重置——池机器人将被重新分配
- 如果池用完，机器人将被重复使用（循环覆盖）

## 故障排除

### 池机器人不发送消息

1. 验证令牌：`curl -s "https://api.telegram.org/botTOKEN/getMe"`
2. 检查池是否初始化：`grep "Pool bot" logs/nanoclaw.log`
3. 确保所有池机器人都是 Telegram 群组的成员
4. 检查每个池机器人是否禁用了群组隐私

### 机器人名称未更新

Telegram 在客户端缓存机器人名称。`setMyName` 之后 2 秒的延迟有帮助，但用户可能需要重启其 Telegram 客户端才能立即看到更新的名称。

### 子 Agent 不使用 send_message

检查群组的 `CLAUDE.md` 是否有 Agent Teams 说明。主 Agent 在创建队友时会读取此内容，并必须在每个队友的提示中包含 `send_message` + `sender` 说明。

## 移除

要在保留基本 Telegram 的同时移除 Agent Swarm 支持：

1. 从 `src/config.ts` 中移除 `TELEGRAM_BOT_POOL`
2. 从 `src/telegram.ts` 中移除池代码（`poolApis`, `senderBotMap`, `initBotPool`, `sendPoolMessage`）
3. 从 `src/index.ts` 的 IPC 处理程序中移除池路由（恢复为纯 `sendMessage`）
4. 从 `main()` 中移除 `initBotPool` 调用
5. 从 `container/agent-runner/src/ipc-mcp-stdio.ts` 的 MCP 工具中移除 `sender` 参数
6. 从群组 CLAUDE.md 文件中移除 Agent Teams 部分
7. 从 `.env`、`data/env/env` 和 launchd plist 中移除 `TELEGRAM_BOT_POOL`
8. 重建：`npm run build && ./container/build.sh && launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist && launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist`
