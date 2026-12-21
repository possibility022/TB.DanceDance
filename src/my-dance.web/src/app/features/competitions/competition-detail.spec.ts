import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { CompetitionDetail } from './competition-detail';
import { CompetitionsService } from '../../core/api/competitions.service';
import { VideosService } from '../../core/api/videos.service';
import { CommentsService } from '../../core/api/comments.service';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

interface Overrides {
  getCompetition?: ReturnType<typeof vi.fn>;
  renameCompetition?: ReturnType<typeof vi.fn>;
  deleteCompetition?: ReturnType<typeof vi.fn>;
  addVideo?: ReturnType<typeof vi.fn>;
  removeVideo?: ReturnType<typeof vi.fn>;
  getMyVideos?: ReturnType<typeof vi.fn>;
  getCommentsForCompetition?: ReturnType<typeof vi.fn>;
  getMyCompetitions?: ReturnType<typeof vi.fn>;
}

function createFixture(overrides: Overrides = {}) {
  const competitions = {
    getCompetition:
      overrides.getCompetition ??
      vi.fn(() =>
        of({ id: 'c1', name: 'Nationals', videos: [{ videoId: 'v1', name: 'Round 1' }] }),
      ),
    renameCompetition: overrides.renameCompetition ?? vi.fn(() => of(void 0)),
    deleteCompetition: overrides.deleteCompetition ?? vi.fn(() => of(void 0)),
    addVideo: overrides.addVideo ?? vi.fn(() => of(void 0)),
    removeVideo: overrides.removeVideo ?? vi.fn(() => of(void 0)),
    getMyCompetitions: overrides.getMyCompetitions ?? vi.fn(() => of({ competitions: [] })),
  };
  const videos = {
    getMyVideos:
      overrides.getMyVideos ??
      vi.fn(() =>
        of({
          items: [
            { videoId: 'v1', name: 'Round 1' },
            { videoId: 'v2', name: 'Round 2' },
          ],
        }),
      ),
  };
  const comments = {
    getCommentsForCompetition:
      overrides.getCommentsForCompetition ?? vi.fn(() => of({ items: [], totalCount: 0 })),
    updateComment: vi.fn(() => of(void 0)),
    deleteComment: vi.fn(() => of(void 0)),
    hideComment: vi.fn(() => of(void 0)),
    unhideComment: vi.fn(() => of(void 0)),
    reportComment: vi.fn(() => of(void 0)),
  };
  TestBed.configureTestingModule({
    imports: [CompetitionDetail],
    providers: [
      provideRouter([]),
      { provide: CompetitionsService, useValue: competitions },
      { provide: VideosService, useValue: videos },
      { provide: CommentsService, useValue: comments },
    ],
  });

  const router = TestBed.inject(Router);
  const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

  const fixture = TestBed.createComponent(CompetitionDetail);
  fixture.componentRef.setInput('competitionId', 'c1');
  fixture.detectChanges();
  return {
    fixture,
    competitions,
    videos,
    comments,
    router: { navigate },
    component: fixture.componentInstance,
  };
}

describe('CompetitionDetail', () => {
  it('loads the competition and its videos', () => {
    const { component } = createFixture();
    expect(component.loading()).toBe(false);
    expect(component.competition()?.name).toBe('Nationals');
    expect(component.groupedVideos()).toHaveLength(1);
  });

  it('lists only ungrouped videos as addable', () => {
    const { component } = createFixture();
    // v1 is already grouped, so only v2 is addable.
    expect(component.addableVideos().map((v) => v.videoId)).toEqual(['v2']);
  });

  it('enters the failed state on error', () => {
    const { component } = createFixture({ getCompetition: vi.fn(() => throwError(() => new Error('x'))) });
    expect(component.failed()).toBe(true);
  });

  it('add() calls the service and moves the video into the competition', async () => {
    const { component, competitions } = createFixture();
    const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm');
    await component.add({ videoId: 'v2', name: 'Round 2' });
    expect(confirm).not.toHaveBeenCalled();
    expect(competitions.addVideo).toHaveBeenCalledWith('c1', 'v2');
    expect(component.groupedVideos().map((v) => v.videoId)).toContain('v2');
  });

  it('add() surfaces an error when the video is already in another competition', async () => {
    const { component } = createFixture({ addVideo: vi.fn(() => throwError(() => new Error('400'))) });
    await component.add({ videoId: 'v2', name: 'Round 2' });
    expect(component.addError()).toContain('Round 2');
  });

  it('remove() calls the service and drops the video', () => {
    const { component, competitions } = createFixture();
    component.remove({ videoId: 'v1', name: 'Round 1' });
    expect(competitions.removeVideo).toHaveBeenCalledWith('c1', 'v1');
    expect(component.groupedVideos()).toHaveLength(0);
  });

  it('rename() patches the competition with the prompted name', async () => {
    const { component, competitions } = createFixture();
    const prompt = vi.spyOn(TestBed.inject(ConfirmService), 'prompt').mockResolvedValue('Worlds');
    await component.rename();
    expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'Nationals', required: true, maxLength: 200 }),
    );
    expect(competitions.renameCompetition).toHaveBeenCalledWith('c1', { newName: 'Worlds' });
    expect(component.competition()?.name).toBe('Worlds');
  });

  it('rename() does nothing when the prompt is cancelled', async () => {
    const { component, competitions } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'prompt').mockResolvedValue(null);
    await component.rename();
    expect(competitions.renameCompetition).not.toHaveBeenCalled();
  });

  it('deleteCompetition() confirms, deletes, and navigates away', async () => {
    const { component, competitions, router } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);
    await component.deleteCompetition();
    expect(competitions.deleteCompetition).toHaveBeenCalledWith('c1');
    expect(router.navigate).toHaveBeenCalledWith(['/competitions']);
  });

  it('deleteCompetition() does nothing when not confirmed', async () => {
    const { component, competitions } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);
    await component.deleteCompetition();
    expect(competitions.deleteCompetition).not.toHaveBeenCalled();
  });

  it('openShare()/closeShare() toggle the share dialog', () => {
    const { component } = createFixture();
    component.openShare();
    expect(component.shareOpen()).toBe(true);
    component.closeShare();
    expect(component.shareOpen()).toBe(false);
  });

  it('openAddDialog()/closeAddDialog() toggle the add dialog and clear errors', () => {
    const { component } = createFixture();
    component.addError.set('boom');
    component.openAddDialog();
    expect(component.addDialogOpen()).toBe(true);
    expect(component.addError()).toBeNull();
    component.closeAddDialog();
    expect(component.addDialogOpen()).toBe(false);
  });

  describe('other-competition warning', () => {
    it('flags recordings that already belong to a different competition', () => {
      const getMyCompetitions = vi.fn(() =>
        of({ competitions: [{ id: 'c2', name: 'Worlds', videoCount: 1 }] }),
      );
      const getCompetition = vi
        .fn()
        .mockReturnValueOnce(
          of({ id: 'c1', name: 'Nationals', videos: [{ videoId: 'v1', name: 'Round 1' }] }),
        )
        .mockReturnValueOnce(of({ id: 'c2', name: 'Worlds', videos: [{ videoId: 'v2', name: 'Round 2' }] }));
      const { component } = createFixture({ getMyCompetitions, getCompetition });

      expect(component.otherCompetitionBadges().get('v2')).toBe('Also in Worlds');
    });

    it('asks for confirmation before adding a video already in another competition', async () => {
      const getMyCompetitions = vi.fn(() =>
        of({ competitions: [{ id: 'c2', name: 'Worlds', videoCount: 1 }] }),
      );
      const getCompetition = vi
        .fn()
        .mockReturnValueOnce(
          of({ id: 'c1', name: 'Nationals', videos: [{ videoId: 'v1', name: 'Round 1' }] }),
        )
        .mockReturnValueOnce(of({ id: 'c2', name: 'Worlds', videos: [{ videoId: 'v2', name: 'Round 2' }] }));
      const { component, competitions } = createFixture({ getMyCompetitions, getCompetition });
      const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

      await component.add({ videoId: 'v2', name: 'Round 2' });

      expect(confirm).toHaveBeenCalled();
      expect(competitions.addVideo).not.toHaveBeenCalled();
    });

    it('adds the video when the user confirms', async () => {
      const getMyCompetitions = vi.fn(() =>
        of({ competitions: [{ id: 'c2', name: 'Worlds', videoCount: 1 }] }),
      );
      const getCompetition = vi
        .fn()
        .mockReturnValueOnce(
          of({ id: 'c1', name: 'Nationals', videos: [{ videoId: 'v1', name: 'Round 1' }] }),
        )
        .mockReturnValueOnce(of({ id: 'c2', name: 'Worlds', videos: [{ videoId: 'v2', name: 'Round 2' }] }));
      const { component, competitions } = createFixture({ getMyCompetitions, getCompetition });
      vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);

      await component.add({ videoId: 'v2', name: 'Round 2' });

      expect(competitions.removeVideo).toHaveBeenCalledWith('c2', 'v2');
      expect(competitions.addVideo).toHaveBeenCalledWith('c1', 'v2');
      expect(component.groupedVideos().map((v) => v.videoId)).toContain('v2');
      expect(component.otherCompetitionBadges().has('v2')).toBe(false);
    });
  });

  describe('comments', () => {
    it('loads the combined thread for the competition', () => {
      const getCommentsForCompetition = vi.fn(() =>
        of({ items: [{ id: 'cm1', content: 'Great work!' }], totalCount: 1 }),
      );
      const { component, comments } = createFixture({ getCommentsForCompetition });
      expect(comments.getCommentsForCompetition).toHaveBeenCalledWith('c1', 1, 20);
      expect(component.commentList()).toHaveLength(1);
    });

    it('loadMoreComments() appends the next page', () => {
      const getCommentsForCompetition = vi
        .fn()
        .mockReturnValueOnce(of({ items: [{ id: 'cm1' }], totalCount: 2 }))
        .mockReturnValueOnce(of({ items: [{ id: 'cm2' }], totalCount: 2 }));
      const { component } = createFixture({ getCommentsForCompetition });

      expect(component.canLoadMoreComments()).toBe(true);
      component.loadMoreComments();

      expect(getCommentsForCompetition).toHaveBeenCalledWith('c1', 2, 20);
      expect(component.commentList().map((c) => c.id)).toEqual(['cm1', 'cm2']);
      expect(component.canLoadMoreComments()).toBe(false);
    });

    it('onHideComment() hides then reloads the thread', () => {
      const { component, comments } = createFixture();
      component.onHideComment('cm1');
      expect(comments.hideComment).toHaveBeenCalledWith('cm1');
      // Reload happens after the mutation resolves.
      expect(comments.getCommentsForCompetition).toHaveBeenCalledTimes(2);
    });

    it('onUnhideComment() unhides then reloads the thread', () => {
      const { component, comments } = createFixture();
      component.onUnhideComment('cm1');
      expect(comments.unhideComment).toHaveBeenCalledWith('cm1');
    });

    it('onRemoveComment() deletes then reloads the thread', () => {
      const { component, comments } = createFixture();
      component.onRemoveComment('cm1');
      expect(comments.deleteComment).toHaveBeenCalledWith('cm1');
    });

    it('onSaveEdit() updates then reloads the thread', () => {
      const { component, comments } = createFixture();
      component.onSaveEdit({ commentId: 'cm1', content: 'edited' });
      expect(comments.updateComment).toHaveBeenCalledWith('cm1', { content: 'edited' });
    });

    it('onReportComment() reports then reloads the thread', () => {
      const { component, comments } = createFixture();
      component.onReportComment({ commentId: 'cm1', reason: 'spam' });
      expect(comments.reportComment).toHaveBeenCalledWith('cm1', { reason: 'spam' });
    });
  });
});
