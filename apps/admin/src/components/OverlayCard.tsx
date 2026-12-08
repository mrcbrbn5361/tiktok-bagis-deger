import { useState, type JSX } from 'react';

import type { AppStatusSnapshot, OverlayOrientation } from '@tiktok-gift-counter/shared';

export interface OverlayCardProps {
  status: AppStatusSnapshot;
  onOrientationChange: (orientation: OverlayOrientation) => Promise<void>;
}

export function OverlayCard({ status, onOrientationChange }: OverlayCardProps): JSX.Element {
  const [copied, setCopied] = useState<string | null>(null);

  const overlayUrl = `${status.servers.public}${status.overlay.localPath}`;

  const copy = async (key: string, value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500);
    } catch {
      setCopied('error');
    }
  };

  return (
    <section className="card" aria-labelledby="overlay-title">
      <div className="card__header">
        <h2 id="overlay-title">Overlay</h2>
        <span className="badge badge--neutral">Token korumalı</span>
      </div>

      <label className="field">
        <span>Düzen</span>
        <select
          value={status.settings.overlay.orientation}
          onChange={(event) => void onOrientationChange(event.target.value as OverlayOrientation)}
        >
          <option value="auto">Otomatik (ekran oranına göre)</option>
          <option value="horizontal">Yatay · 1920×1080</option>
          <option value="vertical">Dikey · 1080×1920</option>
        </select>
      </label>

      <div className="copy-row">
        <code>{overlayUrl}</code>
        <button
          type="button"
          className="button button--small"
          onClick={() => void copy('url', overlayUrl)}
        >
          {copied === 'url' ? 'Kopyalandı' : 'Kopyala'}
        </button>
      </div>
      {copied === 'error' ? <p className="error">Panoya kopyalanamadı.</p> : null}

      <p className="muted">
        Yerel overlay: <code>{status.overlay.localPath}</code>
      </p>
      <p className="hint">
        Bu adres bir erişim anahtarı gibidir; yalnızca güvendiğiniz kişilerle paylaşın. Admin paneli
        tünele açılmaz.
      </p>
    </section>
  );
}
