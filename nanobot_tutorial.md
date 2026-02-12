# nanobot 完整教程

## 目录

1. [项目概述](#项目概述)
2. [理论基础](#理论基础)
3. [技术架构](#技术架构)
4. [应用场景](#应用场景)
5. [落地实例](#落地实例)
6. [开发指南](#开发指南)
7. [最佳实践](#最佳实践)

---

## 项目概述

### 什么是 nanobot

**nanobot** 是一个超轻量级个人 AI 助手框架，核心代码仅约 3,448 行，比同类项目（如 Clawdbot 的 430,000+ 行）小 99%。

### 核心特点

| 特性 | 说明 |
|------|------|
| **超轻量** | 核心代码 ~3,500 行，快速启动，低资源占用 |
| **研究友好** | 代码清晰易读，易于理解和扩展 |
| **多模型支持** | 支持 OpenRouter、Anthropic、OpenAI、DeepSeek、Groq 等 10+ 个 LLM 提供商 |
| **多渠道集成** | 支持 Telegram、Discord、WhatsApp、飞书、钉钉等聊天平台 |
| **工具系统** | 内置文件操作、Shell 命令、Web 搜索等工具 |
| **技能系统** | 可扩展的技能插件架构 |
| **定时任务** | 支持定时提醒和周期性任务 |
| **会话管理** | 持久化会话历史 |
| **本地部署** | 支持 vLLM 等本地模型部署 |

### 项目结构

```
nanobot/
├── agent/                 # 核心代理逻辑
│   ├── loop.py           # 代理循环（LLM ↔ 工具执行）
│   ├── context.py        # 提示词构建器
│   ├── memory.py         # 持久化记忆
│   ├── skills.py         # 技能加载器
│   ├── subagent.py       # 后台任务执行
│   └── tools/           # 内置工具
├── skills/               # 内置技能
├── channels/             # 聊天渠道集成
├── bus/                  # 消息路由
├── cron/                 # 定时任务
├── heartbeat/            # 心跳检测
├── providers/            # LLM 提供商
├── session/              # 会话管理
├── config/               # 配置管理
└── cli/                  # 命令行接口
```

---

## 理论基础

### 1. 大语言模型（LLM）基础

#### LLM 工作原理

大语言模型通过 Transformer 架构训练，能够：
- 理解自然语言输入
- 生成连贯的文本输出
- 进行推理和任务分解
- 与工具进行交互

#### Function Calling

nanobot 使用 Function Calling 机制让 LLM 能够调用外部工具：

```python
# 工具定义（OpenAI 格式）
{
    "type": "function",
    "function": {
        "name": "read_file",
        "description": "Read a file from the filesystem",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "File path"}
            },
            "required": ["path"]
        }
    }
}

# LLM 返回工具调用
{
    "content": null,
    "tool_calls": [
        {
            "id": "call_123",
            "type": "function",
            "function": {
                "name": "read_file",
                "arguments": '{"path": "data.txt"}'
            }
        }
    ]
}
```

### 2. AI Agent 架构

#### Agent 循环

nanobot 的核心是 **Agent Loop**，实现以下循环：

```
1. 接收用户消息
2. 构建上下文（历史 + 记忆 + 技能）
3. 调用 LLM
4. 解析工具调用
5. 执行工具
6. 将结果返回给 LLM
7. 重复直到完成
8. 返回最终响应
```

#### 上下文管理

上下文由以下部分组成：

| 组件 | 说明 |
|------|------|
| **系统提示词** | 定义代理的身份和能力 |
| **Bootstrap 文件** | AGENTS.md、SOUL.md、USER.md、TOOLS.md |
| **长期记忆** | MEMORY.md 持久化重要信息 |
| **每日笔记** | memory/YYYY-MM-DD.md |
| **技能文档** | 动态加载的技能说明 |
| **对话历史** | 最近的对话消息 |

### 3. 异步编程模型

nanobot 使用 `asyncio` 实现异步架构：

```python
async def run(self) -> None:
    """运行代理循环"""
    while self._running:
        msg = await asyncio.wait_for(
            self.bus.consume_inbound(),
            timeout=1.0
        )
        response = await self._process_message(msg)
        if response:
            await self.bus.publish_outbound(response)
```

### 4. 消息总线模式

使用异步消息队列解耦渠道和代理：

```
渠道 → Inbound Queue → Agent Loop → Outbound Queue → 渠道
```

优势：
- 渠道和代理解耦
- 支持多渠道并发
- 易于扩展新渠道

---

## 技术架构

### 1. 分层架构

```
┌─────────────────────────────────────────────────────────┐
│                      用户界面层                          │
│  CLI / Telegram / Discord / WhatsApp / Feishu / DingTalk│
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│                      渠道管理层                          │
│  Channel Manager (协调多个聊天渠道)                      │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│                      消息总线层                          │
│  MessageBus (异步消息队列)                              │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│                      代理核心层                          │
│  AgentLoop + Context + Tools + Memory                  │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│                    LLM 提供商层                          │
│  LiteLLM Provider (统一接口)                           │
└─────────────────────────────────────────────────────────┘
```

### 2. 核心组件详解

#### 2.1 AgentLoop（代理循环）

[nanobot/agent/loop.py](file:///d:/ai/nanobot/nanobot/agent/loop.py#L1-L377)

职责：
- 从消息总线接收消息
- 构建上下文
- 调用 LLM
- 执行工具调用
- 返回响应

关键方法：
```python
async def _process_message(self, msg: InboundMessage) -> OutboundMessage:
    # 获取或创建会话
    session = self.sessions.get_or_create(msg.session_key)
    
    # 构建消息
    messages = self.context.build_messages(
        history=session.get_history(),
        current_message=msg.content,
        ...
    )
    
    # 代理循环
    while iteration < self.max_iterations:
        response = await self.provider.chat(messages, tools)
        if response.has_tool_calls:
            # 执行工具
            for tool_call in response.tool_calls:
                result = await self.tools.execute(tool_call.name, tool_call.arguments)
                messages.append(tool_result)
        else:
            break
    
    # 保存会话
    session.add_message("user", msg.content)
    session.add_message("assistant", final_content)
    self.sessions.save(session)
```

#### 2.2 ContextBuilder（上下文构建）

[nanobot/agent/context.py](file:///d:/ai/nanobot/nanobot/agent/context.py#L1-L235)

构建系统提示词的流程：

```python
def build_system_prompt(self) -> str:
    parts = []
    
    # 1. 核心身份
    parts.append(self._get_identity())
    
    # 2. Bootstrap 文件
    bootstrap = self._load_bootstrap_files()
    
    # 3. 长期记忆
    memory = self.memory.get_memory_context()
    
    # 4. 常驻技能
    always_skills = self.skills.get_always_skills()
    
    # 5. 技能摘要
    skills_summary = self.skills.build_skills_summary()
    
    return "\n\n---\n\n".join(parts)
```

#### 2.3 ToolRegistry（工具注册）

[nanobot/agent/tools/registry.py](file:///d:/ai/nanobot/nanobot/agent/tools/registry.py#L1-L73)

工具抽象类：

```python
class Tool(ABC):
    @property
    @abstractmethod
    def name(self) -> str:
        pass
    
    @property
    @abstractmethod
    def description(self) -> str:
        pass
    
    @property
    @abstractmethod
    def parameters(self) -> dict[str, Any]:
        pass
    
    @abstractmethod
    async def execute(self, **kwargs) -> str:
        pass
```

内置工具：
- **文件工具**：read_file, write_file, edit_file, list_dir
- **Shell 工具**：exec（执行命令）
- **Web 工具**：web_search, web_fetch
- **消息工具**：message（发送到聊天渠道）
- **生成工具**：spawn（后台任务）
- **定时工具**：cron（调度任务）

#### 2.4 ProviderRegistry（提供商注册）

[nanobot/providers/registry.py](file:///d:/ai/nanobot/nanobot/providers/registry.py#L1-L340)

单一真实来源设计：

```python
@dataclass(frozen=True)
class ProviderSpec:
    name: str                    # 配置字段名
    keywords: tuple[str, ...]     # 模型名关键词
    env_key: str                 # LiteLLM 环境变量
    litellm_prefix: str          # 模型前缀
    is_gateway: bool             # 是否为网关
    ...
```

支持的提供商：
- **网关**：OpenRouter, AiHubMix
- **标准**：Anthropic, OpenAI, DeepSeek, Gemini, Zhipu, DashScope, Moonshot
- **本地**：vLLM（OpenAI 兼容）
- **辅助**：Groq（语音转录）

#### 2.5 MemoryStore（记忆系统）

[nanobot/agent/memory.py](file:///d:/ai/nanobot/nanobot/agent/memory.py#L1-L109)

双重记忆结构：

```
workspace/
├── memory/
│   ├── MEMORY.md           # 长期记忆
│   ├── 2026-02-09.md      # 每日笔记
│   └── 2026-02-08.md
```

功能：
- `append_today()` - 追加今日笔记
- `write_long_term()` - 写入长期记忆
- `get_recent_memories()` - 获取最近 N 天记忆

#### 2.6 SkillsLoader（技能系统）

[nanobot/agent/skills.py](file:///d:/ai/nanobot/nanobot/agent/skills.py#L1-L228)

技能格式：

```markdown
---
name: weather
description: Get current weather and forecasts
metadata: {"nanobot":{"emoji":"🌤️","requires":{"bins":["curl"]}}}
---

# Weather

Quick one-liner:
```bash
curl -s "wttr.in/London?format=3"
```
```

渐进式加载：
- **常驻技能**：`always=true` 的技能始终加载完整内容
- **可用技能**：只显示摘要，代理按需使用 `read_file` 加载

#### 2.7 SubagentManager（子代理）

[nanobot/agent/subagent.py](file:///d:/ai/nanobot/nanobot/agent/subagent.py#L1-L244)

后台任务执行：

```python
async def spawn(self, task: str, label: str, ...) -> str:
    task_id = str(uuid.uuid4())[:8]
    bg_task = asyncio.create_task(
        self._run_subagent(task_id, task, label, origin)
    )
    return f"Subagent started (id: {task_id})"
```

子代理特点：
- 独立的上下文和工具集
- 聚焦的提示词
- 完成后通过消息总线通知主代理

#### 2.8 CronService（定时服务）

[nanobot/cron/service.py](file:///d:/ai/nanobot/nanobot/cron/service.py#L1-L346)

支持三种调度类型：
- **at**：一次性任务（指定时间）
- **every**：周期性任务（间隔秒数）
- **cron**：Cron 表达式

```bash
nanobot cron add --name "daily" --message "Good morning!" --cron "0 9 * * *"
nanobot cron add --name "hourly" --message "Check status" --every 3600
```

#### 2.9 HeartbeatService（心跳服务）

[nanobot/heartbeat/service.py](file:///d:/ai/nanobot/nanobot/heartbeat/service.py#L1-L130)

每 30 分钟检查一次 `HEARTBEAT.md`，执行列出的任务。

任务格式：
```markdown
- [ ] Check calendar and remind of upcoming events
- [ ] Scan inbox for urgent emails
- [ ] Check weather forecast for today
```

### 3. 渠道集成架构

#### 统一基类设计

[nanobot/channels/base.py](file:///d:/ai/nanobot/nanobot/channels/base.py)

```python
class BaseChannel(ABC):
    @abstractmethod
    async def start(self) -> None:
        pass
    
    @abstractmethod
    async def stop(self) -> None:
        pass
    
    @abstractmethod
    async def send(self, msg: OutboundMessage) -> None:
        pass
```

#### 各渠道特点

| 渠道 | 认证 | 优点 | 难度 |
|------|------|------|------|
| **Telegram** | Bot Token | 简单稳定 | 简单 |
| **Discord** | Bot Token + Intents | 功能丰富 | 简单 |
| **WhatsApp** | QR 扫码 | 用户熟悉 | 中等 |
| **飞书** | App ID/Secret + WebSocket | 企业友好 | 中等 |
| **钉钉** | AppKey/Secret + Stream Mode | 企业友好 | 中等 |

### 4. 配置系统

[nanobot/config/schema.py](file:///d:/ai/nanobot/nanobot/config/schema.py#L1-L187)

使用 Pydantic 进行类型安全的配置：

```python
class Config(BaseSettings):
    agents: AgentsConfig
    channels: ChannelsConfig
    providers: ProvidersConfig
    gateway: GatewayConfig
    tools: ToolsConfig
    
    class Config:
        env_prefix = "NANOBOT_"
        env_nested_delimiter = "__"
```

配置位置：`~/.nanobot/config.json`

---

## 应用场景

### 场景 1：24/7 实时市场分析

**能力**：
- Web 搜索获取最新资讯
- 数据分析和总结
- 定时监控和提醒

**实现示例**：

```bash
# 添加定时监控
nanobot cron add --name "market_watch" \
  --message "搜索今日加密货币市场新闻，总结主要趋势" \
  --cron "0 */2 * * *"

# HEARTBEAT.md 中的持续任务
- [ ] 监控加密货币价格变化
- [ ] 分析市场新闻和趋势
- [ ] 生成每日市场报告
```

### 场景 2：全栈软件开发助手

**能力**：
- 代码生成和审查
- 文件操作
- Shell 命令执行
- Git 集成

**实现示例**：

```python
# 用户请求
"帮我创建一个 Python FastAPI 项目"

# Agent 执行流程
1. 使用 exec 创建项目目录
2. 使用 write_file 创建 main.py
3. 使用 exec 初始化虚拟环境
4. 使用 exec 安装依赖
5. 生成 README.md
```

### 场景 3：智能日常管理

**能力**：
- 日程提醒
- 任务调度
- 天气查询
- 邮件处理

**实现示例**：

```bash
# 添加晨间提醒
nanobot cron add --name "morning" \
  --message "查询今日天气，提醒今天的日程" \
  --cron "0 7 * * *"

# 添加一次性会议提醒
nanobot cron add --name "meeting" \
  --message "提醒：下午3点有产品评审会议" \
  --at "2026-02-09T15:00:00"
```

### 场景 4：个人知识助手

**能力**：
- 笔记管理
- 信息检索
- 知识整理
- 长期记忆

**实现示例**：

```bash
# 用户请求
"帮我整理今天的学习笔记，并保存到长期记忆"

# Agent 执行流程
1. 读取今天的 memory/2026-02-09.md
2. 提取关键知识点
3. 总结和分类
4. 追加到 memory/MEMORY.md
```

---

## 落地实例

### 实例 1：快速开始（2 分钟部署）

```bash
# 1. 安装
pip install nanobot-ai

# 2. 初始化
nanobot onboard

# 3. 配置 API Key（编辑 ~/.nanobot/config.json）
{
  "providers": {
    "openrouter": {
      "apiKey": "sk-or-v1-xxx"
    }
  },
  "agents": {
    "defaults": {
      "model": "anthropic/claude-opus-4-5"
    }
  }
}

# 4. 开始对话
nanobot agent -m "你好，请介绍一下你自己"
```

### 实例 2：Telegram 机器人部署

```bash
# 1. 创建 Telegram Bot（通过 @BotFather）
# 获取 token: 123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11

# 2. 配置（~/.nanobot/config.json）
{
  "channels": {
    "telegram": {
      "enabled": true,
      "token": "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
      "allowFrom": ["your_user_id"]
    }
  }
}

# 3. 启动网关
nanobot gateway

# 4. 在 Telegram 中与机器人对话
```

### 实例 3：本地模型部署（vLLM）

```bash
# 1. 启动 vLLM 服务器
vllm serve meta-llama/Llama-3.1-8B-Instruct --port 8000

# 2. 配置（~/.nanobot/config.json）
{
  "providers": {
    "vllm": {
      "apiKey": "dummy",
      "apiBase": "http://localhost:8000/v1"
    }
  },
  "agents": {
    "defaults": {
      "model": "meta-llama/Llama-3.1-8B-Instruct"
    }
  }
}

# 3. 使用本地模型
nanobot agent -m "用本地模型回答：什么是人工智能？"
```

### 实例 4：Docker 部署

```bash
# 1. 构建镜像
docker build -t nanobot .

# 2. 初始化配置
docker run -v ~/.nanobot:/root/.nanobot --rm nanobot onboard

# 3. 配置 API Key（在主机上编辑）
vim ~/.nanobot/config.json

# 4. 运行网关
docker run -v ~/.nanobot:/root/.nanobot -p 18790:18790 nanobot gateway

# 5. 运行单次命令
docker run -v ~/.nanobot:/root/.nanobot --rm nanobot agent -m "Hello!"
```

### 实例 5：自定义技能开发

```bash
# 1. 创建技能目录
mkdir -p ~/.nanobot/workspace skills/myskill

# 2. 创建 SKILL.md
cat > ~/.nanobot/workspace/skills/myskill/SKILL.md << 'EOF'
---
name: myskill
description: My custom skill
metadata: {"nanobot":{"emoji":"🚀"}}
---

# My Skill

这是一个自定义技能示例。

## 使用方法

```bash
echo "Hello from myskill"
```
EOF

# 3. 重启 Agent，技能自动加载
nanobot gateway
```

### 实例 6：定时任务系统

```bash
# 添加每日晨间提醒
nanobot cron add --name "morning_report" \
  --message "生成今日天气报告和日程提醒" \
  --cron "0 7 * * *"

# 添加每小时检查
nanobot cron add --name "hourly_check" \
  --message "检查系统状态和重要通知" \
  --every 3600

# 列出所有任务
nanobot cron list

# 删除任务
nanobot cron remove <job_id>
```

### 实例 7：飞书企业集成

```bash
# 1. 创建飞书应用（open.feishu.cn）
# 获取 App ID 和 App Secret

# 2. 配置（~/.nanobot/config.json）
{
  "channels": {
    "feishu": {
      "enabled": true,
      "appId": "cli_xxx",
      "appSecret": "xxx",
      "allowFrom": []
    }
  }
}

# 3. 启动网关（自动建立 WebSocket 连接）
nanobot gateway

# 4. 在飞书中与机器人对话
```

### 实例 8：GitHub 集成（监控 PR 和 CI）

```bash
# 1. 安装 GitHub CLI
brew install gh  # macOS
# 或
apt install gh  # Linux

# 2. 配置 GitHub CLI
gh auth login

# 3. 添加定时检查
nanobot cron add --name "github_check" \
  --message "检查 GitHub 仓库的 PR 状态和 CI 运行情况，报告失败的任务" \
  --cron "0 */4 * * *"

# Agent 将使用 github 技能自动检查
```

---

## 开发指南

### 1. 添加新的 LLM 提供商

只需 2 步：

**步骤 1**：在 `providers/registry.py` 添加 `ProviderSpec`：

```python
ProviderSpec(
    name="myprovider",
    keywords=("myprovider", "mymodel"),
    env_key="MYPROVIDER_API_KEY",
    display_name="My Provider",
    litellm_prefix="myprovider",
    skip_prefixes=("myprovider/",),
)
```

**步骤 2**：在 `config/schema.py` 添加字段：

```python
class ProvidersConfig(BaseModel):
    ...
    myprovider: ProviderConfig = ProviderConfig()
```

完成！环境变量、模型前缀、配置匹配都会自动工作。

### 2. 创建新工具

继承 `Tool` 类：

```python
from nanobot.agent.tools.base import Tool

class MyTool(Tool):
    @property
    def name(self) -> str:
        return "my_tool"
    
    @property
    def description(self) -> str:
        return "My custom tool"
    
    @property
    def parameters(self) -> dict[str, Any]:
        return {
            "type": "object",
            "properties": {
                "input": {"type": "string", "description": "Input text"}
            },
            "required": ["input"]
        }
    
    async def execute(self, input: str) -> str:
        # 工具逻辑
        return f"Processed: {input}"

# 注册工具
tools.register(MyTool())
```

### 3. 创建新渠道

继承 `BaseChannel` 类：

```python
from nanobot.channels.base import BaseChannel
from nanobot.bus.events import InboundMessage

class MyChannel(BaseChannel):
    def __init__(self, config, bus):
        self.config = config
        self.bus = bus
    
    async def start(self) -> None:
        # 连接到平台
        pass
    
    async def stop(self) -> None:
        # 断开连接
        pass
    
    async def send(self, msg: OutboundMessage) -> None:
        # 发送消息
        pass
    
    async def _receive_messages(self) -> None:
        # 接收消息并发布到总线
        msg = InboundMessage(
            channel="mychannel",
            sender_id="user",
            chat_id="chat",
            content="Hello"
        )
        await self.bus.publish_inbound(msg)
```

### 4. 自定义技能

在 `~/.nanobot/workspace/skills/` 创建技能：

```markdown
---
name: myskill
description: Description of my skill
metadata: {"nanobot":{"emoji":"🎯","requires":{"bins":["curl"]}}}
---

# My Skill

详细说明如何使用这个技能。

## 示例

```bash
curl -s "https://api.example.com/data"
```

## 参数说明
- `url`: API 端点
- `output`: 输出格式
```

### 5. 测试和调试

```bash
# 启用日志
nanobot agent --logs

# 查看状态
nanobot status

# 查看渠道状态
nanobot channels status

# 交互模式调试
nanobot agent
```

---

## 最佳实践

### 1. 配置管理

- **敏感信息**：使用环境变量而非硬编码 API Key
- **多提供商**：配置多个提供商作为备份
- **模型选择**：根据任务复杂度选择不同模型

```json
{
  "providers": {
    "openrouter": {"apiKey": "$OPENROUTER_API_KEY"},
    "deepseek": {"apiKey": "$DEEPSEEK_API_KEY"}
  },
  "agents": {
    "defaults": {
      "model": "openrouter/anthropic/claude-opus-4-5"
    }
  }
}
```

### 2. 安全性

- **工作空间限制**：启用 `restrictToWorkspace` 限制文件访问
- **用户白名单**：配置 `allowFrom` 限制聊天用户
- **沙盒模式**：生产环境建议使用 Docker 部署

```json
{
  "tools": {
    "restrictToWorkspace": true
  },
  "channels": {
    "telegram": {
      "allowFrom": ["123456789"]
    }
  }
}
```

### 3. 性能优化

- **上下文长度**：合理设置 `max_tokens` 和历史消息数量
- **工具超时**：根据任务调整 `exec.timeout`
- **会话清理**：定期清理旧会话

```json
{
  "agents": {
    "defaults": {
      "maxTokens": 4096,
      "maxToolIterations": 15
    }
  },
  "tools": {
    "exec": {
      "timeout": 30
    }
  }
}
```

### 4. 监控和维护

- **日志监控**：启用日志追踪问题
- **心跳检查**：利用 `HEARTBEAT.md` 进行健康检查
- **定期更新**：保持依赖更新

### 5. 扩展性

- **模块化设计**：利用技能系统扩展功能
- **工具注册**：动态注册和卸载工具
- **多渠道**：轻松添加新聊天平台

---

## 总结

nanobot 是一个设计精良的轻量级 AI 助手框架，具有以下优势：

1. **简洁优雅**：核心代码少，易于理解和修改
2. **功能完整**：支持多模型、多渠道、工具系统等核心功能
3. **易于扩展**：清晰的模块化设计，便于添加新功能
4. **生产就绪**：支持 Docker、定时任务、会话管理等生产特性
5. **社区友好**：完整的文档和示例，快速上手

无论是个人使用、研究学习还是商业应用，nanobot 都是一个值得尝试的优秀项目。

---

## 相关资源

- **GitHub 仓库**：https://github.com/HKUDS/nanobot
- **PyPI 包**：https://pypi.org/project/nanobot-ai/
- **文档**：项目 README.md
- **社区**：Feishu 群、微信群、Discord

---

**教程完**

希望这份详细的教程能帮助你全面了解和使用 nanobot！
