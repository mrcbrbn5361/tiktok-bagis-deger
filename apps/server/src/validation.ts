import { randomUUID } from 'node:crypto';

import { assertKurus, type OverlayOrientation } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from './gifts/engine.js';
import type { GiftPriceInput, SettingsPatch } from './state/inputs.js';
import { isRecord } from './storage/validators.js';

const ORIENTATIONS: readonly OverlayOrientation[] = ['auto', 'horizontal', 'vertical'];
const SETTINGS_KEYS = new Set(['overlay', 'goalKurus']);
const OVERLAY_KEYS = new Set(['orientation', 'showConnectionStatus', 'accentColor', 'title']);

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} bilinmeyen alan içeriyor: ${key}`);
    }
  }
}

export function parseSettingsPatch(value: unknown): SettingsPatch {
  if (!isRecord(value)) {
    throw new Error('Ayar gövdesi bir nesne olmalı');
  }
  rejectUnknownKeys(value, SETTINGS_KEYS, 'Ayar gövdesi');
  if (Object.keys(value).length === 0) {
    throw new Error('Ayar gövdesi en az bir alan içermeli');
  }

  const patch: SettingsPatch = {};

  if (value.overlay !== undefined) {
    if (!isRecord(value.overlay)) {
      throw new Error('overlay bir nesne olmalı');
    }
    rejectUnknownKeys(value.overlay, OVERLAY_KEYS, 'overlay');
    const overlay: NonNullable<SettingsPatch['overlay']> = {};

    if (value.overlay.orientation !== undefined) {
      if (
        typeof value.overlay.orientation !== 'string' ||
        !ORIENTATIONS.includes(value.overlay.orientation as OverlayOrientation)
      ) {
        throw new Error('overlay.orientation auto|horizontal|vertical olmalı');
      }
      overlay.orientation = value.overlay.orientation as OverlayOrientation;
    }
    if (value.overlay.showConnectionStatus !== undefined) {
      if (typeof value.overlay.showConnectionStatus !== 'boolean') {
        throw new Error('overlay.showConnectionStatus boolean olmalı');
      }
      overlay.showConnectionStatus = value.overlay.showConnectionStatus;
    }
    if (value.overlay.accentColor !== undefined) {
      if (
        typeof value.overlay.accentColor !== 'string' ||
        !/^#[0-9a-fA-F]{6}$/.test(value.overlay.accentColor)
      ) {
        throw new Error('overlay.accentColor #RRGGBB biçiminde olmalı');
      }
      overlay.accentColor = value.overlay.accentColor;
    }
    if (value.overlay.title !== undefined) {
      if (typeof value.overlay.title !== 'string') {
        throw new Error('overlay.title metin olmalı');
      }
      const title = value.overlay.title.trim();
      if (title.length < 1 || title.length > 80) {
        throw new Error('overlay.title 1-80 karakter olmalı');
      }
      overlay.title = title;
    }
    patch.overlay = overlay;
  }

  if (value.goalKurus !== undefined) {
    if (typeof value.goalKurus !== 'number') {
      throw new Error('goalKurus sayı olmalı');
    }
    patch.goalKurus = assertKurus(value.goalKurus, 'goalKurus');
  }

  return patch;
}

export function parseGiftPriceInput(value: unknown): GiftPriceInput {
  if (!isRecord(value)) {
    throw new Error('Hediye fiyatı gövdesi bir nesne olmalı');
  }
  rejectUnknownKeys(value, new Set(['giftId', 'giftName', 'unitKurus']), 'Hediye fiyatı');

  const { giftId, giftName, unitKurus } = value;
  if (typeof giftId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(giftId)) {
    throw new Error('giftId 1-64 karakterlik güvenli bir kimlik olmalı');
  }
  if (typeof giftName !== 'string') {
    throw new Error('giftName metin olmalı');
  }
  const trimmedName = giftName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 120) {
    throw new Error('giftName 1-120 karakter olmalı');
  }
  if (typeof unitKurus !== 'number') {
    throw new Error('unitKurus sayı olmalı');
  }

  return {
    giftId,
    giftName: trimmedName,
    unitKurus: assertKurus(unitKurus, 'unitKurus'),
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Bilinmeyen hata';
}

/** Admin panelinden gelen TikTok bağlantı isteğini doğrular. */
export function parseTikTokConnectInput(value: unknown): string {
  if (!isRecord(value)) {
    throw new Error('Bağlantı gövdesi bir nesne olmalı');
  }
  rejectUnknownKeys(value, new Set(['username']), 'Bağlantı gövdesi');
  if (typeof value.username !== 'string') {
    throw new Error('username metin olmalı');
  }
  return value.username;
}

const TEST_GIFT_KEYS = new Set([
  'giftId',
  'giftName',
  'diamondCount',
  'repeatCount',
  'repeatEnd',
  'userId',
  'userName',
]);

/**
 * Paneldeki "test hediyesi" düğmesi için yapay bir olay üretir.
 * Bu olay açıkça TEST kaynaklıdır; gerçek TikTok verisi gibi gösterilmez.
 */
export function parseTestGiftInput(value: unknown): RawGiftEvent {
  const body = value === undefined || value === null ? {} : value;
  if (!isRecord(body)) {
    throw new Error('Test hediyesi gövdesi bir nesne olmalı');
  }
  rejectUnknownKeys(body, TEST_GIFT_KEYS, 'Test hediyesi');

  const text = (field: string, fallback: string): string => {
    const raw = body[field];
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 120) {
      throw new Error(`${field} 1-120 karakterlik metin olmalı`);
    }
    return raw.trim();
  };

  const giftIdRaw = body.giftId;
  let giftId = 'test-gift';
  if (giftIdRaw !== undefined) {
    if (typeof giftIdRaw !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(giftIdRaw)) {
      throw new Error('giftId 1-64 karakterlik güvenli bir kimlik olmalı');
    }
    giftId = giftIdRaw;
  }

  const repeatCount = body.repeatCount ?? 1;
  if (typeof repeatCount !== 'number' || !Number.isSafeInteger(repeatCount) || repeatCount < 1) {
    throw new Error('repeatCount en az 1 olan bir tam sayı olmalı');
  }

  const repeatEnd = body.repeatEnd ?? true;
  if (typeof repeatEnd !== 'boolean') {
    throw new Error('repeatEnd boolean olmalı');
  }

  const diamondCount = body.diamondCount ?? 1;
  if (typeof diamondCount !== 'number' || !Number.isSafeInteger(diamondCount) || diamondCount < 0) {
    throw new Error('diamondCount negatif olmayan bir tam sayı olmalı');
  }

  return {
    msgId: `test-${randomUUID()}`,
    giftId,
    giftName: text('giftName', 'Test Hediyesi'),
    diamondCount,
    repeatCount,
    repeatEnd,
    userId: text('userId', 'test-user'),
    userName: text('userName', 'Test Kullanıcı'),
    receivedAt: new Date().toISOString(),
  };
}
