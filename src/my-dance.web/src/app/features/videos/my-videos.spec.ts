import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { MyVideos } from './my-videos';
import { VideosService } from '../../core/api/videos.service';
import { CompetitionsService } from '../../core/api/competitions.service';
import { SharingService } from '../../core/api/sharing.service';
import { TransfersService } from '../../core/api/transfers.service';
import { PagedResponseOfVideoInformation, VideoInformation } from '../../core/api/api-models';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

async function setup(
  my?: Observable<PagedResponseOfVideoInformation>,
  getMyVideos?: (page: number, pageSize: number) => Observable<PagedResponseOfVideoInformation>,
): Promise<ComponentFixture<MyVideos>> {
  await TestBed.configureTestingModule({
    imports: [MyVideos],
    providers: [
      provideRouter([]),
      {
        provide: VideosService,
        useValue: {
          getMyVideos: getMyVideos ?? (() => my ?? of({ items: [], totalCount: 0 })),
          updateCommentSettings: () => of(void 0),
        },
      },
      {
        provide: CompetitionsService,
        useValue: { getMyCompetitions: () => of({ competitions: [] }) },
      },
      {
        // Injected by the embedded ShareDialog; not exercised while it is closed.
        provide: SharingService,
        useValue: { getMySharedLinks: () => of({ links: [] }) },
      },
      {
        // Injected by the embedded TransferDialog; not exercised while it is closed.
        provide: TransfersService,
        useValue: {
          createTransfer: () => of({ linkId: 't1' }),
          getMyTransfers: () => of({ transfers: [] }),
          revokeTransfer: () => of(void 0),
        },
      },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(MyVideos);
  fixture.detectChanges();
  return fixture;
}

describe('MyVideos', () => {
  it('loads the personal library', async () => {
    const c = (await setup(of({ items: [{ name: 'a' }, { name: 'b' }], totalCount: 2 }))).componentInstance;
    expect(c.loading()).toBe(false);
    expect(c.failed()).toBe(false);
    expect(c.items()).toHaveLength(2);
  });

  it('offers Edit on owned, processed recordings', async () => {
    const items = [
      { videoId: 'v1', blobId: 'b1', converted: true, isOwner: true },
      { videoId: 'v2', blobId: 'b2', converted: true, isOwner: false },
    ];
    const el = (await setup(of({ items, totalCount: 2 }))).nativeElement as HTMLElement;
    const links = [...el.querySelectorAll('.video-card__edit')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/editor/new?from=b1']);
  });

  it('enters the failed state on error', async () => {
    const c = (await setup(throwError(() => new Error('boom')))).componentInstance;
    expect(c.failed()).toBe(true);
    expect(c.loading()).toBe(false);
  });

  it('shows at most the 5 latest competitions', async () => {
    const competitions = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, name: `Comp ${i}` }));
    await TestBed.configureTestingModule({
      imports: [MyVideos],
      providers: [
        provideRouter([]),
        { provide: VideosService, useValue: { getMyVideos: () => of({ items: [], totalCount: 0 }) } },
        { provide: CompetitionsService, useValue: { getMyCompetitions: () => of({ competitions }) } },
        { provide: SharingService, useValue: { getMySharedLinks: () => of({ links: [] }) } },
        {
          provide: TransfersService,
          useValue: {
            createTransfer: () => of({ linkId: 't1' }),
            getMyTransfers: () => of({ transfers: [] }),
            revokeTransfer: () => of(void 0),
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MyVideos);
    fixture.detectChanges();

    expect(fixture.componentInstance.latestCompetitions()).toHaveLength(5);
    expect(fixture.componentInstance.competitionsLoading()).toBe(false);
  });

  it('exposes canLoadMore when there are more items than the first page returned', async () => {
    const c = (await setup(of({ items: [{ name: 'a' }], totalCount: 3 }))).componentInstance;
    expect(c.canLoadMore()).toBe(true);
  });

  it('hides load more once every item has been loaded', async () => {
    const c = (await setup(of({ items: [{ name: 'a' }, { name: 'b' }], totalCount: 2 }))).componentInstance;
    expect(c.canLoadMore()).toBe(false);
  });

  it('loadMore appends the next page and tracks whether more remain', async () => {
    const calls: Array<[number, number]> = [];
    const getMyVideos = (page: number, pageSize: number) => {
      calls.push([page, pageSize]);
      return page === 1
        ? of({ items: [{ name: 'a' }], totalCount: 3, pageNumber: 1, pageSize: 1 })
        : of({ items: [{ name: 'b' }], totalCount: 3, pageNumber: 2, pageSize: 1 });
    };

    const c = (await setup(undefined, getMyVideos)).componentInstance;
    expect(c.canLoadMore()).toBe(true);

    c.loadMore();

    expect(c.items().map((v) => v.name)).toEqual(['a', 'b']);
    expect(c.canLoadMore()).toBe(true);
    expect(c.loadingMore()).toBe(false);
    expect(calls).toEqual([[1, 20], [2, 20]]);
  });

  it('loadMore is a no-op while already loading or when there is nothing more to load', async () => {
    let callCount = 0;
    const getMyVideos = () => {
      callCount++;
      return of({ items: [{ name: 'a' }, { name: 'b' }], totalCount: 2 });
    };

    const c = (await setup(undefined, getMyVideos)).componentInstance;
    expect(callCount).toBe(1);
    expect(c.canLoadMore()).toBe(false);

    c.loadMore();

    expect(callCount).toBe(1);
  });

  it('openShare targets a video and opens the dialog', async () => {
    const c = (await setup()).componentInstance;
    const video: VideoInformation = { videoId: 'v1', name: 'Tango' };

    c.openShare(video);

    expect(c.shareTarget()).toBe(video);
    expect(c.shareOpen()).toBe(true);
  });

  it('closeShare hides the dialog', async () => {
    const c = (await setup()).componentInstance;
    c.openShare({ videoId: 'v1' });
    c.closeShare();
    expect(c.shareOpen()).toBe(false);
  });

  it('openTransfer targets a video and opens the transfer dialog', async () => {
    const c = (await setup()).componentInstance;
    const video: VideoInformation = { videoId: 'v1', name: 'Samba' };

    c.openTransfer(video);

    expect(c.transferTarget()).toBe(video);
    expect(c.transferOpen()).toBe(true);
  });

  it('closeTransfer hides the transfer dialog', async () => {
    const c = (await setup()).componentInstance;
    c.openTransfer({ videoId: 'v1' });
    c.closeTransfer();
    expect(c.transferOpen()).toBe(false);
  });

  describe('delete', () => {
    async function setupForDelete(
      deleteVideo: (videoId: string) => Observable<void>,
      items: VideoInformation[] = [
        { videoId: 'v1', name: 'A' },
        { videoId: 'v2', name: 'B' },
      ],
    ): Promise<{ component: MyVideos; fixture: ComponentFixture<MyVideos> }> {
      await TestBed.configureTestingModule({
        imports: [MyVideos],
        providers: [
          provideRouter([]),
          {
            provide: VideosService,
            useValue: {
              getMyVideos: () =>
                of({
                  items,
                  totalCount: items.length,
                }),
              deleteVideo,
            },
          },
          {
            provide: CompetitionsService,
            useValue: { getMyCompetitions: () => of({ competitions: [] }) },
          },
          { provide: SharingService, useValue: { getMySharedLinks: () => of({ links: [] }) } },
          {
            provide: TransfersService,
            useValue: {
              createTransfer: () => of({ linkId: 't1' }),
              getMyTransfers: () => of({ transfers: [] }),
              revokeTransfer: () => of(void 0),
            },
          },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(MyVideos);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      return { component: fixture.componentInstance, fixture };
    }

    afterEach(() => vi.restoreAllMocks());

    describe('the focus after a delete', () => {
      const owned = (id: string): VideoInformation => ({
        videoId: id,
        blobId: `blob-${id}`,
        name: id,
        converted: true,
        isOwner: true,
      });
      const deleteOf = async (ids: string[], target: string) => {
        const { component, fixture } = await setupForDelete(() => of(void 0), ids.map(owned));
        vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);
        await component.onDelete(owned(target));
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
      };
      const watchOf = (el: HTMLElement, id: string) =>
        el.querySelector(`[id="video-card-${id}"]`)!.closest('app-video-card')!.querySelector('.video-card__watch');

      it('goes to the Watch link of the next card', async () => {
        const el = await deleteOf(['v1', 'v2', 'v3'], 'v2');
        expect(document.activeElement).toBe(watchOf(el, 'v3'));
      });

      it('goes to the card before when the last one is deleted', async () => {
        const el = await deleteOf(['v1', 'v2'], 'v2');
        expect(document.activeElement).toBe(watchOf(el, 'v1'));
      });

      it('goes to the page heading when no card is left', async () => {
        const el = await deleteOf(['v1'], 'v1');
        expect(document.activeElement).toBe(el.querySelector('h1'));
      });
    });

    it('confirms, deletes, and drops the item from the list', async () => {
      const deleteVideo = vi.fn(() => of(void 0));
      const { component } = await setupForDelete(deleteVideo);
      const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);

      await component.onDelete({ videoId: 'v1', name: 'A' });

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ confirmLabel: 'Delete recording', danger: true }),
      );
      expect(deleteVideo).toHaveBeenCalledWith('v1');
      expect(component.items().map((v) => v.videoId)).toEqual(['v2']);
    });

    it('is a no-op when the confirmation is dismissed', async () => {
      const deleteVideo = vi.fn(() => of(void 0));
      const { component } = await setupForDelete(deleteVideo);
      vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

      await component.onDelete({ videoId: 'v1', name: 'A' });

      expect(deleteVideo).not.toHaveBeenCalled();
      expect(component.items().map((v) => v.videoId)).toEqual(['v1', 'v2']);
    });

    it('keeps the item when the delete request fails', async () => {
      const deleteVideo = vi.fn(() => throwError(() => new Error('boom')));
      const { component } = await setupForDelete(deleteVideo);
      vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);

      await component.onDelete({ videoId: 'v1', name: 'A' });

      expect(deleteVideo).toHaveBeenCalledWith('v1');
      expect(component.items().map((v) => v.videoId)).toEqual(['v1', 'v2']);
    });

    describe('with the real confirm dialog', () => {
      const owned = (id: string, converted = true): VideoInformation => ({
        videoId: id,
        blobId: `blob-${id}`,
        name: `Recording ${id}`,
        converted,
        isOwner: true,
      });

      it('asks once and deletes once when Delete is pressed twice before answering', async () => {
        const deleteVideo = vi.fn(() => of(void 0));
        const { component } = await setupForDelete(deleteVideo, [owned('v1'), owned('v2')]);
        const confirm = TestBed.inject(ConfirmService);
        const first = component.onDelete(owned('v1'));
        const second = component.onDelete(owned('v1'));
        expect(confirm.request()?.options.title).toBe('Delete recording?');
        confirm.answer(true);
        await Promise.all([first, second]);
        expect(deleteVideo).toHaveBeenCalledTimes(1);
        expect(component.items().map((v) => v.videoId)).toEqual(['v2']);
      });

      it('does not ask again while the same recording is being deleted', async () => {
        const pending = new Subject<void>();
        const deleteVideo = vi.fn(() => pending.asObservable());
        const { component } = await setupForDelete(deleteVideo, [owned('v1'), owned('v2')]);
        const confirm = TestBed.inject(ConfirmService);
        const first = component.onDelete(owned('v1'));
        confirm.answer(true);
        await first;
        await component.onDelete(owned('v1'));
        expect(confirm.request()).toBeNull();
        expect(deleteVideo).toHaveBeenCalledTimes(1);
        pending.next();
        pending.complete();
        expect(component.items().map((v) => v.videoId)).toEqual(['v2']);
      });

      it('deletes nothing when the user leaves the page while asked', async () => {
        const deleteVideo = vi.fn(() => of(void 0));
        const { component } = await setupForDelete(deleteVideo, [owned('v1')]);
        const answer = component.onDelete(owned('v1'));
        TestBed.inject(ConfirmService).answer(null);
        await answer;
        expect(deleteVideo).not.toHaveBeenCalled();
        expect(component.items()).toHaveLength(1);
      });

      it('deletes from the More menu of a card, naming the recording in the question', async () => {
        const deleteVideo = vi.fn(() => of(void 0));
        const { fixture } = await setupForDelete(deleteVideo, [owned('v1'), owned('v2')]);
        const el = fixture.nativeElement as HTMLElement;
        const card = el.querySelector('[id="video-card-v1"]')!.closest('app-video-card')!;
        card.querySelector<HTMLButtonElement>('.video-card__more-trigger')!.click();
        fixture.detectChanges();
        card.querySelector<HTMLButtonElement>('[role="menuitem"].video-card__delete')!.click();
        fixture.detectChanges();
        const confirm = TestBed.inject(ConfirmService);
        await Promise.resolve();
        const request = confirm.request();
        expect(request?.kind).toBe('confirm');
        expect(request?.kind === 'confirm' && request.options.message).toContain('“Recording v1”');
        confirm.answer(true);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(deleteVideo).toHaveBeenCalledWith('v1');
        expect(el.querySelector('[id="video-card-v1"]')).toBeNull();
      });

      it('puts the focus on the first control of the next card when it has no Watch yet', async () => {
        const { component, fixture } = await setupForDelete(() => of(void 0), [
          owned('v1'),
          owned('v2', false),
        ]);
        const confirm = TestBed.inject(ConfirmService);
        const answer = component.onDelete(owned('v1'));
        confirm.answer(true);
        await answer;
        fixture.detectChanges();
        await fixture.whenStable();
        const next = (fixture.nativeElement as HTMLElement)
          .querySelector('[id="video-card-v2"]')!
          .closest('app-video-card')!;
        expect(next.querySelector('.video-card__watch')).toBeNull();
        expect(document.activeElement).toBe(next.querySelector('.video-card__share'));
      });

      it('leaves the focus alone when the delete fails', async () => {
        const { component, fixture } = await setupForDelete(
          () => throwError(() => new Error('boom')),
          [owned('v1'), owned('v2')],
        );
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        outside.focus();
        const answer = component.onDelete(owned('v1'));
        TestBed.inject(ConfirmService).answer(true);
        await answer;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(document.activeElement).toBe(outside);
        // Free to try again.
        void component.onDelete(owned('v1'));
        expect(TestBed.inject(ConfirmService).request()).not.toBeNull();
        outside.remove();
      });
    });
  });
});
