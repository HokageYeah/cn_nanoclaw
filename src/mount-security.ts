/**
 * NanoClaw 挂载安全模块 (Mount Security Module)
 *
 * 负责根据项目根目录之外的白名单验证额外的挂载点。
 * 这可以防止容器内的 Agent 修改安全配置。
 *
 * 白名单位置: ~/.config/nanoclaw/mount-allowlist.json
 */
import fs from 'fs';
import path from 'path';
import pino from 'pino';

import { MOUNT_ALLOWLIST_PATH } from './config.js';
import { AdditionalMount, AllowedRoot, MountAllowlist } from './types.js';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: { target: 'pino-pretty', options: { colorize: true } },
});

// 在内存中缓存白名单 - 仅在进程重启时重新加载
let cachedAllowlist: MountAllowlist | null = null;
let allowlistLoadError: string | null = null;

/**
 * 默认的被阻止的模式 - 这些路径永远不会被挂载
 */
const DEFAULT_BLOCKED_PATTERNS = [
  '.ssh',
  '.gnupg',
  '.gpg',
  '.aws',
  '.azure',
  '.gcloud',
  '.kube',
  '.docker',
  'credentials',
  '.env',
  '.netrc',
  '.npmrc',
  '.pypirc',
  'id_rsa',
  'id_ed25519',
  'private_key',
  '.secret',
];

/**
 * 从外部配置位置加载挂载白名单。
 * 如果文件不存在或无效，返回 null。
 * 结果在进程的整个生命周期内缓存在内存中。
 */
export function loadMountAllowlist(): MountAllowlist | null {
  if (cachedAllowlist !== null) {
    return cachedAllowlist;
  }

  if (allowlistLoadError !== null) {
    // 已经尝试过并失败，为了避免刷屏日志，不再重试
    return null;
  }

  try {
    if (!fs.existsSync(MOUNT_ALLOWLIST_PATH)) {
      allowlistLoadError = `Mount allowlist not found at ${MOUNT_ALLOWLIST_PATH}`;
      logger.warn(
        { path: MOUNT_ALLOWLIST_PATH },
        '未找到挂载白名单 - 额外的挂载将被阻止。' +
          '请创建该文件以启用额外的挂载功能。',
      );
      return null;
    }

    const content = fs.readFileSync(MOUNT_ALLOWLIST_PATH, 'utf-8');
    const allowlist = JSON.parse(content) as MountAllowlist;

    // 验证结构
    if (!Array.isArray(allowlist.allowedRoots)) {
      throw new Error('allowedRoots must be an array');
    }

    if (!Array.isArray(allowlist.blockedPatterns)) {
      throw new Error('blockedPatterns must be an array');
    }

    if (typeof allowlist.nonMainReadOnly !== 'boolean') {
      throw new Error('nonMainReadOnly must be a boolean');
    }

    // 与默认的被阻止模式合并
    const mergedBlockedPatterns = [
      ...new Set([...DEFAULT_BLOCKED_PATTERNS, ...allowlist.blockedPatterns]),
    ];
    allowlist.blockedPatterns = mergedBlockedPatterns;

    cachedAllowlist = allowlist;
    logger.info(
      {
        path: MOUNT_ALLOWLIST_PATH,
        allowedRoots: allowlist.allowedRoots.length,
        blockedPatterns: allowlist.blockedPatterns.length,
      },
      '挂载白名单加载成功',
    );

    return cachedAllowlist;
  } catch (err) {
    allowlistLoadError = err instanceof Error ? err.message : String(err);
    logger.error(
      {
        path: MOUNT_ALLOWLIST_PATH,
        error: allowlistLoadError,
      },
      '加载挂载白名单失败 - 额外的挂载将被阻止',
    );
    return null;
  }
}

/**
 * 展开 ~ 为主目录，并解析为绝对路径
 */
function expandPath(p: string): string {
  const homeDir = process.env.HOME || '/Users/user';
  if (p.startsWith('~/')) {
    return path.join(homeDir, p.slice(2));
  }
  if (p === '~') {
    return homeDir;
  }
  return path.resolve(p);
}

/**
 * 获取真实路径，解析符号链接。
 * 如果路径不存在，返回 null。
 */
function getRealPath(p: string): string | null {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

/**
 * 检查路径是否匹配任何被阻止的模式
 */
function matchesBlockedPattern(
  realPath: string,
  blockedPatterns: string[],
): string | null {
  const pathParts = realPath.split(path.sep);

  for (const pattern of blockedPatterns) {
    // 检查是否有任何路径组件匹配模式
    for (const part of pathParts) {
      if (part === pattern || part.includes(pattern)) {
        return pattern;
      }
    }

    // 同时检查完整路径是否包含模式
    if (realPath.includes(pattern)) {
      return pattern;
    }
  }

  return null;
}

/**
 * 检查真实路径是否在允许的根目录下
 */
function findAllowedRoot(
  realPath: string,
  allowedRoots: AllowedRoot[],
): AllowedRoot | null {
  for (const root of allowedRoots) {
    const expandedRoot = expandPath(root.path);
    const realRoot = getRealPath(expandedRoot);

    if (realRoot === null) {
      // 允许的根目录不存在，跳过
      continue;
    }

    // 检查 realPath 是否在 realRoot 下
    const relative = path.relative(realRoot, realPath);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      return root;
    }
  }

  return null;
}

/**
 * 验证容器路径，防止逃逸出 /workspace/extra/
 */
function isValidContainerPath(containerPath: string): boolean {
  // 不能包含 .. 以防止路径遍历
  if (containerPath.includes('..')) {
    return false;
  }

  // 不能是绝对路径（它会被添加 /workspace/extra/ 前缀）
  if (containerPath.startsWith('/')) {
    return false;
  }

  // 不能可为空
  if (!containerPath || containerPath.trim() === '') {
    return false;
  }

  return true;
}

export interface MountValidationResult {
  allowed: boolean;
  reason: string;
  realHostPath?: string;
  resolvedContainerPath?: string;
  effectiveReadonly?: boolean;
}

/**
 * 验证单个额外的挂载点是否符合白名单。
 * 返回带有原因的验证结果。
 */
export function validateMount(
  mount: AdditionalMount,
  isMain: boolean,
): MountValidationResult {
  const allowlist = loadMountAllowlist();

  // 如果没有白名单，阻止一切额外挂载
  if (allowlist === null) {
    return {
      allowed: false,
      reason: `未配置挂载白名单，路径：${MOUNT_ALLOWLIST_PATH}`,
    };
  }

  // 如果未指定 containerPath，则从 hostPath 的基本名称派生
  const containerPath = mount.containerPath || path.basename(mount.hostPath);

  // 验证容器路径（简单的检查）
  if (!isValidContainerPath(containerPath)) {
    return {
      allowed: false,
      reason: `无效的容器路径："${containerPath}" - 必须是相对路径，不能为空，且不能包含 ".."`,
    };
  }

  // 展开并解析主机路径
  const expandedPath = expandPath(mount.hostPath);
  const realPath = getRealPath(expandedPath);

  if (realPath === null) {
    return {
      allowed: false,
      reason: `主机路径不存在："${mount.hostPath}" (解析为: "${expandedPath}")`,
    };
  }

  // 检查是否在被阻止的列表中
  const blockedMatch = matchesBlockedPattern(
    realPath,
    allowlist.blockedPatterns,
  );
  if (blockedMatch !== null) {
    return {
      allowed: false,
      reason: `路径匹配了被阻止的模式 "${blockedMatch}": "${realPath}"`,
    };
  }

  // 检查是否在允许的根目录下
  const allowedRoot = findAllowedRoot(realPath, allowlist.allowedRoots);
  if (allowedRoot === null) {
    return {
      allowed: false,
      reason: `路径 "${realPath}" 不在任何允许的根目录下。允许的根目录：${allowlist.allowedRoots
        .map((r) => expandPath(r.path))
        .join(', ')}`,
    };
  }

  // 确定有效的只读状态
  const requestedReadWrite = mount.readonly === false;
  let effectiveReadonly = true; // 默认为只读

  if (requestedReadWrite) {
    if (!isMain && allowlist.nonMainReadOnly) {
      // 非主群组强制只读
      effectiveReadonly = true;
      logger.info(
        {
          mount: mount.hostPath,
        },
        '非主群组，挂载点强制为只读',
      );
    } else if (!allowedRoot.allowReadWrite) {
      // 该根目路不允许读写
      effectiveReadonly = true;
      logger.info(
        {
          mount: mount.hostPath,
          root: allowedRoot.path,
        },
        '根目录配置不允许读写，挂载点强制为只读',
      );
    } else {
      // 允许读写
      effectiveReadonly = false;
    }
  }

  return {
    allowed: true,
    reason: `在允许的根目录 "${allowedRoot.path}" 下${allowedRoot.description ? ` (${allowedRoot.description})` : ''}`,
    realHostPath: realPath,
    resolvedContainerPath: containerPath,
    effectiveReadonly,
  };
}

/**
 * 验证群组的所有额外挂载。
 * 返回经过验证的挂载点数组（仅包含通过验证的）。
 * 对被拒绝的挂载点记录警告日志。
 */
export function validateAdditionalMounts(
  mounts: AdditionalMount[],
  groupName: string,
  isMain: boolean,
): Array<{
  hostPath: string;
  containerPath: string;
  readonly: boolean;
}> {
  const validatedMounts: Array<{
    hostPath: string;
    containerPath: string;
    readonly: boolean;
  }> = [];

  for (const mount of mounts) {
    const result = validateMount(mount, isMain);

    if (result.allowed) {
      validatedMounts.push({
        hostPath: result.realHostPath!,
        containerPath: `/workspace/extra/${result.resolvedContainerPath}`,
        readonly: result.effectiveReadonly!,
      });

      logger.debug(
        {
          group: groupName,
          hostPath: result.realHostPath,
          containerPath: result.resolvedContainerPath,
          readonly: result.effectiveReadonly,
          reason: result.reason,
        },
        '挂载点验证通过',
      );
    } else {
      logger.warn(
        {
          group: groupName,
          requestedPath: mount.hostPath,
          containerPath: mount.containerPath,
          reason: result.reason,
        },
        '额外的挂载点被拒绝 (REJECTED)',
      );
    }
  }

  return validatedMounts;
}

/**
 * 生成用户可自定义的白名单模板
 */
export function generateAllowlistTemplate(): string {
  const template: MountAllowlist = {
    allowedRoots: [
      {
        path: '~/projects',
        allowReadWrite: true,
        description: 'Development projects',
      },
      {
        path: '~/repos',
        allowReadWrite: true,
        description: 'Git repositories',
      },
      {
        path: '~/Documents/work',
        allowReadWrite: false,
        description: 'Work documents (read-only)',
      },
    ],
    blockedPatterns: [
      // 除了默认模式之外的额外模式
      'password',
      'secret',
      'token',
    ],
    nonMainReadOnly: true,
  };

  return JSON.stringify(template, null, 2);
}
