import type { JSX } from 'react';

export interface TestCounterCardProps {
  count: number;
  onTick: () => Promise<void>;
}

export function TestCounterCard({ count, onTick }: TestCounterCardProps): JSX.Element {
  return (
    <section className="card" aria-labelledby="test-title">
      <div className="card__header">
        <h2 id="test-title">Overlay testi</h2>
        <span className="badge badge--test">TEST</span>
      </div>
      <p className="counter" aria-live="polite">
        {count}
      </p>
      <button type="button" className="button" onClick={() => void onTick()}>
        Test sayacını artır
      </button>
      <p className="hint">
        Bu sayaç gerçek TikTok verisi değildir. WebSocket yayınını ve overlay güncellemesini denemek
        için kullanılır; TL toplamına etki etmez.
      </p>
    </section>
  );
}
