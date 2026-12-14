import type { MoneyKurus } from './money.js';

export type IsoTimestamp = string;

export type ConnectionState =
  'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface TikTokConnectionStatus {
  state: ConnectionState;
  username: string | null;
  roomId: string | null;
  lastError: string | null;
  /** Son başarılı bağlantının zamanı; hiç bağlanılmadıysa null. */
  lastConnectedAt: IsoTimestamp | null;
  /** Süren yeniden bağlanma denemesinin numarası; yeniden bağlanmıyorsa null. */
  reconnectAttempt: number | null;
  updatedAt: IsoTimestamp;
}

export interface GifterTotal {
  userId: string;
  displayName: string;
  totalKurus: MoneyKurus;
  giftCount: number;
}

export interface SessionSummary {
  id: string;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp | null;
  totalKurus: MoneyKurus;
  giftCount: number;
  gifters: Record<string, GifterTotal>;
}

export interface GiftEvent {
  id: string;
  giftId: string;
  giftName: string;
  userId: string;
  userName: string;
  repeatCount: number;
  repeatEnd: boolean;
  unitKurus: MoneyKurus;
  totalKurus: MoneyKurus;
  receivedAt: IsoTimestamp;
}

/** Fiyatı tanımlanmamış, eşleştirme bekleyen hediye. Toplama dahil edilmez. */
export interface PendingGift {
  msgId: string;
  giftId: string;
  giftName: string;
  userId: string;
  userName: string;
  repeatCount: number;
  diamondCount: number | null;
  receivedAt: IsoTimestamp;
}

export interface PendingGiftList {
  version: 1;
  items: PendingGift[];
}

export interface GiftPriceEntry {
  giftId: string;
  giftName: string;
  unitKurus: MoneyKurus;
  updatedAt: IsoTimestamp;
}

export interface GiftPriceTable {
  version: 1;
  entries: Record<string, GiftPriceEntry>;
}

/** Panel hediye akışında bir olayın nereden geldiği. */
export type GiftFeedSource = 'live' | 'test';

/** Panel hediye akışında bir olayın sonucu. */
export type GiftFeedStatus = 'counted' | 'pending' | 'rejected';

/** Admin panelindeki canlı hediye akışının tek bir kaydı. */
export interface GiftFeedItem {
  id: string;
  status: GiftFeedStatus;
  source: GiftFeedSource;
  giftId: string | null;
  giftName: string | null;
  userId: string | null;
  userName: string | null;
  repeatCount: number | null;
  diamondCount: number | null;
  unitKurus: MoneyKurus | null;
  totalKurus: MoneyKurus | null;
  reason: string | null;
  receivedAt: IsoTimestamp;
  processedAt: IsoTimestamp;
}

export type OverlayOrientation = 'auto' | 'horizontal' | 'vertical';

export interface OverlaySettings {
  orientation: OverlayOrientation;
  showConnectionStatus: boolean;
  accentColor: string;
  title: string;
}

export interface AppSettings {
  version: 1;
  overlay: OverlaySettings;
  goalKurus: MoneyKurus;
  updatedAt: IsoTimestamp;
}

export interface ServerAddresses {
  admin: string;
  public: string;
}

export interface OverlayAccessInfo {
  token: string;
  localPath: string;
}

/** Panelde gösterilen TikTok bağlantı metrikleri (oturum içi). */
export interface TikTokConnectionMetrics {
  /** Kullanıcı isteğiyle başlatılan bağlantı denemeleri. */
  attempts: number;
  /** İlk kez başarıyla kurulan bağlantılar. */
  successes: number;
  /** Yeniden bağlanma sonrası başarıyla kurulan bağlantılar. */
  reconnects: number;
  /** Başlatılan yeniden bağlanma denemeleri. */
  reconnectAttempts: number;
  /** İmzalama kaynaklı hatalar (imza hatası, hız sınırı, ücretli plan). */
  signErrors: number;
  /** Hız sınırına takılma sayısı. */
  rateLimitErrors: number;
  lastError: string | null;
  lastConnectedAt: IsoTimestamp | null;
  /** Aktif bağlantının başladığı an; bağlı değilse null. */
  activeSince: IsoTimestamp | null;
  /** Aktif bağlantı süresi (ms); bağlı değilken son oturumun süresi. */
  activeDurationMs: number;
}

export interface AppStatusSnapshot {
  connection: TikTokConnectionStatus;
  metrics: TikTokConnectionMetrics;
  tunnel: CloudflareTunnelStatus;
  session: SessionSummary;
  settings: AppSettings;
  testTick: number;
  pendingGifts: PendingGift[];
  giftFeed: GiftFeedItem[];
  servers: ServerAddresses;
  overlay: OverlayAccessInfo;
}

/** Cloudflare Quick Tunnel yaşam döngüsü. */
export type TunnelState = 'stopped' | 'starting' | 'running' | 'restarting' | 'error';

export interface CloudflareTunnelStatus {
  state: TunnelState;
  /** Quick Tunnel HTTPS taban adresi; her başlatmada değişebilir. */
  publicUrl: string | null;
  /** Overlay'in tünel üzerinden tam adresi (token dahil). */
  overlayUrl: string | null;
  lastError: string | null;
  /** Bu oturumdaki yeniden başlatma sayısı. */
  restarts: number;
  pid: number | null;
  updatedAt: IsoTimestamp;
}

export type SessionEndReason =
  'manual_reset' | 'app_shutdown' | 'recovered' | 'stream_ended' | 'unknown';

export interface SessionGiftBreakdownItem {
  giftId: string;
  giftName: string;
  count: number;
  totalKurus: MoneyKurus;
}

export interface SessionArchiveRecord {
  version: 1;
  session: SessionSummary;
  endedAt: IsoTimestamp;
  endReason: SessionEndReason;
  tiktokUsername: string | null;
  roomId: string | null;
  connectionState: ConnectionState;
  archivedAt: IsoTimestamp;
  uniqueGifters: number;
  topGifters: GifterTotal[];
  giftBreakdown: SessionGiftBreakdownItem[];
}

export interface SessionArchiveSummary {
  sessionId: string;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp;
  endReason: SessionEndReason;
  tiktokUsername: string | null;
  totalKurus: MoneyKurus;
  giftCount: number;
  uniqueGifters: number;
  topGifters: GifterTotal[];
  durationMs: number;
}

export type ConnectionHistoryType =
  'attempt' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface ConnectionHistoryEntry {
  id: string;
  at: IsoTimestamp;
  type: ConnectionHistoryType;
  username: string | null;
  roomId: string | null;
  message: string | null;
  code: string | null;
}

export interface PersistentConnectionTotals {
  attempts: number;
  successes: number;
  reconnects: number;
  signErrors: number;
  rateLimitErrors: number;
}

export interface PersistentConnectionMetrics {
  version: 1;
  totals: PersistentConnectionTotals;
  lastConnectionAt: IsoTimestamp | null;
  lastDisconnectAt: IsoTimestamp | null;
  lastError: string | null;
  lastUsername: string | null;
  lastRoomId: string | null;
  lastDisconnectReason: string | null;
  totalConnectedMs: number;
  history: ConnectionHistoryEntry[];
  updatedAt: IsoTimestamp;
}

export interface TunnelHistoryEntry {
  id: string;
  at: IsoTimestamp;
  state: TunnelState;
  publicUrl: string | null;
  message: string | null;
}

export interface TunnelHistory {
  version: 1;
  entries: TunnelHistoryEntry[];
}

export type HealthStatus = 'ok' | 'warn' | 'error' | 'disabled' | 'idle';

export interface HealthComponent {
  name: string;
  status: HealthStatus;
  message: string;
  updatedAt: IsoTimestamp;
}

export interface SystemHealth {
  updatedAt: IsoTimestamp;
  components: HealthComponent[];
}
