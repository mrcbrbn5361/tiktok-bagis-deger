import { WebSocket, type RawData } from 'ws';

import type { ErrorMessage, PongMessage } from '@tiktok-gift-counter/shared';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * FAZ 2'de istemci bağlantıları salt okunurdur.
 * Tek geçerli istemci mesajı ping'tir; diğerleri açık bir hata ile reddedilir.
 */
export function handleClientMessage(raw: RawData, socket: WebSocket): void {
  const send = (message: ErrorMessage | PongMessage): void => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString());
  } catch {
    send({ type: 'error', code: 'INVALID_MESSAGE', message: 'Mesaj geçerli JSON değil.' });
    return;
  }

  if (!isRecord(parsed) || parsed.type !== 'ping') {
    send({
      type: 'error',
      code: 'READ_ONLY',
      message: 'Bu bağlantı salt okunurdur; yalnızca ping gönderilebilir.',
    });
    return;
  }

  send({ type: 'pong', at: new Date().toISOString() });
}
