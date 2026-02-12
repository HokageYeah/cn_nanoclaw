import pino from 'pino';

// 此文件配置应用的日志记录器
// 使用 pino 库，支持 JSON 格式输出，也可通过 pino-pretty 美化输出
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info', // 默认日志级别为 info
  transport: { target: 'pino-pretty', options: { colorize: true } }, // 使用 pino-pretty 进行彩色输出
});

// 将未捕获的异常（Uncaught Exception）路由到 pino
// 这样可以确保错误信息包含时间戳，并记录到标准错误流（stderr）
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1); // 发生致命错误时退出进程
});

// 将未处理的 Promise 拒绝（Unhandled Rejection）路由到 pino
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled rejection');
});
