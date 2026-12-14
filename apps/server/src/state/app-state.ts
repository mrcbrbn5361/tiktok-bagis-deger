import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

import type {
  AppSettings,
  AppStatusSnapshot,
  ClientRole,
  CloudflareTunnelStatus,
  ConnectionHistoryEntry,
  ConnectionHistoryType,
  GiftEvent,
  GiftFeedItem,
  GiftFeedSource,
  GiftPriceTable,
  HealthComponent,
  HelloMessage,
  PendingGift,
  PersistentConnectionMetrics,
  SessionArchiveRecord,
  SessionArchiveSummary,
  SessionEndReason,
  SessionSummary,
  SystemHealth,
  TikTokConnectionMetrics,
  TikTokConnectionStatus,
  TunnelHistory,
  TunnelHistoryEntry,
} from '@tiktok-gift-counter/shared';
import { assertKurus, createEmptyConnectionMetrics } from '@tiktok-gift-counter/shared';

import type { ServerConfig } from '../config.js';
import { toFeedItem } from '../gifts/feed.js';
import { GiftEngine, type GiftEngineOutcome } from '../gifts/engine.js';
import type { AppStorage } from '../storage/repositories.js';
import {
  createDefaultSession,
  createDisconnectedStatus,
  createEmptyTunnelStatus,
  nowIso,
} from '../storage/defaults.js';
import { parseAppSettings, parseGiftPriceTable } from '../storage/validators.js';
import type { GiftPriceInput, SettingsPatch } from './inputs.js';
import { applyGiftToSession } from './session.js';

interface AppStateEventMap {
  settings: [settings: AppSettings];
  session: [session: SessionSummary];
  status: [connection: TikTokConnectionStatus];
  metrics: [metrics: TikTokConnectionMetrics];
  tunnel: [tunnel: CloudflareTunnelStatus];
  'test-tick': [count: number];
  'gift-prices': [prices: GiftPriceTable];
  gift: [gift: GiftEvent];
  'pending-gifts': [gifts: PendingGift[]];
  'gift-feed': [items: GiftFeedItem[]];
  'gift-rejected': [reason: string];
}

/** Panelde tutulacak en fazla eşleştirme bekleyen hediye. */
const MAX_PENDING_GIFTS = 100;
/** Panelde tutulacak en fazla son hediye akışı kaydı. */
const MAX_GIFT_FEED = 50;
const MAX_CONNECTION_HISTORY = 300;
const MAX_TUNNEL_HISTORY = 200;
const METRICS_SAVE_INTERVAL_MS = 2000;

export class AppState extends EventEmitter<AppStateEventMap> {
  readonly #storage: AppStorage;
  readonly #engine: GiftEngine;
  #settings: AppSettings;
  #giftPrices: GiftPriceTable;
  #pendingGifts: PendingGift[];
  #giftFeed: GiftFeedItem[] = [];
  #session: SessionSummary;
  #connection: TikTokConnectionStatus;
  #connectionMetrics: TikTokConnectionMetrics = createEmptyConnectionMetrics();
  #persistentMetrics: PersistentConnectionMetrics;
  #tunnel: CloudflareTunnelStatus = createEmptyTunnelStatus();
  #tunnelHistory: TunnelHistory;
  #testTick = 0;
  /** Oturum ve bekleyen listeyi değiştiren işlemleri sıraya alır (kayıp güncelleme olmasın). */
  #queue: Promise<unknown> = Promise.resolve();
  #persistQueue: Promise<unknown> = Promise.resolve();
  #metricsDirty = false;
  #lastMetricsSave = 0;
  #metricsSaveTimer: NodeJS.Timeout | null = null;
  #activeConnectedAt: number | null = null;
  #lastConnectionHistoryKey: string | null = null;

  private constructor(
    storage: AppStorage,
    settings: AppSettings,
    giftPrices: GiftPriceTable,
    session: SessionSummary,
    pendingGifts: PendingGift[],
    connection: TikTokConnectionStatus,
    engine: GiftEngine,
    persistentMetrics: PersistentConnectionMetrics,
    tunnelHistory: TunnelHistory,
  ) {
    super();
    this.#storage = storage;
    this.#settings = settings;
    this.#giftPrices = giftPrices;
    this.#session = session;
    this.#pendingGifts = pendingGifts;
    this.#connection = connection;
    this.#engine = engine;
    this.#persistentMetrics = persistentMetrics;
    this.#tunnelHistory = tunnelHistory;
  }

  static async load(storage: AppStorage): Promise<AppState> {
    const [settings, giftPrices, session, pending, persistentMetrics, tunnelHistory] =
      await Promise.all([
        storage.settings.readOrDefault(),
        storage.giftPrices.readOrDefault(),
        storage.session.readOrDefault(),
        storage.pendingGifts.readOrDefault(),
        storage.connectionMetrics.readOrDefault(),
        storage.tunnelHistory.readOrDefault(),
      ]);

    // Günlükteki kimliklerle motoru besle: süreç yeniden başlasa da aynı olay iki kez sayılmaz.
    let processedIds: string[] = [];
    try {
      processedIds = (await storage.journal.readAll()).map((event) => event.id);
    } catch {
      // Bozuk günlük yalnızca yinelenen olay korumasını etkiler; uygulamayı başlatmayı engelleme.
    }

    const state = new AppState(
      storage,
      settings,
      giftPrices,
      session,
      pending.items,
      createDisconnectedStatus(),
      new GiftEngine({
        processedIds,
        // Günlükteki tüm kimlikler bellekte kalsın; yeni olaylar eski kayıtları hemen atmasın.
        dedupeLimit: processedIds.length + 4096,
      }),
      persistentMetrics,
      tunnelHistory,
    );

    await state.#recoverInterruptedSession();
    // Uygulama yeniden başladığında eski tünel URL'si geçersizdir.
    state.#tunnel = createEmptyTunnelStatus();
    return state;
  }

  async #recoverInterruptedSession(): Promise<void> {
    // session.json her hediyede yazılır; günlük ise ondan önce yazıldığı için
    // çökme anında tek bir hediye özette eksik kalabilir. Günlük oturumdan
    // ileriyse oturumu günlükten yeniden kur.
    let events: GiftEvent[];
    try {
      events = await this.#storage.journal.readAll();
    } catch {
      return;
    }
    const startedAt = Date.parse(this.#session.startedAt);
    const relevant = events.filter((event) => {
      const at = Date.parse(event.receivedAt);
      return !Number.isFinite(startedAt) || !Number.isFinite(at) || at >= startedAt;
    });
    if (relevant.length <= this.#session.giftCount) return;
    const missing = relevant.length - this.#session.giftCount;

    let rebuilt: SessionSummary = {
      ...createDefaultSession(this.#session.startedAt),
      id: this.#session.id,
    };
    for (const event of relevant) {
      rebuilt = applyGiftToSession(rebuilt, event);
    }
    await this.#storage.session.write(rebuilt);
    this.#session = rebuilt;
    console.warn(`Oturum günlükten kurtarıldı: ${missing} eksik hediye tamamlandı.`);
  }

  async #archiveCurrentSession(
    reason: SessionEndReason,
    endedAt: string,
    connection: TikTokConnectionStatus,
  ): Promise<SessionArchiveRecord | null> {
    let events: GiftEvent[] = [];
    try {
      events = await this.#storage.journal.readAll();
    } catch {
      // Günlük okunamazsa arşiv yine de özet bilgilerle oluşturulur.
    }
    const session = { ...this.#session, endedAt: this.#session.endedAt ?? endedAt };
    return this.#storage.sessionArchive.archive(
      { session, endedAt, endReason: reason, connection },
      events,
    );
  }

  getSettings(): AppSettings {
    return structuredClone(this.#settings);
  }

  getGiftPrices(): GiftPriceTable {
    return structuredClone(this.#giftPrices);
  }

  getPendingGifts(): PendingGift[] {
    return structuredClone(this.#pendingGifts);
  }

  getGiftFeed(): GiftFeedItem[] {
    return structuredClone(this.#giftFeed);
  }

  getSession(): SessionSummary {
    return structuredClone(this.#session);
  }

  getConnection(): TikTokConnectionStatus {
    return { ...this.#connection };
  }

  getConnectionMetrics(): TikTokConnectionMetrics {
    return { ...this.#connectionMetrics };
  }

  getPersistentConnectionMetrics(): PersistentConnectionMetrics {
    return structuredClone(this.#persistentMetrics);
  }

  getConnectionHistory(): ConnectionHistoryEntry[] {
    return structuredClone(this.#persistentMetrics.history).slice().reverse();
  }

  getTunnel(): CloudflareTunnelStatus {
    return { ...this.#tunnel };
  }

  getTunnelHistory(): TunnelHistoryEntry[] {
    return structuredClone(this.#tunnelHistory.entries).slice().reverse();
  }

  async listSessionArchives(): Promise<SessionArchiveSummary[]> {
    return this.#storage.sessionArchive.list();
  }

  async getSessionArchive(sessionId: string): Promise<SessionArchiveRecord | null> {
    return this.#storage.sessionArchive.read(sessionId);
  }

  getTestTick(): number {
    return this.#testTick;
  }

  createHello(role: ClientRole): HelloMessage {
    const base: HelloMessage = {
      type: 'hello',
      role,
      serverTime: nowIso(),
      connection: this.getConnection(),
      session: this.getSession(),
      settings: this.getSettings(),
      testTick: this.#testTick,
    };
    if (role === 'admin') {
      base.metrics = this.getConnectionMetrics();
      base.tunnel = this.getTunnel();
      base.pendingGifts = this.getPendingGifts();
      base.giftFeed = this.getGiftFeed();
    }
    return base;
  }

  toStatusSnapshot(config: ServerConfig): AppStatusSnapshot {
    return {
      connection: this.getConnection(),
      metrics: this.getConnectionMetrics(),
      tunnel: this.getTunnel(),
      session: this.getSession(),
      settings: this.getSettings(),
      testTick: this.#testTick,
      pendingGifts: this.getPendingGifts(),
      giftFeed: this.getGiftFeed(),
      servers: {
        admin: `http://${config.adminHost}:${config.adminPort}`,
        public: `http://${config.publicHost}:${config.publicPort}`,
      },
      overlay: {
        token: config.overlayToken,
        localPath: `/overlay/${config.overlayToken}`,
      },
    };
  }

  getSystemHealth(config: ServerConfig): SystemHealth {
    const now = nowIso();
    const connection = this.#connection;
    const tunnel = this.#tunnel;
    const components: HealthComponent[] = [];

    components.push({
      name: 'node-server',
      status: 'ok',
      message: 'Sunucu çalışıyor',
      updatedAt: now,
    });

    components.push({
      name: 'tiktok',
      status:
        connection.state === 'connected'
          ? 'ok'
          : connection.state === 'connecting' || connection.state === 'reconnecting'
            ? 'warn'
            : connection.state === 'error'
              ? 'error'
              : 'idle',
      message:
        connection.state === 'connected'
          ? `Bağlı${connection.username ? ` (@${connection.username})` : ''}`
          : connection.state === 'connecting'
            ? 'Bağlanıyor'
            : connection.state === 'reconnecting'
              ? 'Yeniden bağlanıyor'
              : connection.state === 'error'
                ? (connection.lastError ?? 'Hata')
                : 'Bağlı değil',
      updatedAt: connection.updatedAt,
    });

    components.push({
      name: 'tunnel',
      status:
        tunnel.state === 'running'
          ? 'ok'
          : tunnel.state === 'starting' || tunnel.state === 'restarting'
            ? 'warn'
            : tunnel.state === 'error'
              ? 'error'
              : 'idle',
      message:
        tunnel.state === 'running'
          ? 'Tünel açık'
          : tunnel.state === 'starting'
            ? 'Tünel başlatılıyor'
            : tunnel.state === 'restarting'
              ? 'Tünel yeniden başlatılıyor'
              : tunnel.state === 'error'
                ? (tunnel.lastError ?? 'Tünel hatası')
                : 'Tünel kapalı',
      updatedAt: tunnel.updatedAt,
    });

    components.push({
      name: 'websocket',
      status: 'ok',
      message: 'WebSocket yayınları aktif',
      updatedAt: now,
    });

    components.push({
      name: 'storage',
      status: 'ok',
      message: `Veri dizini: ${config.dataDir}`,
      updatedAt: now,
    });

    components.push({
      name: 'session-archive',
      status: 'ok',
      message: 'Oturum arşivi hazır',
      updatedAt: now,
    });

    return { updatedAt: now, components };
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(operation);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  #enqueuePersist<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#persistQueue.then(operation);
    this.#persistQueue = run.catch(() => undefined);
    return run;
  }

  async updateSettings(patch: SettingsPatch): Promise<AppSettings> {
    const candidate: AppSettings = {
      version: 1,
      overlay: {
        ...this.#settings.overlay,
        ...(patch.overlay ?? {}),
      },
      goalKurus: patch.goalKurus ?? this.#settings.goalKurus,
      updatedAt: nowIso(),
    };
    const next = parseAppSettings(candidate, 'yeni ayarlar');

    await this.#storage.settings.write(next);
    this.#settings = next;
    this.emit('settings', this.getSettings());
    return this.getSettings();
  }

  setGiftPrice(input: GiftPriceInput): Promise<GiftPriceTable> {
    return this.#enqueue(() => this.#setGiftPriceNow(input));
  }

  async #setGiftPriceNow(input: GiftPriceInput): Promise<GiftPriceTable> {
    const entry = {
      giftId: input.giftId,
      giftName: input.giftName,
      unitKurus: input.unitKurus,
      updatedAt: nowIso(),
    };
    const next = parseGiftPriceTable(
      {
        version: 1,
        entries: {
          ...this.#giftPrices.entries,
          [entry.giftId]: entry,
        },
      },
      'yeni hediye fiyatları',
    );

    await this.#storage.giftPrices.write(next);
    this.#giftPrices = next;
    this.emit('gift-prices', this.getGiftPrices());

    await this.#matchPendingGifts(input.giftId);
    return this.getGiftPrices();
  }

  async #matchPendingGifts(giftId: string): Promise<void> {
    const matched = this.#pendingGifts.filter((item) => item.giftId === giftId);
    if (matched.length === 0) return;

    const remaining = this.#pendingGifts.filter((item) => item.giftId !== giftId);
    await this.#storage.pendingGifts.write({ version: 1, items: remaining });
    this.#pendingGifts = remaining;
    this.emit('pending-gifts', this.getPendingGifts());

    const price = this.#giftPrices.entries[giftId];
    if (!price) return;

    const matchedFeedItems: Array<{ id: string; unitKurus: number; totalKurus: number }> = [];

    for (const item of matched) {
      let totalKurus: number;
      try {
        totalKurus = assertKurus(price.unitKurus * item.repeatCount, 'Bekleyen hediye toplamı');
      } catch (error) {
        this.emit(
          'gift-rejected',
          error instanceof Error ? error.message : 'bekleyen hediye toplamı geçersiz',
        );
        continue;
      }

      const gift: GiftEvent = {
        id: item.msgId,
        giftId: item.giftId,
        giftName: item.giftName,
        userId: item.userId,
        userName: item.userName,
        repeatCount: item.repeatCount,
        repeatEnd: true,
        unitKurus: price.unitKurus,
        totalKurus,
        receivedAt: item.receivedAt,
      };
      await this.recordGift(gift);
      matchedFeedItems.push({ id: item.msgId, unitKurus: price.unitKurus, totalKurus });
    }

    if (matchedFeedItems.length > 0) {
      const processedAt = nowIso();
      this.#giftFeed = this.#giftFeed.map((feedItem) => {
        const match = matchedFeedItems.find((item) => item.id === feedItem.id);
        if (!match) return feedItem;
        return {
          ...feedItem,
          status: 'counted',
          unitKurus: match.unitKurus,
          totalKurus: match.totalKurus,
          reason: null,
          processedAt,
        };
      });
      this.emit('gift-feed', this.getGiftFeed());
    }
  }

  dismissPendingGift(msgId: string): Promise<PendingGift[]> {
    return this.#enqueue(() => this.#dismissPendingGiftNow(msgId));
  }

  async #dismissPendingGiftNow(msgId: string): Promise<PendingGift[]> {
    const remaining = this.#pendingGifts.filter((item) => item.msgId !== msgId);
    if (remaining.length === this.#pendingGifts.length) {
      return this.getPendingGifts();
    }

    await this.#storage.pendingGifts.write({ version: 1, items: remaining });
    this.#pendingGifts = remaining;
    this.emit('pending-gifts', this.getPendingGifts());
    return this.getPendingGifts();
  }

  resetSession(reason: SessionEndReason = 'manual_reset'): Promise<SessionSummary> {
    return this.#enqueue(() => this.#resetSessionNow(reason));
  }

  async #resetSessionNow(reason: SessionEndReason): Promise<SessionSummary> {
    const endedAt = nowIso();
    const hasData =
      this.#session.giftCount > 0 ||
      this.#session.totalKurus > 0 ||
      Object.keys(this.#session.gifters).length > 0 ||
      this.#pendingGifts.length > 0;
    if (hasData) {
      await this.#archiveCurrentSession(reason, endedAt, this.#connection);
    }

    const next = createDefaultSession();
    await this.#storage.session.write(next);
    await this.#storage.pendingGifts.write({ version: 1, items: [] });
    try {
      await this.#storage.journal.clear();
    } catch {
      // Günlük temizlenemezse yeni oturum yine de başlar; arşiv zaten alındı.
    }
    this.#session = next;
    this.#pendingGifts = [];
    this.#giftFeed = [];
    // Motoru sıfırlamıyoruz; günlükten gelen kimlikler sürece özgü kalır.
    this.emit('session', this.getSession());
    this.emit('pending-gifts', this.getPendingGifts());
    this.emit('gift-feed', this.getGiftFeed());
    return this.getSession();
  }

  async archiveOnShutdown(): Promise<void> {
    await this.#enqueue(async () => {
      // Aktif oturumu silme/arşivleme: çökme sonrası kurtarma için session.json kalır.
      // Sadece kalıcı metrikleri diske yaz.
      await this.flushPersistentMetrics();
      this.dispose();
    });
  }

  /** Zamanlayıcıları temizler ve bekleyen kalıcı yazımı bekler (test/kapanış). */
  async dispose(): Promise<void> {
    if (this.#metricsSaveTimer) {
      clearTimeout(this.#metricsSaveTimer);
      this.#metricsSaveTimer = null;
    }
    await this.#persistQueue.catch(() => undefined);
  }

  async recordGift(gift: GiftEvent): Promise<SessionSummary> {
    const next = applyGiftToSession(this.#session, gift);

    // Günlük önce yazılır: çökme durumunda oturum özeti günlükten yeniden kurulabilir.
    await this.#storage.journal.append(gift);
    await this.#storage.session.write(next);

    this.#session = next;
    this.emit('session', this.getSession());
    this.emit('gift', gift);
    return this.getSession();
  }

  /**
   * Ham TikTok hediye olayını hattan geçirir. Fiyatı tanımlıysa oturuma işler,
   * değilse yalnızca bekleyen listeye ekler; hiçbir durumda diamond değerini
   * TL'ye çevirmez.
   */
  processGift(raw: unknown, source: GiftFeedSource = 'live'): Promise<GiftEngineOutcome> {
    return this.#enqueue(() => this.#processGiftNow(raw, source));
  }

  async #processGiftNow(raw: unknown, source: GiftFeedSource): Promise<GiftEngineOutcome> {
    const outcome = this.#engine.process(raw, this.#giftPrices);
    // TEST olayları yalnızca panel akışında görünür: oturum toplamına, günlüğe veya
    // bekleyen hediyelere kesinlikle işlenmez.
    const isTest = source === 'test';

    switch (outcome.kind) {
      case 'counted':
        if (!isTest) await this.recordGift(outcome.gift);
        this.#pushFeedItem(toFeedItem(outcome, source, nowIso()));
        break;
      case 'pending':
        if (!isTest) await this.#savePendingGift(outcome.gift);
        this.#pushFeedItem(toFeedItem(outcome, source, nowIso()));
        break;
      case 'ignored':
        break;
      case 'rejected':
        this.emit('gift-rejected', outcome.reason);
        this.#pushFeedItem(toFeedItem(outcome, source, nowIso()));
        break;
    }

    return outcome;
  }

  #pushFeedItem(item: GiftFeedItem | null): void {
    if (!item) return;
    this.#giftFeed = [item, ...this.#giftFeed].slice(0, MAX_GIFT_FEED);
    this.emit('gift-feed', this.getGiftFeed());
  }

  async #savePendingGift(gift: PendingGift): Promise<void> {
    const index = this.#pendingGifts.findIndex((item) => item.msgId === gift.msgId);
    const next = [...this.#pendingGifts];

    if (index >= 0) {
      next[index] = gift;
    } else {
      next.push(gift);
      while (next.length > MAX_PENDING_GIFTS) next.shift();
    }

    await this.#storage.pendingGifts.write({ version: 1, items: next });
    this.#pendingGifts = next;
    this.emit('pending-gifts', this.getPendingGifts());
  }

  tickTest(): number {
    this.#testTick += 1;
    this.emit('test-tick', this.#testTick);
    return this.#testTick;
  }

  setConnectionStatus(status: TikTokConnectionStatus): void {
    const previous = this.#connection;
    const next = { ...status, updatedAt: nowIso() };
    this.#connection = next;
    this.emit('status', this.getConnection());
    this.#recordConnectionStatusChange(previous, next);
  }

  #recordConnectionStatusChange(
    previous: TikTokConnectionStatus,
    next: TikTokConnectionStatus,
  ): void {
    const at = next.updatedAt;
    const pm = this.#persistentMetrics;
    let changed = false;

    const pushHistory = (
      type: ConnectionHistoryType,
      message: string | null,
      code: string | null = null,
    ): void => {
      const key = `${type}|${next.state}|${next.username ?? ''}|${message ?? ''}|${code ?? ''}`;
      if (key === this.#lastConnectionHistoryKey && type !== 'attempt') return;
      this.#lastConnectionHistoryKey = key;
      const entry: ConnectionHistoryEntry = {
        id: `conn-${randomUUID()}`,
        at,
        type,
        username: next.username,
        roomId: next.roomId,
        message,
        code,
      };
      pm.history = [...pm.history, entry].slice(-MAX_CONNECTION_HISTORY);
      changed = true;
    };

    if (next.username) {
      if (pm.lastUsername !== next.username) {
        pm.lastUsername = next.username;
        changed = true;
      }
    }
    if (next.roomId) {
      if (pm.lastRoomId !== next.roomId) {
        pm.lastRoomId = next.roomId;
        changed = true;
      }
    }

    if (next.state === 'connecting' && previous.state !== 'connecting') {
      // attempt sayacı ConnectionManager tarafından metrics.recordAttempt ile tutulur;
      // burada geçmiş kaydı ekleriz.
      pushHistory('attempt', `Bağlanıyor${next.username ? ` (@${next.username})` : ''}`);
    }

    if (next.state === 'connected' && previous.state !== 'connected') {
      pm.lastConnectionAt = at;
      pm.lastDisconnectReason = null;
      this.#activeConnectedAt = Date.parse(at);
      pushHistory(
        previous.state === 'reconnecting' ? 'connected' : 'connected',
        `Bağlandı${next.username ? ` (@${next.username})` : ''}`,
      );
      changed = true;
    }

    if (next.state === 'reconnecting' && previous.state !== 'reconnecting') {
      if (this.#activeConnectedAt !== null) {
        pm.totalConnectedMs += Math.max(0, Date.parse(at) - this.#activeConnectedAt);
        this.#activeConnectedAt = null;
      }
      pushHistory('reconnecting', next.lastError ?? 'Yeniden bağlanıyor');
      changed = true;
    }

    if (
      (next.state === 'disconnected' || next.state === 'error') &&
      next.state !== previous.state
    ) {
      if (this.#activeConnectedAt !== null) {
        pm.totalConnectedMs += Math.max(0, Date.parse(at) - this.#activeConnectedAt);
        this.#activeConnectedAt = null;
      }
      pm.lastDisconnectAt = at;
      if (next.lastError) {
        pm.lastError = next.lastError;
        pm.lastDisconnectReason = next.lastError;
      } else if (next.state === 'disconnected') {
        pm.lastDisconnectReason = 'Bağlantı kapandı';
      }
      pushHistory(
        next.state === 'error' ? 'error' : 'disconnected',
        next.lastError ?? 'Bağlantı kapandı',
      );
      changed = true;
    }

    if (next.state === 'error' && next.lastError && next.lastError !== pm.lastError) {
      pm.lastError = next.lastError;
      changed = true;
    }

    if (changed) {
      pm.updatedAt = at;
      this.#metricsDirty = true;
      this.#scheduleMetricsSave();
    }
  }

  setConnectionMetrics(metrics: TikTokConnectionMetrics): void {
    this.#connectionMetrics = { ...metrics };
    this.emit('metrics', this.getConnectionMetrics());

    // Kalıcı sayaçları in-memory metriklerden senkronla (monoton artış).
    const pm = this.#persistentMetrics;
    const t = pm.totals;
    let changed = false;
    const bump = (key: keyof typeof t, value: number): void => {
      if (value > t[key]) {
        t[key] = value;
        changed = true;
      }
    };
    bump('attempts', metrics.attempts);
    bump('successes', metrics.successes);
    bump('reconnects', metrics.reconnects);
    bump('signErrors', metrics.signErrors);
    bump('rateLimitErrors', metrics.rateLimitErrors);
    if (metrics.lastError && metrics.lastError !== pm.lastError) {
      pm.lastError = metrics.lastError;
      changed = true;
    }
    if (metrics.lastConnectedAt && metrics.lastConnectedAt !== pm.lastConnectionAt) {
      pm.lastConnectionAt = metrics.lastConnectedAt;
      changed = true;
    }
    if (changed) {
      pm.updatedAt = nowIso();
      this.#metricsDirty = true;
      this.#scheduleMetricsSave();
    }
  }

  setTunnelStatus(tunnel: CloudflareTunnelStatus): void {
    const previous = this.#tunnel;
    this.#tunnel = { ...tunnel };
    this.emit('tunnel', this.getTunnel());

    const shouldRecord =
      previous.state !== tunnel.state ||
      previous.publicUrl !== tunnel.publicUrl ||
      previous.lastError !== tunnel.lastError ||
      (tunnel.state === 'running' && previous.state !== 'running');

    if (shouldRecord) {
      const entry: TunnelHistoryEntry = {
        id: `tun-${randomUUID()}`,
        at: tunnel.updatedAt || nowIso(),
        state: tunnel.state,
        publicUrl: tunnel.publicUrl,
        message: tunnel.lastError,
      };
      this.#tunnelHistory = {
        version: 1,
        entries: [...this.#tunnelHistory.entries, entry].slice(-MAX_TUNNEL_HISTORY),
      };
      void this.#enqueuePersist(async () => {
        try {
          await this.#storage.tunnelHistory.write(this.#tunnelHistory);
        } catch {
          // Geçmiş yazılamazsa tünel çalışmaya devam eder.
        }
      });
    }
  }

  #scheduleMetricsSave(): void {
    if (this.#metricsSaveTimer) return;
    const elapsed = Date.now() - this.#lastMetricsSave;
    const delay = Math.max(0, METRICS_SAVE_INTERVAL_MS - elapsed);
    this.#metricsSaveTimer = setTimeout(() => {
      this.#metricsSaveTimer = null;
      void this.flushPersistentMetrics();
    }, delay);
    this.#metricsSaveTimer.unref?.();
  }

  async flushPersistentMetrics(): Promise<void> {
    if (!this.#metricsDirty) return;
    this.#metricsDirty = false;
    this.#lastMetricsSave = Date.now();
    await this.#enqueuePersist(async () => {
      try {
        await this.#storage.connectionMetrics.write(this.#persistentMetrics);
      } catch {
        // Metrik yazımı başarısız olursa uygulama çalışmaya devam eder.
      }
    });
  }
}
