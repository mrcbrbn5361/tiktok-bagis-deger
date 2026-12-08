import { createHash, randomUUID } from 'node:crypto';

import {
  assertKurus,
  type GiftEvent,
  type GiftPriceTable,
  type PendingGift,
} from '@tiktok-gift-counter/shared';

import { lookupCoinCatalog } from './coin-catalog.js';

/**
 * TikTok LIVE bağlayıcısından motora gelen ham hediye alanları.
 * Değerler bağlayıcıya göre değişebildiği için hepsi savunmacı doğrulanır.
 */
export interface RawGiftEvent {
  msgId?: string | null;
  giftId?: string | number | null;
  giftName?: string | null;
  diamondCount?: number | null;
  repeatCount?: number | null;
  repeatEnd?: boolean | null;
  userId?: string | null;
  userName?: string | null;
  receivedAt?: string | null;
}

export type IgnoredGiftReason = 'duplicate' | 'streak-in-progress';

export type GiftEngineOutcome =
  | { kind: 'counted'; gift: GiftEvent; diamondCount: number | null }
  | { kind: 'pending'; gift: PendingGift }
  | { kind: 'ignored'; reason: IgnoredGiftReason }
  | { kind: 'rejected'; reason: string };

const DEFAULT_DEDUPE_LIMIT = 4096;
const MAX_ID_LENGTH = 128;
const MAX_GIFT_ID_LENGTH = 64;
const MAX_NAME_LENGTH = 120;

class GiftEventError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function normalizeId(value: unknown, maxLength: number): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    return String(value);
  }
  return normalizeText(value, maxLength);
}

function normalizeRepeatCount(value: unknown): number {
  if (value === undefined || value === null) return 1;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new GiftEventError(`repeatCount 1 veya daha büyük bir tam sayı olmalı: ${String(value)}`);
  }
  return value;
}

interface NormalizedGift {
  msgId: string | null;
  giftId: string;
  giftName: string;
  userId: string;
  userName: string;
  repeatCount: number;
  repeatEnd: boolean;
  diamondCount: number | null;
  receivedAt: string;
  /** receivedAt kaynaktan mı geldi, yoksa şimdiki zaman mı kullanıldı? */
  receivedAtFromSource: boolean;
}

/**
 * Ham olayı doğrular ve normalleştirir.
 * Eksik veya bozuk alanlarda fırlatır; çağıran bunu `rejected` sonucuna çevirir.
 */
export function normalizeGiftEvent(raw: unknown): NormalizedGift {
  if (!isRecord(raw)) {
    throw new GiftEventError('hediye olayı bir nesne değil');
  }

  const giftId = normalizeId(raw.giftId, MAX_GIFT_ID_LENGTH);
  if (!giftId) {
    throw new GiftEventError('giftId eksik veya geçersiz');
  }

  const userId = normalizeId(raw.userId, MAX_ID_LENGTH);
  if (!userId) {
    throw new GiftEventError('userId eksik veya geçersiz');
  }

  const msgId = normalizeText(raw.msgId, MAX_ID_LENGTH);

  const repeatCount = normalizeRepeatCount(raw.repeatCount);

  let repeatEnd = true;
  if (raw.repeatEnd !== undefined && raw.repeatEnd !== null) {
    if (typeof raw.repeatEnd !== 'boolean') {
      throw new GiftEventError('repeatEnd boolean olmalı');
    }
    repeatEnd = raw.repeatEnd;
  }

  const diamondCount =
    typeof raw.diamondCount === 'number' &&
    Number.isSafeInteger(raw.diamondCount) &&
    raw.diamondCount >= 0
      ? raw.diamondCount
      : null;

  const receivedAt = normalizeText(raw.receivedAt, 64);

  return {
    msgId,
    giftId,
    giftName: normalizeText(raw.giftName, MAX_NAME_LENGTH) ?? `Hediye ${giftId}`,
    userId,
    userName: normalizeText(raw.userName, MAX_NAME_LENGTH) ?? 'Anonim',
    repeatCount,
    repeatEnd,
    diamondCount,
    receivedAt: receivedAt ?? new Date().toISOString(),
    receivedAtFromSource: receivedAt !== null,
  };
}

function fingerprintId(fingerprint: string): string {
  return `fp-${createHash('sha256').update(fingerprint).digest('hex')}`;
}

/** Sınırlı boyutta, en eski kaydı atan yinelenen olay kimliği kümesi. */
class RecentIds {
  readonly #ids = new Set<string>();
  readonly #order: string[] = [];
  readonly #limit: number;

  constructor(limit: number = DEFAULT_DEDUPE_LIMIT) {
    this.#limit = limit > 0 ? limit : DEFAULT_DEDUPE_LIMIT;
  }

  has(id: string): boolean {
    return this.#ids.has(id);
  }

  add(id: string): void {
    if (this.#ids.has(id)) return;
    this.#ids.add(id);
    this.#order.push(id);
    if (this.#order.length > this.#limit) {
      const oldest = this.#order.shift();
      if (oldest !== undefined) this.#ids.delete(oldest);
    }
  }
}

export interface GiftEngineOptions {
  /** msajId önbelleğinin boyutu; 0 veya eksikse varsayılan kullanılır. */
  dedupeLimit?: number;
  /** Başlangıçta işlenmiş sayılacak kimlikler (ör. günlükten geri yükleme). */
  processedIds?: Iterable<string>;
}

/**
 * Hediye olayı hattı: normalleştirme → doğrulama → yinelenen kontrolü →
 * seri kontrolü → fiyat eşleştirme. Para hesabı yalnızca tam sayı kuruşla
 * yapılır; diamond değeri hiçbir zaman TL'ye çevrilmez.
 */
export class GiftEngine {
  readonly #processed: RecentIds;

  constructor(options: GiftEngineOptions = {}) {
    this.#processed = new RecentIds(options.dedupeLimit);
    for (const id of options.processedIds ?? []) {
      this.#processed.add(id);
    }
  }

  hasProcessed(msgId: string): boolean {
    return this.#processed.has(msgId);
  }

  markProcessed(msgId: string): void {
    this.#processed.add(msgId);
  }

  process(raw: unknown, prices: GiftPriceTable): GiftEngineOutcome {
    let normalized: NormalizedGift;
    try {
      normalized = normalizeGiftEvent(raw);
    } catch (error) {
      return {
        kind: 'rejected',
        reason: error instanceof Error ? error.message : 'geçersiz hediye olayı',
      };
    }

    const { msgId } = normalized;

    // msgId varsa kesin anahtar odur. Yoksa yalnızca kaynaktan gelen zaman damgası
    // varsa en iyi çaba parmak izi kullanılır; aynı milisaniyedeki iki gerçek hediye
    // çakışabilir, bu yüzden kesin tekilleştirme garantisi verilmez. Parmak izi
    // özetlenir: kimlik günlüğe yazılır ve süreç yeniden başlayınca da eşleşir.
    const fingerprint =
      !msgId && normalized.receivedAtFromSource
        ? `fp|${normalized.giftId}|${normalized.userId}|${normalized.repeatCount}|${normalized.repeatEnd}|${normalized.receivedAt}`
        : null;
    const dedupeKey = msgId ?? (fingerprint ? fingerprintId(fingerprint) : null);
    const eventId = dedupeKey ?? `local-${randomUUID()}`;

    if (dedupeKey && this.#processed.has(dedupeKey)) {
      return { kind: 'ignored', reason: 'duplicate' };
    }

    // Seri hediyelerde her güncelleme ayrı olaydır; toplam yalnızca seri bitince artar.
    if (!normalized.repeatEnd) {
      return { kind: 'ignored', reason: 'streak-in-progress' };
    }

    const explicitPrice = prices.entries[normalized.giftId];
    const catalogPrice = explicitPrice
      ? null
      : lookupCoinCatalog(normalized.giftName, normalized.diamondCount);
    const unitKurusSource = explicitPrice?.unitKurus ?? catalogPrice?.unitKurus ?? null;

    if (unitKurusSource === null) {
      if (dedupeKey) this.#processed.add(dedupeKey);
      return {
        kind: 'pending',
        gift: {
          msgId: eventId,
          giftId: normalized.giftId,
          giftName: normalized.giftName,
          userId: normalized.userId,
          userName: normalized.userName,
          repeatCount: normalized.repeatCount,
          diamondCount: normalized.diamondCount,
          receivedAt: normalized.receivedAt,
        },
      };
    }

    let unitKurus: number;
    let totalKurus: number;
    try {
      unitKurus = assertKurus(unitKurusSource, 'Hediye birim fiyatı');
      totalKurus = assertKurus(unitKurus * normalized.repeatCount, 'Hediye toplamı');
    } catch (error) {
      return {
        kind: 'rejected',
        reason: error instanceof Error ? error.message : 'hediye fiyatı geçersiz',
      };
    }

    if (dedupeKey) this.#processed.add(dedupeKey);
    return {
      kind: 'counted',
      diamondCount: normalized.diamondCount,
      gift: {
        id: eventId,
        giftId: normalized.giftId,
        giftName: normalized.giftName,
        userId: normalized.userId,
        userName: normalized.userName,
        repeatCount: normalized.repeatCount,
        repeatEnd: true,
        unitKurus,
        totalKurus,
        receivedAt: normalized.receivedAt,
      },
    };
  }
}
