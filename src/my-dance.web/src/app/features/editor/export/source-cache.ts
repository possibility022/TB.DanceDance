import { MediaDemuxer } from '../media/media-types';

/** Sources whose recently read data is kept; the others keep only what is needed to find packets. */
const MAX_WARM_SOURCES = 3;

export interface SourceDeps {
  openSource(sourceId: string, signal: AbortSignal): Promise<MediaDemuxer>;
  /** Called when a source has not been used for a while: it may drop data that it can load again. */
  cool?(sourceId: string): void;
  /** Called when no track needs the source any more. */
  close?(sourceId: string): void;
}

/**
 * Opens each source once, and keeps it until every track is past its last clip of it. Opening again
 * would download the header and index again.
 */
export class SourceCache {
  /** In order of use, oldest first. */
  private readonly open = new Map<string, Promise<MediaDemuxer>>();

  /** `uses`: how often each source will be asked for, over all tracks. */
  constructor(
    private readonly deps: SourceDeps,
    private readonly signal: AbortSignal,
    private readonly uses: Map<string, number>,
  ) {}

  /** Call `release` once for each `use`, when that clip is done. */
  use(sourceId: string): Promise<MediaDemuxer> {
    const demuxer = this.open.get(sourceId) ?? this.deps.openSource(sourceId, this.signal);
    this.open.delete(sourceId);
    this.open.set(sourceId, demuxer);
    const cold = [...this.open.keys()].slice(0, -MAX_WARM_SOURCES);
    for (const id of cold) this.deps.cool?.(id);
    return demuxer;
  }

  release(sourceId: string): void {
    const left = (this.uses.get(sourceId) ?? 0) - 1;
    this.uses.set(sourceId, left);
    if (left === 0) {
      this.open.delete(sourceId);
      this.deps.close?.(sourceId);
    }
  }
}
