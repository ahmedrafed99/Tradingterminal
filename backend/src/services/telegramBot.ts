import TelegramBot from 'node-telegram-bot-api';
import { listConnected, getAdapter, getDefaultExchangeId } from '../adapters/registry';
import { getOwnerUserId } from '../identity/admin';
import { disconnectBroker } from './brokerConnections';
import { sendToUser } from './eventsService';

/**
 * Owner's remote kill switch. Commands act only on the owner admin's broker
 * connections (ADMIN_EMAILS), never on other users'.
 */
let bot: TelegramBot | null = null;
let allowedChatId: number | null = null;

/** Commands are only accepted from the configured chat — without one, the bot ignores everyone. */
function isAuthorized(chatId: number): boolean {
  return allowedChatId !== null && chatId === allowedChatId;
}

function handleDisconnect(chatId: number): void {
  const owner = getOwnerUserId();
  const connected = owner != null ? listConnected(owner) : [];
  if (owner == null || connected.length === 0) {
    bot!.sendMessage(chatId, 'Already disconnected.');
    return;
  }
  disconnectBroker(owner);
  sendToUser(owner, { type: 'disconnect' });
  bot!.sendMessage(chatId, `Disconnected from: ${connected.join(', ')}`);
}

function handleStatus(chatId: number): void {
  const owner = getOwnerUserId();
  const connected = owner != null ? listConnected(owner) : [];
  if (owner == null || connected.length === 0) {
    bot!.sendMessage(chatId, 'Status: Not connected.');
    return;
  }
  const defaultId = getDefaultExchangeId(owner);
  const lines = connected.map((id) => {
    const status = getAdapter(owner, id).auth.getStatus();
    const label = id === defaultId ? `${id} (default)` : id;
    return `• ${label}: ${JSON.stringify(status)}`;
  });
  bot!.sendMessage(chatId, `Status: Connected\n${lines.join('\n')}`);
}

export function start(): void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;

  const rawId = process.env.TELEGRAM_ALLOWED_CHAT_ID;
  allowedChatId = rawId ? parseInt(rawId, 10) : null;
  if (allowedChatId === null || Number.isNaN(allowedChatId)) {
    allowedChatId = null;
    console.warn('[telegram] TELEGRAM_ALLOWED_CHAT_ID is not set — the bot will ignore all commands');
  }

  bot = new TelegramBot(token, { polling: true });

  bot.on('polling_error', (err) => {
    console.error('[telegram] Polling error:', err.message);
  });

  bot.onText(/\/disconnect/, (msg) => {
    if (!isAuthorized(msg.chat.id)) return;
    handleDisconnect(msg.chat.id);
  });

  bot.onText(/\/status/, (msg) => {
    if (!isAuthorized(msg.chat.id)) return;
    handleStatus(msg.chat.id);
  });

  console.log('[telegram] Bot started.');
}

export function stop(): void {
  if (bot) {
    bot.stopPolling();
    bot = null;
  }
}
