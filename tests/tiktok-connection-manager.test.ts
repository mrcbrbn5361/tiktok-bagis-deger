import { describe, expect, it } from 'vitest';

import type { TikTokConnectionMetrics, TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from '../apps/server/src/gifts/engine.js';
import {
  TikTokConnectionManager,
  type TikTokProviderHandlers,
} from '../apps/server/src/tiktok/connection-manager.js';
import type { TikTokProvider } from '../apps/server/src/tiktok/provider.js';

function status(overrides: Partial<TikTokConnectionStatus> = {}): TikTokConnectionStatus {
  return {
    state: 'disconnected',
    username: null,
    roomId: null,
    lastError: null,
    lastConnectedAt: null,
    reconnectAttempt: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

type ConnectImpl = (username: string, handlers: TikTokProviderHandlers) => Promise<void>;

class FakeProvider implements TikTokProvider {
  readonly id = 'tokio-connector' as const;
  readonly handlers: TikTokProviderHandlers;
  readonly connectCalls: string[] = [];
  disconnectCalls = 0;
  readonly #connectImpl: ConnectImpl;

  constructor(handlers: TikTokProviderHandlers, connectImpl?: ConnectImpl) {
    this.handlers = handlers;
    this.#connectImpl =
      connectImpl ??
      (async (username, handlers) => {
        handlers.onStatus(
          status({
            state: 'connected',
            username,
            roomId: 'room-1',
            lastConnectedAt: '2026-01-01T00:00:01.000Z',
          }),
        );
      });
  }

  getStatus(): TikTokConnectionStatus {
    return status();
  }

  async connect(username: string): Promise<void> {
    this.connectCalls.push(username);
    this.handlers.onStatus(status({ state: 'connecting', username }));
    await this.#connectImpl(username, this.handlers);
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    this.handlers.onStatus(status({ state: 'disconnected' }));
  }
}

describe('TikTok bağlantı yöneticisi', () => {
  function setup(connectImpl?: ConnectImpl): {
    manager: TikTokConnectionManager;
    providers: FakeProvider[];
    statuses: TikTokConnectionStatus[];
    gifts: RawGiftEvent[];
  } {
    const providers: FakeProvider[] = [];
    const statuses: TikTokConnectionStatus[] = [];
    const gifts: RawGiftEvent[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (handlers) => {
        const provider = new FakeProvider(handlers, connectImpl);
        providers.push(provider);
        return provider;
      },
      onStatus: (value) => statuses.push(value),
      onGift: (gift) => gifts.push(gift),
    });
    return { manager, providers, statuses, gifts };
  }

  it('bağlantıyı başlatır ve durumu iletir', async () => {
    const { manager, providers, statuses } = setup();

    const result = await manager.start('@Test_User');

    expect(providers).toHaveLength(1);
    expect(providers[0]?.connectCalls).toEqual(['Test_User']);
    expect(result).toMatchObject({ state: 'connected', username: 'Test_User' });
    expect(statuses.at(-1)?.state).toBe('connected');
  });

  it('bağlantıyı keser', async () => {
    const { manager, providers } = setup();
    await manager.start('user');

    const result = await manager.stop();

    expect(providers[0]?.disconnectCalls).toBe(1);
    expect(result.state).toBe('disconnected');
  });

  it('geçersiz kullanıcı adını sağlayıcı oluşturmadan reddeder', async () => {
    const { manager, providers } = setup();

    await expect(manager.start('!!!')).rejects.toThrow(/kullanıcı adı/i);
    await expect(manager.start('')).rejects.toThrow(/boş/i);
    await expect(manager.start(42)).rejects.toThrow(/metin/i);

    expect(providers).toHaveLength(0);
    expect(manager.getStatus().state).toBe('disconnected');
  });

  it('connector bağlantı hatasını duruma yazar, çökmez', async () => {
    const { manager } = setup(async () => {
      throw new Error('imzalama başarısız');
    });

    const result = await manager.start('user');

    expect(result.state).toBe('error');
    expect(result.lastError).toContain('imzalama başarısız');
  });

  it('yeniden bağlanma durumunu izler ve ikinci bir connect çağrısı yapmaz', async () => {
    const { manager, providers } = setup();
    await manager.start('user');

    providers[0]?.handlers.onStatus(
      status({ state: 'reconnecting', username: 'user', reconnectAttempt: 3 }),
    );
    expect(manager.getStatus()).toMatchObject({ state: 'reconnecting', reconnectAttempt: 3 });

    providers[0]?.handlers.onStatus(
      status({ state: 'connected', username: 'user', reconnectAttempt: null }),
    );
    expect(manager.getStatus().state).toBe('connected');
    expect(providers[0]?.connectCalls).toHaveLength(1);
  });

  it('aynı hesap için ikinci bir bağlantı döngüsü açmaz', async () => {
    const { manager, providers } = setup();
    await manager.start('user');
    await manager.start('USER');

    expect(providers).toHaveLength(1);
    expect(providers[0]?.connectCalls).toHaveLength(1);
  });

  it('farklı hesaba geçerken önce eski bağlantıyı kapatır', async () => {
    const { manager, providers } = setup();
    await manager.start('first');
    await manager.start('second');

    expect(providers).toHaveLength(2);
    expect(providers[0]?.disconnectCalls).toBe(1);
    expect(providers[1]?.connectCalls).toEqual(['second']);
  });

  it('eşzamanlı başlatmaları sıraya alır', async () => {
    const { manager, providers } = setup();

    await Promise.all([manager.start('a'), manager.start('b')]);

    expect(providers).toHaveLength(2);
    expect(providers[0]?.connectCalls).toEqual(['a']);
    expect(providers[1]?.connectCalls).toEqual(['b']);
  });

  it('hediye olaylarını hediye motoruna iletir', async () => {
    const { manager, providers, gifts } = setup();
    await manager.start('user');

    providers[0]?.handlers.onGift({ giftId: '1', userId: 'u1', repeatEnd: true });

    expect(gifts).toHaveLength(1);
    expect(gifts[0]?.giftId).toBe('1');
  });

  it('bağlantı yokken durdurma güvenlidir', async () => {
    const { manager } = setup();
    await expect(manager.stop()).resolves.toMatchObject({ state: 'disconnected' });
  });

  it('süren bağlantıyı durdurma isteği beklemeden iptal eder', async () => {
    const providers: SlowProvider[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (handlers) => {
        const provider = new SlowProvider(handlers);
        providers.push(provider);
        return provider;
      },
      onGift: () => {},
    });

    const starting = manager.start('user');
    const provider = await waitFor(() => providers[0]);
    await provider.started;
    const stopping = manager.stop();

    await Promise.all([starting, stopping]);

    expect(provider.disconnectCalls).toBe(1);
    expect(manager.getStatus().state).toBe('disconnected');
  });

  it('durdurma isteği kuyrukta bekleyen başlatmayı engeller', async () => {
    const providers: SlowProvider[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (handlers) => {
        const provider = new SlowProvider(handlers);
        providers.push(provider);
        return provider;
      },
      onGift: () => {},
    });

    const first = manager.start('a');
    const provider = await waitFor(() => providers[0]);
    await provider.started;
    const second = manager.start('b');
    const stopping = manager.stop();

    await Promise.all([first, second, stopping]);

    expect(providers).toHaveLength(1);
    expect(provider.connectCalls).toBe(1);
  });

  it('bağlantı metriklerini biriktirir ve yayınlar', async () => {
    const history: TikTokConnectionMetrics[] = [];
    const handlerList: TikTokProviderHandlers[] = [];
    const manager = new TikTokConnectionManager({
      createProvider: (handlers) => {
        handlerList.push(handlers);
        return new FakeProvider(handlers);
      },
      onMetrics: (metrics) => history.push(metrics),
      onGift: () => {},
    });

    await manager.start('user');
    const handlers = handlerList[0]!;

    handlers.onMetric({
      type: 'connected',
      reconnected: false,
      at: '2026-01-01T00:00:01.000Z',
    });
    handlers.onMetric({ type: 'reconnect-attempt', attempt: 1 });
    handlers.onMetric({
      type: 'connected',
      reconnected: true,
      at: '2026-01-01T00:00:10.000Z',
    });
    handlers.onMetric({ type: 'error', code: 'RATE_LIMITED', message: 'hız sınırı' });
    handlers.onMetric({ type: 'error', code: 'RATE_LIMITED', message: 'hız sınırı' });
    handlers.onMetric({ type: 'disconnected' });

    expect(manager.getMetrics()).toMatchObject({
      attempts: 1,
      successes: 1,
      reconnects: 1,
      reconnectAttempts: 1,
      // Aynı hata iki kez bildirilse de bir kez sayılır.
      signErrors: 1,
      rateLimitErrors: 1,
      lastError: 'hız sınırı',
      lastConnectedAt: '2026-01-01T00:00:10.000Z',
    });
    expect(history.length).toBeGreaterThan(0);
  });

  it('yayın sonu metriğini onStreamEnd ile bildirir', async () => {
    const handlerList: TikTokProviderHandlers[] = [];
    let streamEnds = 0;
    const manager = new TikTokConnectionManager({
      createProvider: (handlers) => {
        handlerList.push(handlers);
        return new FakeProvider(handlers);
      },
      onStreamEnd: () => {
        streamEnds += 1;
      },
      onGift: () => {},
    });

    await manager.start('user');
    handlerList[0]!.onMetric({ type: 'stream-end' });

    expect(streamEnds).toBe(1);
  });
});

async function waitFor<T>(get: () => T | undefined): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = get();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Beklenen değer zaman aşımına uğradı');
}

/** connect() çağrısı, disconnect() gelene kadar askıda kalan sağlayıcı. */
class SlowProvider implements TikTokProvider {
  readonly id = 'tokio-connector' as const;
  readonly handlers: TikTokProviderHandlers;
  readonly started: Promise<void>;
  connectCalls = 0;
  disconnectCalls = 0;
  #startResolve!: () => void;
  #connectResolve: (() => void) | null = null;

  constructor(handlers: TikTokProviderHandlers) {
    this.handlers = handlers;
    this.started = new Promise<void>((resolve) => {
      this.#startResolve = resolve;
    });
  }

  getStatus(): TikTokConnectionStatus {
    return status();
  }

  async connect(username: string): Promise<void> {
    this.connectCalls += 1;
    this.handlers.onStatus(status({ state: 'connecting', username }));
    this.#startResolve();
    await new Promise<void>((resolve) => {
      this.#connectResolve = resolve;
    });
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    this.#connectResolve?.();
    this.#connectResolve = null;
    this.handlers.onStatus(status({ state: 'disconnected' }));
  }
}
