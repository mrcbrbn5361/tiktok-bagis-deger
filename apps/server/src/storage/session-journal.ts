import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { GiftEvent } from '@tiktok-gift-counter/shared';

import { parseGiftEvent } from './validators.js';

/** Oturum hediyelerini eklemeli (append-only) JSONL günlüğüne yazar. */
export class SessionJournal {
  readonly #filePath: string;

  constructor(filePath: string) {
    this.#filePath = filePath;
  }

  get path(): string {
    return this.#filePath;
  }

  async append(event: GiftEvent): Promise<void> {
    await mkdir(dirname(this.#filePath), { recursive: true });
    const handle = await open(this.#filePath, 'a');
    try {
      await handle.writeFile(`${JSON.stringify(event)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  async readAll(): Promise<GiftEvent[]> {
    let raw: string;
    try {
      raw = await readFile(this.#filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const events: GiftEvent[] = [];
    const lines = raw.split('\n');
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new Error(`${this.#filePath}:${index + 1} geçerli JSON değil`);
      }
      events.push(parseGiftEvent(parsed, `${this.#filePath}:${index + 1}`));
    }
    return events;
  }

  async clear(): Promise<void> {
    await rm(this.#filePath, { force: true });
  }
}
