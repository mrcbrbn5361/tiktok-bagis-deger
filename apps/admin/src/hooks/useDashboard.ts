import { useCallback, useEffect, useState } from 'react';

import type {
  AppStatusSnapshot,
  OverlayOrientation,
  ServerToClientMessage,
} from '@tiktok-gift-counter/shared';

import {
  connectTikTok,
  dismissPendingGift as dismissPendingGiftRequest,
  disconnectTikTok,
  fetchStatus,
  postTestTick,
  sendTestGift,
  startTunnel as startTunnelRequest,
  stopTunnel as stopTunnelRequest,
  updateGiftPrice,
  updateOrientation,
} from '../api.js';

export type SocketState = 'connecting' | 'open' | 'closed';

function applyMessage(
  current: AppStatusSnapshot,
  message: ServerToClientMessage,
): AppStatusSnapshot {
  switch (message.type) {
    case 'hello':
      return {
        ...current,
        connection: message.connection,
        session: message.session,
        settings: message.settings,
        testTick: message.testTick,
        pendingGifts: message.pendingGifts ?? current.pendingGifts,
        giftFeed: message.giftFeed ?? current.giftFeed,
        metrics: message.metrics ?? current.metrics,
        tunnel: message.tunnel ?? current.tunnel,
      };
    case 'status':
      return { ...current, connection: message.connection };
    case 'metrics':
      return { ...current, metrics: message.metrics };
    case 'tunnel':
      return { ...current, tunnel: message.tunnel };
    case 'session':
      return { ...current, session: message.session };
    case 'settings':
      return { ...current, settings: message.settings };
    case 'test-tick':
      return { ...current, testTick: message.count };
    case 'pending-gifts':
      return { ...current, pendingGifts: message.gifts };
    case 'gift-feed':
      return { ...current, giftFeed: message.items };
    case 'gift':
    case 'pong':
    case 'error':
      return current;
    default:
      return current;
  }
}

export interface Dashboard {
  status: AppStatusSnapshot | null;
  socketState: SocketState;
  error: string | null;
  tick: () => Promise<void>;
  setOrientation: (orientation: OverlayOrientation) => Promise<void>;
  setGiftPrice: (giftId: string, giftName: string, unitKurus: number) => Promise<void>;
  dismissPendingGift: (msgId: string) => Promise<void>;
  connect: (username: string) => Promise<void>;
  disconnect: () => Promise<void>;
  testGift: () => Promise<void>;
  startTunnel: () => Promise<void>;
  stopTunnel: () => Promise<void>;
  clearError: () => void;
}

export function useDashboard(): Dashboard {
  const [status, setStatus] = useState<AppStatusSnapshot | null>(null);
  const [socketState, setSocketState] = useState<SocketState>('connecting');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchStatus()
      .then((snapshot) => {
        if (!cancelled) setStatus(snapshot);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Durum alınamadı');
      });

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);

    socket.addEventListener('open', () => setSocketState('open'));
    socket.addEventListener('close', () => setSocketState('closed'));
    socket.addEventListener('message', (event: MessageEvent<string>) => {
      try {
        const message = JSON.parse(event.data) as ServerToClientMessage;
        setStatus((current) => (current ? applyMessage(current, message) : current));
      } catch {
        setError('Sunucudan geçersiz WebSocket mesajı geldi');
      }
    });

    return () => {
      cancelled = true;
      socket.close();
    };
  }, []);

  const tick = useCallback(async () => {
    try {
      setError(null);
      const { count } = await postTestTick();
      setStatus((current) => (current ? { ...current, testTick: count } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Test sayacı artırılamadı');
    }
  }, []);

  const setOrientation = useCallback(async (orientation: OverlayOrientation) => {
    try {
      setError(null);
      const settings = await updateOrientation(orientation);
      setStatus((current) => (current ? { ...current, settings } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Yön ayarı kaydedilemedi');
    }
  }, []);

  const setGiftPrice = useCallback(async (giftId: string, giftName: string, unitKurus: number) => {
    try {
      setError(null);
      await updateGiftPrice({ giftId, giftName, unitKurus });
      // Sunucu eşleşen bekleyen hediyeleri önce listeden çıkarır; WebSocket kapalıysa da senkron kal.
      setStatus((current) =>
        current
          ? { ...current, pendingGifts: current.pendingGifts.filter((g) => g.giftId !== giftId) }
          : current,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Hediye fiyatı kaydedilemedi');
      throw cause instanceof Error ? cause : new Error('Hediye fiyatı kaydedilemedi');
    }
  }, []);

  const dismissPendingGift = useCallback(async (msgId: string) => {
    try {
      setError(null);
      const pendingGifts = await dismissPendingGiftRequest(msgId);
      setStatus((current) => (current ? { ...current, pendingGifts } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Hediye yoksayılamadı');
      throw cause instanceof Error ? cause : new Error('Hediye yoksayılamadı');
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const connect = useCallback(async (username: string) => {
    try {
      setError(null);
      const connection = await connectTikTok(username);
      setStatus((current) => (current ? { ...current, connection } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'TikTok bağlantısı başlatılamadı');
    }
  }, []);

  const disconnect = useCallback(async () => {
    try {
      setError(null);
      const connection = await disconnectTikTok();
      setStatus((current) => (current ? { ...current, connection } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'TikTok bağlantısı kesilemedi');
    }
  }, []);

  const testGift = useCallback(async () => {
    try {
      setError(null);
      await sendTestGift();
      // Akış ve bekleyen liste WebSocket'ten gelir; soket kapalıysa tam durumu yeniden çek.
      setStatus(await fetchStatus());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Test hediyesi gönderilemedi');
    }
  }, []);

  const startTunnel = useCallback(async () => {
    try {
      setError(null);
      const tunnel = await startTunnelRequest();
      setStatus((current) => (current ? { ...current, tunnel } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tünel başlatılamadı');
    }
  }, []);

  const stopTunnel = useCallback(async () => {
    try {
      setError(null);
      const tunnel = await stopTunnelRequest();
      setStatus((current) => (current ? { ...current, tunnel } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tünel durdurulamadı');
    }
  }, []);

  return {
    status,
    socketState,
    error,
    tick,
    setOrientation,
    setGiftPrice,
    dismissPendingGift,
    connect,
    disconnect,
    testGift,
    startTunnel,
    stopTunnel,
    clearError,
  };
}
