import { useState, type FormEvent, type JSX } from 'react';

import type { ConnectionState, TikTokConnectionStatus } from '@tiktok-gift-counter/shared';

const LABELS: Record<ConnectionState, string> = {
  disconnected: 'Bağlı değil',
  connecting: 'Bağlanıyor',
  connected: 'Bağlı',
  reconnecting: 'Yeniden bağlanıyor',
  error: 'Hata',
};

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('tr-TR');
}

export interface ConnectionCardProps {
  connection: TikTokConnectionStatus;
  onConnect: (username: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export function ConnectionCard({
  connection,
  onConnect,
  onDisconnect,
}: ConnectionCardProps): JSX.Element {
  const [username, setUsername] = useState(connection.username ?? '');
  const [busy, setBusy] = useState(false);
  const active =
    connection.state === 'connecting' ||
    connection.state === 'connected' ||
    connection.state === 'reconnecting';

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!username.trim()) return;
    setBusy(true);
    try {
      await onConnect(username);
    } finally {
      setBusy(false);
    }
  };

  const stop = async (): Promise<void> => {
    setBusy(true);
    try {
      await onDisconnect();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="connection-title">
      <div className="card__header">
        <h2 id="connection-title">TikTok bağlantısı</h2>
        <span className={`badge badge--${connection.state}`}>{LABELS[connection.state]}</span>
      </div>

      <form className="connect-form" onSubmit={(event) => void submit(event)}>
        <input
          aria-label="TikTok kullanıcı adı"
          placeholder="@kullanici veya yayın adresi"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <button
          type="submit"
          className="button button--small"
          disabled={busy || active || !username.trim()}
        >
          Bağlan
        </button>
        <button
          type="button"
          className="button button--small button--ghost"
          disabled={busy || connection.state === 'disconnected'}
          onClick={() => void stop()}
        >
          Kes
        </button>
      </form>

      <p className="card__value">
        {connection.username ? `@${connection.username}` : 'Hesap seçilmedi'}
      </p>
      {connection.roomId ? <p className="muted">Oda: {connection.roomId}</p> : null}
      {connection.lastConnectedAt ? (
        <p className="muted">Son başarılı bağlantı: {formatTime(connection.lastConnectedAt)}</p>
      ) : null}
      {connection.state === 'reconnecting' ? (
        <p className="muted">
          Yeniden bağlanma denemesi: {connection.reconnectAttempt ?? 'sürüyor'}
        </p>
      ) : null}
      {connection.lastError ? <p className="error">{connection.lastError}</p> : null}

      <div className="test-steps">
        <p className="muted">Gerçek LIVE testi adımları:</p>
        <ol>
          <li>Yayında olan hesabın kullanıcı adını gir ve Bağlan&apos;a bas.</li>
          <li>Durum rozetinin “Bağlı” olmasını bekle.</li>
          <li>Hediye geldiğinde canlı akışta CANLI kaydını gör.</li>
          <li>Fiyat tanımlı değilse hediyenin bekleyenlere düştüğünü doğrula.</li>
          <li>Test hediyesinin oturum toplamını değiştirmediğini kontrol et.</li>
          <li>İşin bitince Kes&apos;e bas.</li>
        </ol>
      </div>

      <p className="hint">
        Bağlantı yalnızca buradan açıkça başlatılır. TikTok şifresi veya çerezi istenmez; yeniden
        bağlanmayı connector yönetir. API anahtarı yoksa anonim ücretsiz imzalama limiti düşüktür.
      </p>
    </section>
  );
}
