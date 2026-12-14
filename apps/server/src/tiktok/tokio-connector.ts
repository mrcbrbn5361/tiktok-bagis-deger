import {
  EulerSigner,
  TikTokLiveConnection,
  isConnectorError,
  type ConnectOptions,
  type EventName,
  type GiftMessage,
  type WebcastEventMap,
} from '@tokioapp/connector';

import type { TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

import type { RawGiftEvent } from '../gifts/engine.js';
import { createDisconnectedStatus } from '../storage/defaults.js';
import type { TikTokMetricEvent } from './metrics.js';
import type { TikTokProvider } from './provider.js';

/**
 * Connector'ün `GiftMessage` olayını hediye motorunun beklediği düz alanlara çevirir.
 * Diamond değeri yalnızca bilgi olarak taşınır; TL karşılığı hesaplanmaz.
 */
export function toRawGiftEvent(message: GiftMessage): RawGiftEvent {
  return {
    msgId: message.common?.msgId,
    giftId: message.giftId,
    giftName: message.gift?.name,
    diamondCount: message.gift?.diamondCount,
    repeatCount: message.repeatCount,
    repeatEnd: message.repeatEnd,
    userId: message.user?.userId,
    userName: message.user?.nickname || message.user?.displayId,
    receivedAt: isoFromCreateTime(message.common?.createTime),
  };
}

/** TikTok'un milisaniye zaman damgasını ISO metne çevirir; geçersizse undefined. */
function isoFromCreateTime(createTime: string | undefined): string | undefined {
  if (!createTime) return undefined;
  const millis = Number(createTime);
  if (!Number.isFinite(millis) || millis <= 0) return undefined;
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Connector hatalarını kullanıcıya gösterilebilecek Türkçe metne çevirir. */
export function describeConnectorError(error: unknown): string {
  if (isConnectorError(error)) {
    switch (error.code) {
      case 'RATE_LIMITED': {
        const retryAfterMs = (error as { retryAfterMs?: number }).retryAfterMs;
        const wait = retryAfterMs
          ? ` Yaklaşık ${Math.ceil(retryAfterMs / 1000)} saniye sonra tekrar deneyin.`
          : '';
        return `İmzalama servisi hız sınırına takıldı.${wait}`;
      }
      case 'PREMIUM_REQUIRED':
        return 'İmzalama servisi bu istek için ücretli plan gerektiriyor; ücretsiz limit aşılmış olabilir.';
      case 'SIGN_FAILED':
        return `İmzalama servisi hata verdi: ${error.message}`;
      case 'OFFLINE':
        return 'Kullanıcı şu anda canlı yayında değil.';
      case 'ROOM_NOT_FOUND':
        return 'TikTok odası bulunamadı; kullanıcı adı yanlış olabilir.';
      case 'INVALID_USERNAME':
        return 'Geçersiz TikTok kullanıcı adı.';
      case 'RECONNECT_GAVE_UP':
        return 'Yeniden bağlanma denemeleri tükendi.';
      case 'TIMEOUT':
        return `Zaman aşımı: ${error.message}`;
      case 'NETWORK':
        return 'TikTok veya imzalama servisine ulaşılamadı (ağ hatası).';
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : 'bilinmeyen bağlantı hatası';
}

export interface TokioConnectorOptions {
  /** Euler Stream API anahtarı; verilmezse anonim (ücretsiz) limitler kullanılır. */
  apiKey?: string;
  /**
   * Yeniden bağlanmada kayıp mesajları imleçten tamamla. `false` seçilirse
   * yeniden bağlanma iki yerine bir imza isteği harcar ama aradaki olaylar kaybolabilir.
   * Tanımsızsa connector varsayılanı (true) geçerlidir.
   */
  reconnectResume?: boolean;
  /** Her hediye olayı (seri ara güncellemeleri dahil) buradan geçer. */
  onGift: (gift: RawGiftEvent) => void;
  onStatus: (status: TikTokConnectionStatus) => void;
  /** Bağlantı metrikleri için makine-okunur olaylar. */
  onMetric?: (event: TikTokMetricEvent) => void;
  /** Testlerde sahte bağlantı enjekte etmek için; varsayılan gerçek TikTokLiveConnection. */
  createConnection?: (username: string, options: ConnectOptions) => TikTokLiveConnection;
}

/**
 * `@tokioapp/connector` (MIT) tabanlı TikTok LIVE sağlayıcısı.
 * Bağlantı hataları fırlatılmaz; durum `lastError` alanına yazılır ve
 * uygulama çalışmaya devam eder. Yeniden bağlanma connector'e aittir;
 * bu sınıf kendi başına yeni bir bağlanma döngüsü başlatmaz.
 */
export class TokioConnectorProvider implements TikTokProvider {
  readonly id = 'tokio-connector' as const;

  readonly #options: TokioConnectorOptions;
  #connection: TikTokLiveConnection | null = null;
  #listeners: Array<() => void> = [];
  #status: TikTokConnectionStatus;
  /** Her connect/disconnect'te artar; eski connect çağrısının durumu ezmesini engeller. */
  #generation = 0;
  /** Süren bağlantıyı (yeniden bağlanmalar dahil) iptal etmek için. */
  #abort: AbortController | null = null;

  constructor(options: TokioConnectorOptions) {
    this.#options = options;
    this.#status = createDisconnectedStatus();
  }

  getStatus(): TikTokConnectionStatus {
    return { ...this.#status };
  }

  async connect(username: string): Promise<void> {
    const generation = ++this.#generation;
    await this.#closeConnection();
    if (generation !== this.#generation) return;

    this.#setStatus({
      state: 'connecting',
      username,
      roomId: null,
      lastError: null,
      reconnectAttempt: null,
    });

    const abort = new AbortController();
    this.#abort = abort;

    let connection: TikTokLiveConnection;
    try {
      const signer = this.#options.apiKey
        ? new EulerSigner({ apiKey: this.#options.apiKey })
        : undefined;
      const connectOptions: ConnectOptions = {
        ...(signer ? { signer } : {}),
        signal: abort.signal,
        ...(this.#options.reconnectResume === undefined
          ? {}
          : { reconnect: { resume: this.#options.reconnectResume } }),
      };
      connection = this.#options.createConnection
        ? this.#options.createConnection(username, connectOptions)
        : new TikTokLiveConnection(username, connectOptions);
    } catch (error) {
      this.#metric({
        type: 'error',
        code: isConnectorError(error) ? error.code : null,
        message: describeConnectorError(error),
      });
      this.#setStatus({
        state: 'error',
        username,
        roomId: null,
        lastError: describeConnectorError(error),
      });
      return;
    }

    if (generation !== this.#generation) {
      // Bu arada disconnect() çağrıldı: yeni bağlantıyı hemen kapat.
      try {
        await connection.disconnect();
      } catch {
        // Zaten kapalı olabilir.
      }
      return;
    }

    this.#connection = connection;

    this.#listen(connection, 'gift', (gift) => {
      this.#options.onGift(toRawGiftEvent(gift));
    });

    this.#listen(connection, 'connected', ({ roomId, reconnected }) => {
      this.#metric({ type: 'connected', reconnected, at: new Date().toISOString() });
      this.#setStatus({
        state: 'connected',
        roomId,
        lastError: null,
        lastConnectedAt: new Date().toISOString(),
        reconnectAttempt: null,
      });
    });

    this.#listen(connection, 'reconnecting', ({ attempt, delayMs, reason }) => {
      this.#metric({ type: 'reconnect-attempt', attempt });
      this.#setStatus({
        state: 'reconnecting',
        reconnectAttempt: attempt,
        lastError: `Yeniden bağlanıyor (deneme ${attempt}, ${delayMs} ms): ${reason}`,
      });
    });

    this.#listen(connection, 'disconnected', ({ reason, error, willReconnect }) => {
      if (willReconnect) {
        this.#setStatus({ state: 'reconnecting', lastError: `Bağlantı koptu: ${reason}` });
        return;
      }
      if (reason === 'user') {
        this.#metric({ type: 'disconnected' });
        this.#setStatus({
          state: 'disconnected',
          roomId: null,
          reconnectAttempt: null,
          lastError: null,
        });
        return;
      }
      const message =
        reason === 'streamEnd'
          ? 'Yayın sona erdi'
          : error
            ? describeConnectorError(error)
            : `Bağlantı kapandı: ${reason}`;
      this.#metric({
        type: 'error',
        code: error?.code ?? null,
        message,
      });
      this.#setStatus({
        state: reason === 'streamEnd' ? 'disconnected' : 'error',
        roomId: null,
        reconnectAttempt: null,
        lastError: message,
      });
    });

    this.#listen(connection, 'streamEnd', ({ action }) => {
      this.#metric({ type: 'stream-end' });
      this.#metric({ type: 'disconnected' });
      this.#setStatus({
        state: 'disconnected',
        roomId: null,
        reconnectAttempt: null,
        lastError: action === 'suspended' ? 'Yayın askıya alındı' : 'Yayın sona erdi',
      });
    });

    this.#listen(connection, 'error', (error) => {
      // Bağlantı hatası uygulamayı çökertmez; ayrıntı panelde görünür.
      if (
        isConnectorError(error) &&
        (error.code === 'SIGN_FAILED' ||
          error.code === 'RATE_LIMITED' ||
          error.code === 'PREMIUM_REQUIRED')
      ) {
        this.#metric({ type: 'error', code: error.code, message: describeConnectorError(error) });
      }
      this.#setStatus({ lastError: describeConnectorError(error) });
    });

    try {
      const result = await connection.connect();
      if (generation !== this.#generation || abort.signal.aborted) return;
      this.#setStatus({
        state: 'connected',
        roomId: result.roomId,
        lastError: null,
        lastConnectedAt: new Date().toISOString(),
        reconnectAttempt: null,
      });
    } catch (error) {
      if (generation !== this.#generation || abort.signal.aborted) return;
      this.#metric({
        type: 'error',
        code: isConnectorError(error) ? error.code : null,
        message: describeConnectorError(error),
      });
      this.#setStatus({
        state: 'error',
        roomId: null,
        reconnectAttempt: null,
        lastError: describeConnectorError(error),
      });
    }
  }

  async disconnect(): Promise<void> {
    this.#generation += 1;
    await this.#closeConnection();
    this.#metric({ type: 'disconnected' });
    this.#setStatus({
      state: 'disconnected',
      roomId: null,
      reconnectAttempt: null,
    });
  }

  async #closeConnection(): Promise<void> {
    // Önce iptal sinyali: süren connect() veya yeniden bağlanma beklemeden dursun.
    this.#abort?.abort();
    this.#abort = null;

    const connection = this.#connection;
    this.#connection = null;
    this.#removeListeners();

    if (!connection) return;
    try {
      await connection.disconnect();
    } catch (error) {
      this.#setStatus({ lastError: describeConnectorError(error) });
    }
  }

  #listen<K extends EventName<WebcastEventMap>>(
    connection: TikTokLiveConnection,
    event: K,
    handler: (payload: WebcastEventMap[K]) => unknown,
  ): void {
    connection.on(event, handler);
    this.#listeners.push(() => connection.off(event, handler));
  }

  #removeListeners(): void {
    for (const remove of this.#listeners) {
      try {
        remove();
      } catch {
        // Dinleyici zaten kaldırılmış olabilir; temizliği sürdür.
      }
    }
    this.#listeners = [];
  }

  #setStatus(patch: Partial<TikTokConnectionStatus>): void {
    this.#status = {
      ...this.#status,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.#options.onStatus(this.getStatus());
  }

  #metric(event: TikTokMetricEvent): void {
    this.#options.onMetric?.(event);
  }
}
