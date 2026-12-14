import { layout } from '../../model/timeline';
import { projectWith } from '../testing/editor-fixture';
import { clipBadges, clipSummary } from './clip-summary';

describe('clipSummary', () => {
  const entries = layout(
    projectWith({}, { out: 6.2, speed: 0.5, mirrored: true }, { speed: 0.1, out: 8.5, volume: 0 }),
  );

  it('says the settings that differ from the recording', () => {
    expect(clipSummary(entries[0], 3, '')).toBe('Clip 1 of 3, Untitled recording, 10 seconds');
    expect(clipSummary(entries[1], 3, 'Promenada')).toBe(
      'Clip 2 of 3, Promenada, 12.4 seconds, half speed, mirrored',
    );
    expect(clipSummary(entries[2], 3, 'Waltz')).toBe(
      'Clip 3 of 3, Waltz, 1 minute 25 seconds, 0.1x speed, muted',
    );
  });

  it('shows them as badges', () => {
    expect(clipBadges(entries[0].clip)).toEqual([]);
    expect(clipBadges(entries[1].clip)).toEqual(['0.5x', 'Mirrored']);
    expect(clipBadges(entries[2].clip)).toEqual(['0.1x', 'Muted']);
  });
});
