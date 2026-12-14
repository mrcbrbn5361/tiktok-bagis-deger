import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, open } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  GiftEvent,
  GifterTotal,
  SessionArchiveRecord,
  SessionArchiveSummary,
  SessionEndReason,
  SessionSummary,
  TikTokConnectionStatus,
} from '@tiktok-gift-counter/shared';

import { nowIso } from './defaults.js';
import { parseSessionArchiveRecord } from './validators.js';

const MAX_ARCHIVES_LIST = 500;

export interface ArchiveSessionInput {
  session: SessionSummary;
  endedAt: string;
  endReason: SessionEndReason;
  connection: TikTokConnectionStatus;
}

function uniqueGifters(session: SessionSummary): number {
  return Object.keys(session.gifters).length;
}

function topGifters(session: SessionSummary, limit = 5): GifterTotal[] {
  return Object.values(session.gifters)
    .sort((a, b) => b.totalKurus - a.totalKurus || b.giftCount - a.giftCount)
    .slice(0, limit)
    .map((g) => ({ ...g }));
}

function buildBreakdown(events: GiftEvent[]): SessionArchiveRecord['giftBreakdown'] {
  const map = new Map<
    string,
    { giftId: string; giftName: string; count: number; totalKurus: number }
  >();
  for (const event of events) {
    const prev = map.get(event.giftId);
    if (prev) {
      prev.count += event.repeatCount;
      prev.totalKurus += event.totalKurus;
      if (!prev.giftName && event.giftName) prev.giftName = event.giftName;
    } else {
      map.set(event.giftId, {
        giftId: event.giftId,
        giftName: event.giftName,
        count: event.repeatCount,
        totalKurus: event.totalKurus,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.totalKurus - a.totalKurus).slice(0, 200);
}

export function summarizeArchive(record: SessionArchiveRecord): SessionArchiveSummary {
  const start = Date.parse(record.session.startedAt);
  const end = Date.parse(record.endedAt);
  return {
    sessionId: record.session.id,
    startedAt: record.session.startedAt,
    endedAt: record.endedAt,
    endReason: record.endReason,
    tiktokUsername: record.tiktokUsername,
    totalKurus: record.session.totalKurus,
    giftCount: record.session.giftCount,
    uniqueGifters: record.uniqueGifters,
    topGifters: record.topGifters.slice(0, 5),
    durationMs: Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : 0,
  };
}

export class SessionArchiveRepository {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  get dir(): string {
    return this.#dir;
  }

  fileFor(sessionId: string): string {
    const safe = sessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128) || randomUUID();
    return join(this.#dir, `${safe}.json`);
  }

  async archive(
    input: ArchiveSessionInput,
    events: GiftEvent[],
  ): Promise<SessionArchiveRecord | null> {
    await mkdir(this.#dir, { recursive: true });
    const filePath = this.fileFor(input.session.id);
    try {
      await stat(filePath);
      // Aynı oturum iki kez arşivlenmemeli.
      return null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    const record: SessionArchiveRecord = {
      version: 1,
      session: {
        ...input.session,
        endedAt: input.session.endedAt ?? input.endedAt,
        gifters: { ...input.session.gifters },
      },
      endedAt: input.endedAt,
      endReason: input.endReason,
      tiktokUsername: input.connection.username,
      roomId: input.connection.roomId,
      connectionState: input.connection.state,
      archivedAt: nowIso(),
      uniqueGifters: uniqueGifters(input.session),
      topGifters: topGifters(input.session, 5),
      giftBreakdown: buildBreakdown(events),
    };

    const tmp = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    const contents = `${JSON.stringify(record, null, 2)}\n`;
    const handle = await open(tmp, 'wx');
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await rename(tmp, filePath);
    } catch (error) {
      await rm(tmp, { force: true });
      throw error;
    }
    return record;
  }

  async read(sessionId: string): Promise<SessionArchiveRecord | null> {
    const filePath = this.fileFor(sessionId);
    let raw: string;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    try {
      return parseSessionArchiveRecord(JSON.parse(raw), filePath);
    } catch {
      return null;
    }
  }

  async list(): Promise<SessionArchiveSummary[]> {
    await mkdir(this.#dir, { recursive: true });
    let names: string[];
    try {
      names = await readdir(this.#dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const records: SessionArchiveSummary[] = [];
    for (const name of names.filter((n) => n.endsWith('.json'))) {
      try {
        const raw = await readFile(join(this.#dir, name), 'utf8');
        const record = parseSessionArchiveRecord(JSON.parse(raw), name);
        records.push(summarizeArchive(record));
      } catch {
        // Bozuk arşiv dosyası listeyi engellemez.
      }
    }
    records.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return records.slice(0, MAX_ARCHIVES_LIST);
  }
}
