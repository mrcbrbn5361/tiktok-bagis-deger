import type { TikTokConnectionMetrics } from './types.js';

/** Hiç bağlantı denemesi yapılmamış başlangıç metrikleri. */
export function createEmptyConnectionMetrics(): TikTokConnectionMetrics {
  return {
    attempts: 0,
    successes: 0,
    reconnects: 0,
    reconnectAttempts: 0,
    signErrors: 0,
    rateLimitErrors: 0,
    lastError: null,
    lastConnectedAt: null,
    activeSince: null,
    activeDurationMs: 0,
  };
}
