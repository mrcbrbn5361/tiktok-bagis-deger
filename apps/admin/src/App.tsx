import type { JSX } from 'react';

import { ConnectionCard } from './components/ConnectionCard.js';
import { ConnectionHistoryCard } from './components/ConnectionHistoryCard.js';
import { ConnectionMetricsCard } from './components/ConnectionMetricsCard.js';
import { GiftCatalogCard } from './components/GiftCatalogCard.js';
import { LiveGiftFeedCard } from './components/LiveGiftFeedCard.js';
import { OverlayCard } from './components/OverlayCard.js';
import { PendingGiftsCard } from './components/PendingGiftsCard.js';
import { SessionArchiveCard } from './components/SessionArchiveCard.js';
import { SystemHealthCard } from './components/SystemHealthCard.js';
import { TestCounterCard } from './components/TestCounterCard.js';
import { TotalCard } from './components/TotalCard.js';
import { TunnelCard } from './components/TunnelCard.js';
import { TunnelHistoryCard } from './components/TunnelHistoryCard.js';
import { useDashboard, type SocketState } from './hooks/useDashboard.js';

const SOCKET_LABELS: Record<SocketState, string> = {
  connecting: 'Bağlanıyor',
  open: 'Canlı',
  closed: 'Kapalı',
};

export function App(): JSX.Element {
  const {
    status,
    socketState,
    error,
    tick,
    setOrientation,
    setGiftPrice,
    dismissPendingGift,
    connect,
    disconnect,
    testGift,
    startTunnel,
    stopTunnel,
    clearError,
  } = useDashboard();

  return (
    <main className="app">
      <header className="app__header">
        <div>
          <p className="eyebrow">TikTok LIVE · yerel uygulama</p>
          <h1>Hediye Sayacı</h1>
        </div>
        <span className={`socket socket--${socketState}`}>
          Panel bağlantısı: {SOCKET_LABELS[socketState]}
        </span>
      </header>

      {error ? (
        <div className="alert" role="alert">
          <span>{error}</span>
          <button type="button" className="button button--small" onClick={clearError}>
            Kapat
          </button>
        </div>
      ) : null}

      {status ? (
        <div className="grid">
          <TotalCard session={status.session} goalKurus={status.settings.goalKurus} />
          <ConnectionCard
            connection={status.connection}
            onConnect={connect}
            onDisconnect={disconnect}
          />
          <ConnectionMetricsCard metrics={status.metrics} />
          <TunnelCard tunnel={status.tunnel} onStart={startTunnel} onStop={stopTunnel} />
          <LiveGiftFeedCard items={status.giftFeed} onSendTestGift={testGift} />
          <PendingGiftsCard
            gifts={status.pendingGifts}
            onSetPrice={setGiftPrice}
            onDismiss={dismissPendingGift}
          />
          <GiftCatalogCard />
          <TestCounterCard count={status.testTick} onTick={tick} />
          <OverlayCard status={status} onOrientationChange={setOrientation} />
          <SystemHealthCard />
          <ConnectionHistoryCard />
          <TunnelHistoryCard />
          <SessionArchiveCard />
        </div>
      ) : (
        <p className="muted">Sunucu durumu yükleniyor…</p>
      )}

      <footer className="app__footer">
        FAZ 5.3 · Kalıcı metrikler · Oturum arşivi · Tek örnek koruması · Veriler bu bilgisayarda
      </footer>
    </main>
  );
}
