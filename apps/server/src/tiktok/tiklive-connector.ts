import { Cause, Effect, Fiber, Stream } from 'effect';
import { LiveConnection } from 'tiklive/core';

import type { TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from '../gifts/engine.js';
import { createDisconnectedStatus } from '../storage/defaults.js';
import type { TikTokMetricEvent } from './metrics.js';
import type { TikTokProvider } from './provider.js';

/**
 * `tiklive` (MIT) hediye olayını hediye motorunun beklediği düz alanlara çevirir.
 * Seri (streak) ara güncellemelerinde `repeatEnd` false, son olayda true olur.
 */
export function toRawGiftEvent(event: {
  msgId?: string;
  giftId: number;
  giftName: string;
  diamondCount: number;
  repeatCount: number;
  streaking: boolean;
  totalDiamonds: number;
  timestamp: number;
  user: { userId: string; uniqueId: string; nickname: string };
}): RawGiftEvent {
  return {
    msgId: event.msgId,
    giftId: event.giftId,
    giftName: event.giftName,
    diamondCount: event.diamondCount,
    repeatCount: event.repeatCount,
    repeatEnd: !event.streaking,
    userId: event.user.userId,
    userName: event.user.nickname || event.user.uniqueId,
    receivedAt: new Date(event.timestamp).toISOString(),
  };
}

/** Effect nedeni (Cause) veya sıradan hatadan okunabilir bir hata mesajı çıkarır. */
export function describeTikLiveError(error: unknown): string {
  const value = Cause.isCause(error) ? Cause.squash(error) : error;
  const tag =
    typeof value === 'object' && value !== null && '_tag' in value
      ? (value as { _tag?: unknown })._tag
      : null;
  switch (tag) {
    case 'UserOffline':
      return 'Kullanıcı şu anda canlı yayında değil.';
    case 'UserNotFound':
      return 'TikTok kullanıcısı bulunamadı; kullanıcı adı yanlış olabilir.';
    case 'ReconnectFailed':
      return 'Yeniden bağlanma denemeleri tükendi.';
    case 'SocketOpenFailed':
      return `TikTok bağlantısı kurulamadı: ${messageOf(value) ?? 'soket açılamadı'}`;
    case 'TikTokRequestError':
      return `TikTok isteği başarısız: ${messageOf(value) ?? 'bilinmeyen hata'}`;
  }
  if (value instanceof Error) return value.message;
  const message = messageOf(value);
  if (message) return message;
  if (typeof value === 'string' && value) return value;
  return 'bilinmeyen bağlantı hatası';
}

function messageOf(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || !('message' in value)) return null;
  const message = (value as { message?: unknown }).message;
  return typeof message === 'string' && message ? message : null;
}

export interface TikLiveConnectorOptions {
  /** Her hediye olayı (seri ara güncellemeleri dahil) buradan geçer. */
  onGift: (gift: RawGiftEvent) => void;
  onStatus: (status: TikTokConnectionStatus) => void;
  /** Bağlantı metrikleri için makine-okunur olaylar. */
  onMetric?: (event: TikTokMetricEvent) => void;
  /**
   * Tarayıcıdan alınmış anonim `ttwid` cihaz çerezi. TikTok bazı ağlarda
   * çerezi kendisi vermediğinde (WAF doğrulaması) bağlantıya enjekte edilir.
   */
  ttwid?: string;
}

/**
 * TikTok isteklerine verilen `ttwid` çerezini ekler ve kök sayfa yanıtında
 * çerez yoksa sentetik bir `set-cookie` başlığı üretir. Yalnızca
 * `www.tiktok.com` isteklerini etkiler; diğer istekler değişmeden geçer.
 * Dönen fonksiyon `fetch`'i eski hâline getirir.
 */
export function installTtwidFetch(ttwid: string): () => void {
  const original = globalThis.fetch;
  const hasTtwid = (response: Response): boolean => {
    const setCookies = response.headers.getSetCookie?.() ?? [];
    if (setCookies.some((value) => value.trim().toLowerCase().startsWith('ttwid='))) return true;
    return /(^|[,;]\s*)ttwid=/i.test(response.headers.get('set-cookie') ?? '');
  };

  globalThis.fetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith('https://www.tiktok.com')) return original(input, init);

    const request = input instanceof Request ? input : new Request(input, init);
    const headers = new Headers(request.headers);
    const cookie = headers.get('cookie');
    headers.set('cookie', cookie ? `${cookie}; ttwid=${ttwid}` : `ttwid=${ttwid}`);

    const response = await original(new Request(request, { headers }));
    if (hasTtwid(response)) return response;

    const responseHeaders = new Headers(response.headers);
    responseHeaders.append('set-cookie', `ttwid=${ttwid}; Path=/; Domain=.tiktok.com`);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  }) as typeof fetch;

  return () => {
    globalThis.fetch = original;
  };
}

/**
 * `tiklive` (MIT) tabanlı TikTok LIVE sağlayıcısı.
 *
 * Üçüncü taraf imzalama servisi kullanmaz: bağlantı, anonim bir `ttwid`
 * çereziyle doğrudan TikTok'a yapılır ve imzalama yerelde çözülür.
 * Bağlantı hataları fırlatılmaz; durum `lastError` alanına yazılır.
 * Yeniden bağlanma tiklive'a aittir; bu sınıf kendi başına yeni bir
 * bağlanma döngüsü başlatmaz.
 */
export class TikLiveProvider implements TikTokProvider {
  readonly id = 'tiklive' as const;

  readonly #options: TikLiveConnectorOptions;
  #fiber: Fiber.Fiber<void, unknown> | null = null;
  #status: TikTokConnectionStatus;
  /** Her connect/disconnect'te artar; eski çalışmanın durumu ezmesini engeller. */
  #generation = 0;

  constructor(options: TikLiveConnectorOptions) {
    this.#options = options;
    this.#status = createDisconnectedStatus();
  }

  getStatus(): TikTokConnectionStatus {
    return { ...this.#status };
  }

  async connect(username: string): Promise<void> {
    const generation = ++this.#generation;
    await this.#stop();
    if (generation !== this.#generation) return;

    this.#setStatus({
      state: 'connecting',
      username,
      roomId: null,
      lastError: null,
      reconnectAttempt: null,
    });

    let reconnected = false;
    let reconnectAttempt = 0;
    const restoreFetch = this.#options.ttwid ? installTtwidFetch(this.#options.ttwid) : null;

    const program = LiveConnection.connect(username).pipe(
      Stream.runForEach((event) =>
        Effect.sync(() => {
          if (generation !== this.#generation) return;
          switch (event._tag) {
            case 'Connected': {
              const at = new Date().toISOString();
              this.#metric({ type: 'connected', reconnected, at });
              reconnected = true;
              reconnectAttempt = 0;
              this.#setStatus({
                state: 'connected',
                roomId: event.roomId,
                lastError: null,
                lastConnectedAt: at,
                reconnectAttempt: null,
              });
              break;
            }
            case 'Event': {
              if (event.event.type === 'gift') {
                this.#options.onGift(toRawGiftEvent(event.event));
              }
              break;
            }
            case 'Disconnected': {
              if (event.willReconnect) {
                reconnectAttempt += 1;
                this.#metric({ type: 'reconnect-attempt', attempt: reconnectAttempt });
                this.#setStatus({
                  state: 'reconnecting',
                  reconnectAttempt,
                  lastError: 'Bağlantı koptu; yeniden bağlanılıyor.',
                });
                break;
              }
              if (event.reason === 'streamEnd' || event.reason === 'offline') {
                if (event.reason === 'streamEnd') this.#metric({ type: 'stream-end' });
                this.#metric({ type: 'disconnected' });
                this.#setStatus({
                  state: 'disconnected',
                  roomId: null,
                  reconnectAttempt: null,
                  lastError:
                    event.reason === 'offline'
                      ? 'Kullanıcı canlı yayında değil.'
                      : 'Yayın sona erdi.',
                });
                break;
              }
              const message =
                'detail' in event && event.detail
                  ? `Bağlantı kapandı: ${event.detail}`
                  : 'Bağlantı kapandı.';
              this.#metric({ type: 'error', code: null, message });
              this.#setStatus({
                state: 'error',
                roomId: null,
                reconnectAttempt: null,
                lastError: message,
              });
              break;
            }
            case 'Raw':
              break;
          }
        }),
      ),
      Effect.onError((cause) =>
        Effect.sync(() => {
          if (generation !== this.#generation) return;
          const message = describeTikLiveError(cause);
          this.#metric({ type: 'error', code: null, message });
          this.#setStatus({
            state: 'error',
            roomId: null,
            reconnectAttempt: null,
            lastError: message,
          });
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          restoreFetch?.();
          if (generation !== this.#generation) return;
          this.#metric({ type: 'disconnected' });
          if (this.#status.state !== 'error') {
            this.#setStatus({
              state: 'disconnected',
              roomId: null,
              reconnectAttempt: null,
            });
          }
        }),
      ),
      Effect.provide(LiveConnection.layer()),
    );

    this.#fiber = Effect.runFork(program);
    this.#fiber.addObserver(() => {
      if (generation === this.#generation) this.#fiber = null;
    });
  }

  async disconnect(): Promise<void> {
    this.#generation += 1;
    await this.#stop();
    this.#metric({ type: 'disconnected' });
    this.#setStatus({
      state: 'disconnected',
      roomId: null,
      reconnectAttempt: null,
      lastError: null,
    });
  }

  async #stop(): Promise<void> {
    const fiber = this.#fiber;
    this.#fiber = null;
    if (!fiber) return;
    try {
      await Effect.runPromise(Fiber.interrupt(fiber));
    } catch {
      // Zaten bitmiş olabilir.
    }
  }

  #metric(event: TikTokMetricEvent): void {
    this.#options.onMetric?.(event);
  }

  #setStatus(patch: Partial<TikTokConnectionStatus>): void {
    this.#status = { ...this.#status, ...patch, updatedAt: new Date().toISOString() };
    this.#options.onStatus(this.getStatus());
  }
}
