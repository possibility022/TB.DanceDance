import { layout } from '../../model/timeline';
import { projectWith } from '../testing/editor-fixture';
import {
  GUTTER,
  MAX_SCALE,
  dropIndex,
  dropMarker,
  fitScale,
  levelToScale,
  loadingRank,
  rulerStep,
  scaleToLevel,
  visibleTiles,
} from './timeline-math';

describe('timeline scale', () => {
  it('fits everything between the gutters', () => {
    expect(fitScale(3600, 1000 + 2 * GUTTER) * 3600).toBeCloseTo(1000);
    expect(fitScale(0.1, 1000)).toBe(MAX_SCALE);
    expect(fitScale(0, 1000)).toBe(MAX_SCALE);
  });

  it('turns a scale into a zoom level and back', () => {
    expect(levelToScale(0, 2)).toBe(2);
    expect(levelToScale(1, 2)).toBeCloseTo(MAX_SCALE);
    expect(scaleToLevel(levelToScale(0.4, 2), 2)).toBeCloseTo(0.4);
    expect(scaleToLevel(MAX_SCALE, MAX_SCALE)).toBe(0);
  });

  it('keeps the labels of the ruler apart', () => {
    expect(rulerStep(MAX_SCALE)).toBe(0.2);
    expect(rulerStep(100)).toBe(1);
    expect(rulerStep(0.4)).toBe(300);
    expect(rulerStep(0.001)).toBe(7200);
  });
});

describe('dropping a clip', () => {
  // 0-10, 10-20, 20-30
  const entries = layout(projectWith({}, {}, {}));

  it.each([
    [0, 3, 0, null],
    [0, 14, 0, null],
    [0, 16, 1, 20],
    [0, 99, 2, 30],
    [2, 16, 2, null],
    [2, 14, 1, 10],
    [2, -5, 0, 0],
  ])('clip %s at %s s goes to place %s', (dragged, time, index, marker) => {
    expect(dropIndex(entries, dragged, time)).toBe(index);
    expect(dropMarker(entries, dragged, index)).toBe(marker);
  });
});

describe('visibleTiles', () => {
  const clip = { in: 0, out: 3600, speed: 1 };

  it('asks only for what is in view', () => {
    const tiles = visibleTiles(clip, 100, 100, 5000, 5400);
    expect(tiles.map((tile) => tile.left)).toEqual([5000, 5100, 5200, 5300]);
    expect(tiles[0].sourceTime).toBeCloseTo(50.5);
    expect(visibleTiles(clip, 100, 100, 400, 400)).toEqual([]);
  });

  it('keeps the same tiles while the start is trimmed', () => {
    const before = visibleTiles(clip, 100, 100, 0, 500);
    const after = visibleTiles({ ...clip, in: 1.5 }, 100, 100, 0, 350);
    expect(after[0]).toMatchObject({ key: 1, left: -50 });
    expect(after.at(-1)).toMatchObject({ key: before.at(-1)!.key });
    expect(after[1].sourceTime).toBe(before[2].sourceTime);
  });

  it('shows half as much footage in a tile at half speed', () => {
    const tiles = visibleTiles({ ...clip, speed: 0.5 }, 100, 100, 0, 200);
    expect(tiles.map((tile) => tile.sourceTime)).toEqual([0.25, 0.75]);
  });

  it('does not leave the clip', () => {
    const tiles = visibleTiles({ in: 1, out: 1.2, speed: 1 }, 100, 100, 0, 500);
    expect(tiles).toHaveLength(1);
    expect(tiles[0].sourceTime).toBe(1.2);
  });
});

it('loadingRank spreads the first pictures over the clip', () => {
  const ranks = (count: number) => Array.from({ length: count }, (_, i) => loadingRank(i, count));
  expect(ranks(9)).toEqual([0, 3, 2, 3, 1, 3, 2, 3, 3]);
  expect(ranks(2)).toEqual([0, 1]);
  expect(ranks(1)).toEqual([0]);
});
