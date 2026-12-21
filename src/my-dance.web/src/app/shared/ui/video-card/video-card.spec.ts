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
    expect(meta).toContain('4 June 2026');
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

  describe('More menu', () => {
    const OWNED: VideoInformation = { ...CONVERTED, isOwner: true };
    const ALL = { editable: true, shareable: true, transferable: true, deletable: true };

    async function setupMenu(inputs: Parameters<typeof setup>[1] = ALL) {
      const fixture = await setup(OWNED, inputs);
      document.body.appendChild(fixture.nativeElement);
      const el = fixture.nativeElement as HTMLElement;
      const trigger = () => el.querySelector<HTMLButtonElement>('.video-card__more-trigger')!;
      const menu = () => el.querySelector<HTMLElement>('[role="menu"]')!;
      const items = () => [...menu().querySelectorAll<HTMLElement>('[role="menuitem"]')];
      const open = async () => {
        trigger().click();
        fixture.detectChanges();
        await fixture.whenStable();
      };
      const key = (target: Element, name: string) => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
      };
      return { fixture, el, trigger, menu, items, open, key };
    }

    afterEach(() => document.body.querySelectorAll('app-video-card, div[id^="root"]').forEach((n) => n.remove()));

    it('keeps Watch and Share as buttons and puts Edit, Transfer and Delete in the menu', async () => {
      const { el, trigger, menu, items } = await setupMenu();
      const buttons = [...el.querySelectorAll('.video-card__actions > .button')].map((b) => b.textContent?.trim());
      expect(buttons).toEqual(['Watch', 'Share']);
      expect(trigger().textContent?.trim()).toBe('More');
      expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(trigger().getAttribute('aria-controls')).toBe(menu().id);
      expect(items().map((i) => i.textContent?.trim())).toEqual(['Edit', 'Transfer', 'Delete']);
      expect(menu().querySelector('a.video-card__edit')?.getAttribute('href')).toBe('/editor/new?from=blob1');
      expect(items().every((i) => i.getAttribute('tabindex') === '-1')).toBe(true);
    });

    it('opens on click and focuses the first item', async () => {
      const { el, trigger, items, open } = await setupMenu();
      await open();
      expect(trigger().getAttribute('aria-expanded')).toBe('true');
      expect(el.querySelector('.video-card__more')!.classList).toContain('is-active');
      expect(document.activeElement).toBe(items()[0]);
    });

    it('moves with Arrow Up and Down, round the ends, and Home and End', async () => {
      const { items, open, key } = await setupMenu();
      await open();
      key(items()[0], 'ArrowDown');
      expect(document.activeElement).toBe(items()[1]);
      key(items()[1], 'ArrowDown');
      key(items()[2], 'ArrowDown');
      expect(document.activeElement).toBe(items()[0]);
      key(items()[0], 'ArrowUp');
      expect(document.activeElement).toBe(items()[2]);
      key(items()[2], 'Home');
      expect(document.activeElement).toBe(items()[0]);
      key(items()[0], 'End');
      expect(document.activeElement).toBe(items()[2]);
    });

    it('opens with Arrow Down or Up on the button, at the first or last item', async () => {
      const { fixture, trigger, items, key } = await setupMenu();
      key(trigger(), 'ArrowUp');
      await fixture.whenStable();
      expect(trigger().getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(items()[2]);
    });

    it('closes on Escape and gives the focus back to the button', async () => {
      const { trigger, items, open, key } = await setupMenu();
      await open();
      const event = key(items()[1], 'Escape');
      expect(event.defaultPrevented).toBe(true);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger());
    });

    it('closes on Tab without holding the focus back', async () => {
      const { trigger, items, open, key } = await setupMenu();
      await open();
      const event = key(items()[0], 'Tab');
      expect(event.defaultPrevented).toBe(false);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on a press outside, but not on one inside', async () => {
      const { fixture, trigger, items, open } = await setupMenu();
      await open();
      items()[1].dispatchEvent(new Event('pointerdown', { bubbles: true }));
      fixture.detectChanges();
      expect(trigger().getAttribute('aria-expanded')).toBe('true');
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      fixture.detectChanges();
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('closes when the button is clicked again', async () => {
      const { fixture, trigger, open } = await setupMenu();
      await open();
      trigger().click();
      fixture.detectChanges();
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger());
    });

    it('closes, focuses the button and emits when an item is chosen', async () => {
      const { fixture, trigger, menu, open } = await setupMenu();
      const deleted: VideoInformation[] = [];
      fixture.componentInstance.deleteVideo.subscribe((v) => deleted.push(v));
      await open();
      menu().querySelector<HTMLButtonElement>('.video-card__delete')!.click();
      fixture.detectChanges();
      expect(deleted).toEqual([OWNED]);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger());
    });

    it('lifts the card above its neighbours while open', async () => {
      const { fixture, open } = await setupMenu();
      await open();
      expect((fixture.nativeElement as HTMLElement).classList).toContain('is-menu-open');
    });

    it('shows a single extra action as a button, without a menu', async () => {
      const { el } = await setupMenu({ shareable: true, deletable: true });
      expect(el.querySelector('.video-card__more')).toBeNull();
      const del = el.querySelector('.video-card__delete')!;
      expect(del.classList).toContain('button');
      expect(del.getAttribute('role')).toBeNull();
    });
  
    describe('which actions go in the menu', () => {
      const directButtons = (el: HTMLElement) =>
        [...el.querySelectorAll('.video-card__actions > .button')].map((b) => b.textContent?.trim());
      const menuItems = (el: HTMLElement) =>
        [...el.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.textContent?.trim());

      it.each<[string, VideoInformation, Parameters<typeof setup>[1], string[], string[] | null]>([
        ['the library, processed', OWNED, ALL, ['Watch', 'Share'], ['Edit', 'Transfer', 'Delete']],
        [
          'the library, still processing (no Watch, no Edit)',
          { ...OWNED, converted: false },
          ALL,
          ['Share'],
          ['Transfer', 'Delete'],
        ],
        ['the library, not the owner', { ...CONVERTED, isOwner: false }, ALL, ['Watch', 'Share'], null],
        ['a competition: only Remove', OWNED, { removable: true }, ['Watch', 'Remove'], null],
        ['Edit and Remove', OWNED, { editable: true, removable: true }, ['Watch'], ['Edit', 'Remove']],
        ['Add and Remove', OWNED, { addable: true, removable: true }, ['Watch'], ['Add', 'Remove']],
        [
          'every action',
          OWNED,
          { ...ALL, addable: true, removable: true },
          ['Watch', 'Share'],
          ['Edit', 'Transfer', 'Delete', 'Add', 'Remove'],
        ],
        ['nothing but Watch', OWNED, {}, ['Watch'], null],
      ])('%s', async (_name, video, inputs, buttons, items) => {
        const fixture = await setup(video, inputs);
        const el = fixture.nativeElement as HTMLElement;
        expect(directButtons(el)).toEqual(buttons);
        if (items === null) {
          expect(el.querySelector('.video-card__more')).toBeNull();
          expect(el.querySelector('[role="menuitem"]')).toBeNull();
        } else {
          expect(menuItems(el)).toEqual(items);
        }
      });
    });

    it('ties the menu to its button and every action to the recording', async () => {
      const { el, trigger, menu, items } = await setupMenu();
      expect(trigger().id).toBe('video-card-v1-more-trigger');
      expect(menu().id).toBe('video-card-v1-more');
      expect(menu().getAttribute('aria-labelledby')).toBe(trigger().id);
      expect(el.querySelector('.dropdown-menu')!.getAttribute('role')).toBe('presentation');
      for (const control of [trigger(), ...items()]) {
        expect(control.getAttribute('aria-describedby')).toBe('video-card-v1');
      }
      expect(el.querySelector('#video-card-v1')!.textContent).toContain('Waltz basics');
    });

    it('gives two cards different menu ids', async () => {
      const first = await setupMenu();
      const second = await setup({ ...OWNED, videoId: 'v2', blobId: 'blob2' }, ALL);
      const secondMenu = (second.nativeElement as HTMLElement).querySelector('[role="menu"]')!;
      expect(secondMenu.id).not.toBe(first.menu().id);
    });

    it('closes when Edit is picked, without pulling the focus back to the button', async () => {
      const { fixture, trigger, menu, open } = await setupMenu();
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await open();
      const edit = menu().querySelector<HTMLElement>('.video-card__edit')!;
      edit.click();
      fixture.detectChanges();
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(edit);
    });

    it('emits Transfer once when picked from the menu', async () => {
      const { fixture, menu, open } = await setupMenu();
      const transferred: VideoInformation[] = [];
      const deleted: VideoInformation[] = [];
      fixture.componentInstance.transfer.subscribe((v) => transferred.push(v));
      fixture.componentInstance.deleteVideo.subscribe((v) => deleted.push(v));
      await open();
      menu().querySelector<HTMLButtonElement>('.video-card__transfer')!.click();
      fixture.detectChanges();
      expect(transferred).toEqual([OWNED]);
      expect(deleted).toEqual([]);
    });

    it('keeps its Escape to itself, so a dialog the card sits in stays open', async () => {
      const { items, open, key } = await setupMenu();
      const onDocument = vi.fn();
      document.addEventListener('keydown', onDocument);
      try {
        await open();
        key(items()[0], 'Escape');
        expect(onDocument).not.toHaveBeenCalled();
        // Once closed, Escape is left alone.
        key(items()[0], 'Escape');
        expect(onDocument).toHaveBeenCalledTimes(1);
      } finally {
        document.removeEventListener('keydown', onDocument);
      }
    });

    it('ignores the menu keys while closed', async () => {
      const { trigger, items, key } = await setupMenu();
      for (const name of ['Home', 'End', 'Escape', 'Tab']) {
        const event = key(items()[0], name);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('opens upwards when there is no room below the button, and downwards otherwise', async () => {
      const { fixture, el, trigger, open } = await setupMenu();
      const more = el.querySelector('.video-card__more')!;
      const rect = (top: number) =>
        vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 30 } as DOMRect);
      const height = window.innerHeight;
      rect(height - 40);
      await open();
      expect(more.classList).toContain('is-up');
      trigger().click();
      fixture.detectChanges();
      rect(100);
      await open();
      expect(more.classList).not.toContain('is-up');
    });

    it('listens for presses outside only while open, and stops when the card goes', async () => {
      const add = vi.spyOn(document, 'addEventListener');
      const remove = vi.spyOn(document, 'removeEventListener');
      const { fixture, trigger, open } = await setupMenu();
      const pointer = (calls: unknown[][]) => calls.filter(([type]) => type === 'pointerdown');
      expect(pointer(add.mock.calls)).toHaveLength(0);

      await open();
      expect(pointer(add.mock.calls)).toHaveLength(1);
      trigger().click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(pointer(remove.mock.calls)).toHaveLength(1);
      expect(pointer(remove.mock.calls)[0][1]).toBe(pointer(add.mock.calls)[0][1]);

      await open();
      expect(pointer(add.mock.calls)).toHaveLength(2);
      fixture.destroy();
      expect(pointer(remove.mock.calls)).toHaveLength(2);
      expect(pointer(remove.mock.calls)[1][1]).toBe(pointer(add.mock.calls)[1][1]);
    });
  });
});
