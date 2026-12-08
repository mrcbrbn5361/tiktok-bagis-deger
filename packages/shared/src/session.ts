import type { GifterTotal, SessionSummary } from './types.js';

export function getTopGifters(session: SessionSummary, limit = 10): GifterTotal[] {
  return Object.values(session.gifters)
    .sort(
      (left, right) =>
        right.totalKurus - left.totalKurus ||
        left.displayName.localeCompare(right.displayName, 'tr'),
    )
    .slice(0, Math.max(0, limit));
}
