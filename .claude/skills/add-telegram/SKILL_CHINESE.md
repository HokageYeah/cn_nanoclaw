---
name: add-telegram
description: 添加 Telegram 作为频道。可以完全替换 WhatsApp 或与之并存。也可以配置为仅控制频道（触发操作）或被动频道（仅接收通知）。
---

# 添加 Telegram 频道

此技能为 NanoClaw 添加 Telegram 支持。用户可以选择：

1.  **替换 WhatsApp** - 使用 Telegram 作为唯一的即时通讯频道
2.  **与 WhatsApp 并存** - 两个频道同时处于活动状态
3.  **控制频道** - Telegram 触发 Agent，但不接收所有输出
4.  **通知频道** - 接收输出，但触发功能有限

## 先决条件

### 1. 安装 Grammy

```bash
npm install grammy
```

Grammy 是一个现代的、TypeScript 优先的 Telegram 机器人框架。

### 2. 创建 Telegram 机器人

告诉用户：

> 我需要您创建一个 Telegram 机器人：
>
> 1. 打开 Telegram 并搜索 `@BotFather`
> 2. 发送 `/newbot` 并按照提示操作：
>    - 机器人名称：一些友好的名称（例如 "Andy Assistant"）
>    - 机器人用户名：必须以 "bot" 结尾（例如 "andy_ai_bot"）
> 3. 复制机器人令牌（看起来像 `123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11`）

等待用户提供令牌。

### 3. 获取聊天 ID (Chat ID)

告诉用户：

> 要注册聊天，您需要其聊天 ID。方法如下：
>
> **对于私聊（与机器人直接发消息）：**
> 1. 在 Telegram 中搜索您的机器人
> 2. 开始聊天并发送任何消息
> 3. 我会添加一个 `/chatid` 命令来帮您获取 ID
>
> **对于群聊：**
> 1. 将您的机器人添加到群组
> 2. 发送任何消息
> 3. 在群组中使用 `/chatid` 命令

### 4. 禁用群组隐私（对于群聊）

告诉用户：

> **群聊的重要提示**：默认情况下，群组中的 Telegram 机器人只会收到 @mention 机器人或命令的消息。要让机器人看到所有消息（`requiresTrigger: false` 或触发词检测所需）：
>
> 1. 打开 Telegram 并搜索 `@BotFather`
> 2. 发送 `/mybots` 并选择您的机器人
> 3. 转到 **Bot Settings (机器人设置)** > **Group Privacy (群组隐私)**
> 4. 选择 **Turn off (关闭)**
>
> 如果不这样做，机器人将只能看到直接 @mention 它的消息。

如果用户只希望通过 @mention 机器人进行基于触发器的响应，则此步骤是可选的。

## 要问的问题

在进行更改之前，请询问：

1.  **模式**：替换 WhatsApp 还是与之并存？
    - 如果替换：设置 `TELEGRAM_ONLY=true`
    - 如果并存：两者都将运行

2.  **聊天行为**：此聊天应响应所有消息还是仅在 @mention 时响应？
    - 主聊天：响应所有（设置 `requiresTrigger: false`）
    - 其他聊天：默认需要触发器（`requiresTrigger: true`）

## 实施

### 第 1 步：更新配置

读取 `src/config.ts` 并添加 Telegram 配置导出：

```typescript
export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
export const TELEGRAM_ONLY = process.env.TELEGRAM_ONLY === "true";
```

这些应与其他配置导出一起添加到顶部附近。

### 第 2 步：将 storeMessageDirect 添加到数据库

读取 `src/db.ts` 并添加此函数（将其放在 `storeMessage` 函数附近）：

```typescript
/**
 * Store a message directly (for non-WhatsApp channels that don't use Baileys proto).
 */
export function storeMessageDirect(msg: {
  id: string;
  chat_jid: string;
  sender: string;
  sender_name: string;
  content: string;
  timestamp: string;
  is_from_me: boolean;
}): void {
  db.prepare(
    `INSERT OR REPLACE INTO messages (id, chat_jid, sender, sender_name, content, timestamp, is_from_me) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    msg.id,
    msg.chat_jid,
    msg.sender,
    msg.sender_name,
    msg.content,
    msg.timestamp,
    msg.is_from_me ? 1 : 0,
  );
}
```

这使用了 `db.ts` 中现有的 `db` 实例。无需额外的导入。

### 第 3 步：创建 Telegram 模块

创建 `src/telegram.ts`。Telegram 模块是一个薄层，用于将传入的消息存储到数据库中。它**不**直接调用 Agent —— `src/index.ts` 中现有的 `startMessageLoop()` 会轮询所有已注册的群组 JID 并自动获取 Telegram 消息。

```typescript
import { Bot } from "grammy";
import {
  ASSISTANT_NAME,
  TRIGGER_PATTERN,
} from "./config.js";
import {
  getAllRegisteredGroups,
  storeChatMetadata,
  storeMessageDirect,
} from "./db.js";
import { logger } from "./logger.js";

let bot: Bot | null = null;

/** Store a placeholder message for non-text content (photos, voice, etc.) */
function storeNonTextMessage(ctx: any, placeholder: string): void {
  const chatId = `tg:${ctx.chat.id}`;
  const registeredGroups = getAllRegisteredGroups();
  if (!registeredGroups[chatId]) return;

  const timestamp = new Date(ctx.message.date * 1000).toISOString();
  const senderName =
    ctx.from?.first_name || ctx.from?.username || ctx.from?.id?.toString() || "Unknown";
  const caption = ctx.message.caption ? ` ${ctx.message.caption}` : "";

  storeChatMetadata(chatId, timestamp);
  storeMessageDirect({
    id: ctx.message.message_id.toString(),
    chat_jid: chatId,
    sender: ctx.from?.id?.toString() || "",
    sender_name: senderName,
    content: `${placeholder}${caption}`,
    timestamp,
    is_from_me: false,
  });
}

export async function connectTelegram(botToken: string): Promise<void> {
  bot = new Bot(botToken);

  // Command to get chat ID (useful for registration)
  bot.command("chatid", (ctx) => {
    const chatId = ctx.chat.id;
    const chatType = ctx.chat.type;
    const chatName =
      chatType === "private"
        ? ctx.from?.first_name || "Private"
        : (ctx.chat as any).title || "Unknown";

    ctx.reply(
      `Chat ID: \`tg:${chatId}\`\nName: ${chatName}\nType: ${chatType}`,
      { parse_mode: "Markdown" },
    );
  });

  // Command to check bot status
  bot.command("ping", (ctx) => {
    ctx.reply(`${ASSISTANT_NAME} is online.`);
  });

  bot.on("message:text", async (ctx) => {
    // Skip commands
    if (ctx.message.text.startsWith("/")) return;

    const chatId = `tg:${ctx.chat.id}`;
    let content = ctx.message.text;
    const timestamp = new Date(ctx.message.date * 1000).toISOString();
    const senderName =
      ctx.from?.first_name ||
      ctx.from?.username ||
      ctx.from?.id.toString() ||
      "Unknown";
    const sender = ctx.from?.id.toString() || "";
    const msgId = ctx.message.message_id.toString();

    // Determine chat name
    const chatName =
      ctx.chat.type === "private"
      ? senderName
      : (ctx.chat as any).title || chatId;

    // Translate Telegram @bot_username mentions into TRIGGER_PATTERN format.
    // Telegram @mentions (e.g., @andy_ai_bot) won't match TRIGGER_PATTERN
    // (e.g., ^@Andy\b), so we prepend the trigger when the bot is @mentioned.
    const botUsername = ctx.me?.username?.toLowerCase();
    if (botUsername) {
      const entities = ctx.message.entities || [];
      const isBotMentioned = entities.some((entity) => {
        if (entity.type === "mention") {
          const mentionText = content
            .substring(entity.offset, entity.offset + entity.length)
            .toLowerCase();
          return mentionText === `@${botUsername}`;
        }
        return false;
      });
      if (isBotMentioned && !TRIGGER_PATTERN.test(content)) {
        content = `@${ASSISTANT_NAME} ${content}`;
      }
    }

    // Store chat metadata for discovery
    storeChatMetadata(chatId, timestamp, chatName);

    // Check if this chat is registered
    const registeredGroups = getAllRegisteredGroups();
    const group = registeredGroups[chatId];

    if (!group) {
      logger.debug(
        { chatId, chatName },
        "Message from unregistered Telegram chat",
      );
      return;
    }

    // Store message — startMessageLoop() will pick it up
    storeMessageDirect({
      id: msgId,
      chat_jid: chatId,
      sender,
      sender_name: senderName,
      content,
      timestamp,
      is_from_me: false,
    });

    logger.info(
      { chatId, chatName, sender: senderName },
      "Telegram message stored",
    );
  });

  // Handle non-text messages with placeholders so the agent knows something was sent
  bot.on("message:photo", (ctx) => storeNonTextMessage(ctx, "[Photo]"));
  bot.on("message:video", (ctx) => storeNonTextMessage(ctx, "[Video]"));
  bot.on("message:voice", (ctx) => storeNonTextMessage(ctx, "[Voice message]"));
  bot.on("message:audio", (ctx) => storeNonTextMessage(ctx, "[Audio]"));
  bot.on("message:document", (ctx) => {
    const name = ctx.message.document?.file_name || "file";
    storeNonTextMessage(ctx, `[Document: ${name}]`);
  });
  bot.on("message:sticker", (ctx) => {
    const emoji = ctx.message.sticker?.emoji || "";
    storeNonTextMessage(ctx, `[Sticker ${emoji}]`);
  });
  bot.on("message:location", (ctx) => storeNonTextMessage(ctx, "[Location]"));
  bot.on("message:contact", (ctx) => storeNonTextMessage(ctx, "[Contact]"));

  // Handle errors gracefully
  bot.catch((err) => {
    logger.error({ err: err.message }, "Telegram bot error");
  });

  // Start polling
  bot.start({
    onStart: (botInfo) => {
      logger.info(
        { username: botInfo.username, id: botInfo.id },
        "Telegram bot connected",
      );
      console.log(`\n  Telegram bot: @${botInfo.username}`);
      console.log(
        `  Send /chatid to the bot to get a chat's registration ID\n`,
      );
    },
  });
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
): Promise<void> {
  if (!bot) {
    logger.warn("Telegram bot not initialized");
    return;
  }

  try {
    const numericId = chatId.replace(/^tg:/, "");

    // Telegram has a 4096 character limit per message — split if needed
    const MAX_LENGTH = 4096;
    if (text.length <= MAX_LENGTH) {
      await bot.api.sendMessage(numericId, text);
    } else {
      for (let i = 0; i < text.length; i += MAX_LENGTH) {
        await bot.api.sendMessage(numericId, text.slice(i, i + MAX_LENGTH));
      }
    }
    logger.info({ chatId, length: text.length }, "Telegram message sent");
  } catch (err) {
    logger.error({ chatId, err }, "Failed to send Telegram message");
  }
}

export async function setTelegramTyping(chatId: string): Promise<void> {
  if (!bot) return;
  try {
    const numericId = chatId.replace(/^tg:/, "");
    await bot.api.sendChatAction(numericId, "typing");
  } catch (err) {
    logger.debug({ chatId, err }, "Failed to send Telegram typing indicator");
  }
}

export function isTelegramConnected(): boolean {
  return bot !== null;
}

export function stopTelegram(): void {
  if (bot) {
    bot.stop();
    bot = null;
    logger.info("Telegram bot stopped");
  }
}
```

与 WhatsApp 消息处理的主要区别：
- 没有 `onMessage` 回调 —— 消息被存储到数据库，现有的消息循环会提取它们
- 注册检查直接使用 `db.ts` 中的 `getAllRegisteredGroups()`
- 触发匹配由 `startMessageLoop()` / `processGroupMessages()` 处理，而不是 Telegram 模块

### 第 4 步：更新主应用程序

修改 `src/index.ts`：

1.  **添加导入**到顶部：

```typescript
import {
  connectTelegram,
  sendTelegramMessage,
  setTelegramTyping,
  stopTelegram,
} from "./telegram.js";
import { TELEGRAM_BOT_TOKEN, TELEGRAM_ONLY } from "./config.js";
```

2.  **更新 `sendMessage` 函数**以路由 Telegram 消息。找到 `sendMessage` 函数，并在 WhatsApp 路径之前添加 `tg:` 前缀检查：

```typescript
async function sendMessage(jid: string, text: string): Promise<void> {
  // Route Telegram messages directly (no outgoing queue needed)
  if (jid.startsWith("tg:")) {
    await sendTelegramMessage(jid, text);
    return;
  }

  // WhatsApp path (with outgoing queue for reconnection)
  if (!waConnected) {
    outgoingQueue.push({ jid, text });
    logger.info({ jid, length: text.length, queueSize: outgoingQueue.length }, 'WA disconnected, message queued');
    return;
  }
  try {
    await sock.sendMessage(jid, { text });
    logger.info({ jid, length: text.length }, 'Message sent');
  } catch (err) {
    outgoingQueue.push({ jid, text });
    logger.warn({ jid, err, queueSize: outgoingQueue.length }, 'Failed to send, message queued');
  }
}
```

3.  **更新 `setTyping` 函数**以路由 Telegram 输入指示器：

```typescript
async function setTyping(jid: string, isTyping: boolean): Promise<void> {
  if (jid.startsWith("tg:")) {
    if (isTyping) await setTelegramTyping(jid);
    return;
  }
  try {
    await sock.sendPresenceUpdate(isTyping ? 'composing' : 'paused', jid);
  } catch (err) {
    logger.debug({ jid, err }, 'Failed to update typing status');
  }
}
```

4.  **更新 `main()` 函数**。在 `connectWhatsApp()` 之前添加 Telegram 启动，并将 WhatsApp 包装在 `TELEGRAM_ONLY` 检查中：

```typescript
async function main(): Promise<void> {
  ensureContainerSystemRunning();
  initDatabase();
  logger.info('Database initialized');
  loadState();

  // Graceful shutdown handlers
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received');
    stopTelegram();
    await queue.shutdown(10000);
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Start Telegram bot if configured (independent of WhatsApp)
  const hasTelegram = !!TELEGRAM_BOT_TOKEN;
  if (hasTelegram) {
    await connectTelegram(TELEGRAM_BOT_TOKEN);
  }

  if (!TELEGRAM_ONLY) {
    await connectWhatsApp();
  } else {
    // Telegram-only mode: start all services that WhatsApp's connection.open normally starts
    startSchedulerLoop({
      registeredGroups: () => registeredGroups,
      getSessions: () => sessions,
      queue,
      onProcess: (groupJid, proc, containerName, groupFolder) =>
        queue.registerProcess(groupJid, proc, containerName, groupFolder),
      sendMessage,
      assistantName: ASSISTANT_NAME,
    });
    startIpcWatcher();
    queue.setProcessMessagesFn(processGroupMessages);
    recoverPendingMessages();
    startMessageLoop();
    logger.info(
      `NanoClaw running (Telegram-only, trigger: @${ASSISTANT_NAME})`,
    );
  }
}
```

注意：与 WhatsApp 并存运行时，`connectWhatsApp()` 中的 `connection.open` 处理程序已经启动了调度器、IPC 观察器、队列和消息循环 —— 无需重复。

5.  **更新 `getAvailableGroups` 函数**以包含 Telegram 聊天。当前的过滤器只显示 WhatsApp 群组 (`@g.us`)。更新它以包含 `tg:` 聊天，以便 Agent 可以通过 IPC 发现并注册 Telegram 聊天：

```typescript
function getAvailableGroups(): AvailableGroup[] {
  const chats = getAllChats();
  const registeredJids = new Set(Object.keys(registeredGroups));

  return chats
    .filter((c) => c.jid !== '__group_sync__' && (c.jid.endsWith('@g.us') || c.jid.startsWith('tg:')))
    .map((c) => ({
      jid: c.jid,
      name: c.name,
      lastActivity: c.last_message_time,
      isRegistered: registeredJids.has(c.jid),
    }));
}
```

### 第 5 步：更新环境

在 `.env` 中添加：

```bash
TELEGRAM_BOT_TOKEN=YOUR_BOT_TOKEN_HERE

# Optional: Set to "true" to disable WhatsApp entirely
# TELEGRAM_ONLY=true
```

**重要**：修改 `.env` 后，同步到容器环境：

```bash
cp .env data/env/env
```

容器从 `data/env/env` 读取环境变量，而不是直接从 `.env` 读取。

### 第 6 步：注册 Telegram 聊天

在安装并启动机器人后，告诉用户：

> 1. 发送 `/chatid` 给您的机器人（在私聊或群聊中）
> 2. 复制聊天 ID（例如 `tg:123456789` 或 `tg:-1001234567890`）
> 3. 我将为您注册它

注册使用了 `src/index.ts` 中的 `registerGroup()` 函数，该函数写入 SQLite 并创建群组文件夹结构。像这样调用它（或添加一个一次性脚本）：

```typescript
// For private chat (main group):
registerGroup("tg:123456789", {
  name: "Personal",
  folder: "main",
  trigger: `@${ASSISTANT_NAME}`,
  added_at: new Date().toISOString(),
  requiresTrigger: false, // main group responds to all messages
});

// For group chat (note negative ID for Telegram groups):
registerGroup("tg:-1001234567890", {
  name: "My Telegram Group",
  folder: "telegram-group",
  trigger: `@${ASSISTANT_NAME}`,
  added_at: new Date().toISOString(),
  requiresTrigger: true, // only respond when triggered
});
```

`RegisteredGroup` 类型需要一个 `trigger` 字符串字段和一个可选的 `requiresTrigger` 布尔值（默认为 `true`）。将应该响应所有消息的聊天（如主群组）设置为 `requiresTrigger: false`。

或者，如果 Agent 已经在主群组中运行，它可以通过 `register_group` 任务类型通过 IPC 注册新群组。

### 第 7 步：构建和重启

```bash
npm run build
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

或者对于 systemd：

```bash
npm run build
systemctl --user restart nanoclaw
```

### 第 8 步：测试

告诉用户：

> 发送消息到您注册的 Telegram 聊天：
> - 对于主聊天：任何消息都可以
> - 对于非主聊天：`@Andy hello` 或 @mention 机器人
>
> 检查日志：`tail -f logs/nanoclaw.log`

## 完全替换 WhatsApp

如果用户想要仅 Telegram 模式：

1. 在 `.env` 中设置 `TELEGRAM_ONLY=true`
2. 运行 `cp .env data/env/env` 以同步到容器
3. WhatsApp 连接代码将自动跳过
4. 所有服务（调度器、IPC 观察器、队列、消息循环）独立启动
5. （可选）移除 `@whiskeysockets/baileys` 依赖项（但保留它也无害）

## 功能

### 聊天 ID 格式

- **WhatsApp**: `120363336345536173@g.us` (群组) 或 `1234567890@s.whatsapp.net` (私聊)
- **Telegram**: `tg:123456789` (正数为私聊) 或 `tg:-1001234567890` (负数为群组)

### 触发选项

机器人在以下情况下响应：
1. 聊天在注册时设置了 `requiresTrigger: false`（例如，主群组）
2. 机器人在 Telegram 中被 @mention（自动转换为 TRIGGER_PATTERN）
3. 消息直接匹配 TRIGGER_PATTERN（例如，以 @Andy 开头）

Telegram @mentions（例如 `@andy_ai_bot`）会自动转换：如果机器人被 @mention 且消息尚未匹配 TRIGGER_PATTERN，则在存储之前预置触发前缀。这确保了 @mention 机器人总是触发响应。

**群组隐私**：机器人必须在 BotFather 中禁用群组隐私才能看到群组中的非 @mention 消息。请参阅先决条件第 4 步。

### 命令

- `/chatid` - 获取注册用的聊天 ID
- `/ping` - 检查机器人是否在线

## 故障排除

### 机器人无响应

检查：
1. `TELEGRAM_BOT_TOKEN` 已在 `.env` 中设置 **并且** 已同步到 `data/env/env`
2. 聊天已在 SQLite 中注册（检查方法：`sqlite3 store/messages.db "SELECT * FROM registered_groups WHERE jid LIKE 'tg:%'"`）
3. 对于非主聊天：消息包含触发模式
4. 服务正在运行：`launchctl list | grep nanoclaw`

### 机器人仅在群组中响应 @mentions

机器人启用了群组隐私（默认）。它只能看到 @mention 它或命令的消息。解决方法：
1. 在 Telegram 中打开 `@BotFather`
2. `/mybots` > 选择机器人 > **Bot Settings (机器人设置)** > **Group Privacy (群组隐私)** > **Turn off (关闭)**
3. 将机器人从群组中移除并重新添加（更改生效所需）

### 获取聊天 ID

如果 `/chatid` 不起作用：
- 验证机器人令牌是否有效：`curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe"`
- 检查机器人是否已启动：`tail -f logs/nanoclaw.log`

### 服务冲突

如果在 launchd 服务活动时运行 `npm run dev`：
```bash
launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist
npm run dev
# When done testing:
launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist
```

## Agent Swarms (团队)

完成 Telegram 设置后，询问用户：

> 您想添加 Agent Swarm 支持吗？没有它，Agent Teams 仍然可以工作——它们只是在后台运行。有了 Swarm 支持，每个子 Agent 都会作为 Telegram 群组中的不同机器人出现，因此您可以看到谁在说什么，并进行交互式团队会话。

如果他们说是，请调用 `/add-telegram-swarm` 技能。

## 移除

要移除 Telegram 集成：

1. 删除 `src/telegram.ts`
2. 从 `src/index.ts` 中移除 Telegram 导入
3. 从 `sendMessage()` 和 `setTyping()` 函数中移除 `sendTelegramMessage` / `setTelegramTyping` 路由
4. 从 `main()` 中移除 `connectTelegram()` / `stopTelegram()` 调用
5. 从 `main()` 中移除 `TELEGRAM_ONLY` 条件
6. 恢复 `getAvailableGroups()` 过滤器，使其仅包含 `@g.us` 聊天
7. 从 `src/db.ts` 中移除 `storeMessageDirect`
8. 从 `src/config.ts` 中移除 Telegram 配置 (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_ONLY`)
9. 从 SQLite 中移除 Telegram 注册：`sqlite3 store/messages.db "DELETE FROM registered_groups WHERE jid LIKE 'tg:%'"`
10. 卸载：`npm uninstall grammy`
11. 重建：`npm run build && launchctl kickstart -k gui/$(id -u)/com.nanoclaw`
