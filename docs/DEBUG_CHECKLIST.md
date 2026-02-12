# NanoClaw 调试检查清单

## 已知问题（2026-02-08）

### 1. [已修复] 从陈旧的树位置恢复分支

当 Agent Teams 生成子代理 CLI 进程时，它们会写入同一个会话 JSONL 文件。后续 `query()` 恢复时，CLI 读取 JSONL 但可能选择陈旧的分支末端（来自子代理活动之前的），导致代理的响应落在主机从未收到 `result` 的分支上。**修复**：传递 `resumeSessionAt` 和最后一个助手消息 UUID 来显式锚定每次恢复。

### 2. IDLE_TIMEOUT == CONTAINER_TIMEOUT（均为 30 分钟）

两个计时器同时触发，因此容器总是通过硬 SIGKILL（代码 137）退出，而不是优雅的 `_close` 哨兵关闭。空闲超时应该更短（例如 5 分钟），以便容器在消息之间逐步关闭，而容器超时保持 30 分钟作为卡住代理的安全网。

### 3. 光标在代理成功之前推进

`processGroupMessages` 在代理运行之前推进 `lastAgentTimestamp`。如果容器超时，重试找不到消息（光标已经超过）。消息在超时时永久丢失。

## 快速状态检查

```bash
# 1. 服务是否在运行？
launchctl list | grep nanoclaw
# 预期：PID  0  com.nanoclaw（PID = 运行中，"-" = 未运行，非零退出 = 崩溃）

# 2. 有正在运行的容器吗？
container ls --format '{{.Names}} {{.Status}}' 2>/dev/null | grep nanoclaw

# 3. 有停止/孤立的容器吗？
container ls -a --format '{{.Names}} {{.Status}}' 2>/dev/null | grep nanoclaw

# 4. 服务日志中最近的错误？
grep -E 'ERROR|WARN' logs/nanoclaw.log | tail -20

# 5. WhatsApp 连接了吗？（查找最后的连接事件）
grep -E 'Connected to WhatsApp|Connection closed|connection.*close' logs/nanoclaw.log | tail -5

# 6. 群组加载了吗？
grep 'groupCount' logs/nanoclaw.log | tail -3
```

## 会话转录分支

```bash
# 检查会话调试日志中的并发 CLI 进程
ls -la data/sessions/<group>/.claude/debug/

# 计算处理消息的唯一 SDK 进程数量
# 每个 .txt 文件 = 一个 CLI 子进程。多个 = 并发查询。

# 检查转录中的 parentUuid 分支
python3 -c "
import json, sys
lines = open('data/sessions/<group>/.claude/projects/-workspace-group/<session>.jsonl').read().strip().split('\n')
for i, line in enumerate(lines):
  try:
    d = json.loads(line)
    if d.get('type') == 'user' and d.get('message'):
      parent = d.get('parentUuid', 'ROOT')[:8]
      content = str(d['message'].get('content', ''))[:60]
      print(f'L{i+1} parent={parent} {content}')
  except: pass
"
```

## 容器超时调查

```bash
# 检查最近的超时
grep -E 'Container timeout|timed out' logs/nanoclaw.log | tail -10

# 检查超时容器的日志文件
ls -lt groups/*/logs/container-*.log | head -10

# 读取最新的容器日志（替换路径）
cat groups/<group>/logs/container-<timestamp>.log

# 检查是否安排了重试以及发生了什么
grep -E 'Scheduling retry|retry|Max retries' logs/nanoclaw.log | tail -10
```

## 代理无响应

```bash
# 检查是否正在从 WhatsApp 接收消息
grep 'New messages' logs/nanoclaw.log | tail -10

# 检查消息是否正在处理（容器生成）
grep -E 'Processing messages|Spawning container' logs/nanoclaw.log | tail -10

# 检查消息是否正在管道输送到活动容器
grep -E 'Piped messages|sendMessage' logs/nanoclaw.log | tail -10

# 检查队列状态——有活动的容器吗？
grep -E 'Starting container|Container active|concurrency limit' logs/nanoclaw.log | tail -10

# 检查 lastAgentTimestamp 与最新消息时间戳
sqlite3 store/messages.db "SELECT chat_jid, MAX(timestamp) as latest FROM messages GROUP BY chat_jid ORDER BY latest DESC LIMIT 5;"
```

## 容器挂载问题

```bash
# 检查挂载验证日志（在容器生成时显示）
grep -E 'Mount validated|Mount.*REJECTED|mount' logs/nanoclaw.log | tail -10

# 验证挂载白名单是否可读
cat ~/.config/nanoclaw/mount-allowlist.json

# 检查数据库中群组的 container_config
sqlite3 store/messages.db "SELECT name, container_config FROM registered_groups;

# 测试运行容器以检查挂载（空运行）
# 将 <group-folder> 替换为群组的文件夹名称
container run -i --rm --entrypoint ls nanoclaw-agent:latest /workspace/extra/
```

## WhatsApp 认证问题

```bash
# 检查是否请求了二维码（意味着认证过期）
grep 'QR\|authentication required\|qr' logs/nanoclaw.log | tail -5

# 检查认证文件是否存在
ls -la store/auth/

# 如需重新认证
npm run auth
```

## 服务管理

```bash
# 重启服务
launchctl kickstart -k gui/$(id -u)/com.nanoclaw

# 查看实时日志
tail -f logs/nanoclaw.log

# 停止服务（小心——运行的容器会被分离，不会被杀死）
launchctl bootout gui/$(id -u)/com.nanoclaw

# 启动服务
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.nanoclaw.plist

# 代码更改后重新构建
npm run build && launchctl kickstart -k gui/$(id -u)/com.nanoclaw
