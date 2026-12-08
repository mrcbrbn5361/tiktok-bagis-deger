import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

export type JsonParser<T> = (value: unknown, filePath: string) => T;

/**
 * Tek bir JSON dosyasını atomik olarak yazar.
 * Yazma işlemleri sıraya alınır; okuyucular yarım dosya görmez.
 */
export class JsonFileStore<T> {
  readonly #filePath: string;
  readonly #createDefault: () => T;
  readonly #parse: JsonParser<T>;
  #queue: Promise<void> = Promise.resolve();

  constructor(filePath: string, createDefault: () => T, parse: JsonParser<T>) {
    this.#filePath = filePath;
    this.#createDefault = createDefault;
    this.#parse = parse;
  }

  get path(): string {
    return this.#filePath;
  }

  async read(): Promise<T> {
    let raw: string;
    try {
      raw = await readFile(this.#filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return this.#createDefault();
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`${this.#filePath} geçerli JSON değil`);
    }
    return this.#parse(parsed, this.#filePath);
  }

  /**
   * Bozuk veya okunamayan dosyada varsayılan değere döner.
   * Uygulamanın açılmasını engellememesi gereken kalıcı veriler için kullanılır.
   */
  async readOrDefault(): Promise<T> {
    try {
      return await this.read();
    } catch {
      return this.#createDefault();
    }
  }

  async write(value: T): Promise<void> {
    const operation = this.#queue.then(() => this.#writeNow(value));
    this.#queue = operation.catch(() => undefined);
    return operation;
  }

  async #writeNow(value: T): Promise<void> {
    await mkdir(dirname(this.#filePath), { recursive: true });

    const temporaryPath = `${this.#filePath}.${process.pid}.${randomUUID()}.tmp`;
    const contents = `${JSON.stringify(value, null, 2)}\n`;
    const handle = await open(temporaryPath, 'wx');

    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    try {
      await rename(temporaryPath, this.#filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }
}
