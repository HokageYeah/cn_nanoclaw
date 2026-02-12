---
name: customize
description: 添加新功能或修改 NanoClaw 行为。当用户想要添加频道（Telegram、Slack、邮件输入）、更改触发器、添加集成、修改路由器或进行任何其他自定义时使用。这是一个交互式技能，会提出问题以了解用户需求。
---

# NanoClaw 自定义

此技能帮助用户添加功能或修改行为。在进行更改之前，使用 AskUserQuestion 了解他们的需求。

## 工作流程

1.  **了解请求** - 提出澄清性问题
2.  **计划更改** - 确定要修改的文件
3.  **实施** - 直接更改代码
4.  **测试指导** - 告诉用户如何验证

## 关键文件

| 文件                   | 用途                                |
| ---------------------- | ----------------------------------- |
| `src/config.ts`        | 助手名称，触发模式，目录            |
| `src/index.ts`         | 消息路由，WhatsApp 连接，Agent 调用 |
| `src/db.ts`            | 数据库初始化和查询                  |
| `src/types.ts`         | TypeScript 接口                     |
| `src/whatsapp-auth.ts` | 独立的 WhatsApp 身份验证脚本        |
| `.mcp.json`            | MCP 服务器配置（参考）              |
| `groups/CLAUDE.md`     | 全局记忆/角色 (Persona)             |

## 常见自定义模式

### 添加新的输入频道（例如 Telegram, Slack, Email）

要问的问题：
- 哪个频道？（Telegram, Slack, Discord, email, SMS 等）
- 相同的触发词还是不同的？
- 相同的记忆层次结构还是分开的？
- 来自此频道的消息应该进入现有群组还是新群组？

实施模式：
1. 查找/添加该频道的 MCP 服务器
2. 在 `src/index.ts` 中添加连接和消息处理
3. 在数据库中存储消息（如果需要，更新 `src/db.ts`）
4. 确保回复路由回正确的频道

### 添加新的 MCP 集成

要问的问题：
- 什么服务？（日历，Notion，数据库等）
- 需要什么操作？（读取，写入，两者兼有）
- 哪些群组应该有访问权限？

实施：
1. 将 MCP 服务器添加到 `src/index.ts` 中的 `mcpServers` 配置
2. 将工具添加到 `allowedTools` 数组
3. 在 `groups/CLAUDE.md` 中记录

### 更改助手行为

要问的问题：
- 哪个方面？（名称，触发器，角色，回复风格）
- 应用于所有群组还是特定群组？

简单的更改 → 编辑 `src/config.ts`
角色更改 → 编辑 `groups/CLAUDE.md`
每个群组的行为 → 编辑特定群组的 `CLAUDE.md`

### 添加新命令

要问的问题：
- 命令应该做什么？
- 仅在主群组可用还是所有群组？
- 它需要新的 MCP 工具吗？

实施：
1. 在 `src/index.ts` 中的 `processMessage()` 中添加命令处理
2. 在触发器模式检查之前检查命令

### 更改部署

要问的问题：
- 目标平台？（Linux 服务器，Docker，不同的 Mac）
- 服务管理器？（systemd, Docker, supervisord）

实施：
1. 创建适当的服务文件
2. 更新配置中的路径
3. 提供设置说明

## 更改之后

始终告诉用户：
```bash
# Rebuild and restart
npm run build
launchctl unload ~/Library/LaunchAgents/com.nanoclaw.plist
launchctl load ~/Library/LaunchAgents/com.nanoclaw.plist
```

## 示例交互

用户：“添加 Telegram 作为输入频道”

1. 问：“Telegram 应该使用相同的 @Andy 触发器，还是不同的？”
2. 问：“Telegram 消息应该创建单独的对话上下文，还是与 WhatsApp 群组共享？”
3. 查找 Telegram MCP 或库
4. 在 index.ts 中添加连接处理
5. 更新 db.ts 中的消息存储
6. 告诉用户如何进行身份验证和测试
