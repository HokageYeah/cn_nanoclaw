/**
 * WhatsApp 认证脚本 (WhatsApp Authentication Script)
 *
 * 在设置阶段运行此脚本以进行 WhatsApp 身份验证。
 * 它会显示二维码，等待用户扫描，保存凭据，然后退出。
 *
 * 用法: npx tsx src/whatsapp-auth.ts
 */
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

import makeWASocket, {
  DisconnectReason,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

// 认证数据存储目录
const AUTH_DIR = './store/auth';

const logger = pino({
  level: 'warn', // 安静模式 - 只显示错误
});

async function authenticate(): Promise<void> {
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  // 使用多文件认证状态，避免单个大文件
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  if (state.creds.registered) {
    console.log('✓ Always authenticated with WhatsApp (已认证)');
    console.log(
      '  To re-authenticate, delete the store/auth folder and run again. (若需重新认证，请删除 store/auth 目录)',
    );
    process.exit(0);
  }

  console.log('Starting WhatsApp authentication... (正在启动 WhatsApp 认证)\n');

  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    printQRInTerminal: false, // 我们自己打印，以控制格式
    logger,
    browser: ['NanoClaw', 'Chrome', '1.0.0'],
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('Scan this QR code with WhatsApp: (请用 WhatsApp 扫描二维码)\n');
      console.log('  1. Open WhatsApp on your phone (打开手机 WhatsApp)');
      console.log('  2. Tap Settings → Linked Devices → Link a Device (设置 → 已连接设备 → 连接设备)');
      console.log('  3. Point your camera at the QR code below (扫描下方二维码)\n');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      const reason = (lastDisconnect?.error as any)?.output?.statusCode;

      if (reason === DisconnectReason.loggedOut) {
        console.log('\n✗ Logged out. Delete store/auth and try again. (已登出，请删除 store/auth 重试)');
        process.exit(1);
      } else {
        console.log('\n✗ Connection failed. Please try again. (连接失败，请重试)');
        process.exit(1);
      }
    }

    if (connection === 'open') {
      console.log('\n✓ Successfully authenticated with WhatsApp! (认证成功！)');
      console.log('  Credentials saved to store/auth/ (凭据已保存)');
      console.log('  You can now start the NanoClaw service. (现在可以启动 NanoClaw 服务了)\n');

      // 等待片刻以确保凭据保存完成，然后退出
      setTimeout(() => process.exit(0), 1000);
    }
  });

  // 监听凭据更新事件并保存
  sock.ev.on('creds.update', saveCreds);
}

authenticate().catch((err) => {
  console.error('Authentication failed:', err.message);
  process.exit(1);
});
