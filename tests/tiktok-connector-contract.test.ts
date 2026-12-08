import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';
import { TikTokLiveConnection, TimeoutError } from '@tokioapp/connector';
import type { TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import { GiftEngine } from '../apps/server/src/gifts/engine.js';
import {
  TikTokConnectionManager,
  type TikTokProviderHandlers,
} from '../apps/server/src/tiktok/connection-manager.js';
import type { TikTokProvider } from '../apps/server/src/tiktok/provider.js';
import {
  TokioConnectorProvider,
  toRawGiftEvent,
} from '../apps/server/src/tiktok/tokio-connector.js';
import {
  fixtureGiftMessage,
  fixtureInvalidGift,
  fixtureMalformedGift,
  fixtureRawGift,
} from './fixtures/tiktok-events.js';

function statusBase(): TikTokConnectionStatus {
  return {
    state: 'disconnected',
    username: null,
    roomId: null,
    lastError: null,
    lastConnectedAt: null,
    reconnectAttempt: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

class FakeProvider implements TikTokProvider {
  readonly id = 'tokio-connector' as const;
  readonly handlers: TikTokProviderHandlers;
  readonly connectCalls: string[] = [];
  disconnectCalls = 0;
  readonly started: Promise<void>;
  private resolveStarted!: () => void;
  private resolveConnect: (() => void) | null = null;
  constructor(
    handlers: TikTokProviderHandlers,
    private readonly mode: 'ok' | 'hang' | 'reject' = 'ok',
  ) {
    this.handlers = handlers;
    this.started = new Promise<void>((r) => {
      this.resolveStarted = r;
    });
  }
  getStatus(): TikTokConnectionStatus {
    return statusBase();
  }
  async connect(username: string): Promise<void> {
    this.connectCalls.push(username);
    this.handlers.onStatus({ ...statusBase(), state: 'connecting', username });
    this.resolveStarted();
    if (this.mode === 'reject') throw new Error('mock bağlantı reddedildi');
    if (this.mode === 'hang') {
      await new Promise<void>((r) => {
        this.resolveConnect = r;
      });
      return;
    }
    this.handlers.onStatus({
      ...statusBase(),
      state: 'connected',
      username,
      roomId: 'mock-room-1',
      lastConnectedAt: '2026-01-01T00:00:01.000Z',
    });
  }
  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    this.resolveConnect?.();
    this.handlers.onStatus({ ...statusBase(), state: 'disconnected' });
  }
}

function fakeConnectorConnection() {
  const emitter = new EventEmitter();
  const calls = { connect: 0, disconnect: 0 };
  const connection = {
    on: (e: string, l: (...a: unknown[]) => void) => emitter.on(e, l),
    off: (e: string, l: (...a: unknown[]) => void) => emitter.off(e, l),
    connect: async () => {
      calls.connect += 1;
      emitter.emit('connected', { roomId: 'mock-room-1', reconnected: false, attempt: 0 });
      return { roomId: 'mock-room-1' };
    },
    disconnect: async () => {
      calls.disconnect += 1;
    },
  } as unknown as TikTokLiveConnection;
  return { connection, emitter, calls };
}

describe('FAZ 6.1 connector sözleşme testleri', () => {
  it('bağlantı başarılı olduğunda durum geçişi connected olur', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (h) => new FakeProvider(h, 'ok'),
      onStatus: (s) => statuses.push(s),
      onGift: () => {},
    });
    const result = await manager.start('@Mock_User');
    expect(result.state).toBe('connected');
    expect(result.username).toBe('Mock_User');
    expect(statuses.map((s) => s.state)).toContain('connecting');
  });

  it('bağlantı reddedildiğinde hata yönetimi çökme yapmaz', async () => {
    const manager = new TikTokConnectionManager({
      createProvider: (h) => new FakeProvider(h, 'reject'),
      onStatus: () => {},
      onGift: () => {},
    });
    const result = await manager.start('mockuser');
    expect(result.state).toBe('error');
    expect(result.lastError).toContain('mock bağlantı reddedildi');
  });

  it('geçersiz kullanıcı adı reddedilir ve provider oluşturulmaz', async () => {
    let created = 0;
    const manager = new TikTokConnectionManager({
      createProvider: (h) => {
        created++;
        return new FakeProvider(h, 'ok');
      },
      onStatus: () => {},
      onGift: () => {},
    });
    await expect(manager.start('!!!')).rejects.toThrow();
    expect(created).toBe(0);
  });

  it('bağlantı zaman aşımı hata olarak raporlanır', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const provider = new TokioConnectorProvider({
      onStatus: (s) => statuses.push(s),
      onGift: () => {},
      createConnection: () => {
        const emitter = new EventEmitter();
        return {
          on: (e: string, l: (...a: unknown[]) => void) => emitter.on(e, l),
          off: (e: string, l: (...a: unknown[]) => void) => emitter.off(e, l),
          connect: async () => {
            throw new TimeoutError('Bağlantı zaman aşımı', { phase: 'connect' });
          },
          disconnect: async () => {},
        } as unknown as TikTokLiveConnection;
      },
    });
    await provider.connect('mockuser');
    expect(statuses.at(-1)?.state).toBe('error');
    expect(statuses.at(-1)?.lastError).toMatch(/Zaman aşımı/);
  });

  it('beklenmeyen bağlantı kesilmesi hata durumuna geçer', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const { connection, emitter } = fakeConnectorConnection();
    const provider = new TokioConnectorProvider({
      onStatus: (s) => statuses.push(s),
      onGift: () => {},
      createConnection: () => connection,
    });
    await provider.connect('mockuser');
    emitter.emit('disconnected', {
      reason: 'wsClose',
      error: new Error('socket lost'),
      willReconnect: false,
    });
    expect(statuses.at(-1)?.state).toBe('error');
  });

  it('yeniden bağlanma davranışı reconnecting sonra connected olur', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const { connection, emitter } = fakeConnectorConnection();
    const provider = new TokioConnectorProvider({
      onStatus: (s) => statuses.push(s),
      onGift: () => {},
      createConnection: () => connection,
    });
    await provider.connect('mockuser');
    emitter.emit('disconnected', { reason: 'wsClose', willReconnect: true });
    emitter.emit('reconnecting', { attempt: 1, delayMs: 500, reason: 'wsClose' });
    emitter.emit('connected', { roomId: 'mock-room-1', reconnected: true, attempt: 1 });
    expect(statuses.map((s) => s.state)).toContain('reconnecting');
    expect(statuses.at(-1)?.state).toBe('connected');
  });

  it('eşzamanlı başlatma ve kapatma tek bağlantı ile güvenli kalır', async () => {
    const providers: FakeProvider[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (h) => {
        const p = new FakeProvider(h, 'hang');
        providers.push(p);
        return p;
      },
      onStatus: () => {},
      onGift: () => {},
    });
    const first = manager.start('a');
    for (let i = 0; i < 100 && !providers[0]; i += 1) await new Promise((r) => setTimeout(r, 0));
    await providers[0]!.started;
    const second = manager.start('b');
    const stop = manager.stop();
    await Promise.all([first, second, stop]);
    expect(providers).toHaveLength(1);
    expect(providers[0]!.disconnectCalls).toBe(1);
  });

  it('disconnect kaynakları temizler ve tekrar çağrılar güvenlidir', async () => {
    const { connection, emitter, calls } = fakeConnectorConnection();
    const provider = new TokioConnectorProvider({
      onStatus: () => {},
      onGift: () => {},
      createConnection: () => connection,
    });
    await provider.connect('mockuser');
    await provider.disconnect();
    await provider.disconnect();
    expect(calls.disconnect).toBe(1);
    expect(emitter.listenerCount('gift')).toBe(0);
  });

  it('connector hatası uygulamayı çökertmez', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const { connection, emitter } = fakeConnectorConnection();
    const provider = new TokioConnectorProvider({
      onStatus: (s) => statuses.push(s),
      onGift: () => {},
      createConnection: () => connection,
    });
    await provider.connect('mockuser');
    expect(() => emitter.emit('error', new Error('mock runtime error'))).not.toThrow();
    expect(statuses.at(-1)?.lastError).toContain('mock runtime error');
  });

  it('fixture geçerli/geçersiz/yinelenen hediye olayları güvenli işlenir', () => {
    const engine = new GiftEngine();
    const table = {
      version: 1 as const,
      entries: {
        '5655': {
          giftId: '5655',
          giftName: 'Rose',
          unitKurus: 100,
          updatedAt: new Date().toISOString(),
        },
      },
    };
    const raw = toRawGiftEvent(fixtureGiftMessage);
    expect(raw.giftId).toBe(fixtureRawGift.giftId);
    expect(engine.process(fixtureInvalidGift, table).kind).toBe('rejected');
    expect(engine.process(fixtureMalformedGift, table).kind).toBe('rejected');
    expect(engine.process(fixtureRawGift, table).kind).toBe('counted');
    expect(engine.process({ ...fixtureRawGift, msgId: 'mock-msg-1001' }, table).kind).toBe(
      'ignored',
    );
  });
});
