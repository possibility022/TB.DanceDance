import { TestBed } from '@angular/core/testing';

import { openSession, projectWith, SOURCE } from './testing/editor-fixture';

describe('EditorSession', () => {
  afterEach(() => vi.unstubAllGlobals());

  const open = (count = 3) =>
    openSession(projectWith(...Array.from({ length: count }, () => ({}))));

  it('checks once that the recordings still belong to the user', async () => {
    const fixture = open();
    fixture.getVideo.mockResolvedValueOnce({ blobId: 's1', isOwner: false, converted: true });
    // The first check started when the session opened, before this answer was set up.
    expect(fixture.getVideo).toHaveBeenCalledTimes(1);
    expect(await fixture.session.checkSources()).toEqual(new Map());

    fixture.session.recheckSource('s1');
    expect(await fixture.session.checkSources()).toEqual(new Map([['s1', 'not-owner']]));
    fixture.session.removeSource('s1');
    expect(fixture.session.refusedSources().size).toBe(0);
    expect(fixture.getVideo).toHaveBeenCalledTimes(2);
  });

  it('does not check recordings that were just added', async () => {
    const fixture = openSession(projectWith());
    await fixture.session.checkSources();
    fixture.session.addRecordings([{ source: { ...SOURCE, id: 'new' }, fps: 30 }]);
    await fixture.session.checkSources();
    expect(fixture.getVideo).not.toHaveBeenCalled();
  });

  it('gives the project to the player and selects the first clip', () => {
    const { session, player } = open();
    expect(player.project).toBe(session.project());
    expect(session.selected()?.clip.id).toBe('c1');
    expect(session.duration()).toBe(30);
  });

  it('splits under the playhead, not the selected clip, and selects the second part', () => {
    const { session } = open();
    session.seek(14);
    session.split();
    expect(session.project().clips.map((clip) => [clip.in, clip.out])).toEqual([
      [0, 10],
      [0, 4],
      [4, 10],
      [0, 10],
    ]);
    expect(session.selected()?.index).toBe(2);
    expect(session.announcement()).toBe('Clip split');
  });

  it('cannot split at the edge of a clip', () => {
    const { session } = open();
    session.seek(10);
    expect(session.canSplit()).toBe(false);
    session.split();
    expect(session.project().clips).toHaveLength(3);
    session.seek(10.2);
    expect(session.canSplit()).toBe(true);
  });

  it('duplicates and moves the playhead to the same picture in the copy', () => {
    const { session } = open();
    session.seek(3);
    session.duplicate();
    expect(session.project().clips).toHaveLength(4);
    expect(session.selected()?.index).toBe(1);
    expect(session.player.time()).toBeCloseTo(13);
  });

  it('selects the next clip after deleting, then the last one, then none', () => {
    const { session } = open();
    session.select('c2');
    session.deleteSelected();
    expect(session.selected()?.clip.id).toBe('c3');
    expect(session.announcement()).toBe('Clip deleted. 2 clips left');
    session.deleteSelected();
    expect(session.selected()?.clip.id).toBe('c1');
    session.deleteSelected();
    expect(session.selected()).toBeNull();
    expect(session.announcement()).toBe('Clip deleted. 0 clips left');
  });

  it('moves a clip and says where it is now', () => {
    const { session } = open();
    session.moveSelected(1);
    expect(session.project().clips.map((clip) => clip.id)).toEqual(['c2', 'c1', 'c3']);
    expect(session.announcement()).toBe('Clip moved to place 2 of 3');
  });

  it('makes one undo step of a group', () => {
    const { session } = open();
    for (const out of [9, 8, 7]) session.trimClip('c1', { out }, 'trim');
    session.endGroup();
    expect(session.duration()).toBe(27);
    session.undo();
    expect(session.duration()).toBe(30);
    expect(session.canUndo()).toBe(false);
    session.redo();
    expect(session.duration()).toBe(27);
  });

  it('selects the clip under the playhead when undo removes the selected one', () => {
    const { session } = open();
    session.seek(14);
    session.split();
    session.undo();
    expect(session.selected()?.clip.id).toBe('c2');
  });

  it('adds recordings behind the last clip and shows the first new one', () => {
    const { session } = open(1);
    const source = { ...SOURCE, id: 's2' };
    session.addRecordings([
      { source, fps: 30 },
      { source: SOURCE, fps: 30 },
    ]);
    expect(session.project().clips.map((clip) => clip.sourceId)).toEqual(['s1', 's2', 's1']);
    expect(session.selected()?.index).toBe(1);
    expect(session.player.time()).toBe(10);
    session.undo();
    expect(session.project().clips).toHaveLength(1);
  });

  it('knows the moment of the footage under the playhead', () => {
    const { session } = openSession(projectWith({}, { in: 2, speed: 0.5 }));
    session.select('c2');
    expect(session.playheadInSelected()).toBeNull();
    session.seek(14);
    expect(session.playheadInSelected()).toBeCloseTo(4);
  });

  it('pauses for dialogs and for stepping', () => {
    const { session, player } = open();
    session.togglePlay();
    expect(player.playing()).toBe(true);
    session.openDialog('recordings');
    expect(player.playing()).toBe(false);
    session.togglePlay();
    session.stepFrames(1);
    expect(player.playing()).toBe(false);
    expect(player.time()).toBeCloseTo(1 / 30);
  });

  it('repeats an announcement in a way that is read again', () => {
    const { session } = open();
    session.announce('Clip split');
    session.announce('Clip split');
    expect(session.announcement()).not.toBe('Clip split');
    expect(session.announcement().trim()).toBe('Clip split');
  });

  it('saves and stops the player when it is closed', async () => {
    const { session, player, save } = open();
    session.deleteSelected();
    const project = session.project();
    TestBed.resetTestingModule();
    await Promise.resolve();
    expect(player.destroyed).toBe(true);
    expect(save).toHaveBeenCalledWith(project);
  });
});
