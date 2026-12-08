import { randomUUID } from 'node:crypto';

import type {
  AppSettings,
  CloudflareTunnelStatus,
  GiftPriceTable,
  PendingGiftList,
  PersistentConnectionMetrics,
  SessionSummary,
  TikTokConnectionStatus,
  TunnelHistory,
} from '@tiktok-gift-counter/shared';

export function nowIso(): string {
  return new Date().toISOString();
}

export function createDefaultSettings(at: string = nowIso()): AppSettings {
  return {
    version: 1,
    overlay: {
      orientation: 'auto',
      showConnectionStatus: true,
      accentColor: '#22c55e',
      title: 'TikTok Hediye Sayacı',
    },
    goalKurus: 0,
    updatedAt: at,
  };
}

export function createDefaultGiftPrices(): GiftPriceTable {
  return {
    version: 1,
    entries: {},
  };
}

export function createDefaultPendingGifts(): PendingGiftList {
  return {
    version: 1,
    items: [],
  };
}

export function createDefaultSession(at: string = nowIso()): SessionSummary {
  return {
    id: randomUUID(),
    startedAt: at,
    endedAt: null,
    totalKurus: 0,
    giftCount: 0,
    gifters: {},
  };
}

export function createDisconnectedStatus(at: string = nowIso()): TikTokConnectionStatus {
  return {
    state: 'disconnected',
    username: null,
    roomId: null,
    lastError: null,
    lastConnectedAt: null,
    reconnectAttempt: null,
    updatedAt: at,
  };
}

export function createEmptyTunnelStatus(at: string = nowIso()): CloudflareTunnelStatus {
  return {
    state: 'stopped',
    publicUrl: null,
    overlayUrl: null,
    lastError: null,
    restarts: 0,
    pid: null,
    updatedAt: at,
  };
}

export function createDefaultPersistentConnectionMetrics(
  at: string = nowIso(),
): PersistentConnectionMetrics {
  return {
    version: 1,
    totals: { attempts: 0, successes: 0, reconnects: 0, signErrors: 0, rateLimitErrors: 0 },
    lastConnectionAt: null,
    lastDisconnectAt: null,
    lastError: null,
    lastUsername: null,
    lastRoomId: null,
    lastDisconnectReason: null,
    totalConnectedMs: 0,
    history: [],
    updatedAt: at,
  };
}

export function createDefaultTunnelHistory(): TunnelHistory {
  return { version: 1, entries: [] };
}
