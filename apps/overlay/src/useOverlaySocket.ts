import { useEffect, useState } from 'react';

import type {
  AppSettings,
  GiftEvent,
  ServerToClientMessage,
  SessionSummary,
  TikTokConnectionStatus,
} from '@tiktok-gift-counter/shared';

export type SocketState = 'connecting' | 'open' | 'closed';

export interface OverlayState {
  socket: SocketState;
  serverConnection: TikTokConnectionStatus | null;
  session: SessionSummary | null;
  settings: AppSettings | null;
  testTick: number;
  lastGift: GiftEvent | null;
  error: string | null;
}

const INITIAL_STATE: OverlayState = {
  socket: 'connecting',
  serverConnection: null,
  session: null,
  settings: null,
  testTick: 0,
  lastGift: null,
  error: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMessage(raw: string): ServerToClientMessage | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return null;
    return parsed as unknown as ServerToClientMessage;
  } catch {
    return null;
  }
}

export function useOverlaySocket(token: string | null): OverlayState {
  const [state, setState] = useState<OverlayState>(INITIAL_STATE);

  useEffect(() => {
    if (!token) return;

    let disposed = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = (): void => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(
        `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`,
      );

      socket.addEventListener('open', () => {
        setState((current) => ({ ...current, socket: 'open', error: null }));
      });

      socket.addEventListener('message', (event: MessageEvent<string>) => {
        const message = parseMessage(event.data);
        if (!message) {
          setState((current) => ({ ...current, error: 'Geçersiz sunucu mesajı' }));
          return;
        }
        switch (message.type) {
          case 'hello':
            setState((current) => ({
              ...current,
              serverConnection: message.connection,
              session: message.session,
              settings: message.settings,
              testTick: message.testTick,
            }));
            break;
          case 'status':
            setState((current) => ({ ...current, serverConnection: message.connection }));
            break;
          case 'session':
            setState((current) => ({ ...current, session: message.session }));
            break;
          case 'settings':
            setState((current) => ({ ...current, settings: message.settings }));
            break;
          case 'test-tick':
            setState((current) => ({ ...current, testTick: message.count }));
            break;
          case 'gift':
            setState((current) => ({ ...current, lastGift: message.gift }));
            break;
          case 'error':
            setState((current) => ({ ...current, error: message.message }));
            break;
          case 'pong':
          case 'metrics':
          case 'tunnel':
          case 'gift-feed':
          case 'pending-gifts':
            break;
        }
      });

      socket.addEventListener('close', () => {
        if (disposed) return;
        setState((current) => ({ ...current, socket: 'closed' }));
        retryTimer = window.setTimeout(connect, 2000);
      });

      socket.addEventListener('error', () => {
        setState((current) => ({ ...current, error: 'WebSocket bağlantı hatası' }));
      });
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [token]);

  return state;
}
