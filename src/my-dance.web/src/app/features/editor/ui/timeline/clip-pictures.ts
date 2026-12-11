import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { Clip, ProjectSource } from '../../model/project';
import { ClipPicture } from './clip-picture';
import { loadingRank, visibleTiles } from './timeline-math';

/** Height of a clip in pixels. */
export const CLIP_HEIGHT = 64;

/** The film strip of a clip, only as far as it is in view. */
@Component({
  selector: 'app-clip-pictures',
  imports: [ClipPicture],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-mirrored]': 'clip().mirrored' },
  template: `
    @for (tile of tiles(); track tile.key) {
      <canvas
        appClipPicture
        [sourceId]="clip().sourceId"
        [sourceTime]="tile.sourceTime"
        [width]="tileWidth()"
        [height]="height"
        [rank]="loadingRank($index, $count)"
        [style.left.px]="tile.left"
        [style.width.px]="tileWidth()"
      ></canvas>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
    }
    canvas {
      position: absolute;
      top: 0;
      height: 100%;
    }
    :host(.is-mirrored) canvas {
      transform: scaleX(-1);
    }
  `,
})
export class ClipPictures {
  readonly clip = input.required<Clip>();
  readonly source = input.required<ProjectSource>();
  readonly scale = input.required<number>();
  /** The part in view, in pixels from the clip's left edge. */
  readonly from = input.required<number>();
  readonly to = input.required<number>();

  readonly height = CLIP_HEIGHT;
  readonly loadingRank = loadingRank;
  readonly tileWidth = computed(() => {
    const { width, height } = this.source();
    const natural = height > 0 ? (CLIP_HEIGHT * width) / height : CLIP_HEIGHT;
    return Math.round(Math.min(128, Math.max(36, natural)));
  });
  readonly tiles = computed(() =>
    visibleTiles(this.clip(), this.scale(), this.tileWidth(), this.from(), this.to()),
  );
}
