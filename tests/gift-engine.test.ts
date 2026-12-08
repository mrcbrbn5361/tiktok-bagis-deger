import { describe, expect, it } from 'vitest';

import {
  formatTry,
  getTopGifters,
  type GiftPriceTable,
  type SessionSummary,
} from '@tiktok-gift-counter/shared';

import { GiftEngine, type RawGiftEvent } from '../apps/server/src/gifts/engine.js';

const AT = '2026-01-01T00:00:00.000Z';

function rawGift(overrides: Partial<RawGiftEvent> = {}): RawGiftEvent {
  return {
    msgId: 'msg-1',
    giftId: 'gift-1',
    giftName: 'Gül',
    diamondCount: 1,
    repeatCount: 1,
    repeatEnd: true,
    userId: 'user-1',
    userName: 'Ali',
    receivedAt: AT,
    ...overrides,
  };
}

function priceTable(entries: Record<string, number>): GiftPriceTable {
  return {
    version: 1,
    entries: Object.fromEntries(
      Object.entries(entries).map(([giftId, unitKurus]) => [
        giftId,
        {
          giftId,
          giftName: `Hediye ${giftId}`,
          unitKurus,
          updatedAt: AT,
        },
      ]),
    ),
  };
}

describe('hediye motoru', () => {
  it('tek hediyeyi fiyatıyla sayar', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(rawGift(), priceTable({ 'gift-1': 250 }));

    expect(outcome.kind).toBe('counted');
    if (outcome.kind !== 'counted') return;
    expect(outcome.gift.totalKurus).toBe(250);
    expect(outcome.gift.unitKurus).toBe(250);
    expect(outcome.gift.repeatCount).toBe(1);
    expect(outcome.gift.userName).toBe('Ali');
  });

  it('aynı msgId ile gelen yinelenen hediyeyi ikinci kez saymaz', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 250 });

    expect(engine.process(rawGift({ msgId: 'same' }), prices).kind).toBe('counted');
    const duplicate = engine.process(rawGift({ msgId: 'same' }), prices);

    expect(duplicate).toEqual({ kind: 'ignored', reason: 'duplicate' });
  });

  it('seri tamamlanmadan toplamı artırmaz, bitince repeatCount kadar sayar', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 100 });

    for (const repeatCount of [1, 2, 3]) {
      const inProgress = engine.process(
        rawGift({ msgId: `streak-${repeatCount}`, repeatCount, repeatEnd: false }),
        prices,
      );
      expect(inProgress).toEqual({ kind: 'ignored', reason: 'streak-in-progress' });
    }

    const final = engine.process(
      rawGift({ msgId: 'streak-end', repeatCount: 3, repeatEnd: true }),
      prices,
    );
    expect(final.kind).toBe('counted');
    if (final.kind !== 'counted') return;
    expect(final.gift.repeatCount).toBe(3);
    expect(final.gift.totalKurus).toBe(300);
  });

  it('repeatEnd=true olan seri olayını yalnızca bir kez ekler', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 50 });
    const event = rawGift({ msgId: 'combo-1', repeatCount: 10, repeatEnd: true });

    const first = engine.process(event, prices);
    const replay = engine.process(event, prices);

    expect(first.kind).toBe('counted');
    if (first.kind !== 'counted') return;
    expect(first.gift.totalKurus).toBe(500);
    expect(replay).toEqual({ kind: 'ignored', reason: 'duplicate' });
  });

  it('seri hediyenin yeniden bağlanma sonrası tekrar gönderilmesini yok sayar', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 75 });
    const event = rawGift({ msgId: 'reconnect-msg', repeatCount: 4, repeatEnd: true });

    expect(engine.process(event, prices).kind).toBe('counted');
    // Aynı olay yeniden bağlanma sonrasında birebir aynı msgId ile gelir.
    expect(engine.process(event, prices)).toEqual({ kind: 'ignored', reason: 'duplicate' });
    // Yeni bir seri farklı msgId taşır ve sayılır.
    expect(engine.process({ ...event, msgId: 'reconnect-msg-2' }, prices).kind).toBe('counted');
  });

  it('fiyatı tanımlanmamış hediyeyi bekleyen listesine koyar, toplam üretmez', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(
      rawGift({ giftId: 'unknown-1', giftName: 'Bilinmeyen Hediye', diamondCount: 42 }),
      priceTable({}),
    );

    expect(outcome.kind).toBe('pending');
    if (outcome.kind !== 'pending') return;
    expect(outcome.gift.giftId).toBe('unknown-1');
    expect(outcome.gift.diamondCount).toBe(42);
    expect(outcome.gift.repeatCount).toBe(1);
  });

  it('katalogda isim+jeton eşleşmesi varsa fiyatı otomatik uygular', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(
      rawGift({ giftId: 'live-rose', giftName: 'Gül', diamondCount: 1, repeatCount: 2 }),
      priceTable({}),
    );

    expect(outcome.kind).toBe('counted');
    if (outcome.kind !== 'counted') return;
    expect(outcome.gift.unitKurus).toBe(25);
    expect(outcome.gift.totalKurus).toBe(50);
    expect(outcome.gift.giftName).toBe('Gül');
  });

  it('açık giftId fiyatı katalogdan önce gelir', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(
      rawGift({ giftId: 'gift-1', giftName: 'Gül', diamondCount: 1 }),
      priceTable({ 'gift-1': 999 }),
    );

    expect(outcome.kind).toBe('counted');
    if (outcome.kind !== 'counted') return;
    expect(outcome.gift.unitKurus).toBe(999);
  });

  it('kullanıcı adı olmayan olayda çökmek yerine güvenli bir ad kullanır', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(rawGift({ userName: undefined }), priceTable({ 'gift-1': 10 }));

    expect(outcome.kind).toBe('counted');
    if (outcome.kind !== 'counted') return;
    expect(outcome.gift.userName).toBe('Anonim');
  });

  it('geçersiz fiyatı ve geçersiz alanları reddeder', () => {
    const engine = new GiftEngine();

    expect(engine.process(rawGift(), priceTable({ 'gift-1': -5 }))).toMatchObject({
      kind: 'rejected',
    });
    expect(engine.process(rawGift(), priceTable({ 'gift-1': 1.5 }))).toMatchObject({
      kind: 'rejected',
    });
    expect(engine.process(rawGift({ repeatCount: 0 }), priceTable({ 'gift-1': 10 }))).toMatchObject(
      { kind: 'rejected' },
    );
    expect(engine.process(rawGift({ giftId: '' }), priceTable({}))).toMatchObject({
      kind: 'rejected',
    });
    expect(engine.process(null, priceTable({}))).toMatchObject({ kind: 'rejected' });
  });

  it('büyük repeatCount değerini taşma yapmadan hesaplar', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(
      rawGift({ msgId: 'big', repeatCount: 1_000_000 }),
      priceTable({ 'gift-1': 250 }),
    );

    expect(outcome.kind).toBe('counted');
    if (outcome.kind !== 'counted') return;
    expect(outcome.gift.totalKurus).toBe(250_000_000);
    expect(Number.isSafeInteger(outcome.gift.totalKurus)).toBe(true);
  });

  it('güvenli tam sayı sınırını aşan toplamı reddeder', () => {
    const engine = new GiftEngine();
    const outcome = engine.process(
      rawGift({ msgId: 'overflow', repeatCount: Number.MAX_SAFE_INTEGER }),
      priceTable({ 'gift-1': 2 }),
    );

    expect(outcome).toMatchObject({ kind: 'rejected' });
  });

  it('birden fazla farklı hediyeyi ve göndereni ayrı ayrı işler', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 100, 'gift-2': 250 });

    const first = engine.process(rawGift({ msgId: 'a', userId: 'u1' }), prices);
    const second = engine.process(
      rawGift({ msgId: 'b', giftId: 'gift-2', giftName: 'Kalp', userId: 'u2', userName: 'Ayşe' }),
      prices,
    );
    const third = engine.process(
      rawGift({ msgId: 'c', giftId: 'gift-2', userId: 'u2', userName: 'Ayşe' }),
      prices,
    );

    const totals = [first, second, third].flatMap((outcome) =>
      outcome.kind === 'counted' ? [outcome.gift.totalKurus] : [],
    );
    expect(totals).toEqual([100, 250, 250]);
  });

  it('msgId yokken kaynak zaman damgasıyla en iyi çaba tekilleştirir', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 100 });
    const event = rawGift({ msgId: undefined, receivedAt: AT });

    expect(engine.process(event, prices).kind).toBe('counted');
    expect(engine.process(event, prices)).toEqual({ kind: 'ignored', reason: 'duplicate' });

    // Farklı zaman damgası yeni bir gönderimdir.
    const later = engine.process({ ...event, receivedAt: '2026-01-01T00:00:01.000Z' }, prices);
    expect(later.kind).toBe('counted');
  });

  it('aynı parmak izli iki gerçek gönderim yinelenen sayılır (belgelenmiş çakışma riski)', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 100 });
    const sameMillisecond = rawGift({ msgId: undefined, receivedAt: AT });

    expect(engine.process(sameMillisecond, prices).kind).toBe('counted');
    // Aynı kullanıcı, hediye, adet ve milisaniye: ayırt edilemez.
    expect(engine.process(sameMillisecond, prices)).toEqual({
      kind: 'ignored',
      reason: 'duplicate',
    });
  });

  it('msgId ve zaman damgası yoksa kesin tekilleştirme garantisi vermez', () => {
    const engine = new GiftEngine();
    const prices = priceTable({ 'gift-1': 100 });
    const event = rawGift({ msgId: undefined, receivedAt: undefined });

    expect(engine.process(event, prices).kind).toBe('counted');
    expect(engine.process(event, prices).kind).toBe('counted');
  });
});

describe('oturum toplamı ve sıralama', () => {
  function session(): SessionSummary {
    return {
      id: 's1',
      startedAt: AT,
      endedAt: null,
      totalKurus: 0,
      giftCount: 0,
      gifters: {},
    };
  }

  it('kuruş ile TL arasında doğru dönüşür', () => {
    expect(formatTry(123456)).toContain('1.234,56');
    expect(formatTry(1)).toContain('0,01');
  });

  it('en çok gönderenleri toplam kuruşa göre sıralar', () => {
    const current = session();
    current.gifters = {
      u1: { userId: 'u1', displayName: 'Ali', totalKurus: 500, giftCount: 2 },
      u2: { userId: 'u2', displayName: 'Ayşe', totalKurus: 1200, giftCount: 1 },
      u3: { userId: 'u3', displayName: 'Mehmet', totalKurus: 500, giftCount: 3 },
    };

    const top = getTopGifters(current, 2);
    expect(top.map((gifter) => gifter.userId)).toEqual(['u2', 'u1']);
  });
});
