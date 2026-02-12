import path from 'path';

// 助理名称，默认为 'Andy'。可通过环境变量 ASSISTANT_NAME 覆盖。
export const ASSISTANT_NAME = process.env.ASSISTANT_NAME || 'Andy';
// 轮询间隔（毫秒），用于检查数据库中的新消息。
export const POLL_INTERVAL = 2000;
// 调度器轮询间隔（毫秒），用于检查计划任务。
export const SCHEDULER_POLL_INTERVAL = 60000;

// 容器挂载所需的绝对路径
const PROJECT_ROOT = process.cwd();
const HOME_DIR = process.env.HOME || '/Users/user';

// 挂载安全白名单：存储在项目根目录之外，永远不会挂载到容器中，
// 防止 Agent 篡改各种能够允许访问外部目录的配置。
export const MOUNT_ALLOWLIST_PATH = path.join(
  HOME_DIR,
  '.config',
  'nanoclaw',
  'mount-allowlist.json',
);
// 存储数据库和状态文件的目录
export const STORE_DIR = path.resolve(PROJECT_ROOT, 'store');
// 存储群组特定数据（如日志、记忆）的目录
export const GROUPS_DIR = path.resolve(PROJECT_ROOT, 'groups');
// 存储运行时数据（如 IPC 通信文件）的目录
export const DATA_DIR = path.resolve(PROJECT_ROOT, 'data');
// 主群组（管理员控制台）的文件夹名称
export const MAIN_GROUP_FOLDER = 'main';

// 容器镜像名称，默认为 'nanoclaw-agent:latest'
export const CONTAINER_IMAGE =
  process.env.CONTAINER_IMAGE || 'nanoclaw-agent:latest';
// 容器超时时间（毫秒），默认 30 分钟。超过此时间容器将被强制停止。
export const CONTAINER_TIMEOUT = parseInt(
  process.env.CONTAINER_TIMEOUT || '1800000',
  10,
);
// 容器最大输出大小（字节），默认 10MB。防止日志过大。
export const CONTAINER_MAX_OUTPUT_SIZE = parseInt(
  process.env.CONTAINER_MAX_OUTPUT_SIZE || '10485760',
  10,
); // 10MB default
// IPC（进程间通信）轮询间隔（毫秒）
export const IPC_POLL_INTERVAL = 1000;
// 空闲超时时间（毫秒），默认 30 分钟。
// 上次结果返回后，容器保持存活的时间，以便处理后续对话。
export const IDLE_TIMEOUT = parseInt(
  process.env.IDLE_TIMEOUT || '1800000',
  10,
); // 30min default
// 最大并发容器数量，默认为 5。防止资源耗尽。
export const MAX_CONCURRENT_CONTAINERS = Math.max(
  1,
  parseInt(process.env.MAX_CONCURRENT_CONTAINERS || '5', 10) || 5,
);

// 转义正则表达式中的特殊字符
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 触发词模式：以 @助理名称 开头，不区分大小写。
export const TRIGGER_PATTERN = new RegExp(
  `^@${escapeRegex(ASSISTANT_NAME)}\\b`,
  'i',
);

// 计划任务的时区配置（Cron 表达式等）
// 默认使用系统时区
export const TIMEZONE =
  process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
