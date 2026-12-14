import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GiftEvent } from '@tiktok-gift-counter/shared';

import { AppState } from '../apps/server/src/state/app-state.js';
import { createAppStorage, type AppStorage } from '../apps/server/src/storage/repositories.js';

function testGift(overrides: Partial<GiftEvent> = {}): GiftEvent {
  return {
    id: 'test-msg-1',
    giftId: '999001',
    giftName: 'Test Hediyesi',
    userId: 'user-1',
    userName: 'Test Kullanıcı',
    repeatCount: 2,
    repeatEnd: true,
    unitKurus: 500,
    totalKurus: 1000,
    receivedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('AppState ve yerel depolama', () => {
  let root: string;
  let storage: AppStorage;

  beforeEach(async () => {
    await mkdir(join(process.cwd(), 'tests', '.tmp'), { recursive: true });
    root = await mkdtemp(join(process.cwd(), 'tests', '.tmp', 'state-'));
    storage = await createAppStorage(join(root, 'data'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('ayarları doğrular, kaydeder ve yeniden yükler', async () => {
    const state = await AppState.load(storage);
    const updated = await state.updateSettings({
      overlay: { orientation: 'vertical', title: 'Dikey Overlay' },
      goalKurus: 250000,
    });

    expect(updated.overlay.orientation).toBe('vertical');
    expect(updated.goalKurus).toBe(250000);

    const reloaded = await AppState.load(storage);
    expect(reloaded.getSettings().overlay.orientation).toBe('vertical');
    expect(reloaded.getSettings().goalKurus).toBe(250000);
  });

  it('geçersiz ayarı reddeder ve eski değeri korur', async () => {
    const state = await AppState.load(storage);
    await expect(state.updateSettings({ overlay: { accentColor: 'kırmızı' } })).rejects.toThrow(
      /accentColor/,
    );
    expect(state.getSettings().overlay.accentColor).toBe('#22c55e');
  });

  it('hediye fiyatını kaydeder', async () => {
    const state = await AppState.load(storage);
    const table = await state.setGiftPrice({
      giftId: 'gift-42',
      giftName: 'Gül',
      unitKurus: 1500,
    });

    expect(table.entries['gift-42']?.unitKurus).toBe(1500);
    const reloaded = await AppState.load(storage);
    expect(reloaded.getGiftPrices().entries['gift-42']?.giftName).toBe('Gül');
  });

  it('hediyeyi günlüğe ve oturum toplamına işler', async () => {
    const state = await AppState.load(storage);
    const session = await state.recordGift(testGift());

    expect(session.totalKurus).toBe(1000);
    expect(session.giftCount).toBe(1);
    expect(session.gifters['user-1']?.totalKurus).toBe(1000);

    const journal = await storage.journal.readAll();
    expect(journal).toHaveLength(1);
    expect(journal[0]?.giftId).toBe('999001');
  });

  it('oturumu sıfırlar ve test sayacını ayrı tutar', async () => {
    const state = await AppState.load(storage);
    await state.recordGift(testGift());
    expect(state.tickTest()).toBe(1);
    expect(state.tickTest()).toBe(2);

    const reset = await state.resetSession();
    expect(reset.totalKurus).toBe(0);
    expect(reset.giftCount).toBe(0);
    // Test sayacı TL toplamına etki etmez.
    expect(state.getTestTick()).toBe(2);
  });

  it('çökme sonrası eksik hediyeyi günlükten kurtarır', async () => {
    const state = await AppState.load(storage);
    await state.recordGift(testGift());

    // Çökme benzetimi: günlüğe yazıldı ama oturum özeti güncellenemedi.
    await storage.journal.append(
      testGift({
        id: 'test-msg-2',
        userId: 'user-2',
        userName: 'İkinci Kullanıcı',
        totalKurus: 450,
        receivedAt: new Date(Date.now() + 1000).toISOString(),
      }),
    );

    const reloaded = await AppState.load(storage);
    const session = reloaded.getSession();
    expect(session.giftCount).toBe(2);
    expect(session.totalKurus).toBe(1450);
    expect(session.gifters['user-2']?.totalKurus).toBe(450);
  });
});
