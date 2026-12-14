import {
  createEmptyConnectionMetrics,
  type TikTokConnectionMetrics,
} from '@tiktok-gift-counter/shared';

/** Connector'ün bağlantı yaşam döngüsünden gelen makine-okunur metrik olayları. */
export type TikTokMetricEvent =
  | { type: 'connected'; reconnected: boolean; at: string }
  | { type: 'reconnect-attempt'; attempt: number }
  | { type: 'error'; code: string | null; message: string }
  | { type: 'stream-end' }
  | { type: 'disconnected' };

const SIGN_ERROR_CODES = new Set(['SIGN_FAILED', 'RATE_LIMITED', 'PREMIUM_REQUIRED']);

/**
 * Bağlantı metriklerini olaylardan biriktirir. Sayaçlar oturum içidir
 * (diske yazılmaz); aktif süre sorgu anında hesaplanır.
 */
export class ConnectionMetricsTracker {
  #attempts = 0;
  #successes = 0;
  #reconnects = 0;
  #reconnectAttempts = 0;
  #signErrors = 0;
  #rateLimitErrors = 0;
  #lastError: string | null = null;
  #lastConnectedAt: string | null = null;
  #activeSince: string | null = null;
  #lastDurationMs = 0;
  /** Aynı hata iki kez bildirilirse (ör. disconnected + streamEnd) tekrar sayma. */
  #lastErrorKey: string | null = null;

  recordAttempt(): void {
    this.#attempts += 1;
  }

  record(event: TikTokMetricEvent, now = Date.now()): void {
    switch (event.type) {
      case 'connected':
        if (event.reconnected) this.#reconnects += 1;
        else this.#successes += 1;
        this.#lastConnectedAt = event.at;
        this.#activeSince = event.at;
        this.#lastError = null;
        this.#lastErrorKey = null;
        break;
      case 'reconnect-attempt':
        this.#reconnectAttempts += 1;
        this.#closeActive(now);
        break;
      case 'error': {
        const key = `${event.code ?? ''}|${event.message}`;
        if (key === this.#lastErrorKey) break;
        this.#lastErrorKey = key;
        this.#lastError = event.message;
        if (event.code === 'RATE_LIMITED') this.#rateLimitErrors += 1;
        if (event.code !== null && SIGN_ERROR_CODES.has(event.code)) this.#signErrors += 1;
        break;
      }
      case 'stream-end':
        // Yayın bitti: oturum sıfırlama dinleyicisi bu olayı ayrıca ele alır.
        break;
      case 'disconnected':
        this.#closeActive(now);
        break;
    }
  }

  snapshot(now = Date.now()): TikTokConnectionMetrics {
    return {
      ...createEmptyConnectionMetrics(),
      attempts: this.#attempts,
      successes: this.#successes,
      reconnects: this.#reconnects,
      reconnectAttempts: this.#reconnectAttempts,
      signErrors: this.#signErrors,
      rateLimitErrors: this.#rateLimitErrors,
      lastError: this.#lastError,
      lastConnectedAt: this.#lastConnectedAt,
      activeSince: this.#activeSince,
      activeDurationMs: this.#activeSince
        ? Math.max(0, now - Date.parse(this.#activeSince))
        : this.#lastDurationMs,
    };
  }

  #closeActive(now: number): void {
    if (!this.#activeSince) return;
    this.#lastDurationMs = Math.max(0, now - Date.parse(this.#activeSince));
    this.#activeSince = null;
  }
}
