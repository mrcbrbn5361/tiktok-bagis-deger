import { describe, expect, it } from 'vitest';

import {
  describeTikLiveError,
  toRawGiftEvent,
} from '../apps/server/src/tiktok/tiklive-connector.js';

function giftEvent(
  overrides: Partial<Parameters<typeof toRawGiftEvent>[0]> = {},
): Parameters<typeof toRawGiftEvent>[0] {
  return {
    msgId: 'msg-1',
    giftId: 5655,
    giftName: 'Rose',
    diamondCount: 1,
    repeatCount: 3,
    streaking: false,
    totalDiamonds: 3,
    timestamp: 1_700_000_000_000,
    user: { userId: 'u-1', uniqueId: 'kullanici', nickname: 'Kullanıcı' },
    ...overrides,
  };
}

describe('tiklive bağlayıcısı eşlemesi', () => {
  it('hediye alanlarını motora çevirir', () => {
    const raw = toRawGiftEvent(giftEvent());

    expect(raw).toMatchObject({
      msgId: 'msg-1',
      giftId: 5655,
      giftName: 'Rose',
      diamondCount: 1,
      repeatCount: 3,
      repeatEnd: true,
      userId: 'u-1',
      userName: 'Kullanıcı',
    });
    expect(raw.receivedAt).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it('seri devam ederken repeatEnd false üretir', () => {
    expect(toRawGiftEvent(giftEvent({ streaking: true })).repeatEnd).toBe(false);
  });

  it('nickname yoksa kullanıcı adına düşer', () => {
    const raw = toRawGiftEvent(
      giftEvent({ user: { userId: 'u-2', uniqueId: 'takma_ad', nickname: '' } }),
    );
    expect(raw.userName).toBe('takma_ad');
  });
});

describe('tiklive hata mesajları', () => {
  it('bilinen hata türlerini Türkçeleştirir', () => {
    expect(describeTikLiveError({ _tag: 'UserOffline' })).toMatch(/canlı yayında değil/);
    expect(describeTikLiveError({ _tag: 'UserNotFound' })).toMatch(/bulunamadı/);
    expect(describeTikLiveError({ _tag: 'TikTokRequestError', message: 'boom' })).toMatch(/boom/);
  });

  it('sıradan hatalarda mesajı korur', () => {
    expect(describeTikLiveError(new Error('ağ koptu'))).toBe('ağ koptu');
    expect(describeTikLiveError(undefined)).toMatch(/bilinmeyen/);
  });
});
