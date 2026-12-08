import type {
  AppSettings,
  AppStatusSnapshot,
  CloudflareTunnelStatus,
  ConnectionHistoryEntry,
  GiftPriceTable,
  OverlayOrientation,
  PendingGift,
  PersistentConnectionMetrics,
  SessionArchiveRecord,
  SessionArchiveSummary,
  SystemHealth,
  TikTokConnectionStatus,
  TunnelHistoryEntry,
} from '@tiktok-gift-counter/shared';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  // Gövdesiz isteklerde content-type gönderme: Fastify boş JSON gövdesini reddeder.
  if (init?.body !== undefined) {
    headers['content-type'] ??= 'application/json';
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body: unknown = await response.json();
      if (typeof body === 'object' && body !== null && 'error' in body) {
        const message = (body as { error?: unknown }).error;
        if (typeof message === 'string') detail = message;
      }
    } catch {
      // Gövde JSON değilse durum koduyla yetin.
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export function fetchStatus(): Promise<AppStatusSnapshot> {
  return request<AppStatusSnapshot>('/api/status');
}

export function postTestTick(): Promise<{ count: number }> {
  return request<{ count: number }>('/api/test/tick', { method: 'POST' });
}

export function updateOrientation(orientation: OverlayOrientation): Promise<AppSettings> {
  return request<AppSettings>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ overlay: { orientation } }),
  });
}

export function updateGiftPrice(input: {
  giftId: string;
  giftName: string;
  unitKurus: number;
}): Promise<GiftPriceTable> {
  return request<GiftPriceTable>('/api/gift-prices', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function dismissPendingGift(msgId: string): Promise<PendingGift[]> {
  return request<PendingGift[]>(`/api/pending-gifts/${encodeURIComponent(msgId)}`, {
    method: 'DELETE',
  });
}

export function connectTikTok(username: string): Promise<TikTokConnectionStatus> {
  return request<TikTokConnectionStatus>('/api/tiktok/connect', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export function disconnectTikTok(): Promise<TikTokConnectionStatus> {
  return request<TikTokConnectionStatus>('/api/tiktok/disconnect', { method: 'POST' });
}

export function sendTestGift(): Promise<{ outcome: string }> {
  return request<{ outcome: string }>('/api/test/gift', { method: 'POST' });
}

export function startTunnel(): Promise<CloudflareTunnelStatus> {
  return request<CloudflareTunnelStatus>('/api/tunnel/start', { method: 'POST' });
}

export function stopTunnel(): Promise<CloudflareTunnelStatus> {
  return request<CloudflareTunnelStatus>('/api/tunnel/stop', { method: 'POST' });
}

export function fetchSessionArchives(): Promise<SessionArchiveSummary[]> {
  return request<SessionArchiveSummary[]>('/api/sessions');
}

export function fetchSessionArchive(id: string): Promise<SessionArchiveRecord> {
  return request<SessionArchiveRecord>(`/api/sessions/${encodeURIComponent(id)}`);
}

export function fetchConnectionHistory(): Promise<{
  metrics: PersistentConnectionMetrics;
  history: ConnectionHistoryEntry[];
}> {
  return request('/api/connection/history');
}

export function fetchTunnelHistory(): Promise<{
  status: CloudflareTunnelStatus;
  history: TunnelHistoryEntry[];
}> {
  return request('/api/tunnel/history');
}

export function fetchSystemHealth(): Promise<SystemHealth> {
  return request<SystemHealth>('/api/system/health');
}

export interface GiftCatalogResponse {
  rateTlPerCoin: number;
  items: Array<{ name: string; coins: number; unitKurus: number }>;
}

export function fetchGiftCatalog(): Promise<GiftCatalogResponse> {
  return request<GiftCatalogResponse>('/api/gift-catalog');
}
