/**
 * 额外的挂载点配置接口
 */
export interface AdditionalMount {
  hostPath: string; // 主机上的绝对路径（支持 ~ 代表主目录）
  containerPath?: string; // 可选 - 默认为 hostPath 的基本名称。挂载到容器内的 /workspace/extra/{value}
  readonly?: boolean; // 默认值：true（为了安全起见，默认为只读）
}

/**
 * 挂载白名单 - 额外挂载的安全配置
 * 此文件应存储在 ~/.config/nanoclaw/mount-allowlist.json
 * 并且绝不会挂载到任何容器中，从而防止 Agent 篡改。
 */
export interface MountAllowlist {
  // 允许挂载到容器的根目录列表
  allowedRoots: AllowedRoot[];
  // 即使在允许的根目录下，也禁止挂载的路径通配符（例如 ".ssh", ".gnupg"）
  blockedPatterns: string[];
  // 如果为 true，非主群组（Non-Main）只能以只读方式挂载，忽略其他配置
  nonMainReadOnly: boolean;
}

/**
 * 允许的根目录配置
 */
export interface AllowedRoot {
  // 绝对路径或 ~ 代表主目录（例如 "~/projects", "/var/repos"）
  path: string;
  // 是否允许在此根目录下进行读写挂载
  allowReadWrite: boolean;
  // 可选的描述信息，用于文档说明
  description?: string;
}

/**
 * 容器配置接口
 */
export interface ContainerConfig {
  additionalMounts?: AdditionalMount[]; // 额外的挂载点列表
  timeout?: number; // 超时时间，默认：300000（5分钟）
}

/**
 * 已注册群组接口
 */
export interface RegisteredGroup {
  name: string; // 群组名称
  folder: string; // 群组对应的文件夹名称
  trigger: string; // 触发词（例如 "@Andy"）
  added_at: string; // 添加时间
  containerConfig?: ContainerConfig; // 容器配置
  requiresTrigger?: boolean; // 是否需要触发词。默认：群组为 true，个人聊天为 false
}

/**
 * 新消息接口
 */
export interface NewMessage {
  id: string; // 消息 ID
  chat_jid: string; // 聊天会话 JID (WhatsApp ID)
  sender: string; // 发送者 JID
  sender_name: string; // 发送者名称
  content: string; // 消息内容
  timestamp: string; // 时间戳
}

/**
 * 计划任务接口
 */
export interface ScheduledTask {
  id: string; // 任务 ID
  group_folder: string; // 关联的群组文件夹
  chat_jid: string; // 关联的聊天 JID
  prompt: string; // 任务提示词（Prompt）
  schedule_type: 'cron' | 'interval' | 'once'; // 调度类型：Crontab表达式、间隔、一次性
  schedule_value: string; // 调度值（例如 "0 9 * * *" 或 "3600"）
  context_mode: 'group' | 'isolated'; // 上下文模式：群组上下文或隔离上下文
  next_run: string | null; // 下次运行时间
  last_run: string | null; // 上次运行时间
  last_result: string | null; // 上次运行结果
  status: 'active' | 'paused' | 'completed'; // 任务状态
  created_at: string; // 创建时间
}

/**
 * 任务运行日志接口
 */
export interface TaskRunLog {
  task_id: string; // 任务 ID
  run_at: string; // 运行时间
  duration_ms: number; // 持续时间（毫秒）
  status: 'success' | 'error'; // 状态
  result: string | null; // 结果
  error: string | null; // 错误信息
}
