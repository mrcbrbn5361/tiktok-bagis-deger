import type {
  AppSettings,
  CloudflareTunnelStatus,
  GiftEvent,
  GiftFeedItem,
  PendingGift,
  ServerToClientMessage,
  SessionSummary,
  TikTokConnectionMetrics,
  TikTokConnectionStatus,
} from '@tiktok-gift-counter/shared';

import type { AppState } from '../state/app-state.js';
import type { RealtimeHub } from './hub.js';

/** Uygulama durumundaki değişiklikleri admin ve overlay istemcilerine yayınlar. */
export function wireStateToHub(state: AppState, hub: RealtimeHub): () => void {
  const onSettings = (settings: AppSettings): void => {
    const message: ServerToClientMessage = { type: 'settings', settings };
    hub.broadcastAdmin(message);
    hub.broadcastPublic(message);
  };
  const onSession = (session: SessionSummary): void => {
    const message: ServerToClientMessage = { type: 'session', session };
    hub.broadcastAdmin(message);
    hub.broadcastPublic(message);
  };
  const onStatus = (connection: TikTokConnectionStatus): void => {
    const message: ServerToClientMessage = { type: 'status', connection };
    hub.broadcastAdmin(message);
    hub.broadcastPublic(message);
  };
  const onTestTick = (count: number): void => {
    const message: ServerToClientMessage = {
      type: 'test-tick',
      count,
      at: new Date().toISOString(),
    };
    hub.broadcastAdmin(message);
    hub.broadcastPublic(message);
  };
  const onGift = (gift: GiftEvent): void => {
    const message: ServerToClientMessage = { type: 'gift', gift };
    hub.broadcastAdmin(message);
    hub.broadcastPublic(message);
  };
  const onPendingGifts = (gifts: PendingGift[]): void => {
    const message: ServerToClientMessage = { type: 'pending-gifts', gifts };
    // Yalnızca panel: overlay bu listeyi kullanmaz.
    hub.broadcastAdmin(message);
  };
  const onGiftFeed = (items: GiftFeedItem[]): void => {
    const message: ServerToClientMessage = { type: 'gift-feed', items };
    // Yalnızca panel: TEST olayları overlay'e gerçek hediye gibi gitmemeli.
    hub.broadcastAdmin(message);
  };
  const onMetrics = (metrics: TikTokConnectionMetrics): void => {
    const message: ServerToClientMessage = { type: 'metrics', metrics };
    hub.broadcastAdmin(message);
  };
  const onTunnel = (tunnel: CloudflareTunnelStatus): void => {
    const message: ServerToClientMessage = { type: 'tunnel', tunnel };
    // Tünel bilgisi overlay token'ını içerir; yalnızca admin'e gönderilir.
    hub.broadcastAdmin(message);
  };

  state.on('settings', onSettings);
  state.on('session', onSession);
  state.on('status', onStatus);
  state.on('test-tick', onTestTick);
  state.on('gift', onGift);
  state.on('pending-gifts', onPendingGifts);
  state.on('gift-feed', onGiftFeed);
  state.on('metrics', onMetrics);
  state.on('tunnel', onTunnel);

  return () => {
    state.off('settings', onSettings);
    state.off('session', onSession);
    state.off('status', onStatus);
    state.off('test-tick', onTestTick);
    state.off('gift', onGift);
    state.off('pending-gifts', onPendingGifts);
    state.off('gift-feed', onGiftFeed);
    state.off('metrics', onMetrics);
    state.off('tunnel', onTunnel);
  };
}
