import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

import { VideoInformation } from '../../../core/api/api-models';
import { LongDatePipe } from '../../format/long-date.pipe';
import { formatDuration } from '../../format/duration.pipe';
import { Icon } from '../icon/icon';

/** A single recording: name, recorded date, duration, and actions. */
@Component({
  selector: 'app-video-card',
  imports: [RouterLink, LongDatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article
      class="card video-card"
      [class.is-selected]="selected()"
      [attr.aria-current]="selected() ? 'true' : null"
    >
      <div
        class="video-card__preview"
        aria-hidden="true"
        tabindex="-1"
        [class.is-clickable]="watchable()"
        [routerLink]="watchable() ? ['/videos', video().blobId] : null"
        [queryParams]="queryParams()"
        [style.--thumb]="thumbnailUrl() ? 'url(' + thumbnailUrl() + ')' : null"
        [class.has-thumbnail]="!!thumbnailUrl()"
      >
        <span class="video-card__play"></span>
        @if (formattedDuration()) {
          <span class="video-card__duration">{{ formattedDuration() }}</span>
        }
      </div>

      <div class="card-content">
        <div class="video-card__header">
          <div>
            @if (selected()) {
              <span class="tag is-primary is-light video-card__now">Now playing</span>
            }
            @if (badge()) {
              <span
                class="tag video-card__badge"
                [attr.data-badge-tone]="badgeTone().index"
                [style.--video-card-badge-bg]="badgeTone().background"
                [style.--video-card-badge-border]="badgeTone().border"
                [style.--video-card-badge-text]="badgeTone().text"
              >
                {{ badge() }}
              </span>
            }
            <h3 class="title is-6 video-card__title" [id]="titleId()">{{ video().name || 'Untitled recording' }}</h3>
          </div>

          @if (!video().converted || !video().blobId) {
            <span class="tag is-warning is-light video-card__status">Processing&hellip;</span>
          }
        </div>

        <p class="is-size-7 has-text-text-weak video-card__meta">
          <app-icon class="video-card__meta-icon" name="calendar" />
          <span>{{ video().recordedDateTime | longDate }}</span>
        </p>

        <div class="buttons are-small video-card__actions">
          @if (watchable()) {
            <a
              class="button is-primary video-card__watch"
              [attr.aria-describedby]="titleId()"
              [routerLink]="['/videos', video().blobId]"
              [queryParams]="queryParams()"
            >
              <app-icon class="video-card__button-icon" name="play" />
              <span>Watch</span>
            </a>
          }
          @if (editable() && watchable() && video().isOwner) {
            <a
              class="button is-light video-card__edit"
              [attr.aria-describedby]="titleId()"
              routerLink="/editor/new"
              [queryParams]="{ from: video().blobId }"
            >
              Edit
            </a>
          }
          @if (shareable()) {
            <button
              type="button"
              class="button is-light video-card__share"
              [attr.aria-describedby]="titleId()"
              (click)="share.emit(video())"
            >
              Share
            </button>
          }
          @if (transferable() && video().isOwner) {
            <button
              type="button"
              class="button is-warning is-light video-card__transfer"
              [attr.aria-describedby]="titleId()"
              (click)="transfer.emit(video())"
            >
              Transfer
            </button>
          }
          @if (deletable() && video().isOwner) {
            <button
              type="button"
              class="button is-danger is-light video-card__delete"
              [attr.aria-describedby]="titleId()"
              (click)="deleteVideo.emit(video())"
            >
              Delete
            </button>
          }
          @if (addable() && video().isOwner) {
            <button
              type="button"
              class="button is-primary is-light video-card__add"
              [attr.aria-describedby]="titleId()"
              (click)="add.emit(video())"
            >
              Add
            </button>
          }
          @if (removable() && video().isOwner) {
            <button
              type="button"
              class="button is-light video-card__remove"
              [attr.aria-describedby]="titleId()"
              (click)="remove.emit(video())"
            >
              Remove
            </button>
          }
        </div>
      </div>
    </article>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }

    .video-card {
      height: 100%;
      overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--bulma-border) 80%, transparent);
      border-radius: var(--app-card-radius);
      box-shadow: var(--app-card-shadow);
      transition:
        transform 140ms ease,
        box-shadow 140ms ease,
        border-color 140ms ease;
    }

    .video-card:focus-within {
      border-color: color-mix(in srgb, var(--bulma-primary) 42%, var(--bulma-border));
      box-shadow: var(--app-card-shadow-hover);
    }

    /* Only real pointers lift the card: on touch the hover state would stick after a tap. */
    @media (hover: hover) {
      .video-card:hover {
        transform: translateY(-2px);
        border-color: color-mix(in srgb, var(--bulma-primary) 42%, var(--bulma-border));
        box-shadow: var(--app-card-shadow-hover);
      }
    }

    .video-card.is-selected {
      border-color: var(--bulma-primary-on-scheme);
      box-shadow:
        0 0 0 1px var(--bulma-primary-on-scheme),
        var(--app-card-shadow-hover);
    }

    .video-card__now {
      margin-bottom: 0.45rem;
      margin-right: 0.35rem;
      font-weight: 700;
    }

    .video-card__preview {
      position: relative;
      display: grid;
      aspect-ratio: 16 / 9;
      place-items: center;
      background:
        radial-gradient(circle at 82% 18%, rgba(255, 255, 255, 0.34), transparent 24%),
        linear-gradient(135deg, #20314f 0%, #2f6f73 56%, #f0b35a 100%);
    }

    .video-card__preview.has-thumbnail {
      background: var(--thumb) center / cover no-repeat;
    }

    .video-card__preview.is-clickable {
      cursor: pointer;
    }

    .video-card__preview::after {
      position: absolute;
      inset: auto 0 0;
      height: 42%;
      content: '';
      background: linear-gradient(to top, rgba(0, 0, 0, 0.22), transparent);
    }

    .video-card__play {
      z-index: 1;
      display: grid;
      width: 3rem;
      height: 3rem;
      place-items: center;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.92);
      box-shadow: 0 0.45rem 1.2rem rgba(0, 0, 0, 0.22);
    }

    .video-card__play::before {
      display: block;
      width: 0;
      height: 0;
      margin-left: 0.15rem;
      border-top: 0.45rem solid transparent;
      border-bottom: 0.45rem solid transparent;
      border-left: 0.7rem solid currentColor;
      color: var(--bulma-primary);
      content: '';
    }

    .video-card__duration {
      position: absolute;
      right: 0.75rem;
      bottom: 0.65rem;
      z-index: 1;
      padding: 0.2rem 0.45rem;
      border-radius: 0.35rem;
      background: rgba(0, 0, 0, 0.68);
      color: #fff;
      font-size: 0.75rem;
      font-weight: 700;
      line-height: 1;
    }

    .card-content {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      padding: 1rem;
    }

    .video-card__header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .video-card__badge {
      max-width: 100%;
      margin-bottom: 0.45rem;
      border: 1px solid var(--video-card-badge-border);
      background: var(--video-card-badge-bg);
      color: var(--video-card-badge-text);
      font-weight: 700;
    }

    .video-card__title {
      display: -webkit-box;
      margin-bottom: 0;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-height: 1.25;
    }

    .video-card__status {
      flex: 0 0 auto;
    }

    .video-card__meta {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.35rem;
      margin: 0;
    }

    .video-card__meta-icon {
      --app-icon-size: 0.875rem;
    }

    .video-card__actions {
      margin-top: auto;
      margin-bottom: 0;
      padding-top: 0.5rem;
    }

    .video-card__watch {
      min-width: 6rem;
      font-weight: 700;
    }

    .video-card__button-icon {
      --app-icon-size: 0.875rem;
      margin-right: 0.25rem;
    }

    .video-card__edit,
    .video-card__share,
    .video-card__transfer,
    .video-card__delete,
    .video-card__add,
    .video-card__remove {
      font-weight: 600;
    }
  `,
})
export class VideoCard {
  readonly video = input.required<VideoInformation>();
  /** Show the Edit action (owner-only, processed recordings). */
  readonly editable = input(false);
  /** Show the Share action (e.g. in the user's own library). */
  readonly shareable = input(false);
  /** Show the Transfer action (owner-only). */
  readonly transferable = input(false);
  /** Show the Delete action (owner-only, e.g. in the user's own library). */
  readonly deletable = input(false);
  /** Show the Add action (owner-only, e.g. recordings available to add to a competition). */
  readonly addable = input(false);
  /** Show the Remove action (owner-only, e.g. detaching a recording from a competition). */
  readonly removable = input(false);
  /** Query params carried to the player to preserve the group/event/competition scope. */
  readonly queryParams = input<Params>({});
  /** Highlight this card as the currently-playing recording. */
  readonly selected = input(false);
  /** Optional contextual label shown above the title (e.g. group name). */
  readonly badge = input('');
  readonly share = output<VideoInformation>();
  readonly transfer = output<VideoInformation>();
  readonly deleteVideo = output<VideoInformation>();
  readonly add = output<VideoInformation>();
  readonly remove = output<VideoInformation>();

  /** A recording is watchable once conversion has produced a playable blob. */
  readonly watchable = computed(() => this.video().converted && !!this.video().blobId);
  readonly formattedDuration = computed(() => formatDuration(this.video().duration));
  readonly badgeTone = computed(() => getBadgeTone(this.badge()));
  readonly thumbnailUrl = computed(() => this.video().thumbnailUrl ?? null);
  /** Links each action ("Watch", "Delete", …) to the recording it acts on. */
  readonly titleId = computed(
    () => `video-card-${this.video().videoId ?? this.video().blobId ?? nextCardId++}`,
  );
}

let nextCardId = 0;

interface BadgeTone {
  readonly index: number;
  readonly background: string;
  readonly border: string;
  readonly text: string;
}

const BADGE_TONES: readonly Omit<BadgeTone, 'index'>[] = [
  { background: '#e8f3ff', border: '#a9d2ff', text: '#15518a' },
  { background: '#eaf7ef', border: '#acdcbc', text: '#1f6b3b' },
  { background: '#fff1d7', border: '#f2c16b', text: '#7a4a08' },
  { background: '#f0edff', border: '#c7bbff', text: '#4a3a96' },
  { background: '#ffecef', border: '#f4adbb', text: '#8a2d42' },
  { background: '#e7f7f7', border: '#9fd7d6', text: '#176365' },
];

function getBadgeTone(text: string): BadgeTone {
  const index = hashText(text.trim().toLowerCase()) % BADGE_TONES.length;
  return { index, ...BADGE_TONES[index] };
}

function hashText(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }

  return hash;
}
