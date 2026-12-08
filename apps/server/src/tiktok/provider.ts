import type { TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

export type TikTokProviderId = 'tokio-connector' | 'tiktok-live-connector' | 'tiklive';

/**
 * FAZ 3'te @tokioapp/connector (birincil) ve tiktok-live-connector (yedek)
 * bu arayüzün arkasına alınacak. FAZ 2'de gerçek bağlantı kurulmaz.
 */
export interface TikTokProvider {
  readonly id: TikTokProviderId;
  connect(username: string): Promise<void>;
  disconnect(): Promise<void>;
  getStatus(): TikTokConnectionStatus;
}
