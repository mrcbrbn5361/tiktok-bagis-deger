import type { TikTokConnectionMetrics, TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from '../gifts/engine.js';
import { createDisconnectedStatus } from '../storage/defaults.js';
import { ConnectionMetricsTracker, type TikTokMetricEvent } from './metrics.js';
import type { TikTokProvider } from './provider.js';
import { normalizeTikTokUsername } from './username.js';

export interface TikTokProviderHandlers {
  onGift: (gift: RawGiftEvent) => void;
  onStatus: (status: TikTokConnectionStatus) => void;
  onMetric: (event: TikTokMetricEvent) => void;
}

export type TikTokProviderFactory = (handlers: TikTokProviderHandlers) => TikTokProvider;

export interface TikTokConnectionManagerOptions {
  createProvider: TikTokProviderFactory;
  /** Her durum değişikliğinde çağrılır (ör. AppState'e yayın için). */
  onStatus?: (status: TikTokConnectionStatus) => void;
  /** Her metrik değişiminde çağrılır. */
  onMetrics?: (metrics: TikTokConnectionMetrics) => void;
  /** Canlı yayın sona erdiğinde bir kez çağrılır (oturumu arşivleyip sıfırlamak için). */
  onStreamEnd?: () => void;
  /** Hediye olayları buradan hediye motoruna gider. */
  onGift: (gift: RawGiftEvent) => void;
}

const ACTIVE_STATES = new Set<TikTokConnectionStatus['state']>([
  'connecting',
  'connected',
  'reconnecting',
]);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'bilinmeyen bağlantı hatası';
}

/**
 * Tek bir TikTok LIVE bağlantısını yönetir.
 *
 * - Bağlantı yalnızca `start()` çağrısıyla kurulur.
 * - İşlemler sıraya alınır; eşzamanlı çağrılar ikinci bir bağlanma döngüsü açmaz.
 * - Yeniden bağlanma connector'ın içindedir; burada asla `connect()` tekrarlanmaz.
 * - `stop()` eski sağlayıcının dinleyicilerini ve bağlantısını temizler.
 */
export class TikTokConnectionManager {
  readonly #options: TikTokConnectionManagerOptions;
  #provider: TikTokProvider | null = null;
  #status: TikTokConnectionStatus = createDisconnectedStatus();
  #metrics = new ConnectionMetricsTracker();
  #queue: Promise<unknown> = Promise.resolve();
  /** En son istek durdurma mıydı? Kuyrukta bekleyen start'ların boşuna bağlanmasını engeller. */
  #stopRequested = false;
  /** Kuyruk dışında başlatılan iptal işlemi; kuyruktaki stop bunun bitmesini bekler. */
  #pendingStop: Promise<void> | null = null;

  constructor(options: TikTokConnectionManagerOptions) {
    this.#options = options;
  }

  getStatus(): TikTokConnectionStatus {
    return { ...this.#status };
  }

  getMetrics(): TikTokConnectionMetrics {
    return this.#metrics.snapshot();
  }

  start(usernameInput: unknown): Promise<TikTokConnectionStatus> {
    this.#stopRequested = false;
    return this.#enqueue(async () => {
      const username = normalizeTikTokUsername(usernameInput);
      if (this.#stopRequested) {
        // Kullanıcı bu start'tan sonra durdurma istedi: yeni bağlantı açma.
        return this.getStatus();
      }

      const active = ACTIVE_STATES.has(this.#status.state);
      if (
        this.#provider &&
        active &&
        this.#status.username?.toLowerCase() === username.toLowerCase()
      ) {
        // Aynı hesap için zaten süren bir bağlantı var: ikinci döngü açma.
        return this.getStatus();
      }

      if (this.#provider) {
        await this.#stopNow();
      }

      const provider = this.#options.createProvider({
        onGift: (gift) => this.#options.onGift(gift),
        onStatus: (status) => this.#handleStatus(status),
        onMetric: (event) => {
          this.#metrics.record(event);
          this.#publishMetrics();
          if (event.type === 'stream-end') this.#options.onStreamEnd?.();
        },
      });
      this.#provider = provider;

      this.#metrics.recordAttempt();
      this.#publishMetrics();

      try {
        await provider.connect(username);
      } catch (error) {
        this.#handleStatus({
          ...this.#status,
          state: 'error',
          username,
          roomId: null,
          lastError: errorText(error),
          reconnectAttempt: null,
          updatedAt: new Date().toISOString(),
        });
      }

      return this.getStatus();
    });
  }

  stop(): Promise<TikTokConnectionStatus> {
    this.#stopRequested = true;

    // Kuyruğu beklemeden iptal sinyali gönder: süren connect() hemen sonlansın.
    const current = this.#provider;
    if (current) {
      this.#provider = null;
      this.#pendingStop = current.disconnect().catch(() => undefined);
    }

    return this.#enqueue(async () => {
      if (this.#pendingStop) {
        await this.#pendingStop;
        this.#pendingStop = null;
      }
      await this.#stopNow();
      return this.getStatus();
    });
  }

  async #stopNow(): Promise<void> {
    const provider = this.#provider;
    this.#provider = null;
    if (!provider) return;

    try {
      await provider.disconnect();
    } catch (error) {
      this.#handleStatus({
        ...this.#status,
        state: 'error',
        lastError: errorText(error),
        reconnectAttempt: null,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  #handleStatus(status: TikTokConnectionStatus): void {
    this.#status = { ...status };
    this.#options.onStatus?.(this.getStatus());
  }

  #publishMetrics(): void {
    this.#options.onMetrics?.(this.getMetrics());
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(operation);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}
