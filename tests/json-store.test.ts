import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { JsonFileStore } from '../apps/server/src/storage/json-store.js';
import { isRecord } from '../apps/server/src/storage/validators.js';

interface TestValue {
  version: 1;
  items: string[];
}

function parseTestValue(value: unknown): TestValue {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.items)) {
    throw new Error('geçersiz test değeri');
  }
  return { version: 1, items: value.items.map((item) => String(item)) };
}

describe('JsonFileStore', () => {
  let root: string;

  beforeEach(async () => {
    await mkdir(join(process.cwd(), 'tests', '.tmp'), { recursive: true });
    root = await mkdtemp(join(process.cwd(), 'tests', '.tmp', 'json-store-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('dosya yoksa varsayılan değeri döndürür', async () => {
    const store = new JsonFileStore<TestValue>(
      join(root, 'nested', 'value.json'),
      () => ({ version: 1, items: [] }),
      parseTestValue,
    );
    await expect(store.read()).resolves.toEqual({ version: 1, items: [] });
  });

  it('atomik yazar ve geri okur', async () => {
    const file = join(root, 'nested', 'value.json');
    const store = new JsonFileStore<TestValue>(
      file,
      () => ({ version: 1, items: [] }),
      parseTestValue,
    );

    await store.write({ version: 1, items: ['a', 'b'] });
    await expect(store.read()).resolves.toEqual({ version: 1, items: ['a', 'b'] });

    const raw = await readFile(file, 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(JSON.parse(raw)).toEqual({ version: 1, items: ['a', 'b'] });
  });

  it('eşzamanlı yazmaları sıraya koyar ve son değeri korur', async () => {
    const file = join(root, 'value.json');
    const store = new JsonFileStore<TestValue>(
      file,
      () => ({ version: 1, items: [] }),
      parseTestValue,
    );

    await Promise.all([
      store.write({ version: 1, items: ['first'] }),
      store.write({ version: 1, items: ['second'] }),
      store.write({ version: 1, items: ['third'] }),
    ]);

    await expect(store.read()).resolves.toEqual({ version: 1, items: ['third'] });
  });

  it('bozuk JSON dosyasını sessizce kabul etmez', async () => {
    const file = join(root, 'broken.json');
    await writeFile(file, '{ bozuk', 'utf8');
    const store = new JsonFileStore<TestValue>(
      file,
      () => ({ version: 1, items: [] }),
      parseTestValue,
    );

    await expect(store.read()).rejects.toThrow(/geçerli JSON değil/);
  });
});
