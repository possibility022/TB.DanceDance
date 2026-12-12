import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DraftStore, DraftSummary } from './draft-store';
import { DraftsPage } from './drafts-page';

const DRAFTS: DraftSummary[] = [
  {
    id: 'd1',
    name: 'Waltz',
    clipCount: 1,
    duration: 63,
    updatedAt: Date.UTC(2026, 5, 4, 12),
    readable: true,
  },
  {
    id: 'd2',
    name: '',
    clipCount: 3,
    duration: 5,
    updatedAt: Date.UTC(2026, 5, 3, 12),
    readable: true,
  },
];

/** Lets the promises of the store finish, then renders. */
async function settle(fixture: ComponentFixture<DraftsPage>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
}

async function setup(store: Partial<DraftStore>): Promise<ComponentFixture<DraftsPage>> {
  TestBed.configureTestingModule({
    imports: [DraftsPage],
    providers: [
      provideRouter([]),
      { provide: DraftStore, useValue: { list: async () => DRAFTS, ...store } },
    ],
  });
  const fixture = TestBed.createComponent(DraftsPage);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  await settle(fixture);
  return fixture;
}

describe('DraftsPage', () => {
  const element = (fixture: ComponentFixture<DraftsPage>) => fixture.nativeElement as HTMLElement;
  const clickDelete = async (fixture: ComponentFixture<DraftsPage>) => {
    element(fixture).querySelector<HTMLButtonElement>('[aria-label="Delete Waltz"]')!.click();
    await settle(fixture);
  };

  afterEach(() => vi.restoreAllMocks());

  it('lists drafts with their details and links', async () => {
    const el = element(await setup({}));
    const items = [...el.querySelectorAll('li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(items[0]).toContain('Waltz 1 clip · 1:03.0 · Last changed 04 June 2026');
    expect(items[1]).toContain('Untitled edit 3 clips · 0:05.0');
    expect(el.querySelector('[aria-label="Open Waltz"]')?.getAttribute('href')).toBe('/editor/d1');
    expect(el.querySelector('a[href="/editor/new"]')?.textContent).toContain('New edit');
    expect(el.textContent).toContain('Edits are stored in this browser only.');
  });

  it('shows progress while loading', async () => {
    const el = element(await setup({ list: () => new Promise(() => undefined) }));
    expect(el.querySelector('progress')).not.toBeNull();
  });

  it('explains the editor when there are no drafts', async () => {
    const el = element(await setup({ list: async () => [] }));
    expect(el.querySelector('li')).toBeNull();
    expect(el.textContent).toContain('save the result as a new recording');
  });

  it('can try again after an error', async () => {
    const list = vi.fn(async () => DRAFTS).mockRejectedValueOnce(new Error('boom'));
    const fixture = await setup({ list });
    expect(element(fixture).querySelector('[role="alert"]')).not.toBeNull();
    element(fixture).querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settle(fixture);
    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(element(fixture).querySelectorAll('li')).toHaveLength(2);
  });

  it('deletes after confirmation and moves the focus to the heading', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const remove = vi.fn(async () => undefined);
    const fixture = await setup({ delete: remove });
    await clickDelete(fixture);
    expect(confirm.mock.calls[0][0]).toContain('“Waltz”');
    expect(remove).toHaveBeenCalledWith('d1');
    expect(element(fixture).querySelectorAll('li')).toHaveLength(1);
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('keeps the draft when the confirmation is dismissed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const remove = vi.fn(async () => undefined);
    const fixture = await setup({ delete: remove });
    await clickDelete(fixture);
    expect(remove).not.toHaveBeenCalled();
    expect(element(fixture).querySelectorAll('li')).toHaveLength(2);
  });

  it('keeps the draft and says so when deleting fails', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await setup({ delete: () => Promise.reject(new Error('boom')) });
    await clickDelete(fixture);
    expect(element(fixture).querySelectorAll('li')).toHaveLength(2);
    expect(element(fixture).querySelector('[role="alert"]')?.textContent).toContain('delete');
  });
});
