import { Injectable } from '@angular/core';

/**
 * - `full`: the browser gives this site no more space.
 * - `unavailable`: the browser does not let us store anything, as in some private windows.
 * - `signed-out`: nobody is signed in, or somebody else than the owner of the draft.
 */
export type DraftErrorReason = 'full' | 'unavailable' | 'signed-out';

export class DraftError extends Error {
  constructor(
    readonly reason: DraftErrorReason,
    cause?: unknown,
  ) {
    super(`Drafts: ${reason}`, { cause });
    this.name = 'DraftError';
  }
}

export interface DraftRecord {
  readonly id: string;
  readonly userId: string;
  readonly project: unknown;
  /** Milliseconds since 1970. */
  readonly createdAt: number;
  readonly updatedAt: number;
}

const DATABASE = 'dance-dance-editor';
const STORE = 'drafts';
const BY_USER = 'userId';

/** The IndexedDB calls, and nothing else, so that tests can replace them. Rejects with DraftError. */
@Injectable({ providedIn: 'root' })
export class DraftDatabase {
  private connection: Promise<IDBDatabase> | null = null;

  /** Results are `unknown` because stored data may be damaged. */
  listByUser(userId: string): Promise<unknown[]> {
    return this.run('readonly', (store) => store.index(BY_USER).getAll(userId));
  }

  get(id: string): Promise<unknown> {
    return this.run('readonly', (store) => store.get(id));
  }

  async put(record: DraftRecord): Promise<void> {
    await this.run('readwrite', (store) => store.put(record));
  }

  async delete(id: string): Promise<void> {
    await this.run('readwrite', (store) => store.delete(id));
  }

  private async run<T>(
    mode: IDBTransactionMode,
    start: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    try {
      const db = await this.connect();
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = start(transaction.objectStore(STORE));
        // A full disk can show up only at commit, so a finished request is not enough.
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
        // Do not wait for the event loop: the page may be closing.
        transaction.commit();
      });
    } catch (error) {
      throw toDraftError(error);
    }
  }

  private connect(): Promise<IDBDatabase> {
    const forget = () => (this.connection = null);
    this.connection ??= openDatabase(forget).catch((error: unknown) => {
      forget();
      throw error;
    });
    return this.connection;
  }
}

function openDatabase(onClosed: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex(BY_USER, 'userId');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = onClosed;
      // Let another tab with a newer app version upgrade the database.
      db.onversionchange = () => {
        db.close();
        onClosed();
      };
      resolve(db);
    };
  });
}

function toDraftError(error: unknown): DraftError {
  const full = (error as Partial<Error> | null)?.name === 'QuotaExceededError';
  return new DraftError(full ? 'full' : 'unavailable', error);
}
