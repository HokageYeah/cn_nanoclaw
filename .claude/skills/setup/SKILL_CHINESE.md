---
name: setup
description: 运行初始 NanoClaw 设置。当用户想要安装依赖项、验证 WhatsApp、注册主频道或启动后台服务时使用。触发词：“setup”、“install”、“configure nanoclaw”或首次设置请求。
---

# NanoClaw 设置

自动运行所有命令。仅在需要用户操作（扫描二维码）时暂停。

**UX 说明：** 当向用户提问时，首选使用 `AskUserQuestion` 工具，而不是仅仅输出文本。这与 Claude 的内置问答系统集成，可提供更好的体验。

## 1. 安装依赖项

```bash
npm install
```

## 2. 安装容器运行时

首先，检测平台并检查可用的内容：

```bash
echo "Platform: $(uname -s)"
which container && echo "Apple Container: installed" || echo "Apple Container: not installed"
which docker && docker info >/dev/null 2>&1 && echo "Docker: installed and running" || echo "Docker: not installed or not running"
```

### 如果不在 macOS 上（Linux 等）

Apple Container 仅限 macOS。请改用 Docker。

告诉用户：
> 您在 Linux 上，所以我们将使用 Docker 进行容器隔离。让我现在为您设置。

**使用 `/convert-to-docker` 技能**将代码库转换为 Docker，然后继续执行第 3 节。

### 如果在 macOS 上

**如果已安装 Apple Container：** 继续执行第 3 节。

**如果未安装 Apple Container：** 询问用户：
> NanoClaw 需要一个容器运行时来进行隔离的 Agent 执行。您有两个选择：
>
> 1. **Apple Container**（默认） - macOS 原生，轻量级，专为 Apple Silicon 设计
> 2. **Docker** - 跨平台，广泛使用，适用于 macOS 和 Linux
>
> 这里的隔离环境是用来运行 Agent 的，以确保其安全性。您更喜欢哪一个？

#### 选项 A：Apple Container

告诉用户：
> 运行隔离环境中的代理需要 Apple Container。
>
> 1. 从 https://github.com/apple/container/releases 下载最新的 `.pkg`
> 2. 双击安装
> 3. 运行 `container system start` 启动服务
>
> 完成这些步骤后请告诉我。

等待用户确认，然后验证：

```bash
container system start
container --version
```

**注意：** NanoClaw 在启动时会自动启动 Apple Container 系统，因此您无需在重启后手动启动它。

#### 选项 B：Docker

告诉用户：
> 您选择了 Docker。让我现在为您设置。

**使用 `/convert-to-docker` 技能**将代码库转换为 Docker，然后继续执行第 3 节。

## 3. 配置 Claude 身份验证

询问用户：
> 您想使用您的 **Claude 订阅** (Pro/Max) 还是 **Anthropic API 密钥**？

### 选项 1：Claude 订阅（推荐）

告诉用户：
> 打开另一个终端窗口并运行：
> ```
> claude setup-token
> ```
> 将打开一个浏览器窗口供您登录。通过身份验证后，令牌将显示在您的终端中。您可以：
> 1. 将其粘贴在这里，我将为您将其添加到 `.env` 中，或者
> 2. 自己将其作为 `CLAUDE_CODE_OAUTH_TOKEN=<your-token>` 添加到 `.env` 中

如果他们给您令牌，将其添加到 `.env`：

```bash
echo "CLAUDE_CODE_OAUTH_TOKEN=<token>" > .env
```

### 选项 2：API 密钥

询问他们是否有现有的密钥可以复制或需要创建一个。

**复制现有的：**
```bash
grep "^ANTHROPIC_API_KEY=" /path/to/source/.env > .env
```

**创建新的：**
```bash
echo 'ANTHROPIC_API_KEY=' > .env
```

告诉用户从 https://console.anthropic.com/ 添加他们的密钥。

**验证：**
```bash
KEY=$(grep "^ANTHROPIC_API_KEY=" .env | cut -d= -f2)
[ -n "$KEY" ] && echo "API key configured: ${KEY:0:10}...${KEY: -4}" || echo "Missing"
```

## 4. 构建容器镜像

构建 NanoClaw Agent 容器：

```bash
./container/build.sh
```

这将创建包含 Node.js、Chromium、Claude Code CLI 和 agent-browser 的 `nanoclaw-agent:latest` 镜像。

通过运行一个简单的测试来验证构建是否成功（这将自动检测您使用的运行时）：

```bash
if which docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo '{}' | docker run -i --entrypoint /bin/echo nanoclaw-agent:latest "Container OK" || echo "Container build failed"
else
  echo '{}' | container run -i --entrypoint /bin/echo nanoclaw-agent:latest "Container OK" || echo "Container build failed"
fi
```

## 5. WhatsApp 身份验证

**需要用户操作**

**重要：** 在**前台**运行此命令。二维码是多行 ASCII 艺术，必须完整显示。不要在后台运行或截断输出。

告诉用户：
> 下面会出现一个二维码。在您的手机上：
> 1. 打开 WhatsApp
> 2. 点击 **设置 → 已连接的设备 → 连接设备**
> 3. 扫描二维码

使用较长的 Bash 工具超时（120000ms）运行，以便用户有时间扫描。不要使用 `timeout` shell 命令（macOS 上不可用）。

```bash
npm run auth
```

等待脚本输出 "Successfully authenticated" 然后继续。

如果显示 "Already authenticated"，请跳至下一步。

## 6. 配置助手名称和主频道

此步骤同配置三件事：触发词、主频道类型和主频道选择。

### 6a. 询问触发词

询问用户：
> 您想使用什么触发词？（默认：`Andy`）
>
> 在群聊中，以 `@TriggerWord` 开头的消息将发送给 Claude。
> 在您的主频道（以及可选的单人聊天）中，不需要前缀——所有消息都会被处理。

存储他们的选择以供下面的步骤使用。

### 6b. 解释安全模型并询问主频道类型

**使用 AskUserQuestion 工具**呈现此内容：

> **重要提示：您的“主”频道是您的管理员控制门户。**
>
> 主频道拥有更高的权限：
> - 可以看到来自所有其他已注册群组的消息
> - 可以跨所有群组管理和删除任务
> - 可以写入所有群组都能读取的全局记忆
> - 拥有对整个 NanoClaw 项目的读写访问权限
>
> **建议：** 使用您的个人“发消息给自己”的聊天或单独的 WhatsApp 群组作为您的主频道。这确保只有您拥有管理员控制权。
>
> **问题：** 您将使用哪种设置作为主频道？
>
> 选项：
> 1. 个人聊天（发消息给自己/Message Yourself） - 推荐
> 2. 单独的 WhatsApp 群组（只有我）
> 3. 与其他人的群组（我了解安全隐患）

如果他们选择选项 3，请追问：

> 您选择了与其他人在一起的群组。这意味着该群组中的每个人都将拥有 NanoClaw 的管理员权限。
>
> 您确定要继续吗？其他成员将能够：
> - 阅读来自您其他已注册聊天的消息
> - 安排和管理任务
> - 访问您已挂载的任何目录
>
> 选项：
> 1. 是的，我明白并想继续
> 2. 不，让我改用个人聊天或单独的群组

### 6c. 注册主频道

先构建，然后短暂启动应用程序以连接到 WhatsApp 并同步群组元数据。使用 Bash 工具的超时参数（15000ms）——不要使用 `timeout` shell 命令（macOS 上不可用）。应用程序在超时时被杀死是预期的。

```bash
npm run build
```

然后短暂运行（设置 Bash 工具超时为 15000ms）：
```bash
npm run dev
```

**对于个人聊天**（他们选择了选项 1）：

个人聊天在启动时**不会**同步到数据库——只有群组会。相反，询问用户的电话号码（带国家代码，没有 + 或空格，例如 `14155551234`），然后构建 JID 为 `{number}@s.whatsapp.net`。

**对于群组**（他们选择了选项 2 或 3）：

群组在启动时通过 `groupFetchAllParticipating` 同步。查询数据库以获取最近的群组：
```bash
sqlite3 store/messages.db "SELECT jid, name FROM chats WHERE jid LIKE '%@g.us' AND jid != '__group_sync__' ORDER BY last_message_time DESC LIMIT 40"
```

仅向用户显示**最近的 10 个**群组名称，并要求他们选择一个。如果他们说他们的群组不在列表中，请显示结果中的下一批。如果他们直接告诉您群组名称，请查找它：
```bash
sqlite3 store/messages.db "SELECT jid, name FROM chats WHERE name LIKE '%GROUP_NAME%' AND jid LIKE '%@g.us'"
```

### 6d. 写入配置

一旦有了 JID，就对其进行配置。使用步骤 6a 中的助手名称。

对于个人聊天（单人，无需前缀），将 `requiresTrigger` 设置为 `false`：

```json
{
  "JID_HERE": {
    "name": "main",
    "folder": "main",
    "trigger": "@ASSISTANT_NAME",
    "added_at": "CURRENT_ISO_TIMESTAMP",
    "requiresTrigger": false
  }
}
```

对于群组，保持 `requiresTrigger` 为 `true`（默认）。

通过创建临时注册脚本直接写入数据库，或写入 `data/registered_groups.json`（将在首次运行时自动迁移）：

```bash
mkdir -p data
```

然后使用正确的 JID、触发器和时间戳写入 `data/registered_groups.json`。

如果用户选择了 `Andy` 以外的名称，还要更新：
1. `groups/global/CLAUDE.md` - 将 "# Andy" 和 "You are Andy" 更改为新名称
2. `groups/main/CLAUDE.md` - 顶部的相同更改

确保群组文件夹存在：
```bash
mkdir -p groups/main/logs
```

## 7. 配置外部目录访问（挂载白名单）

询问用户：
> 您是否希望 Agent 能够访问 NanoClaw 项目**外部**的任何目录？
>
> 示例：Git 存储库、项目文件夹、您希望 Claude 处理的文档。
>
> **注意：** 这是可选的。如果不配置，Agent 只能访问它们自己的群组文件夹。

如果**否**，创建一个空白白名单以明确这一点：

```bash
mkdir -p ~/.config/nanoclaw
cat > ~/.config/nanoclaw/mount-allowlist.json << 'EOF'
{
  "allowedRoots": [],
  "blockedPatterns": [],
  "nonMainReadOnly": true
}
EOF
echo "Mount allowlist created - no external directories allowed"
```

跳至下一步。

如果**是**，请提出后续问题：

### 7a. 收集目录路径

询问用户：
> 您想允许访问哪些目录？
>
> 您可以指定：
> - 父文件夹，如 `~/projects`（允许访问其中的任何内容）
> - 特殊路径，如 `~/repos/my-app`
>
> 请每行列出一个，或给我一个逗号分隔的列表。

对于他们提供的每个目录，询问：
> `[directory]` 应该是**读写**（Agent 可以修改文件）还是**只读**？
>
> 读写用于：代码更改、创建文件、git 提交
> 只读更安全用于：参考文档、配置示例、模板

### 7b. 配置非主群组访问

询问用户：
> **非主群组**（您稍后添加的其他 WhatsApp 聊天）是否应该被限制为**只读**访问，即使该目录允许读写？
>
> 推荐：**是** - 这可以防止其他群组修改文件，即使您授予他们访问目录的权限。

### 7c. 创建白名单

根据他们的回答创建白名单文件：

```bash
mkdir -p ~/.config/nanoclaw
```

然后写入 JSON 文件。例如，用户想要 `~/projects`（读写）和 `~/docs`（只读），且非主群组只读：

```bash
cat > ~/.config/nanoclaw/mount-allowlist.json << 'EOF'
{
  "allowedRoots": [
    {
      "path": "~/projects",
      "allowReadWrite": true,
      "description": "Development projects"
    },
    {
      "path": "~/docs",
      "allowReadWrite": false,
      "description": "Reference documents"
    }
  ],
  "blockedPatterns": [],
  "nonMainReadOnly": true
}
EOF
```

验证文件：

```bash
cat ~/.config/nanoclaw/mount-allowlist.json
```

告诉用户：
> 挂载白名单已配置。以下目录现在可以访问：
> - `~/projects` (读写)
> - `~/docs` (只读)
>
> **安全说明：**
> - 敏感路径（`.ssh`, `.gnupg`, `.aws`, 凭据）总是被阻止的
> - 此配置文件存储在项目之外，因此 Agent 无法修改它
> - 更改需要重启 NanoClaw 服务
>
> 要授予群组访问目录的权限，请将其添加到 `data/registered_groups.json` 中的配置：
> ```json
> "containerConfig": {
>   "additionalMounts": [
>     { "hostPath": "~/projects/my-app" }
>   ]
> }
> ```
> 文件夹在容器内显示为 `/workspace/extra/<folder-name>`（源自路径的最后一段）。添加 `"readonly": false` 以获得写访问权限，或添加 `"containerPath": "custom-name"` 以覆盖默认名称。

## 8. 配置 launchd 服务

自动生成具有正确路径的 plist 文件：

```bash
NODE_PATH=$(which node)
PROJECT_PATH=$(pwd)
HOME_PATH=$HOME

cat > ~/Library/LaunchAgents/com.nanoclaw.plist << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.nanoclaw</string>
    <key>ProgramArguments</key>
    <array>
        <string>${NODE_PATH}</string>
        <string>${PROJECT_PATH}/dist/index.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${PROJECT_PATH}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin:${HOME_PATH}/.local/bin</string>
        <key>HOME</key>
        <string>${HOME_PATH}</string>
    </dict>
    <key>StandardOutPath</key>
    <string>${PROJECT_PATH}/logs/nanoclaw.log</string>
    <key>StandardErrorPath</key>
    <string>${PROJECT_PATH}/logs/nanoclaw.error.log</string>
</dict>
</plist>
EOF

echo "Created launchd plist with:"
echo "  Node: ${NODE_PATH}"
echo "  Project: ${PROJECT_PATH}"
```

构建并启动服务：

```bash
npm run build
mkdir -p logs
launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist
```

验证它是否正在运行：
```bash
launchctl list | grep nanoclaw
```

## 9. 测试

告诉用户（使用他们配置的助手名称）：
> 在您注册的聊天中发送 `@ASSISTANT_NAME hello`。
>
> **提示：** 在您的主频道中，您不需要 `@` 前缀——只需发送 `hello`，Agent 就会回复。

检查日志：
```bash
tail -f logs/nanoclaw.log
```

用户应该在 WhatsApp 中收到回复。

## 故障排除

**服务未启动**：检查 `logs/nanoclaw.error.log`

**容器 Agent 失败并显示 "Claude Code process exited with code 1"**：
- 确保容器运行时正在运行：
  - Apple Container: `container system start`
  - Docker: `docker info` (macOS 上启动 Docker Desktop，Linux 上运行 `sudo systemctl start docker`)
- 检查容器日志：`cat groups/main/logs/container-*.log | tail -50`

**无消息回复**：
- 验证触发模式是否匹配（例如，消息开头的 `@AssistantName`）
- 主频道不需要前缀——所有消息都会被处理
- 设置了 `requiresTrigger: false` 的个人/单人聊天也不需要前缀
- 检查聊天 JID 是否在数据库中：`sqlite3 store/messages.db "SELECT * FROM registered_groups"`
- 检查 `logs/nanoclaw.log` 是否有错误

**WhatsApp 断开连接**：
- 服务将显示 macOS 通知
- 运行 `npm run auth`重新进行身份验证
- 重启服务：`launchctl kickstart -k gui/$(id -u)/com.nanoclaw`

**卸载服务**：
```bash
launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist
```
