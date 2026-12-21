import { provideRouter } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Meta } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';

import { AnonymousView, PAGE_SIZE, formatDuration } from './anonymous-view';
import { AnonymousLinksService } from '../../core/api/anonymous-links.service';
import { AnonymousSharedVideo } from '../../core/api/api-models';

const VIDEOS: AnonymousSharedVideo[] = [
  { videoId: 'v1', name: 'Week 1', duration: '00:03:05', thumbnailUrl: 'https://blob/t1' },
  { videoId: 'v2', name: 'Week 2' },
];

function createFixture(
  overrides: {
    getInfo?: ReturnType<typeof vi.fn>;
    listVideos?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const service = {
    getInfo:
      overrides.getInfo ??
      vi.fn(() => of({ targetType: 'Group', name: 'Beginners', expireAt: new Date('2027-01-14') })),
    listVideos: overrides.listVideos ?? vi.fn(() => of({ items: VIDEOS, totalCount: 2 })),
    streamUrl: vi.fn((token: string, videoId: string) => `https://api/view/${token}/${videoId}`),
  };

  TestBed.configureTestingModule({
    imports: [AnonymousView],
    providers: [provideRouter([]), { provide: AnonymousLinksService, useValue: service }],
  });

  const fixture: ComponentFixture<AnonymousView> = TestBed.createComponent(AnonymousView);
  fixture.componentRef.setInput('token', 'tok');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, service, el, component: fixture.componentInstance };
}

describe('AnonymousView', () => {
  it('loads the target and the first page of recordings', () => {
    const { service, component, el } = createFixture();

    expect(service.getInfo).toHaveBeenCalledWith('tok');
    expect(service.listVideos).toHaveBeenCalledWith('tok', 1, PAGE_SIZE);
    expect(component.loading()).toBe(false);
    expect(el.querySelector('h1')?.textContent).toContain('Beginners');
    expect(el.querySelectorAll('.anonymous-view__item')).toHaveLength(2);
  });

  it('shows thumbnails without leaking the page url to the blob host', () => {
    const { el } = createFixture();

    const img = el.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://blob/t1');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('offers nothing but watching: no comments, sign-in or edit controls', () => {
    const { el } = createFixture();

    expect(el.querySelector('app-comments-section')).toBeNull();
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).not.toMatch(/sign in|log in|comment|edit|delete/i);
  });

  it('plays a recording through the public stream url', () => {
    const { component, fixture, el, service } = createFixture();

    component.play(VIDEOS[1]);
    fixture.detectChanges();

    expect(service.streamUrl).toHaveBeenCalledWith('tok', 'v2');
    expect(el.querySelector('video')?.getAttribute('src')).toBe('https://api/view/tok/v2');
    expect(el.querySelector('#anonymous-view-player-title')?.textContent).toContain('Week 2');
    const current = el.querySelector('[aria-current="true"]');
    expect(current?.textContent).toContain('Week 2');
  });

  it('starts without a player until a recording is chosen', () => {
    const { el } = createFixture();
    expect(el.querySelector('video')).toBeNull();
  });

  it('says the link is unavailable when it is unknown, expired or revoked', () => {
    const notFound = () => throwError(() => new HttpErrorResponse({ status: 404 }));
    const { component, el } = createFixture({
      getInfo: vi.fn(notFound),
      listVideos: vi.fn(notFound),
    });

    expect(component.failure()).toBe('unavailable');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('expired or been revoked');
    expect(el.querySelector('[role="alert"] button')).toBeNull();
  });

  it('asks to retry later when requests are throttled', () => {
    const { component, el } = createFixture({
      listVideos: vi.fn(() => throwError(() => new HttpErrorResponse({ status: 429 }))),
    });

    expect(component.failure()).toBe('throttled');
    expect(el.querySelector('[role="alert"] button')?.textContent).toContain('Try again');
  });

  it('loads more recordings and appends them', () => {
    const listVideos = vi
      .fn()
      .mockReturnValueOnce(of({ items: [VIDEOS[0]], totalCount: 2 }))
      .mockReturnValueOnce(of({ items: [VIDEOS[1]], totalCount: 2 }));
    const { component } = createFixture({ listVideos });

    expect(component.canLoadMore()).toBe(true);
    component.loadMore();

    expect(listVideos).toHaveBeenLastCalledWith('tok', 2, PAGE_SIZE);
    expect(component.videos().map((v) => v.videoId)).toEqual(['v1', 'v2']);
    expect(component.canLoadMore()).toBe(false);
  });

  it('keeps the page out of search engines while it is open', () => {
    const { fixture } = createFixture();
    const meta = TestBed.inject(Meta);
    expect(meta.getTag("name='robots'")?.content).toBe('noindex, nofollow');

    fixture.destroy();

    expect(meta.getTag("name='robots'")).toBeNull();
  });
});

describe('formatDuration', () => {
  it('formats .NET time spans', () => {
    expect(formatDuration('00:03:05')).toBe('3:05');
    expect(formatDuration('00:03:05.1230000')).toBe('3:05');
    expect(formatDuration('01:02:03')).toBe('1:02:03');
    expect(formatDuration('1.00:00:10')).toBe('24:00:10');
  });

  it('is empty without a duration', () => {
    expect(formatDuration(undefined)).toBe('');
  });
});
