import { Injectable } from '@angular/core';

/**
 * - `full`: the browser gives this site no more space.
 * - `unavailable`: the browser does not let us store anything, as in some private windows.
 * - `signed-out`: nobody is signed in, or somebody else than the owner of the draft.
 * - `deleted`: the draft was deleted, for example in another tab, while it was open here.
 * - `unreadable`: the stored draft is damaged, or from a newer version of the app.
 */
export type DraftErrorReason = 'full' | 'unavailable' | 'signed-out' | 'deleted' | 'unreadable';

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
    return this.run(
      'readonly',
      single((store) => store.index(BY_USER).getAll(userId)),
    );
  }

  get(id: string): Promise<unknown> {
    return this.run(
      'readonly',
      single((store) => store.get(id)),
    );
  }

  async put(record: DraftRecord): Promise<void> {
    await this.run(
      'readwrite',
      single((store) => store.put(record)),
    );
  }

  /**
   * Writes over the stored record of the same user, in one transaction, so that a draft deleted in
   * another tab is not made again. False when there was none.
   */
  replace(record: DraftRecord): Promise<boolean> {
    return this.run('readwrite', (store) => {
      let replaced = false;
      const request = store.get(record.id);
      request.onsuccess = () => {
        const stored: unknown = request.result;
        replaced = isRecordOf(stored, record.userId);
        if (replaced) store.put(record);
        store.transaction.commit();
      };
      return () => replaced;
    });
  }

  async delete(id: string): Promise<void> {
    await this.run(
      'readwrite',
      single((store) => store.delete(id)),
    );
  }

  /** Returns how many were deleted. */
  deleteByUser(userId: string): Promise<number> {
    return this.run('readwrite', (store) => {
      let count = 0;
      const request = store.index(BY_USER).openKeyCursor(userId);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return store.transaction.commit();
        store.delete(cursor.primaryKey);
        count++;
        cursor.continue();
      };
      return () => count;
    });
  }

  /** `work` places its requests and commits; what it returns gives the result at the end. */
  private async run<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => () => T,
  ): Promise<T> {
    try {
      const db = await this.connect();
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const result = work(transaction.objectStore(STORE));
        // A full disk can show up only at commit, so a finished request is not enough.
        transaction.oncomplete = () => resolve(result());
        transaction.onabort = () => reject(transaction.error);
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

/** One request, committed at once: the page may be closing. */
function single<T>(start: (store: IDBObjectStore) => IDBRequest<T>) {
  return (store: IDBObjectStore) => {
    const request = start(store);
    store.transaction.commit();
    return () => request.result;
  };
}

function isRecordOf(record: unknown, userId: string): boolean {
  return (
    typeof record === 'object' && record !== null && 'userId' in record && record.userId === userId
  );
}

function toDraftError(error: unknown): DraftError {
  const full = (error as Partial<Error> | null)?.name === 'QuotaExceededError';
  return new DraftError(full ? 'full' : 'unavailable', error);
}
