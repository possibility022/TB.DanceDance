import { Directive, ElementRef, effect, inject, input, untracked } from '@angular/core';

import { EditorSession } from '../editor-session';

/** Skips pictures that only fly past while scrolling or zooming. */
const PATIENCE_MS = 80;

/** Fills a canvas with one thumbnail. */
@Directive({ selector: 'canvas[appClipPicture]' })
export class ClipPicture {
  readonly sourceId = input.required<string>();
  readonly sourceTime = input.required<number>();
  /** CSS pixels. */
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  /** Lower ones are loaded first. */
  readonly rank = input.required<number>();

  private readonly session = inject(EditorSession);
  private readonly canvas: HTMLCanvasElement = inject(ElementRef).nativeElement;

  constructor() {
    effect((onCleanup) => {
      if (this.session.exporting()) return;
      const sourceId = this.sourceId();
      const time = this.sourceTime();
      const width = this.width();
      const height = this.height();
      const { thumbnails } = this.session;
      // After "Try again" the pictures that failed are asked for once more.
      thumbnails.version();
      const controller = new AbortController();
      const { signal } = controller;
      const show = (picture: ImageBitmap | null) => {
        if (picture && !signal.aborted) this.draw(picture, width, height);
      };
      // A neighbouring picture looks better than a gap, and is mostly right.
      show(thumbnails.nearest(sourceId, time));
      const timer = setTimeout(async () => {
        const rank = untracked(this.rank);
        show(await thumbnails.get(sourceId, time, { signal, rank, onNearer: show }));
      }, PATIENCE_MS);
      onCleanup(() => {
        clearTimeout(timer);
        controller.abort();
      });
    });
  }

  /** Covers the canvas. */
  private draw(picture: ImageBitmap, width: number, height: number): void {
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    const scale = Math.max(this.canvas.width / picture.width, this.canvas.height / picture.height);
    const w = picture.width * scale;
    const h = picture.height * scale;
    this.canvas
      .getContext('2d')
      ?.drawImage(picture, (this.canvas.width - w) / 2, (this.canvas.height - h) / 2, w, h);
  }
}
