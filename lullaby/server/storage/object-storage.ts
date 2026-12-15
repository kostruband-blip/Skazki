// server/storage/object-storage.ts — объектное хранилище аудио/файлов (PR-05, MASTER §4.2).
// Интерфейс отделён от поставщика (анти-привязка, architecture.md §7): сейчас —
// LocalObjectStorage (реальное файловое хранилище, приватное, без внешних сервисов);
// S3-совместимый провайдер подключается реализацией того же интерфейса после
// утверждения владельцем (конкретный сервис — по оценке стоимости/безопасности).
// Приватность: хранилище НИКОГДА не отдаёт файлы напрямую — только через
// авторизованный роут (server/library/audio-service.ts).
import { mkdir, readFile, writeFile, unlink, stat } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';

export interface StoredObject {
  key: string;
  size: number;
  checksum: string; // sha256 содержимого
}

export interface ObjectStorage {
  put(key: string, data: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
}

export class LocalObjectStorage implements ObjectStorage {
  private readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  private pathFor(key: string): string {
    // защита от path traversal: ключ нормализуется, выход за root невозможен
    const safe = path.normalize(key).replace(/^([/\\]|\.\.)+/, '');
    const full = path.join(this.root, safe);
    if (!full.startsWith(path.resolve(this.root))) throw new Error('Недопустимый ключ объекта');
    return full;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<StoredObject> {
    const full = this.pathFor(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    // contentType сохраняется метаданным рядом (маленький sidecar — без БД в самом storage)
    await writeFile(full + '.meta.json', JSON.stringify({ contentType }));
    return { key, size: data.length, checksum: createHash('sha256').update(data).digest('hex') };
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<boolean> {
    try {
      await unlink(this.pathFor(key));
      await unlink(this.pathFor(key) + '.meta.json').catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.pathFor(key));
      return true;
    } catch {
      return false;
    }
  }
}

let storage: ObjectStorage | null = null;

export function getObjectStorage(): ObjectStorage {
  if (!storage) {
    const root = process.env.STORAGE_DIR || path.join(process.cwd(), '.data', 'storage');
    storage = new LocalObjectStorage(root);
  }
  return storage;
}

/** Для тестов: подменить хранилище. */
export function setObjectStorage(s: ObjectStorage | null): void {
  storage = s;
}

/** Ключ объекта: случайный + семантический префикс (без данных семьи в ключе). */
export function newObjectKey(prefix: string, ext: string): string {
  return `${prefix}/${randomBytes(16).toString('hex')}.${ext}`;
}
