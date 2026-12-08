import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createEmptyConnectionMetrics,
  type TikTokConnectionMetrics,
} from '@tiktok-gift-counter/shared';

import { AppState } from '../apps/server/src/state/app-state.js';
import { createAppStorage, type AppStorage } from '../apps/server/src/storage/repositories.js';

const AT = '2026-01-01T00:00:00.000Z';

function rawGift(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    msgId: 'msg-1',
    giftId: 'gift-1',
    giftName: 'Gül',
    diamondCount: 5,
    repeatCount: 1,
    repeatEnd: true,
    userId: 'user-1',
    userName: 'Ali',
    receivedAt: AT,
    ...overrides,
  };
}

describe('AppState hediye hattı', () => {
  let root: string;
  let storage: AppStorage;

  beforeEach(async () => {
    await mkdir(join(process.cwd(), 'tests', '.tmp'), { recursive: true });
    root = await mkdtemp(join(process.cwd(), 'tests', '.tmp', 'gifts-'));
    storage = await createAppStorage(join(root, 'data'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('oturum toplamını ve gönderen toplamlarını hediyelerden hesaplar', async () => {
    const state = await AppState.load(storage);
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 250 });
    await state.setGiftPrice({ giftId: 'gift-2', giftName: 'Kalp', unitKurus: 100 });

    await state.processGift(rawGift({ msgId: 'a', repeatCount: 2 }));
    await state.processGift(
      rawGift({ msgId: 'b', giftId: 'gift-2', userId: 'user-2', userName: 'Ayşe' }),
    );

    const session = state.getSession();
    expect(session.totalKurus).toBe(600);
    expect(session.giftCount).toBe(2);
    expect(session.gifters['user-1']?.totalKurus).toBe(500);
    expect(session.gifters['user-2']?.totalKurus).toBe(100);

    const journal = await storage.journal.readAll();
    expect(journal.map((gift) => gift.id)).toEqual(['a', 'b']);
  });

  it('fiyatsız hediyeyi bekleyen listesine yazar ve diske kaydeder', async () => {
    const state = await AppState.load(storage);
    const outcome = await state.processGift(rawGift({ msgId: 'pending-1', repeatCount: 3 }));

    expect(outcome.kind).toBe('pending');
    expect(state.getSession().totalKurus).toBe(0);
    expect(state.getPendingGifts()).toHaveLength(1);

    const stored = await storage.pendingGifts.read();
    expect(stored.items[0]?.msgId).toBe('pending-1');
    expect(stored.items[0]?.diamondCount).toBe(5);

    const reloaded = await AppState.load(storage);
    expect(reloaded.getPendingGifts()).toHaveLength(1);
    expect(reloaded.getSession().totalKurus).toBe(0);
  });

  it('fiyat sonradan tanımlanınca bekleyen hediyeyi yalnızca bir kez işler', async () => {
    const state = await AppState.load(storage);
    await state.processGift(rawGift({ msgId: 'late-price', repeatCount: 3 }));

    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 200 });

    expect(state.getSession().totalKurus).toBe(600);
    expect(state.getPendingGifts()).toHaveLength(0);

    // Aynı fiyat tekrar kaydedilirse hediye tekrar sayılmaz.
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 200 });
    expect(state.getSession().totalKurus).toBe(600);
    expect(await storage.journal.readAll()).toHaveLength(1);
  });

  it('yeniden yüklemeden sonra aynı msgId ile gelen olayı tekrar saymaz', async () => {
    const first = await AppState.load(storage);
    await first.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 100 });
    await first.processGift(rawGift({ msgId: 'replayed' }));
    expect(first.getSession().totalKurus).toBe(100);

    const second = await AppState.load(storage);
    const outcome = await second.processGift(rawGift({ msgId: 'replayed' }));

    expect(outcome).toEqual({ kind: 'ignored', reason: 'duplicate' });
    expect(second.getSession().totalKurus).toBe(100);
  });

  it('oturum sıfırlanınca bekleyen hediyeler de temizlenir', async () => {
    const state = await AppState.load(storage);
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 100 });
    await state.processGift(rawGift({ msgId: 'a' }));
    await state.processGift(rawGift({ msgId: 'b', giftId: 'fiyatsiz' }));

    expect(state.getPendingGifts()).toHaveLength(1);
    await state.resetSession();

    expect(state.getSession().totalKurus).toBe(0);
    expect(state.getPendingGifts()).toHaveLength(0);
    expect((await storage.pendingGifts.read()).items).toHaveLength(0);
  });

  it('aynı anda gelen hediyeleri sıraya alır ve toplamı kaybetmez', async () => {
    const state = await AppState.load(storage);
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 100 });

    await Promise.all([
      state.processGift(rawGift({ msgId: 'c1', userId: 'u1' })),
      state.processGift(rawGift({ msgId: 'c2', userId: 'u2' })),
      state.processGift(rawGift({ msgId: 'c3', userId: 'u3' })),
    ]);

    expect(state.getSession().totalKurus).toBe(300);
    expect(state.getSession().giftCount).toBe(3);
    expect(await storage.journal.readAll()).toHaveLength(3);
  });

  it('geçersiz olayı reddeder ve oturumu değiştirmez', async () => {
    const state = await AppState.load(storage);
    const rejected: string[] = [];
    state.on('gift-rejected', (reason) => rejected.push(reason));

    const outcome = await state.processGift({ giftId: '', userId: 'x' });

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(rejected).toHaveLength(1);
    expect(state.getSession().totalKurus).toBe(0);
    expect(await storage.journal.readAll()).toHaveLength(0);
  });

  it('panel akışını sayılan, bekleyen ve reddedilen olaylarla doldurur', async () => {
    const state = await AppState.load(storage);
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 100 });

    await state.processGift(rawGift({ msgId: 'f1' }));
    await state.processGift(rawGift({ msgId: 'f2', giftId: 'fiyatsiz' }));
    await state.processGift(rawGift({ msgId: 'f3', giftId: '' }));

    const feed = state.getGiftFeed();
    expect(feed).toHaveLength(3);
    // En yeni kayıt önce gelir.
    expect(feed[0]).toMatchObject({ status: 'rejected', source: 'live' });
    expect(feed[1]).toMatchObject({
      status: 'pending',
      diamondCount: 5,
      totalKurus: null,
    });
    expect(feed[2]).toMatchObject({ status: 'counted', unitKurus: 100, totalKurus: 100 });
  });

  it('test kaynaklı olayı akışta TEST olarak işaretler', async () => {
    const state = await AppState.load(storage);

    await state.processGift(rawGift({ msgId: 't1' }), 'test');

    expect(state.getGiftFeed()[0]).toMatchObject({ source: 'test', status: 'pending' });
    expect(state.getSession().totalKurus).toBe(0);
  });

  it('fiyat sonradan tanımlanınca akış kaydı da sayıldı olur', async () => {
    const state = await AppState.load(storage);
    await state.processGift(rawGift({ msgId: 'late' }));
    expect(state.getGiftFeed()[0]?.status).toBe('pending');

    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 200 });

    expect(state.getGiftFeed()[0]).toMatchObject({ status: 'counted', totalKurus: 200 });
  });

  it('oturum sıfırlanınca panel akışı temizlenir', async () => {
    const state = await AppState.load(storage);
    await state.processGift(rawGift({ msgId: 'x' }));
    expect(state.getGiftFeed()).toHaveLength(1);

    await state.resetSession();

    expect(state.getGiftFeed()).toHaveLength(0);
  });

  it('TEST hediyeleri gerçek oturum toplamını ve bekleyen listesini değiştirmez', async () => {
    const state = await AppState.load(storage);
    await state.setGiftPrice({ giftId: 'gift-1', giftName: 'Gül', unitKurus: 100 });

    await state.processGift(rawGift({ msgId: 'live-1' }), 'live');
    await state.processGift(rawGift({ msgId: 'test-1' }), 'test');
    await state.processGift(rawGift({ msgId: 'test-2', giftId: 'fiyatsiz' }), 'test');

    expect(state.getSession().totalKurus).toBe(100);
    expect(state.getSession().giftCount).toBe(1);
    expect(state.getPendingGifts()).toHaveLength(0);
    expect((await storage.journal.readAll()).map((gift) => gift.id)).toEqual(['live-1']);
    expect(state.getGiftFeed().filter((item) => item.source === 'test')).toHaveLength(2);
  });

  it('bağlantı metriklerini yayınlar ve hello mesajına koyar', async () => {
    const state = await AppState.load(storage);
    const seen: TikTokConnectionMetrics[] = [];
    state.on('metrics', (metrics) => seen.push(metrics));

    state.setConnectionMetrics({ ...createEmptyConnectionMetrics(), attempts: 2, successes: 1 });

    expect(seen).toHaveLength(1);
    expect(state.getConnectionMetrics()).toMatchObject({ attempts: 2, successes: 1 });
    expect(state.createHello('admin').metrics).toMatchObject({ attempts: 2, successes: 1 });
  });
});
