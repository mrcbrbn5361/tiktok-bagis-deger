import { join } from 'node:path';

export interface DataPaths {
  root: string;
  settingsFile: string;
  giftPricesFile: string;
  pendingGiftsFile: string;
  sessionFile: string;
  sessionsDir: string;
  sessionJournal: string;
  connectionMetricsFile: string;
  tunnelHistoryFile: string;
  instanceLockFile: string;
  logsDir: string;
}

export function resolveDataPaths(root: string): DataPaths {
  const sessionsDir = join(root, 'sessions');
  return {
    root,
    settingsFile: join(root, 'settings.json'),
    giftPricesFile: join(root, 'gift-prices.json'),
    pendingGiftsFile: join(root, 'pending-gifts.json'),
    sessionFile: join(root, 'session.json'),
    sessionsDir,
    sessionJournal: join(sessionsDir, 'current.jsonl'),
    connectionMetricsFile: join(root, 'connection-metrics.json'),
    tunnelHistoryFile: join(root, 'tunnel-history.json'),
    instanceLockFile: join(root, 'app.lock'),
    logsDir: join(root, 'logs'),
  };
}
