import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import {
  RateLimitError,
  TikTokLiveConnection,
  TimeoutError,
  type ConnectOptions,
  type GiftMessage,
} from '@tokioapp/connector';

import type { TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from '../apps/server/src/gifts/engine.js';
import type { TikTokMetricEvent } from '../apps/server/src/tiktok/metrics.js';
import {
  TokioConnectorProvider,
  toRawGiftEvent,
  type TokioConnectorOptions,
} from '../apps/server/src/tiktok/tokio-connector.js';

function giftMessage(overrides: Partial<GiftMessage> = {}): GiftMessage {
  return {
    common: {
      method: 'WebcastGiftMessage',
      msgId: '7450000000000000000',
      roomId: '7000000000000000000',
      createTime: '1767225600000',
      isShowMsg: true,
    },
    user: {
      userId: '9001',
      nickname: 'Ali',
      displayId: 'ali',
      badgeList: [],
    },
    giftId: '5655',
    repeatCount: 1,
    repeatEnd: true,
    comboCount: 1,
    groupId: 'group-1',
    gift: {
      id: '5655',
      name: 'Gül',
      diamondCount: 1,
      type: 1,
      describe: 'Bir gül',
      combo: true,
    },
    isFirstSent: true,
    toMemberId: '0',
    toMemberNickname: '',
    ...overrides,
  };
}

describe('Tokio connector adaptörü', () => {
  it('connector sınıfı ağa çıkmadan kurulabilir ve kullanıcı adını normalize eder', () => {
    const connection = new TikTokLiveConnection('@example_user');
    expect(connection.username).toBe('example_user');
    expect(connection.state).toBe('idle');
  });

  it('hediye olayının alanlarını motorun beklediği biçime çevirir', () => {
    const raw = toRawGiftEvent(giftMessage({ repeatCount: 7, repeatEnd: true, comboCount: 7 }));

    expect(raw).toEqual({
      msgId: '7450000000000000000',
      giftId: '5655',
      giftName: 'Gül',
      diamondCount: 1,
      repeatCount: 7,
      repeatEnd: true,
      userId: '9001',
      userName: 'Ali',
      receivedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('seri ara güncellemelerinde repeatEnd=false değerini korur', () => {
    const raw = toRawGiftEvent(giftMessage({ repeatCount: 3, repeatEnd: false }));
    expect(raw.repeatEnd).toBe(false);
    expect(raw.repeatCount).toBe(3);
  });

  it('nickname yoksa görünen kimliğe düşer', () => {
    const message = giftMessage();
    const raw = toRawGiftEvent({
      ...message,
      user: { ...message.user!, nickname: '' },
    });
    expect(raw.userName).toBe('ali');
  });

  it('kullanıcı ve hediye ayrıntıları eksik olsa da çökmez', () => {
    const message = giftMessage();
    const raw = toRawGiftEvent({
      ...message,
      common: undefined,
      user: undefined,
      gift: undefined,
    });

    expect(raw).toMatchObject({
      msgId: undefined,
      giftId: '5655',
      giftName: undefined,
      diamondCount: undefined,
      userId: undefined,
      userName: undefined,
    });
  });
});

interface FakeConnection {
  connection: TikTokLiveConnection;
  emitter: EventEmitter;
  calls: { connect: number; disconnect: number };
  started: Promise<void>;
}

function fakeConnection(
  options: { connectError?: unknown; deferConnect?: boolean } = {},
): FakeConnection {
  const emitter = new EventEmitter();
  const calls = { connect: 0, disconnect: 0 };
  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  let resolveConnect: (() => void) | null = null;

  const connection = {
    username: 'test_user',
    on(event: string, listener: (...args: unknown[]) => void): void {
      emitter.on(event, listener);
    },
    off(event: string, listener: (...args: unknown[]) => void): void {
      emitter.off(event, listener);
    },
    connect: async (): Promise<{ roomId: string }> => {
      calls.connect += 1;
      resolveStarted();
      if (options.connectError !== undefined) throw options.connectError;
      if (options.deferConnect) {
        await new Promise<void>((resolve) => {
          resolveConnect = resolve;
        });
      }
      emitter.emit('connected', { roomId: 'room-1', reconnected: false, attempt: 0 });
      return { roomId: 'room-1' };
    },
    disconnect: async (): Promise<void> => {
      calls.disconnect += 1;
      resolveConnect?.();
    },
  };
  return { connection: connection as unknown as TikTokLiveConnection, emitter, calls, started };
}

describe('Tokio connector sağlayıcısı', () => {
  function createProvider(overrides: Partial<TokioConnectorOptions> = {}): {
    provider: TokioConnectorProvider;
    fake: FakeConnection;
    statuses: TikTokConnectionStatus[];
    gifts: RawGiftEvent[];
  } {
    const statuses: TikTokConnectionStatus[] = [];
    const gifts: RawGiftEvent[] = [];
    const fake = fakeConnection();
    const provider = new TokioConnectorProvider({
      onGift: (gift) => gifts.push(gift),
      onStatus: (status) => statuses.push(status),
      createConnection: () => fake.connection,
      ...overrides,
    });
    return { provider, fake, statuses, gifts };
  }

  it('bağlanır, durum bildirir ve son bağlantı zamanını yazar', async () => {
    const { provider, fake, statuses } = createProvider();

    await provider.connect('test_user');

    expect(fake.calls.connect).toBe(1);
    expect(provider.getStatus()).toMatchObject({
      state: 'connected',
      username: 'test_user',
      roomId: 'room-1',
    });
    expect(provider.getStatus().lastConnectedAt).not.toBeNull();
    expect(statuses.at(-1)?.state).toBe('connected');
    expect(fake.emitter.listenerCount('gift')).toBe(1);
  });

  it('hediye olayını motora iletir', async () => {
    const { provider, fake, gifts } = createProvider();
    await provider.connect('test_user');

    fake.emitter.emit('gift', giftMessage());

    expect(gifts).toHaveLength(1);
    expect(gifts[0]).toMatchObject({ giftId: '5655', repeatEnd: true, userId: '9001' });
  });

  it('bağlantı hatasını duruma yazar, fırlatmaz', async () => {
    const { provider } = createProvider({
      createConnection: () => fakeConnection({ connectError: new Error('ağ yok') }).connection,
    });

    await expect(provider.connect('test_user')).resolves.toBeUndefined();
    expect(provider.getStatus().state).toBe('error');
    expect(provider.getStatus().lastError).toContain('ağ yok');
  });

  it('hız sınırı hatasını anlaşılır biçimde gösterir', async () => {
    const { provider } = createProvider({
      createConnection: () =>
        fakeConnection({
          connectError: new RateLimitError('limit', { retryAfterMs: 5000 }),
        }).connection,
    });

    await provider.connect('test_user');

    expect(provider.getStatus().lastError).toMatch(/hız sınırı/);
    expect(provider.getStatus().lastError).toContain('5 saniye');
  });

  it('yeniden bağlanma durumunu izler ve yeni connect çağrısı yapmaz', async () => {
    const { provider, fake } = createProvider();
    await provider.connect('test_user');

    fake.emitter.emit('reconnecting', { attempt: 2, delayMs: 1000, reason: 'wsClose' });
    expect(provider.getStatus()).toMatchObject({ state: 'reconnecting', reconnectAttempt: 2 });

    fake.emitter.emit('connected', { roomId: 'room-1', reconnected: true, attempt: 2 });
    expect(provider.getStatus()).toMatchObject({ state: 'connected', reconnectAttempt: null });
    expect(fake.calls.connect).toBe(1);
  });

  it('bağlantı kesilince dinleyicileri temizler', async () => {
    const { provider, fake, gifts } = createProvider();
    await provider.connect('test_user');

    await provider.disconnect();

    expect(fake.calls.disconnect).toBe(1);
    expect(fake.emitter.eventNames()).toHaveLength(0);
    fake.emitter.emit('gift', giftMessage());
    expect(gifts).toHaveLength(0);
    expect(provider.getStatus().state).toBe('disconnected');
  });

  it('ikinci bağlantı önceki dinleyicileri tekrar etmez', async () => {
    const connections = [fakeConnection(), fakeConnection()];
    let index = 0;
    const { provider, gifts } = createProvider({
      createConnection: () => connections[index++]!.connection,
    });

    await provider.connect('first');
    await provider.connect('second');

    expect(connections[0]!.emitter.eventNames()).toHaveLength(0);
    connections[1]!.emitter.emit('gift', giftMessage());
    expect(gifts).toHaveLength(1);
  });

  it('zaman aşımını anlaşılır biçimde gösterir', async () => {
    const { provider } = createProvider({
      createConnection: () =>
        fakeConnection({
          connectError: new TimeoutError('Bağlantı zaman aşımına uğradı', {
            phase: 'connect',
          }),
        }).connection,
    });

    await provider.connect('test_user');

    expect(provider.getStatus().state).toBe('error');
    expect(provider.getStatus().lastError).toMatch(/Zaman aşımı/);
  });

  it('süren connect iptal edilince bağlı durumu yazmaz', async () => {
    const fake = fakeConnection({ deferConnect: true });
    const { provider } = createProvider({ createConnection: () => fake.connection });

    const connecting = provider.connect('test_user');
    await fake.started;
    await provider.disconnect();
    await connecting;

    expect(provider.getStatus().state).toBe('disconnected');
    expect(fake.calls.disconnect).toBe(1);
  });

  it('API anahtarını durum mesajlarına sızdırmaz', async () => {
    const statuses: TikTokConnectionStatus[] = [];
    const provider = new TokioConnectorProvider({
      apiKey: 'secret-key-123',
      onGift: () => {},
      onStatus: (status) => statuses.push(status),
      createConnection: () =>
        fakeConnection({ connectError: new Error('401 yetkisiz') }).connection,
    });

    await provider.connect('test_user');

    expect(JSON.stringify(statuses)).not.toContain('secret-key-123');
  });

  it('resume ayarını connector seçeneklerine aktarır', async () => {
    let captured: ConnectOptions | undefined;
    const fake = fakeConnection();
    const { provider } = createProvider({
      reconnectResume: false,
      createConnection: (_username, options) => {
        captured = options;
        return fake.connection;
      },
    });

    await provider.connect('test_user');

    expect(captured?.reconnect).toEqual({ resume: false });
    expect(captured?.signal).toBeInstanceOf(AbortSignal);
  });

  it('resume tanımsızsa connector varsayılanını bırakır', async () => {
    let captured: ConnectOptions | undefined;
    const fake = fakeConnection();
    const { provider } = createProvider({
      createConnection: (_username, options) => {
        captured = options;
        return fake.connection;
      },
    });

    await provider.connect('test_user');

    expect(captured?.reconnect).toBeUndefined();
  });

  it('bağlantı metrik olaylarını bildirir', async () => {
    const metrics: TikTokMetricEvent[] = [];
    const fake = fakeConnection();
    const { provider } = createProvider({
      onMetric: (event) => metrics.push(event),
      createConnection: () => fake.connection,
    });

    await provider.connect('test_user');
    fake.emitter.emit('reconnecting', { attempt: 1, delayMs: 1000, reason: 'wsClose' });
    fake.emitter.emit('connected', { roomId: 'room-1', reconnected: true, attempt: 1 });
    fake.emitter.emit('error', new RateLimitError('limit', { retryAfterMs: 2000 }));
    await provider.disconnect();

    expect(metrics.map((event) => event.type)).toEqual([
      'connected',
      'reconnect-attempt',
      'connected',
      'error',
      'disconnected',
    ]);
  });
});
