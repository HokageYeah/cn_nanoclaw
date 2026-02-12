---
name: convert-to-docker
description: 将 NanoClaw 从 Apple Container 转换为 Docker，以支持跨平台。当用户想要在 Linux 上运行、切换到 Docker、启用跨平台部署或从 Apple Container 迁移时使用。触发词：“docker”、“linux support”、“convert to docker”、“cross-platform”或“replace apple container”。
disable-model-invocation: true
---

# 转换为 Docker

此技能将 NanoClaw 从 Apple Container（仅限 macOS）迁移到 Docker，以实现跨平台支持（macOS 和 Linux）。

**更改内容：**
- 容器运行时：Apple Container → Docker
- 挂载语法：`--mount type=bind,...,readonly` → `-v path:path:ro`
- 启动检查：`container system status` → `docker info`
- 构建命令：`container build/run` → `docker build/run`

**保持不变的内容：**
- Dockerfile（已经兼容 Docker）
- Agent 运行器代码
- 挂载安全/白名单验证
- 所有其他功能

## 先决条件

在开始之前验证 Docker 是否已安装：

```bash
docker --version && docker info >/dev/null 2>&1 && echo "Docker ready" || echo "Install Docker first"
```

如果未安装 Docker：
- **macOS**: 从 https://docker.com/products/docker-desktop 下载
- **Linux**: `curl -fsSL https://get.docker.com | sh && sudo systemctl start docker`

## 1. 更新容器运行器

编辑 `src/container-runner.ts`：

### 1a. 更新模块注释（大约第 3 行）

```typescript
// Before:
 * Spawns agent execution in Apple Container and handles IPC

// After:
 * Spawns agent execution in Docker container and handles IPC
```

### 1b. 更新目录挂载注释（大约第 88 行）

```typescript
// Before:
    // Apple Container only supports directory mounts, not file mounts

// After:
    // Docker bind mounts work with both files and directories
```

### 1c. 更新环境变通方法注释（大约第 120 行）

```typescript
// Before:
  // Environment file directory (workaround for Apple Container -i env var bug)

// After:
  // Environment file directory (keeps credentials out of process listings)
```

### 1d. 更新 buildContainerArgs 函数

使用 Docker 挂载语法替换整个函数：

```typescript
function buildContainerArgs(mounts: VolumeMount[]): string[] {
  const args: string[] = ['run', '-i', '--rm'];

  // Docker: -v with :ro suffix for readonly
  for (const mount of mounts) {
    if (mount.readonly) {
      args.push('-v', `${mount.hostPath}:${mount.containerPath}:ro`);
    } else {
      args.push('-v', `${mount.hostPath}:${mount.containerPath}`);
    }
  }

  args.push(CONTAINER_IMAGE);

  return args;
}
```

### 1e. 更新 spawn 命令（大约第 204 行）

```typescript
// Before:
    const container = spawn('container', containerArgs, {

// After:
    const container = spawn('docker', containerArgs, {
```

## 2. 更新启动检查

编辑 `src/index.ts`：

### 2a. 替换容器系统检查函数

找到 `ensureContainerSystemRunning()` 并完全替换为：

```typescript
function ensureDockerRunning(): void {
  try {
    execSync('docker info', { stdio: 'pipe', timeout: 10000 });
    logger.debug('Docker daemon is running');
  } catch {
    logger.error('Docker daemon is not running');
    console.error('\n╔════════════════════════════════════════════════════════════════╗');
    console.error('║  FATAL: Docker is not running                                  ║');
    console.error('║                                                                ║');
    console.error('║  Agents cannot run without Docker. To fix:                     ║');
    console.error('║  macOS: Start Docker Desktop                                   ║');
    console.error('║  Linux: sudo systemctl start docker                            ║');
    console.error('║                                                                ║');
    console.error('║  Install from: https://docker.com/products/docker-desktop      ║');
    console.error('╚════════════════════════════════════════════════════════════════╝\n');
    throw new Error('Docker is required but not running');
  }
}
```

### 2b. 更新 main() 中的函数调用

```typescript
// Before:
  ensureContainerSystemRunning();

// After:
  ensureDockerRunning();
```

## 3. 更新构建脚本

编辑 `container/build.sh`：

### 3a. 更新构建命令（大约第 15-16 行）

```bash
# Before:
# Build with Apple Container
container build -t "${IMAGE_NAME}:${TAG}" .

# After:
# Build with Docker
docker build -t "${IMAGE_NAME}:${TAG}" .
```

### 3b. 更新测试命令（大约第 23 行）

```bash
# Before:
echo "  echo '{...}' | container run -i ${IMAGE_NAME}:${TAG}"

# After:
echo "  echo '{...}' | docker run -i ${IMAGE_NAME}:${TAG}"
```

## 4. 更新文档

更新文档文件中的引用：

| 文件                   | 查找                          | 替换                |
| ---------------------- | ----------------------------- | ------------------- |
| `CLAUDE.md`            | "Apple Container (Linux VMs)" | "Docker containers" |
| `README.md`            | "Apple containers"            | "Docker containers" |
| `README.md`            | "Apple Container"             | "Docker"            |
| `README.md`            | Requirements section          | 更新为显示 Docker   |
| `docs/REQUIREMENTS.md` | "Apple Container"             | "Docker"            |
| `docs/SPEC.md`         | "APPLE CONTAINER"             | "DOCKER CONTAINER"  |
| `docs/SPEC.md`         | 所有 Apple Container 引用     | Docker 等效项       |

### 关键 README.md 更新：

**要求部分：**
```markdown
## Requirements

- macOS or Linux
- Node.js 20+
- [Claude Code](https://claude.ai/download)
- [Docker](https://docker.com/products/docker-desktop)
```

**FAQ - "Why Docker?":**
```markdown
**Why Docker?**

Docker provides cross-platform support (macOS and Linux), a large ecosystem, and mature tooling. Docker Desktop on macOS uses a lightweight Linux VM similar to other container solutions.
```

**FAQ - "Can I run this on Linux?":**
```markdown
**Can I run this on Linux?**

Yes. NanoClaw uses Docker, which works on both macOS and Linux. Just install Docker and run `/setup`.
```

## 5. 更新技能

### 5a. 更新 `.claude/skills/setup/SKILL.md`

将第 2 节“Install Apple Container”替换为 Docker 安装：

```markdown
## 2. Install Docker

Check if Docker is installed and running:

\`\`\`bash
docker --version && docker info >/dev/null 2>&1 && echo "Docker is running" || echo "Docker not running or not installed"
\`\`\`

If not installed or not running, tell the user:
> Docker is required for running agents in isolated environments.
>
> **macOS:**
> 1. Download Docker Desktop from https://docker.com/products/docker-desktop
> 2. Install and start Docker Desktop
> 3. Wait for the whale icon in the menu bar to stop animating
>
> **Linux:**
> \`\`\`bash
> curl -fsSL https://get.docker.com | sh
> sudo systemctl start docker
> sudo usermod -aG docker $USER  # Then log out and back in
> \`\`\`
>
> Let me know when you've completed these steps.

Wait for user confirmation, then verify:

\`\`\`bash
docker run --rm hello-world
\`\`\`
```

更新构建验证：
```markdown
Verify the build succeeded:

\`\`\`bash
docker images | grep nanoclaw-agent
echo '{}' | docker run -i --entrypoint /bin/echo nanoclaw-agent:latest "Container OK" || echo "Container build failed"
\`\`\`
```

更新故障排除部分以引用 Docker 命令。

### 5b. 更新 `.claude/skills/debug/SKILL.md`

将所有 `container` 命令替换为 `docker` 等效项：

| Before                                  | After                  |
| --------------------------------------- | ---------------------- |
| `container run`                         | `docker run`           |
| `container system status`               | `docker info`          |
| `container builder prune`               | `docker builder prune` |
| `container images`                      | `docker images`        |
| `--mount type=bind,source=...,readonly` | `-v ...:ro`            |

更新架构图标题：
```
Host (macOS/Linux)                    Container (Docker)
```

## 6. 构建并验证

进行所有更改后：

```bash
# Compile TypeScript
npm run build

# Build Docker image
./container/build.sh

# Verify image exists
docker images | grep nanoclaw-agent
```

## 7. 测试迁移

### 7a. 测试基本容器执行

```bash
echo '{}' | docker run -i --entrypoint /bin/echo nanoclaw-agent:latest "Container OK"
```

### 7b. 测试只读挂载

```bash
mkdir -p /tmp/test-ro && echo "test" > /tmp/test-ro/file.txt
docker run --rm --entrypoint /bin/bash -v /tmp/test-ro:/test:ro nanoclaw-agent:latest \
  -c "cat /test/file.txt && touch /test/new.txt 2>&1 || echo 'Write blocked (expected)'"
rm -rf /tmp/test-ro
```

预期：读取成功，写入失败并显示 "Read-only file system"。

### 7c. 测试读写挂载

```bash
mkdir -p /tmp/test-rw
docker run --rm --entrypoint /bin/bash -v /tmp/test-rw:/test nanoclaw-agent:latest \
  -c "echo 'test write' > /test/new.txt && cat /test/new.txt"
cat /tmp/test-rw/new.txt && rm -rf /tmp/test-rw
```

预期：两个操作都成功。

### 7d. 完整集成测试

```bash
npm run dev
# Send @AssistantName hello via WhatsApp
# Verify response received
```

## 故障排除

**Docker 未运行：**
- macOS: 从应用程序启动 Docker Desktop
- Linux: `sudo systemctl start docker`
- 验证: `docker info`

**Docker 套接字权限被拒绝 (Linux)：**
```bash
sudo usermod -aG docker $USER
# Log out and back in
```

**镜像构建失败：**
```bash
# Clean rebuild
docker builder prune -af
./container/build.sh
```

**容器无法写入已挂载的目录：**
检查主机上的目录权限。容器以 uid 1000 运行。

## 更改文件摘要

| 文件                            | 更改类型                   |
| ------------------------------- | -------------------------- |
| `src/container-runner.ts`       | 挂载语法，spawn 命令，注释 |
| `src/index.ts`                  | 启动检查函数               |
| `container/build.sh`            | 构建和运行命令             |
| `CLAUDE.md`                     | 快速上下文                 |
| `README.md`                     | 要求，常见问题解答         |
| `docs/REQUIREMENTS.md`          | 架构参考                   |
| `docs/SPEC.md`                  | 架构图，技术栈             |
| `.claude/skills/setup/SKILL.md` | 安装说明                   |
| `.claude/skills/debug/SKILL.md` | 调试命令                   |
