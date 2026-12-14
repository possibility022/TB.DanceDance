import { Injectable, computed, inject } from '@angular/core';

import { AuthService } from '../../../core/auth/auth.service';
import { EditorProject } from '../model/project';
import { projectDuration } from '../model/timeline';
import { parseProject } from '../model/validate';
import { DraftDatabase, DraftError } from './draft-database';

export interface DraftSummary {
  readonly id: string;
  readonly name: string;
  readonly clipCount: number;
  /** Seconds. */
  readonly duration: number;
  /** Milliseconds since 1970. */
  readonly updatedAt: number;
  /** False when it is damaged or from a newer version of the app. It can only be deleted. */
  readonly readable: boolean;
}

interface DraftOwner {
  readonly userId: string;
  readonly createdAt: number;
}

/** Drafts of the signed-in user, kept in this browser. Every method can reject with DraftError. */
@Injectable({ providedIn: 'root' })
export class DraftStore {
  private readonly auth = inject(AuthService);
  private readonly database = inject(DraftDatabase);

  private readonly userId = computed(() => readUserId(this.auth.userData()));

  /**
   * Owners of the drafts used since the page was loaded. Lets `save` write without reading first,
   * which matters when the page is closing, and also after the session has expired.
   */
  private readonly owners = new Map<string, DraftOwner>();

  /** Newest first. Drafts that cannot be read are there too, so that they can be deleted. */
  async list(): Promise<DraftSummary[]> {
    const records = await this.database.listByUser(this.requireUser());
    return records
      .map(toSummary)
      .filter((summary) => summary !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Null when the draft does not exist or belongs to another user; rejects with `unreadable`. */
  async get(id: string): Promise<EditorProject | null> {
    const userId = this.requireUser();
    const record = await this.database.get(id);
    const owner = readOwner(record);
    if (owner?.userId !== userId) return null;
    this.owners.set(id, owner);
    const draft = readDraft(record);
    if (!draft) throw new DraftError('unreadable');
    return draft;
  }

  /**
   * Only `create` makes a new record. Otherwise the stored draft must still be there, so that a
   * deletion in another tab is not undone: it rejects with `deleted` then.
   */
  async save(project: EditorProject, { create = false } = {}): Promise<void> {
    const owner = this.owners.get(project.id) ?? readOwner(await this.database.get(project.id));
    const userId = this.userId() ?? owner?.userId;
    if (!userId || (owner && owner.userId !== userId)) throw new DraftError('signed-out');

    // Parsing drops unknown fields, so a URL or token copied in by mistake is never stored.
    const clean = parseProject(project);
    if (!clean) throw new Error('This project would be unreadable when opened again.');

    const updatedAt = Date.now();
    const createdAt = owner?.createdAt ?? updatedAt;
    const record = { id: clean.id, userId, project: clean, createdAt, updatedAt };
    if (create) await this.database.put(record);
    else if (!(await this.database.replace(record))) throw new DraftError('deleted');
    this.owners.set(clean.id, { userId, createdAt });
  }

  async delete(id: string): Promise<void> {
    const userId = this.requireUser();
    const owner = readOwner(await this.database.get(id));
    if (owner?.userId !== userId) return;
    await this.database.delete(id);
    this.owners.delete(id);
  }

  /** All drafts of the signed-in user in this browser. Returns how many there were. */
  async deleteAll(): Promise<number> {
    const count = await this.database.deleteByUser(this.requireUser());
    this.owners.clear();
    return count;
  }

  private requireUser(): string {
    const userId = this.userId();
    if (!userId) throw new DraftError('signed-out');
    return userId;
  }
}

function readUserId(userData: unknown): string | null {
  const subject = isObject(userData) ? userData['sub'] : null;
  return typeof subject === 'string' && subject !== '' ? subject : null;
}

function readOwner(record: unknown): DraftOwner | null {
  if (!isObject(record) || typeof record['userId'] !== 'string') return null;
  const createdAt = record['createdAt'];
  return {
    userId: record['userId'],
    createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
  };
}

function readDraft(record: unknown): EditorProject | null {
  return isObject(record) ? parseProject(record['project']) : null;
}

function toSummary(record: unknown): DraftSummary | null {
  if (!isObject(record) || typeof record['id'] !== 'string') return null;
  const { id, updatedAt: stored } = record;
  const updatedAt = typeof stored === 'number' ? stored : 0;
  const project = readDraft(record);
  if (!project || project.id !== id) {
    return { id, name: '', clipCount: 0, duration: 0, updatedAt, readable: false };
  }
  return {
    id,
    name: project.name,
    clipCount: project.clips.length,
    duration: projectDuration(project),
    updatedAt,
    readable: true,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
