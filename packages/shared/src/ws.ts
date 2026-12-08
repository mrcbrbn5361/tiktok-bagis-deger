import type {
  AppSettings,
  CloudflareTunnelStatus,
  GiftEvent,
  GiftFeedItem,
  IsoTimestamp,
  PendingGift,
  SessionSummary,
  TikTokConnectionMetrics,
  TikTokConnectionStatus,
} from './types.js';

export type ClientRole = 'admin' | 'overlay';

export interface HelloMessage {
  type: 'hello';
  role: ClientRole;
  serverTime: IsoTimestamp;
  connection: TikTokConnectionStatus;
  /** Yalnızca admin istemcisine gönderilir. */
  metrics?: TikTokConnectionMetrics;
  /** Tünel bilgisi yalnızca admin istemcisine gönderilir (overlay token'ını içerir). */
  tunnel?: CloudflareTunnelStatus;
  session: SessionSummary;
  settings: AppSettings;
  testTick: number;
  /** Yalnızca admin istemcisine gönderilir. */
  pendingGifts?: PendingGift[];
  /** Yalnızca admin istemcisine gönderilir. */
  giftFeed?: GiftFeedItem[];
}

export interface StatusMessage {
  type: 'status';
  connection: TikTokConnectionStatus;
}

export interface SessionMessage {
  type: 'session';
  session: SessionSummary;
}

export interface SettingsMessage {
  type: 'settings';
  settings: AppSettings;
}

export interface TestTickMessage {
  type: 'test-tick';
  count: number;
  at: IsoTimestamp;
}

export interface GiftMessage {
  type: 'gift';
  gift: GiftEvent;
}

export interface PendingGiftsMessage {
  type: 'pending-gifts';
  gifts: PendingGift[];
}

export interface GiftFeedMessage {
  type: 'gift-feed';
  items: GiftFeedItem[];
}

export interface MetricsMessage {
  type: 'metrics';
  metrics: TikTokConnectionMetrics;
}

export interface TunnelMessage {
  type: 'tunnel';
  tunnel: CloudflareTunnelStatus;
}

export interface PongMessage {
  type: 'pong';
  at: IsoTimestamp;
}

export type ErrorCode = 'READ_ONLY' | 'INVALID_MESSAGE' | 'UNAUTHORIZED' | 'INTERNAL';

export interface ErrorMessage {
  type: 'error';
  code: ErrorCode;
  message: string;
}

export type ServerToClientMessage =
  | HelloMessage
  | StatusMessage
  | SessionMessage
  | SettingsMessage
  | TestTickMessage
  | GiftMessage
  | PendingGiftsMessage
  | GiftFeedMessage
  | MetricsMessage
  | TunnelMessage
  | PongMessage
  | ErrorMessage;

export interface PingMessage {
  type: 'ping';
  at?: IsoTimestamp;
}

/** FAZ 2'de istemciler yalnızca ping gönderebilir; yönetici komutları FAZ 3'te eklenecek. */
export type ClientToServerMessage = PingMessage;
