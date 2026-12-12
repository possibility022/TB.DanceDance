import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { Clip, ProjectSource } from '../../model/project';
import { clipDuration } from '../../model/timeline';
import { ClipPictures } from './clip-pictures';
import { clipBadges } from './clip-summary';

/** Pixels. In smaller clips a name would only be a smudge. */
const NARROWEST_WITH_TEXT = 48;

/** What a clip looks like in the timeline. */
@Component({
  selector: 'app-timeline-clip',
  imports: [ClipPictures],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The button on top of it says the same in words.
  host: { 'aria-hidden': 'true' },
  template: `
    @if (to() > from()) {
      <app-clip-pictures
        [clip]="clip()"
        [source]="source()"
        [scale]="scale()"
        [from]="from()"
        [to]="to()"
      />
    }
    @if (hasRoom()) {
      <span class="about">
        <span class="name">{{ source().name || 'Untitled recording' }}</span>
        @for (badge of badges(); track badge) {
          <span class="badge">{{ badge }}</span>
        }
      </span>
    }
    @for (strip of strips(); track strip.id) {
      <span class="caption" [style.left.px]="strip.left" [style.width.px]="strip.width">{{
        strip.text
      }}</span>
    }
  `,
  styles: `
    :host {
      position: absolute;
      /* A hair of space shows where one clip ends and the next begins. */
      inset: 0 1px 0 0;
      border-radius: 6px;
      background: hsl(221 14% 26%);
      color: #fff;
      font-size: 0.6875rem;
      line-height: 1rem;
      text-align: left;
      /* Not hidden: that would stop the name from staying in view while scrolling. */
      overflow: clip;
    }
    .about {
      position: sticky;
      left: 0;
      display: inline-flex;
      gap: 3px;
      max-width: 100%;
      padding: 4px;
      white-space: nowrap;
    }
    .name,
    .badge {
      padding: 0 5px;
      border-radius: 3px;
      background: hsl(221 14% 10% / 0.82);
    }
    .name {
      max-width: 14rem;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .badge {
      flex: none;
      background: #fff;
      color: hsl(221 14% 14%);
      font-weight: 600;
    }
    .caption {
      position: absolute;
      bottom: 4px;
      min-height: 1rem;
      padding: 0 min(5px, 20%);
      border-radius: 3px;
      background: hsl(48 100% 80%);
      color: hsl(221 14% 14%);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class TimelineClip {
  readonly clip = input.required<Clip>();
  readonly source = input.required<ProjectSource>();
  readonly scale = input.required<number>();
  readonly from = input.required<number>();
  readonly to = input.required<number>();

  readonly hasRoom = computed(
    () => clipDuration(this.clip()) * this.scale() >= NARROWEST_WITH_TEXT,
  );
  readonly badges = computed(() => clipBadges(this.clip()));

  readonly strips = computed(() => {
    const { captions, in: start, out: end, speed } = this.clip();
    const toPixels = (time: number) =>
      ((Math.min(end, Math.max(start, time)) - start) / speed) * this.scale();
    return captions
      .filter((caption) => caption.end > start && caption.start < end)
      .map((caption) => ({
        id: caption.id,
        text: this.hasRoom() ? caption.text || 'Caption' : '',
        left: toPixels(caption.start),
        width: Math.max(6, toPixels(caption.end) - toPixels(caption.start) - 2),
      }));
  });
}
