# 添加 Parallel AI 集成

为 NanoClaw 添加 Parallel AI MCP 集成，以实现高级网络搜索功能。

## 增加的功能

- **快速搜索 (Quick Search)** - 使用 Parallel Search API 进行快速网络查找（免费使用）
- **深度研究 (Deep Research)** - 使用 Parallel Task API 进行综合分析（会请求许可）
- **非阻塞设计 (Non-blocking Design)** - 使用 NanoClaw 调度器进行结果轮询（不阻塞容器）

## 先决条件

用户必须拥有：
1. Parallel AI API 密钥，来自 https://platform.parallel.ai
2. NanoClaw 已安装并运行
3. 容器系统正常工作（Apple Container 或 Docker）

## 实施步骤

自动运行所有步骤。仅在明确需要时暂停以等待用户输入。

### 1. 获取 Parallel AI API 密钥

询问用户：
> 您有 Parallel AI API 密钥吗，还是需要我帮您获取一个？

**如果有：**
请他们提供。

**如果需要：**
告诉他们：
> 1. 访问 https://platform.parallel.ai
> 2. 注册或登录
> 3. 导航到 API Keys 部分
> 4. 创建一个新的 API 密钥
> 5. 复制密钥并将其粘贴在这里

等待 API 密钥。

### 2. 将 API 密钥添加到环境

将 `PARALLEL_API_KEY` 添加到 `.env`：

```bash
# Check if .env exists, create if not
if [ ! -f .env ]; then
    touch .env
fi

# Add PARALLEL_API_KEY if not already present
if ! grep -q "PARALLEL_API_KEY=" .env; then
    echo "PARALLEL_API_KEY=${API_KEY_FROM_USER}" >> .env
    echo "✓ Added PARALLEL_API_KEY to .env"
else
    # Update existing key
    sed -i.bak "s/^PARALLEL_API_KEY=.*/PARALLEL_API_KEY=${API_KEY_FROM_USER}/" .env
    echo "✓ Updated PARALLEL_API_KEY in .env"
fi
```

验证：
```bash
grep "PARALLEL_API_KEY" .env | head -c 50
```

### 3. 更新容器运行器

在 `src/container-runner.ts` 中将 `PARALLEL_API_KEY` 添加到允许的环境变量中：

找到这行：
```typescript
const allowedVars = ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'];
```

替换为：
```typescript
const allowedVars = ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'PARALLEL_API_KEY'];
```

### 4. 在 Agent 运行器中配置 MCP 服务器

更新 `container/agent-runner/src/index.ts`：

找到配置 `mcpServers` 的部分（大约第 237-252 行）：
```typescript
const mcpServers: Record<string, any> = {
  nanoclaw: ipcMcp
};
```

在 nanoclaw 服务器之后添加 Parallel AI MCP 服务器：
```typescript
const mcpServers: Record<string, any> = {
  nanoclaw: ipcMcp
};

// Add Parallel AI MCP servers if API key is available
const parallelApiKey = process.env.PARALLEL_API_KEY;
if (parallelApiKey) {
  mcpServers['parallel-search'] = {
    type: 'http',  // REQUIRED: Must specify type for HTTP MCP servers
    url: 'https://search-mcp.parallel.ai/mcp',
    headers: {
      'Authorization': `Bearer ${parallelApiKey}`
    }
  };
  mcpServers['parallel-task'] = {
    type: 'http',  // REQUIRED: Must specify type for HTTP MCP servers  
    url: 'https://task-mcp.parallel.ai/mcp',
    headers: {
      'Authorization': `Bearer ${parallelApiKey}`
    }
  };
  log('Parallel AI MCP servers configured');
} else {
  log('PARALLEL_API_KEY not set, skipping Parallel AI integration');
}
```

还要更新 `allowedTools` 数组以包含 Parallel MCP 工具（大约第 242-248 行）：
```typescript
allowedTools: [
  'Bash',
  'Read', 'Write', 'Edit', 'Glob', 'Grep',
  'WebSearch', 'WebFetch',
  'mcp__nanoclaw__*',
  'mcp__parallel-search__*',
  'mcp__parallel-task__*'
],
```

### 5. 将使用说明添加到 CLAUDE.md

将 Parallel AI 使用说明添加到 `groups/main/CLAUDE.md`：

找到 "## What You Can Do" 部分，并在现有要点之后添加：
```markdown
- Use Parallel AI for web research and deep learning tasks
```

然后在 "## What You Can Do" 之后添加一个新的部分：
```markdown
## Web Research Tools

You have access to two Parallel AI research tools:

### Quick Web Search (`mcp__parallel-search__search`)
**When to use:** Freely use for factual lookups, current events, definitions, recent information, or verifying facts.

**Examples:**
- "Who invented the transistor?"
- "What's the latest news about quantum computing?"
- "When was the UN founded?"
- "What are the top programming languages in 2026?"

**Speed:** Fast (2-5 seconds)
**Cost:** Low
**Permission:** Not needed - use whenever it helps answer the question

### Deep Research (`mcp__parallel-task__create_task_run`)
**When to use:** Comprehensive analysis, learning about complex topics, comparing concepts, historical overviews, or structured research.

**Examples:**
- "Explain the development of quantum mechanics from 1900-1930"
- "Compare the literary styles of Hemingway and Faulkner"
- "Research the evolution of jazz from bebop to fusion"
- "Analyze the causes of the French Revolution"

**Speed:** Slower (1-20 minutes depending on depth)
**Cost:** Higher (varies by processor tier)
**Permission:** ALWAYS ask the user first before using this tool

**How to ask permission:**
```
I can do deep research on [topic] using Parallel's Task API. This will take
2-5 minutes and provide comprehensive analysis with citations. Should I proceed?
```

**After permission - DO NOT BLOCK! Use scheduler instead:**

1. Create the task using `mcp__parallel-task__create_task_run`
2. Get the `run_id` from the response
3. Create a polling scheduled task using `mcp__nanoclaw__schedule_task`:
   ```
   Prompt: "Check Parallel AI task run [run_id] and send results when ready.

   1. Use the Parallel Task MCP to check the task status
   2. If status is 'completed', extract the results
   3. Send results to user with mcp__nanoclaw__send_message
   4. Use mcp__nanoclaw__complete_scheduled_task to mark this task as done

   If status is still 'running' or 'pending', do nothing (task will run again in 30s).
   If status is 'failed', send error message and complete the task."

   Schedule: interval every 30 seconds
   Context mode: isolated
   ```
4. Send acknowledgment with tracking link
5. Exit immediately - scheduler handles the rest

### Choosing Between Them

**Use Search when:**
- Question needs a quick fact or recent information
- Simple definition or clarification
- Verifying specific details
- Current events or news

**Use Deep Research (with permission) when:**
- User wants to learn about a complex topic
- Question requires analysis or comparison
- Historical context or evolution of concepts
- Structured, comprehensive understanding needed
- User explicitly asks to "research" or "explain in depth"

**Default behavior:** Prefer search for most questions. Only suggest deep research when the topic genuinely requires comprehensive analysis.
```

### 6. 重建容器

使用更新的 agent 运行器构建容器：

```bash
./container/build.sh
```

构建脚本将自动：
- 首先尝试 Apple Container
- 如果需要 Rosetta，则回退到 Docker
- 导入到 Apple Container

验证构建：
```bash
echo '{}' | container run -i --entrypoint /bin/echo nanoclaw-agent:latest "Container OK"
```

### 7. 重启服务

重建主应用程序并重启：

```bash
npm run build
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

等待 3 秒以使服务启动，然后验证：
```bash
sleep 3
launchctl list | grep nanoclaw
```

### 8. 测试集成

告诉用户进行测试：
> 给您的助手发送消息：`@[YourAssistantName] what's the latest news about AI?`
>
> 助手应该使用 Parallel Search API 查找当前信息。
>
> 然后尝试：`@[YourAssistantName] can you research the history of artificial intelligence?`
>
> 助手应在使用了 Task API 之前请求许可。

检查日志以验证 MCP 服务器是否加载：
```bash
tail -20 logs/nanoclaw.log
```

查找：`Parallel AI MCP servers configured`

## 故障排除

**容器挂起或超时：**
- 检查 MCP 服务器配置中是否指定了 `type: 'http'`
- 验证 .env 中的 API 密钥是否正确
- 检查容器日志：`cat groups/main/logs/container-*.log | tail -50`

**MCP 服务器未加载：**
- 确保 .env 中有 PARALLEL_API_KEY
- 验证 container-runner.ts 的 allowedVars 中包含 PARALLEL_API_KEY
- 检查 agent-runner 日志是否有 "Parallel AI MCP servers configured" 消息

**任务轮询不工作：**
- 验证是否已创建计划任务：`sqlite3 store/messages.db "SELECT * FROM scheduled_tasks"`
- 检查任务运行：`tail -f logs/nanoclaw.log | grep "scheduled task"`
- 确保任务提示包含正确的 Parallel MCP 工具名称

## 卸载

要移除 Parallel AI 集成：

1. 从 .env 中移除：`sed -i.bak '/PARALLEL_API_KEY/d' .env`
2. 恢复 container-runner.ts 和 agent-runner/src/index.ts 的更改
3. 从 groups/main/CLAUDE.md 中移除 Web Research Tools 部分
4. 重建：`./container/build.sh && npm run build`
5. 重启：`launchctl kickstart -k gui/$(id -u)/com.nanoclaw`
