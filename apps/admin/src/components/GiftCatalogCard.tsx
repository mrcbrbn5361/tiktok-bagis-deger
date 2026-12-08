import { useEffect, useMemo, useState, type JSX } from 'react';

import { formatTry } from '@tiktok-gift-counter/shared';
import { fetchGiftCatalog, type GiftCatalogResponse } from '../api.js';

interface CoinGroup {
  coins: number;
  unitKurus: number;
  names: string[];
}

export function GiftCatalogCard(): JSX.Element {
  const [data, setData] = useState<GiftCatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [openCoins, setOpenCoins] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchGiftCatalog()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Katalog alınamadı');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const groups = useMemo((): CoinGroup[] => {
    const items = data?.items ?? [];
    const map = new Map<number, CoinGroup>();
    for (const item of items) {
      const g = map.get(item.coins);
      if (g) g.names.push(item.name);
      else
        map.set(item.coins, { coins: item.coins, unitKurus: item.unitKurus, names: [item.name] });
    }
    return [...map.values()].sort((a, b) => a.coins - b.coins);
  }, [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    if (!q) return groups;
    return groups.filter(
      (g) =>
        String(g.coins) === q ||
        formatTry(g.unitKurus).toLocaleLowerCase('tr-TR').includes(q) ||
        g.names.some((n) => n.toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [groups, query]);

  return (
    <article className="card">
      <p className="eyebrow">Hediye kataloğu</p>
      <h2>Otomatik fiyatlar</h2>
      <p className="muted">
        Oran: 1 jeton = {data ? data.rateTlPerCoin.toLocaleString('tr-TR') : '0,2548'} TL (tahmini,
        otomatik eşleme). Aynı jeton değerindekiler tek grupta gösterilir.
      </p>
      {error ? <p className="status-banner status-banner--disconnected">{error}</p> : null}
      <input
        aria-label="Hediye veya jeton ara"
        placeholder="Jeton, TL veya hediye adı ara"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: '100%', marginBottom: 8 }}
      />
      <p className="muted">
        {data ? `${groups.length} jeton grubu · ${data.items.length} hediye` : 'Yükleniyor…'}
        {query.trim() ? ` (gösterilen grup: ${filtered.length})` : ''}
      </p>
      <ul className="list">
        {filtered.map((g) => {
          const open = openCoins === g.coins;
          return (
            <li
              key={g.coins}
              className="pending-item"
              style={{ flexDirection: 'column', alignItems: 'stretch' }}
            >
              <button
                type="button"
                className="button button--small"
                onClick={() => setOpenCoins(open ? null : g.coins)}
                style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}
                aria-expanded={open}
              >
                <span>
                  <strong>{g.coins} jeton</strong>{' '}
                  <span className="muted">· {g.names.length} hediye</span>
                </span>
                <span className="badge">{formatTry(g.unitKurus)}</span>
              </button>
              {open ? (
                <p className="muted" style={{ marginTop: 8 }}>
                  {g.names.join(', ')}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
