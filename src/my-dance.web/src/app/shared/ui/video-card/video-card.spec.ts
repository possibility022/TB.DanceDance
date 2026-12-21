import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { VideoCard } from './video-card';
import { VideoInformation } from '../../../core/api/api-models';

const CONVERTED: VideoInformation = {
  videoId: 'v1',
  blobId: 'blob1',
  name: 'Waltz basics',
  recordedDateTime: new Date(2026, 5, 4),
  duration: '3:21',
  converted: true,
};

async function setup(
  video: VideoInformation,
  inputs: Partial<{
    editable: boolean;
    shareable: boolean;
    transferable: boolean;
    deletable: boolean;
    addable: boolean;
    removable: boolean;
    selected: boolean;
    queryParams: Record<string, string>;
    badge: string;
  }> = {},
): Promise<ComponentFixture<VideoCard>> {
  const fixture = TestBed.createComponent(VideoCard);
  fixture.componentRef.setInput('video', video);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  return fixture;
}

describe('VideoCard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VideoCard],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders the name, formatted recorded date, and duration badge', async () => {
    const el = (await setup(CONVERTED)).nativeElement as HTMLElement;
    expect(el.querySelector('h3')?.textContent).toContain('Waltz basics');
    const meta = el.querySelector('p')?.textContent ?? '';
    expect(meta).toContain('04 June 2026');
    expect(meta).not.toContain('3:21');
    expect(el.querySelector('.video-card__duration')?.textContent?.trim()).toBe('3:21');
  });

  it('formats duration once in the preview badge', async () => {
    const el = (await setup({ ...CONVERTED, duration: '00:03:21.0000000' }))
      .nativeElement as HTMLElement;

    expect(el.querySelector('.video-card__duration')?.textContent?.trim()).toBe('3:21');
    expect(el.textContent?.match(/3:21/g)).toHaveLength(1);
  });

  it('formats ISO and seconds durations', async () => {
    const iso = (await setup({ ...CONVERTED, duration: 'PT1H2M3S' })).nativeElement as HTMLElement;
    expect(iso.querySelector('.video-card__duration')?.textContent?.trim()).toBe('1:02:03');

    const seconds = (await setup({ ...CONVERTED, duration: '61' })).nativeElement as HTMLElement;
    expect(seconds.querySelector('.video-card__duration')?.textContent?.trim()).toBe('1:01');
  });

  it('links Watch to the player using the blob id and query params', async () => {
    const el = (await setup(CONVERTED, { queryParams: { groupId: 'g1' } }))
      .nativeElement as HTMLElement;
    const watch = el.querySelector('a.button.is-primary');
    expect(watch?.textContent).toContain('Watch');
    expect(watch?.getAttribute('href')).toBe('/videos/blob1?groupId=g1');
  });

  it('opens the player when the thumbnail is clicked', async () => {
    const fixture = await setup(CONVERTED, { queryParams: { groupId: 'g1' } });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const preview = fixture.nativeElement.querySelector('.video-card__preview') as HTMLElement;

    expect(preview.classList).toContain('is-clickable');
    preview.click();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0].toString()).toBe('/videos/blob1?groupId=g1');
  });

  it('shows a processing tag instead of Watch until the video is converted', async () => {
    const fixture = await setup({ ...CONVERTED, converted: false });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a.button.is-primary')).toBeNull();
    expect(el.textContent).toContain('Processing');

    // The thumbnail must not navigate while the recording is still processing.
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const preview = el.querySelector('.video-card__preview') as HTMLElement;
    expect(preview.classList).not.toContain('is-clickable');
    preview.click();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('hides the Share action by default', async () => {
    const el = (await setup(CONVERTED)).nativeElement as HTMLElement;
    expect(el.querySelector('button')).toBeNull();
  });

  it('emits the video when the Share action is used', async () => {
    const fixture = await setup(CONVERTED, { shareable: true });
    const emitted: VideoInformation[] = [];
    fixture.componentInstance.share.subscribe((v) => emitted.push(v));

    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toContain('Share');
    button.click();

    expect(emitted).toEqual([CONVERTED]);
  });

  it('links Edit to a new edit of this recording', async () => {
    const el = (await setup({ ...CONVERTED, isOwner: true }, { editable: true }))
      .nativeElement as HTMLElement;
    const edit = el.querySelector('.video-card__edit');
    expect(edit?.textContent).toContain('Edit');
    expect(edit?.getAttribute('href')).toBe('/editor/new?from=blob1');
  });

  it.each<[string, VideoInformation, boolean]>([
    ['not editable', { ...CONVERTED, isOwner: true }, false],
    ['not the owner', { ...CONVERTED, isOwner: false }, true],
    ['still processing', { ...CONVERTED, isOwner: true, converted: false }, true],
  ])('hides Edit when %s', async (_, video, editable) => {
    const el = (await setup(video, { editable })).nativeElement as HTMLElement;
    expect(el.querySelector('.video-card__edit')).toBeNull();
  });

  it('shows the Delete action only when deletable and the user owns the video', async () => {
    const notOwner = (await setup({ ...CONVERTED, isOwner: false }, { deletable: true }))
      .nativeElement as HTMLElement;
    expect(notOwner.querySelector('.video-card__delete')).toBeNull();

    const owner = await setup({ ...CONVERTED, isOwner: true }, { deletable: true });
    const button = owner.nativeElement.querySelector('.video-card__delete') as HTMLButtonElement;
    expect(button.textContent).toContain('Delete');

    const emitted: VideoInformation[] = [];
    owner.componentInstance.deleteVideo.subscribe((v) => emitted.push(v));
    button.click();
    expect(emitted).toEqual([{ ...CONVERTED, isOwner: true }]);
  });

  it('hides the Delete action when not deletable even for the owner', async () => {
    const el = (await setup({ ...CONVERTED, isOwner: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.video-card__delete')).toBeNull();
  });

  it('shows the Transfer action only when transferable and the user owns the video', async () => {
    const notOwner = (await setup({ ...CONVERTED, isOwner: false }, { transferable: true }))
      .nativeElement as HTMLElement;
    expect(notOwner.querySelector('.video-card__transfer')).toBeNull();

    const owner = await setup({ ...CONVERTED, isOwner: true }, { transferable: true });
    const button = owner.nativeElement.querySelector('.video-card__transfer') as HTMLButtonElement;
    expect(button.textContent).toContain('Transfer');

    const emitted: VideoInformation[] = [];
    owner.componentInstance.transfer.subscribe((v) => emitted.push(v));
    button.click();
    expect(emitted).toEqual([{ ...CONVERTED, isOwner: true }]);
  });

  it('hides the Transfer action when not transferable even for the owner', async () => {
    const el = (await setup({ ...CONVERTED, isOwner: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.video-card__transfer')).toBeNull();
  });

  it('shows the Add action only when addable and the user owns the video', async () => {
    const notOwner = (await setup({ ...CONVERTED, isOwner: false }, { addable: true }))
      .nativeElement as HTMLElement;
    expect(notOwner.querySelector('.video-card__add')).toBeNull();

    const owner = await setup({ ...CONVERTED, isOwner: true }, { addable: true });
    const button = owner.nativeElement.querySelector('.video-card__add') as HTMLButtonElement;
    expect(button.textContent).toContain('Add');

    const emitted: VideoInformation[] = [];
    owner.componentInstance.add.subscribe((v) => emitted.push(v));
    button.click();
    expect(emitted).toEqual([{ ...CONVERTED, isOwner: true }]);
  });

  it('hides the Add action when not addable even for the owner', async () => {
    const el = (await setup({ ...CONVERTED, isOwner: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.video-card__add')).toBeNull();
  });

  it('shows the Remove action only when removable and the user owns the video', async () => {
    const notOwner = (await setup({ ...CONVERTED, isOwner: false }, { removable: true }))
      .nativeElement as HTMLElement;
    expect(notOwner.querySelector('.video-card__remove')).toBeNull();

    const owner = await setup({ ...CONVERTED, isOwner: true }, { removable: true });
    const button = owner.nativeElement.querySelector('.video-card__remove') as HTMLButtonElement;
    expect(button.textContent).toContain('Remove');

    const emitted: VideoInformation[] = [];
    owner.componentInstance.remove.subscribe((v) => emitted.push(v));
    button.click();
    expect(emitted).toEqual([{ ...CONVERTED, isOwner: true }]);
  });

  it('hides the Remove action when not removable even for the owner', async () => {
    const el = (await setup({ ...CONVERTED, isOwner: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.video-card__remove')).toBeNull();
  });

  it('highlights the card when selected', async () => {
    const el = (await setup(CONVERTED, { selected: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.card')?.classList).toContain('is-selected');
    expect(el.querySelector('.card')?.getAttribute('aria-current')).toBe('true');
  });

  it('renders the badge when provided and omits it when empty', async () => {
    const withBadge = (await setup(CONVERTED, { badge: 'Salsa' })).nativeElement as HTMLElement;
    const tag = withBadge.querySelector('.video-card__badge');
    expect(tag?.textContent?.trim()).toBe('Salsa');

    const withoutBadge = (await setup(CONVERTED)).nativeElement as HTMLElement;
    expect(withoutBadge.querySelector('.video-card__badge')).toBeNull();
  });

  it('assigns badge colors deterministically from the badge text', async () => {
    const first = (await setup(CONVERTED, { badge: 'Salsa' })).nativeElement as HTMLElement;
    const second = (await setup(CONVERTED, { badge: 'Salsa' })).nativeElement as HTMLElement;
    const different = (await setup(CONVERTED, { badge: 'Tango' })).nativeElement as HTMLElement;

    const firstBadge = first.querySelector('.video-card__badge') as HTMLElement;
    const secondBadge = second.querySelector('.video-card__badge') as HTMLElement;
    const differentBadge = different.querySelector('.video-card__badge') as HTMLElement;

    expect(firstBadge.dataset['badgeTone']).toBe(secondBadge.dataset['badgeTone']);
    expect(firstBadge.style.getPropertyValue('--video-card-badge-bg')).toBe(
      secondBadge.style.getPropertyValue('--video-card-badge-bg'),
    );
    expect(firstBadge.dataset['badgeTone']).not.toBe(differentBadge.dataset['badgeTone']);
  });

  it('uses the thumbnail URL from the video information for the preview background', async () => {
    const el = (
      await setup({ ...CONVERTED, thumbnailUrl: 'https://azurite/thumbnails/abc?sv=2024' })
    ).nativeElement as HTMLElement;
    const preview = el.querySelector('.video-card__preview') as HTMLElement;

    expect(preview.classList).toContain('has-thumbnail');
    expect(preview.style.getPropertyValue('--thumb')).toBe(
      'url(https://azurite/thumbnails/abc?sv=2024)',
    );
  });

  it('omits the thumbnail background when no thumbnail URL is present', async () => {
    const el = (await setup({ ...CONVERTED, thumbnailUrl: undefined }))
      .nativeElement as HTMLElement;
    const preview = el.querySelector('.video-card__preview') as HTMLElement;

    expect(preview.classList).not.toContain('has-thumbnail');
    expect(preview.style.getPropertyValue('--thumb')).toBe('');
  });
});
