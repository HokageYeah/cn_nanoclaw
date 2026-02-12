---
name: add-voice-transcription
description: 使用 OpenAI 的 Whisper API 为 NanoClaw 添加语音消息转录功能。自动转录 WhatsApp 语音笔记，以便 Agent 可以阅读和回复它们。
---

# 添加语音消息转录

此技能使用 OpenAI 的 Whisper API 添加自动语音消息转录功能。当用户在 WhatsApp 中发送语音笔记时，它们将被转录，Agent 可以阅读并回复内容。

**UX 说明**：当向用户提问时，首选使用 `AskUserQuestion` 工具，而不是仅仅输出文本。这与 Claude 的内置问答系统集成，可提供更好的体验。

## 先决条件

**需要用户操作**

**使用 AskUserQuestion 工具**来展示此内容：

> 您需要一个 OpenAI API 密钥用于 Whisper 转录。
>
> 在此处获取：https://platform.openai.com/api-keys
>
> 成本：每分钟音频约 0.006 美元（每条典型的 30 秒语音笔记约 0.003 美元）
>
> 一旦您有了 API 密钥，我们将安全地配置它。

在继续之前等待用户确认他们拥有 API 密钥。

---

## 实施

### 第 1 步：添加 OpenAI 依赖项

读取 `package.json` 并将 `openai` 包添加到依赖项中：

```json
"dependencies": {
  ...existing dependencies...
  "openai": "^4.77.0"
}
```

然后安装它。**重要提示：** OpenAI SDK 需要 Zod v3 作为可选的对等依赖项，但 NanoClaw 使用 Zod v4。这种冲突是必然的，所以始终使用 `--legacy-peer-deps`：

```bash
npm install --legacy-peer-deps
```

### 第 2 步：创建转录配置

创建转录设置的配置文件（不包含 API 密钥）：

写入 `.transcription.config.json`：

```json
{
  "provider": "openai",
  "openai": {
    "apiKey": "",
    "model": "whisper-1"
  },
  "enabled": true,
  "fallbackMessage": "[Voice Message - transcription unavailable]"
}
```

将此文件添加到 `.gitignore` 以防止提交 API 密钥：

```bash
echo ".transcription.config.json" >> .gitignore
```

**使用 AskUserQuestion 工具**进行确认：

> 我已在项目根目录创建了 `.transcription.config.json`。您需要手动将您的 OpenAI API 密钥添加到其中：
>
> 1. 打开 `.transcription.config.json`
> 2. 将空的 `"apiKey": ""` 替换为您的密钥：`"apiKey": "sk-proj-..."`
> 3. 保存文件
>
> 当您添加完成后请告诉我。

等待用户确认。

### 第 3 步：创建转录模块

创建 `src/transcription.ts`：

```typescript
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { WAMessage, WASocket } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

// Get __dirname equivalent in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configuration interface
interface TranscriptionConfig {
  provider: string;
  openai?: {
    apiKey: string;
    model: string;
  };
  enabled: boolean;
  fallbackMessage: string;
}

// Load configuration
function loadConfig(): TranscriptionConfig {
  const configPath = path.join(__dirname, '../.transcription.config.json');
  try {
    const configData = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(configData);
  } catch (err) {
    console.error('Failed to load transcription config:', err);
    return {
      provider: 'openai',
      enabled: false,
      fallbackMessage: '[Voice Message - transcription unavailable]'
    };
  }
}

// Transcribe audio using OpenAI Whisper API
async function transcribeWithOpenAI(audioBuffer: Buffer, config: TranscriptionConfig): Promise<string | null> {
  if (!config.openai?.apiKey || config.openai.apiKey === '') {
    console.warn('OpenAI API key not configured');
    return null;
  }

  try {
    // Dynamic import of openai
    const openaiModule = await import('openai');
    const OpenAI = openaiModule.default;
    const toFile = openaiModule.toFile;

    const openai = new OpenAI({
      apiKey: config.openai.apiKey
    });

    // Use OpenAI's toFile helper to create a proper file upload
    const file = await toFile(audioBuffer, 'voice.ogg', {
      type: 'audio/ogg'
    });

    // Call Whisper API
    const transcription = await openai.audio.transcriptions.create({
      file: file,
      model: config.openai.model || 'whisper-1',
      response_format: 'text'
    });

    // Type assertion needed: OpenAI SDK types response_format='text' as Transcription object,
    // but it actually returns a plain string when response_format is 'text'
    return transcription as unknown as string;
  } catch (err) {
    console.error('OpenAI transcription failed:', err);
    return null;
  }
}

// Main transcription function
export async function transcribeAudioMessage(
  msg: WAMessage,
  sock: WASocket
): Promise<string | null> {
  const config = loadConfig();

  // Check if transcription is enabled
  if (!config.enabled) {
    console.log('Transcription disabled in config');
    return config.fallbackMessage;
  }

  try {
    // Download the audio message
    const buffer = await downloadMediaMessage(
      msg,
      'buffer',
      {},
      {
        logger: console as any,
        reuploadRequest: sock.updateMediaMessage
      }
    ) as Buffer;

    if (!buffer || buffer.length === 0) {
      console.error('Failed to download audio message');
      return config.fallbackMessage;
    }

    console.log(`Downloaded audio message: ${buffer.length} bytes`);

    // Transcribe based on provider
    let transcript: string | null = null;

    switch (config.provider) {
      case 'openai':
        transcript = await transcribeWithOpenAI(buffer, config);
        break;
      default:
        console.error(`Unknown transcription provider: ${config.provider}`);
        return config.fallbackMessage;
    }

    if (!transcript) {
      return config.fallbackMessage;
    }

    return transcript.trim();
  } catch (err) {
    console.error('Transcription error:', err);
    return config.fallbackMessage;
  }
}

// Helper to check if a message is a voice note
export function isVoiceMessage(msg: WAMessage): boolean {
  return msg.message?.audioMessage?.ptt === true;
}
```

### 第 4 步：更新数据库以处理转录内容

读取 `src/db.ts` 并找到 `storeMessage` 函数。更新其签名和实现以接受转录内容：

将函数签名从：
```typescript
export function storeMessage(msg: proto.IWebMessageInfo, chatJid: string, isFromMe: boolean, pushName?: string): void
```

更改为：
```typescript
export function storeMessage(msg: proto.IWebMessageInfo, chatJid: string, isFromMe: boolean, pushName?: string, transcribedContent?: string): void
```

更新内容提取以使用转录内容（如果提供）：

```typescript
const content = transcribedContent ||
  msg.message?.conversation ||
  msg.message?.extendedTextMessage?.text ||
  msg.message?.imageMessage?.caption ||
  msg.message?.videoMessage?.caption ||
  (msg.message?.audioMessage?.ptt ? '[Voice Message]' : '') ||
  '';
```

### 第 5 步：将转录集成到消息处理程序中

**注意：** 语音消息会对已注册群组中的所有消息进行转录，无论触发词如何。这是因为：
1. 语音笔记不容易包含触发词
2. 用户期望语音笔记与文本消息的工作方式相同
3. 转录的内容存储在数据库中作为上下文，即使它没有触发 Agent

读取 `src/index.ts` 并找到 `sock.ev.on('messages.upsert', ...)` 事件处理程序。

将回调从同步更改为异步：

```typescript
sock.ev.on('messages.upsert', async ({ messages }) => {
```

在存储消息的循环内，添加语音消息检测和转录：

```typescript
// Only store full message content for registered groups
if (registeredGroups[chatJid]) {
  // Check if this is a voice message
  if (msg.message.audioMessage?.ptt) {
    try {
      // Import transcription module
      const { transcribeAudioMessage } = await import('./transcription.js');
      const transcript = await transcribeAudioMessage(msg, sock);

      if (transcript) {
        // Store with transcribed content
        storeMessage(msg, chatJid, msg.key.fromMe || false, msg.pushName || undefined, `[Voice: ${transcript}]`);
        logger.info({ chatJid, length: transcript.length }, 'Transcribed voice message');
      } else {
        // Store with fallback message
        storeMessage(msg, chatJid, msg.key.fromMe || false, msg.pushName || undefined, '[Voice Message - transcription unavailable]');
      }
    } catch (err) {
      logger.error({ err }, 'Voice transcription error');
      storeMessage(msg, chatJid, msg.key.fromMe || false, msg.pushName || undefined, '[Voice Message - transcription failed]');
    }
  } else {
    // Regular message, store normally
    storeMessage(msg, chatJid, msg.key.fromMe || false, msg.pushName || undefined);
  }
}
```

### 第 6 步：修复孤立容器清理（关键）

**此步骤至关重要。** 当 NanoClaw 服务重启时（例如 `launchctl kickstart -k`），正在运行的容器会分离但**不会**被杀死。新的服务实例会生成一个新的容器，但孤立容器会继续运行并共享相同的 IPC 挂载目录。两个容器竞争读取 IPC 输入文件，导致新容器随机丢失消息——看起来好像 Agent 没有响应。

`src/index.ts` 中的 `ensureContainerSystemRunning()` 中的现有清理代码使用 `container ls --format {{.Names}}`，这在 Apple Container 上会**静默失败**（只有 `json` 和 `table` 是有效的格式选项）。catch 块会吞下错误，因此孤立容器永远不会被清理。

找到 `ensureContainerSystemRunning()` 中的孤立清理块（以 `// Kill and clean up orphaned NanoClaw containers from previous runs` 开头的部分），并将其替换为：

```typescript
  // Kill and clean up orphaned NanoClaw containers from previous runs
  try {
    const listJson = execSync('container ls -a --format json', {
      stdio: ['pipe', 'pipe', 'pipe'],
      encoding: 'utf-8',
    });
    const containers = JSON.parse(listJson) as Array<{ configuration: { id: string }; status: string }>;
    const nanoclawContainers = containers.filter(
      (c) => c.configuration.id.startsWith('nanoclaw-'),
    );
    const running = nanoclawContainers
      .filter((c) => c.status === 'running')
      .map((c) => c.configuration.id);
    if (running.length > 0) {
      execSync(`container stop ${running.join(' ')}`, { stdio: 'pipe' });
      logger.info({ count: running.length }, 'Stopped orphaned containers');
    }
    const allNames = nanoclawContainers.map((c) => c.configuration.id);
    if (allNames.length > 0) {
      execSync(`container rm ${allNames.join(' ')}`, { stdio: 'pipe' });
      logger.info({ count: allNames.length }, 'Cleaned up stopped containers');
    }
  } catch {
    // No containers or cleanup not supported
  }
```

### 第 7 步：构建和重启

```bash
npm run build
```

在重启服务之前，手动杀死任何孤立容器以确保干净的状态：

```bash
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
nc = [c['configuration']['id'] for c in data if c['configuration']['id'].startswith('nanoclaw-')]
if nc: print(' '.join(nc))
" | xargs -r container stop 2>/dev/null
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
nc = [c['configuration']['id'] for c in data if c['configuration']['id'].startswith('nanoclaw-')]
if nc: print(' '.join(nc))
" | xargs -r container rm 2>/dev/null
echo "Orphaned containers cleaned"
```

现在重启服务：

```bash
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

验证它是否正好启动了一个（或零个，在第一条消息之前）nanoclaw 容器：

```bash
sleep 3 && launchctl list | grep nanoclaw
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
nc = [c for c in data if c['configuration']['id'].startswith('nanoclaw-')]
print(f'{len(nc)} nanoclaw container(s)')
for c in nc: print(f'  {c[\"configuration\"][\"id\"]} - {c[\"status\"]}')
"
```

### 第 8 步：测试语音转录

告诉用户：

> 语音转录已准备就绪！通过以下方式测试：
>
> 1. 在手机上打开 WhatsApp
> 2. 进入已注册的群组聊天
> 3. 使用麦克风按钮发送语音笔记
> 4. Agent 应该收到转录的文本并回复
>
> 在数据库和 Agent 上下文中，语音消息显示为：
> `[Voice: <transcribed text here>]`

在日志中观察转录：

```bash
tail -f logs/nanoclaw.log | grep -i "voice\|transcri"
```

---

## 配置选项

### 启用/禁用转录

要临时禁用而不删除代码，请编辑 `.transcription.config.json`：

```json
{
  "enabled": false
}
```

### 更改回退消息

自定义转录失败时存储的内容：

```json
{
  "fallbackMessage": "[🎤 Voice note - transcription unavailable]"
}
```

### 切换到不同的提供商（未来）

该架构支持多个提供商。要添加 Groq、Deepgram 或本地 Whisper：

1. 将提供商配置添加到 `.transcription.config.json`
2. 在 `src/transcription.ts` 中实施提供商函数（类似于 `transcribeWithOpenAI`）
3. 将 case 添加到 switch 语句

---

## 故障排除

### Agent 不响应语音消息（或语音笔记后的任何消息）

**最可能的原因：孤立容器。** 当服务重启时，先前的容器继续运行并竞争消耗 IPC 消息。检查：

```bash
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
nc = [c for c in data if c['configuration']['id'].startswith('nanoclaw-')]
print(f'{len(nc)} nanoclaw container(s):')
for c in nc: print(f'  {c[\"configuration\"][\"id\"]} - {c[\"status\"]}')
"
```

如果您看到多个正在运行的容器，请杀死孤立容器：

```bash
# Stop all nanoclaw containers, then restart the service
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
running = [c['configuration']['id'] for c in data if c['configuration']['id'].startswith('nanoclaw-') and c['status'] == 'running']
if running: print(' '.join(running))
" | xargs -r container stop 2>/dev/null
container ls -a --format json | python3 -c "
import sys, json
data = json.load(sys.stdin)
nc = [c['configuration']['id'] for c in data if c['configuration']['id'].startswith('nanoclaw-')]
if nc: print(' '.join(nc))
" | xargs -r container rm 2>/dev/null
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

**根本原因：** `ensureContainerSystemRunning()` 函数以前使用 `container ls --format {{.Names}}`，这在 Apple Container 上悄悄失败（仅支持 `json` 和 `table` 格式）。此技能的第 6 步修复了这个问题。如果您没有应用第 6 步，孤立问题将在每次重启时再次发生。

### "Transcription unavailable" 或 "Transcription failed"

检查日志以获取特定错误：
```bash
tail -100 logs/nanoclaw.log | grep -i transcription
```

常见原因：
- API 密钥未配置或无效
- 没有剩余的 API 额度
- 网络连接问题
- Whisper 不支持音频格式

### 未检测到语音消息

- 确保您发送的是实际的语音笔记（麦克风按钮），而不是音频文件附件
- 检查消息对象中的 `audioMessage.ptt` 是否为 `true`

### ES 模块错误 (`__dirname is not defined`)

上述实现中已包含修复程序，使用：
```typescript
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
```

### 依赖项冲突 (Zod 版本)

OpenAI SDK 需要 Zod v3，但 NanoClaw 使用 Zod v4。这种冲突是必然的——始终使用：
```bash
npm install --legacy-peer-deps
```

---

## 安全说明

- `.transcription.config.json` 文件包含您的 API 密钥，**不**应提交到版本控制
- 此技能将其添加到 `.gitignore`
- 音频文件发送到 OpenAI 进行转录 - 查看他们的数据使用政策
- 转录后本地不存储音频文件
- 转录存储在 SQLite 数据库中，就像普通短信一样

---

## 成本管理

在您的 OpenAI 仪表板中监控使用情况：https://platform.openai.com/usage

控制成本的提示：
- 在 OpenAI 帐户设置中设置支出限额
- 在开发/测试期间使用 `"enabled": false` 禁用转录
- 典型使用：100 条语音笔记/月（平均约 3 分钟）= ~1.80 美元

---

## 移除语音转录

要移除该功能：

1. 从 `package.json` 中移除：
   ```bash
   npm uninstall openai
   ```

2. 删除 `src/transcription.ts`

3. 恢复 `src/index.ts` 中的更改：
   - 移除语音消息处理块
   - 如果需要，将回调改回同步

4. 恢复 `src/db.ts` 中的更改：
   - 从 `storeMessage` 中移除 `transcribedContent` 参数

5. 删除 `.transcription.config.json`

6. 重建：
   ```bash
   npm run build
   launchctl kickstart -k gui/$(id -u)/com.nanoclaw
   ```

---

## 未来增强功能

潜在的添加：
- **本地 Whisper**：使用 `whisper.cpp` 或 `faster-whisper` 进行离线转录
- **Groq 集成**：带有 Whisper 的免费层，非常快
- **Deepgram**：替代云提供商
- **语言检测**：自动检测和转录非英语语音笔记
- **成本跟踪**：记录每条消息的转录成本
- **说话人分离**：识别语音笔记中的不同说话人
