import { Signal, computed, signal } from '@angular/core';

import { EditorProject } from './project';

export const HISTORY_LIMIT = 200;

interface HistoryState {
  readonly past: readonly EditorProject[];
  readonly present: EditorProject;
  /** Nearest redo step first. */
  readonly future: readonly EditorProject[];
}

/** Undo and redo for a project. */
export class ProjectHistory {
  private readonly state;
  private openGroup: string | null = null;
  private beforeGroup: HistoryState | null = null;

  readonly project: Signal<EditorProject>;
  readonly canUndo: Signal<boolean>;
  readonly canRedo: Signal<boolean>;

  constructor(project: EditorProject) {
    const state = signal<HistoryState>({ past: [], present: project, future: [] });
    this.state = state;
    this.project = computed(() => state().present);
    this.canUndo = computed(() => state().past.length > 0);
    this.canRedo = computed(() => state().future.length > 0);
  }

  /** Consecutive calls with the same group (a drag, typing) become one undo step. */
  apply(next: EditorProject, options?: { group?: string }): void {
    const before = this.state();
    const { past, present } = before;
    if (next === present) return;
    const group = options?.group ?? null;
    const continues = group !== null && group === this.openGroup;
    this.openGroup = group;
    if (!continues) this.beforeGroup = group === null ? null : before;
    this.state.set({
      past: continues ? past : [...past, present].slice(-HISTORY_LIMIT),
      present: next,
      future: [],
    });
  }

  /** The next `apply` starts a new undo step, even with the same group. */
  endGroup(): void {
    this.openGroup = null;
    this.beforeGroup = null;
  }

  /** Takes back the open group as if it had never happened. Undo would leave it as a redo step. */
  cancelGroup(): void {
    if (this.beforeGroup) this.state.set(this.beforeGroup);
    this.endGroup();
  }

  undo(): void {
    this.endGroup();
    const { past, present, future } = this.state();
    const previous = past.at(-1);
    if (!previous) return;
    this.state.set({ past: past.slice(0, -1), present: previous, future: [present, ...future] });
  }

  redo(): void {
    this.endGroup();
    const { past, present, future } = this.state();
    const next = future.at(0);
    if (!next) return;
    this.state.set({ past: [...past, present], present: next, future: future.slice(1) });
  }

  /** Opens another project and forgets all steps. */
  reset(project: EditorProject): void {
    this.endGroup();
    this.state.set({ past: [], present: project, future: [] });
  }
}
