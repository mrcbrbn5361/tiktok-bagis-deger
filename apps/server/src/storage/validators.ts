import type {
  AppSettings,
  GiftEvent,
  GiftPriceEntry,
  GiftPriceTable,
  GifterTotal,
  OverlayOrientation,
  PendingGift,
  PendingGiftList,
  SessionSummary,
} from '@tiktok-gift-counter/shared';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown, maxLength = 500): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function invalid(file: string, detail: string): never {
  throw new Error(`${file} geçersiz: ${detail}`);
}

const ORIENTATIONS: readonly OverlayOrientation[] = ['auto', 'horizontal', 'vertical'];

export function parseAppSettings(value: unknown, file = 'ayarlar'): AppSettings {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');

  const overlay = value.overlay;
  if (!isRecord(overlay)) invalid(file, 'overlay nesnesi eksik');
  if (
    typeof overlay.orientation !== 'string' ||
    !ORIENTATIONS.includes(overlay.orientation as OverlayOrientation)
  ) {
    invalid(file, 'overlay.orientation auto|horizontal|vertical olmalı');
  }
  if (typeof overlay.showConnectionStatus !== 'boolean') {
    invalid(file, 'overlay.showConnectionStatus boolean olmalı');
  }
  if (typeof overlay.accentColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(overlay.accentColor)) {
    invalid(file, 'overlay.accentColor #RRGGBB biçiminde olmalı');
  }
  if (!isNonEmptyString(overlay.title, 80)) invalid(file, 'overlay.title 1-80 karakter olmalı');
  if (!isNonNegativeSafeInteger(value.goalKurus)) {
    invalid(file, 'goalKurus negatif olmayan tam sayı (kuruş) olmalı');
  }
  if (!isNonEmptyString(value.updatedAt, 64)) invalid(file, 'updatedAt eksik');

  return {
    version: 1,
    overlay: {
      orientation: overlay.orientation as OverlayOrientation,
      showConnectionStatus: overlay.showConnectionStatus,
      accentColor: overlay.accentColor,
      title: overlay.title,
    },
    goalKurus: value.goalKurus,
    updatedAt: value.updatedAt,
  };
}

function parseGiftPriceEntry(value: unknown, key: string, file: string): GiftPriceEntry {
  if (!isRecord(value)) invalid(file, `entries.${key} nesne olmalı`);
  if (!isNonEmptyString(value.giftId, 64)) invalid(file, `entries.${key}.giftId eksik`);
  if (value.giftId !== key) invalid(file, `entries.${key}.giftId anahtarla eşleşmeli`);
  if (!isNonEmptyString(value.giftName, 120)) invalid(file, `entries.${key}.giftName eksik`);
  if (!isNonNegativeSafeInteger(value.unitKurus)) {
    invalid(file, `entries.${key}.unitKurus negatif olmayan tam sayı olmalı`);
  }
  if (!isNonEmptyString(value.updatedAt, 64)) invalid(file, `entries.${key}.updatedAt eksik`);
  return {
    giftId: value.giftId,
    giftName: value.giftName,
    unitKurus: value.unitKurus,
    updatedAt: value.updatedAt,
  };
}

export function parseGiftPriceTable(value: unknown, file = 'hediye fiyatları'): GiftPriceTable {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');
  if (!isRecord(value.entries)) invalid(file, 'entries nesnesi eksik');

  const entries: Record<string, GiftPriceEntry> = {};
  for (const [key, entry] of Object.entries(value.entries)) {
    entries[key] = parseGiftPriceEntry(entry, key, file);
  }
  return { version: 1, entries };
}

function parseGifterTotal(value: unknown, key: string, file: string): GifterTotal {
  if (!isRecord(value)) invalid(file, `gifters.${key} nesne olmalı`);
  if (!isNonEmptyString(value.userId, 128)) invalid(file, `gifters.${key}.userId eksik`);
  if (value.userId !== key) invalid(file, `gifters.${key}.userId anahtarla eşleşmeli`);
  if (!isNonEmptyString(value.displayName, 120)) invalid(file, `gifters.${key}.displayName eksik`);
  if (!isNonNegativeSafeInteger(value.totalKurus)) {
    invalid(file, `gifters.${key}.totalKurus negatif olmayan tam sayı olmalı`);
  }
  if (!isNonNegativeSafeInteger(value.giftCount)) {
    invalid(file, `gifters.${key}.giftCount negatif olmayan tam sayı olmalı`);
  }
  return {
    userId: value.userId,
    displayName: value.displayName,
    totalKurus: value.totalKurus,
    giftCount: value.giftCount,
  };
}

export function parseSessionSummary(value: unknown, file = 'oturum'): SessionSummary {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (!isNonEmptyString(value.id, 128)) invalid(file, 'id eksik');
  if (!isNonEmptyString(value.startedAt, 64)) invalid(file, 'startedAt eksik');
  if (value.endedAt !== null && !isNonEmptyString(value.endedAt, 64)) {
    invalid(file, 'endedAt null veya zaman damgası olmalı');
  }
  if (!isNonNegativeSafeInteger(value.totalKurus)) {
    invalid(file, 'totalKurus negatif olmayan tam sayı olmalı');
  }
  if (!isNonNegativeSafeInteger(value.giftCount)) {
    invalid(file, 'giftCount negatif olmayan tam sayı olmalı');
  }
  if (!isRecord(value.gifters)) invalid(file, 'gifters nesnesi eksik');

  const gifters: Record<string, GifterTotal> = {};
  for (const [key, gifter] of Object.entries(value.gifters)) {
    gifters[key] = parseGifterTotal(gifter, key, file);
  }

  return {
    id: value.id,
    startedAt: value.startedAt,
    endedAt: value.endedAt,
    totalKurus: value.totalKurus,
    giftCount: value.giftCount,
    gifters,
  };
}

export function parseGiftEvent(value: unknown, file = 'hediye günlüğü'): GiftEvent {
  if (!isRecord(value)) invalid(file, 'kayıt nesne olmalı');
  if (!isNonEmptyString(value.id, 128)) invalid(file, 'id eksik');
  if (!isNonEmptyString(value.giftId, 64)) invalid(file, 'giftId eksik');
  if (!isNonEmptyString(value.giftName, 120)) invalid(file, 'giftName eksik');
  if (!isNonEmptyString(value.userId, 128)) invalid(file, 'userId eksik');
  if (!isNonEmptyString(value.userName, 120)) invalid(file, 'userName eksik');
  if (!isNonNegativeSafeInteger(value.repeatCount) || value.repeatCount < 1) {
    invalid(file, 'repeatCount en az 1 olmalı');
  }
  if (typeof value.repeatEnd !== 'boolean') invalid(file, 'repeatEnd boolean olmalı');
  if (!isNonNegativeSafeInteger(value.unitKurus)) invalid(file, 'unitKurus geçersiz');
  if (!isNonNegativeSafeInteger(value.totalKurus)) invalid(file, 'totalKurus geçersiz');
  if (!isNonEmptyString(value.receivedAt, 64)) invalid(file, 'receivedAt eksik');

  return {
    id: value.id,
    giftId: value.giftId,
    giftName: value.giftName,
    userId: value.userId,
    userName: value.userName,
    repeatCount: value.repeatCount,
    repeatEnd: value.repeatEnd,
    unitKurus: value.unitKurus,
    totalKurus: value.totalKurus,
    receivedAt: value.receivedAt,
  };
}

function parsePendingGift(value: unknown, file: string): PendingGift {
  if (!isRecord(value)) invalid(file, 'kayıt nesne olmalı');
  if (!isNonEmptyString(value.msgId, 128)) invalid(file, 'msgId eksik');
  if (!isNonEmptyString(value.giftId, 64)) invalid(file, 'giftId eksik');
  if (!isNonEmptyString(value.giftName, 120)) invalid(file, 'giftName eksik');
  if (!isNonEmptyString(value.userId, 128)) invalid(file, 'userId eksik');
  if (!isNonEmptyString(value.userName, 120)) invalid(file, 'userName eksik');
  if (!isNonNegativeSafeInteger(value.repeatCount) || value.repeatCount < 1) {
    invalid(file, 'repeatCount en az 1 olmalı');
  }
  if (value.diamondCount !== null && !isNonNegativeSafeInteger(value.diamondCount)) {
    invalid(file, 'diamondCount null veya negatif olmayan tam sayı olmalı');
  }
  if (!isNonEmptyString(value.receivedAt, 64)) invalid(file, 'receivedAt eksik');

  return {
    msgId: value.msgId,
    giftId: value.giftId,
    giftName: value.giftName,
    userId: value.userId,
    userName: value.userName,
    repeatCount: value.repeatCount,
    diamondCount: value.diamondCount,
    receivedAt: value.receivedAt,
  };
}

export function parsePendingGiftList(value: unknown, file = 'bekleyen hediyeler'): PendingGiftList {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');
  if (!Array.isArray(value.items)) invalid(file, 'items dizisi eksik');

  return {
    version: 1,
    items: value.items.map((item, index) => parsePendingGift(item, `${file}.items[${index}]`)),
  };
}

function isIsoString(value: unknown, maxLength = 64): value is string {
  return isNonEmptyString(value, maxLength);
}

export function parseConnectionHistoryEntry(
  value: unknown,
  file = 'bağlantı geçmişi',
): import('@tiktok-gift-counter/shared').ConnectionHistoryEntry {
  if (!isRecord(value)) invalid(file, 'kayıt nesne olmalı');
  const type = value.type;
  const allowed = new Set(['attempt', 'connected', 'reconnecting', 'disconnected', 'error']);
  if (typeof type !== 'string' || !allowed.has(type)) invalid(file, 'type geçersiz');
  if (!isIsoString(value.id, 128)) invalid(file, 'id eksik');
  if (!isIsoString(value.at)) invalid(file, 'at eksik');
  const username =
    value.username === null ? null : isNonEmptyString(value.username, 64) ? value.username : null;
  const roomId =
    value.roomId === null ? null : isNonEmptyString(value.roomId, 64) ? value.roomId : null;
  const message =
    value.message === null ? null : isNonEmptyString(value.message, 500) ? value.message : null;
  const code = value.code === null ? null : isNonEmptyString(value.code, 64) ? value.code : null;
  return {
    id: value.id,
    at: value.at,
    type: type as import('@tiktok-gift-counter/shared').ConnectionHistoryType,
    username,
    roomId,
    message,
    code,
  };
}

export function parsePersistentConnectionMetrics(
  value: unknown,
  file = 'bağlantı metrikleri',
): import('@tiktok-gift-counter/shared').PersistentConnectionMetrics {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');
  const totals = value.totals;
  if (!isRecord(totals)) invalid(file, 'totals eksik');
  const num = (v: unknown, name: string): number => {
    if (!isNonNegativeSafeInteger(v)) invalid(file, `${name} geçersiz`);
    return v;
  };
  const nullableString = (v: unknown, max = 500): string | null => {
    if (v === null || v === undefined) return null;
    return isNonEmptyString(v, max) ? v : null;
  };
  const nullableIso = (v: unknown): string | null => (isIsoString(v) ? v : null);
  const history = Array.isArray(value.history)
    ? value.history
        .slice(-500)
        .map((item, i) => parseConnectionHistoryEntry(item, `${file}.history[${i}]`))
    : [];
  return {
    version: 1,
    totals: {
      attempts: num(totals.attempts, 'totals.attempts'),
      successes: num(totals.successes, 'totals.successes'),
      reconnects: num(totals.reconnects, 'totals.reconnects'),
      signErrors: num(totals.signErrors, 'totals.signErrors'),
      rateLimitErrors: num(totals.rateLimitErrors, 'totals.rateLimitErrors'),
    },
    lastConnectionAt: nullableIso(value.lastConnectionAt),
    lastDisconnectAt: nullableIso(value.lastDisconnectAt),
    lastError: nullableString(value.lastError),
    lastUsername: nullableString(value.lastUsername, 64),
    lastRoomId: nullableString(value.lastRoomId, 64),
    lastDisconnectReason: nullableString(value.lastDisconnectReason),
    totalConnectedMs: isNonNegativeSafeInteger(value.totalConnectedMs) ? value.totalConnectedMs : 0,
    history,
    updatedAt: isIsoString(value.updatedAt) ? value.updatedAt : new Date().toISOString(),
  };
}

export function parseSessionArchiveRecord(
  value: unknown,
  file = 'oturum arşivi',
): import('@tiktok-gift-counter/shared').SessionArchiveRecord {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');
  const session = parseSessionSummary(value.session, `${file}.session`);
  const endReasonRaw = value.endReason;
  const allowed = new Set(['manual_reset', 'app_shutdown', 'recovered', 'stream_ended', 'unknown']);
  const endReason =
    typeof endReasonRaw === 'string' && allowed.has(endReasonRaw)
      ? (endReasonRaw as import('@tiktok-gift-counter/shared').SessionEndReason)
      : 'unknown';
  const nullableString = (v: unknown, max = 500): string | null =>
    v === null || v === undefined ? null : isNonEmptyString(v, max) ? v : null;
  const connectionStateRaw = value.connectionState;
  const connAllowed = new Set(['disconnected', 'connecting', 'connected', 'reconnecting', 'error']);
  const connectionState =
    typeof connectionStateRaw === 'string' && connAllowed.has(connectionStateRaw)
      ? (connectionStateRaw as import('@tiktok-gift-counter/shared').ConnectionState)
      : 'disconnected';
  const topGifters = Array.isArray(value.topGifters)
    ? value.topGifters.slice(0, 50).map((g, i) => {
        const key = isRecord(g) && typeof g.userId === 'string' ? g.userId : String(i);
        return parseGifterTotal(g, key, `${file}.topGifters`);
      })
    : [];
  const giftBreakdown = Array.isArray(value.giftBreakdown)
    ? value.giftBreakdown.slice(0, 500).flatMap((item) => {
        if (!isRecord(item)) return [];
        if (!isNonEmptyString(item.giftId, 64) || !isNonEmptyString(item.giftName, 120)) return [];
        if (!isNonNegativeSafeInteger(item.count) || !isNonNegativeSafeInteger(item.totalKurus))
          return [];
        return [
          {
            giftId: item.giftId,
            giftName: item.giftName,
            count: item.count,
            totalKurus: item.totalKurus,
          },
        ];
      })
    : [];
  return {
    version: 1,
    session,
    endedAt: isIsoString(value.endedAt) ? value.endedAt : (session.endedAt ?? session.startedAt),
    endReason,
    tiktokUsername: nullableString(value.tiktokUsername, 64),
    roomId: nullableString(value.roomId, 64),
    connectionState,
    archivedAt: isIsoString(value.archivedAt) ? value.archivedAt : new Date().toISOString(),
    uniqueGifters: isNonNegativeSafeInteger(value.uniqueGifters)
      ? value.uniqueGifters
      : Object.keys(session.gifters).length,
    topGifters,
    giftBreakdown,
  };
}

export function parseTunnelHistory(
  value: unknown,
  file = 'tünel geçmişi',
): import('@tiktok-gift-counter/shared').TunnelHistory {
  if (!isRecord(value)) invalid(file, 'kök nesne olmalı');
  if (value.version !== 1) invalid(file, 'version 1 olmalı');
  const entries = Array.isArray(value.entries)
    ? value.entries.slice(-200).flatMap((item) => {
        if (!isRecord(item)) return [];
        const allowed = new Set(['stopped', 'starting', 'running', 'restarting', 'error']);
        if (typeof item.state !== 'string' || !allowed.has(item.state)) return [];
        if (!isIsoString(item.id, 128) || !isIsoString(item.at)) return [];
        return [
          {
            id: item.id as string,
            at: item.at as string,
            state: item.state as import('@tiktok-gift-counter/shared').TunnelState,
            publicUrl: isNonEmptyString(item.publicUrl, 300) ? (item.publicUrl as string) : null,
            message: isNonEmptyString(item.message, 500) ? (item.message as string) : null,
          },
        ];
      })
    : [];
  return { version: 1, entries };
}
