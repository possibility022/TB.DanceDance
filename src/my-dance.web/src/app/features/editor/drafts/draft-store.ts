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

  /** Newest first. Drafts that cannot be read are left out. */
  async list(): Promise<DraftSummary[]> {
    const records = await this.database.listByUser(this.requireUser());
    return records
      .map(toSummary)
      .filter((summary) => summary !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Null when the draft does not exist, cannot be read, or belongs to another user. */
  async get(id: string): Promise<EditorProject | null> {
    const userId = this.requireUser();
    const record = await this.database.get(id);
    const owner = readOwner(record);
    if (owner?.userId !== userId) return null;
    this.owners.set(id, owner);
    return readDraft(record);
  }

  async save(project: EditorProject): Promise<void> {
    const owner = this.owners.get(project.id) ?? readOwner(await this.database.get(project.id));
    const userId = this.userId() ?? owner?.userId;
    if (!userId || (owner && owner.userId !== userId)) throw new DraftError('signed-out');

    // Parsing drops unknown fields, so a URL or token copied in by mistake is never stored.
    const clean = parseProject(project);
    if (!clean) throw new Error('This project would be unreadable when opened again.');

    const updatedAt = Date.now();
    const createdAt = owner?.createdAt ?? updatedAt;
    await this.database.put({ id: clean.id, userId, project: clean, createdAt, updatedAt });
    this.owners.set(clean.id, { userId, createdAt });
  }

  async delete(id: string): Promise<void> {
    const userId = this.requireUser();
    const owner = readOwner(await this.database.get(id));
    if (owner?.userId !== userId) return;
    await this.database.delete(id);
    this.owners.delete(id);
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
  const project = readDraft(record);
  if (!project || !isObject(record) || project.id !== record['id']) return null;
  const updatedAt = record['updatedAt'];
  return {
    id: project.id,
    name: project.name,
    clipCount: project.clips.length,
    duration: projectDuration(project),
    updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
