import { mkdir, open, readFile, rm, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';

export interface InstanceLockInfo {
  pid: number;
  startedAt: string;
  hostname: string;
  dataDir: string;
}

export class InstanceLockError extends Error {
  readonly code = 'INSTANCE_ALREADY_RUNNING';

  constructor(message: string) {
    super(message);
    this.name = 'InstanceLockError';
  }
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return false;
    // EPERM: süreç var ama sinyal gönderemiyoruz; var say.
    if (code === 'EPERM') return true;
    return false;
  }
}

async function readLock(filePath: string): Promise<InstanceLockInfo | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.pid !== 'number' || !Number.isInteger(parsed.pid)) return null;
    return {
      pid: parsed.pid,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : '',
      hostname: typeof parsed.hostname === 'string' ? parsed.hostname : '',
      dataDir: typeof parsed.dataDir === 'string' ? parsed.dataDir : '',
    };
  } catch {
    return null;
  }
}

async function writeLockAtomically(filePath: string, info: InstanceLockInfo): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const handle = await open(tmp, 'wx');
  try {
    await handle.writeFile(`${JSON.stringify(info, null, 2)}\n`, 'utf8');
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
}

export interface InstanceLockHandle {
  path: string;
  info: InstanceLockInfo;
  release(): Promise<void>;
}

export async function acquireInstanceLock(
  filePath: string,
  dataDir: string,
): Promise<InstanceLockHandle> {
  await mkdir(dirname(filePath), { recursive: true });

  const info: InstanceLockInfo = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    hostname: hostname(),
    dataDir,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(filePath, 'wx');
      try {
        await handle.writeFile(`${JSON.stringify(info, null, 2)}\n`, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }

      return {
        path: filePath,
        info,
        async release(): Promise<void> {
          const current = await readLock(filePath);
          if (current && current.pid !== process.pid) {
            // Başka bir sürecin kilidi; dokunma.
            return;
          }
          await rm(filePath, { force: true });
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

      const existing = await readLock(filePath);
      if (existing && isProcessAlive(existing.pid)) {
        throw new InstanceLockError(
          `Uygulama zaten çalışıyor (PID ${existing.pid}, başlangıç: ${existing.startedAt || 'bilinmiyor'}). ` +
            `Aynı veri dizini ikinci kez açılamaz: ${existing.dataDir || dataDir}`,
        );
      }

      // Bozuk veya eski kilit: yalnızca aynı dosyayı hedefleyerek temizle.
      // Yarış olursa bir sonraki döngüde wx yeniden dener.
      try {
        const current = await readLock(filePath);
        if (current && isProcessAlive(current.pid)) {
          throw new InstanceLockError(
            `Uygulama zaten çalışıyor (PID ${current.pid}). Aynı veri dizini ikinci kez açılamaz.`,
          );
        }
        await rm(filePath, { force: true });
      } catch (removeError) {
        if (removeError instanceof InstanceLockError) throw removeError;
        // Silinemediyse döngü bir kez daha deneyecek.
      }
    }
  }

  // Son bir deneme: hâlâ kilitliyse açıkça hata ver.
  const existing = await readLock(filePath);
  if (existing && isProcessAlive(existing.pid)) {
    throw new InstanceLockError(
      `Uygulama zaten çalışıyor (PID ${existing.pid}). Aynı veri dizini ikinci kez açılamaz.`,
    );
  }
  // Son çare: atomik yaz.
  await writeLockAtomically(filePath, info);
  return {
    path: filePath,
    info,
    async release(): Promise<void> {
      const current = await readLock(filePath);
      if (current && current.pid !== process.pid) return;
      await rm(filePath, { force: true });
    },
  };
}
