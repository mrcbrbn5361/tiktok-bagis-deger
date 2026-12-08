import { mkdir } from 'node:fs/promises';

import type {
  AppSettings,
  GiftPriceTable,
  PendingGiftList,
  PersistentConnectionMetrics,
  SessionSummary,
  TunnelHistory,
} from '@tiktok-gift-counter/shared';

import {
  createDefaultGiftPrices,
  createDefaultPendingGifts,
  createDefaultPersistentConnectionMetrics,
  createDefaultSession,
  createDefaultSettings,
  createDefaultTunnelHistory,
} from './defaults.js';
import { JsonFileStore } from './json-store.js';
import { resolveDataPaths, type DataPaths } from './paths.js';
import { SessionArchiveRepository } from './session-archive.js';
import { SessionJournal } from './session-journal.js';
import {
  parseAppSettings,
  parseGiftPriceTable,
  parsePendingGiftList,
  parsePersistentConnectionMetrics,
  parseSessionSummary,
  parseTunnelHistory,
} from './validators.js';

export interface AppStorage {
  paths: DataPaths;
  settings: JsonFileStore<AppSettings>;
  giftPrices: JsonFileStore<GiftPriceTable>;
  pendingGifts: JsonFileStore<PendingGiftList>;
  session: JsonFileStore<SessionSummary>;
  connectionMetrics: JsonFileStore<PersistentConnectionMetrics>;
  tunnelHistory: JsonFileStore<TunnelHistory>;
  journal: SessionJournal;
  sessionArchive: SessionArchiveRepository;
}

export async function createAppStorage(dataDir: string): Promise<AppStorage> {
  const paths = resolveDataPaths(dataDir);
  await mkdir(paths.sessionsDir, { recursive: true });
  await mkdir(paths.logsDir, { recursive: true });

  return {
    paths,
    settings: new JsonFileStore(paths.settingsFile, createDefaultSettings, parseAppSettings),
    giftPrices: new JsonFileStore(
      paths.giftPricesFile,
      createDefaultGiftPrices,
      parseGiftPriceTable,
    ),
    pendingGifts: new JsonFileStore(
      paths.pendingGiftsFile,
      createDefaultPendingGifts,
      parsePendingGiftList,
    ),
    session: new JsonFileStore(paths.sessionFile, createDefaultSession, parseSessionSummary),
    connectionMetrics: new JsonFileStore(
      paths.connectionMetricsFile,
      createDefaultPersistentConnectionMetrics,
      parsePersistentConnectionMetrics,
    ),
    tunnelHistory: new JsonFileStore(
      paths.tunnelHistoryFile,
      createDefaultTunnelHistory,
      parseTunnelHistory,
    ),
    journal: new SessionJournal(paths.sessionJournal),
    sessionArchive: new SessionArchiveRepository(paths.sessionsDir),
  };
}
