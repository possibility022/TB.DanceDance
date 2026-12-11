import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { VideoInformation } from '../../../../core/api/api-models';
import { GroupsService } from '../../../../core/api/groups.service';
import { VideosService } from '../../../../core/api/videos.service';
import { LoadedRecording, RecordingError, RecordingLoader } from '../recordings/recording-loader';
import { SOURCE, click, settle, stubBrowser } from '../testing/editor-fixture';
import { RecordingPicker } from './recording-picker';

const video = (name: string, patch: VideoInformation = {}): VideoInformation => ({
  blobId: name,
  name,
  converted: true,
  isOwner: true,
  ...patch,
});

const loaded = ({ blobId, name }: VideoInformation): LoadedRecording => ({
  source: { ...SOURCE, id: blobId!, name: name! },
  fps: 30,
});

describe('RecordingPicker', () => {
  const getMyVideos = vi.fn();
  const getGroupVideos = vi.fn();
  const load = vi.fn();
  let fixture: ComponentFixture<RecordingPicker>;
  let el: HTMLElement;
  let added: string[][];
  const closed = vi.fn<() => void>();

  beforeEach(async () => {
    stubBrowser();
    closed.mockReset();
    added = [];
    const mine = [video('One'), video('Two'), video('Later', { converted: false }), video('Three')];
    getMyVideos.mockReset().mockReturnValue(of({ items: mine, totalCount: 4 }));
    const group = [video('Ours'), video('Theirs', { isOwner: false })];
    getGroupVideos.mockReset().mockReturnValue(of({ items: group, totalCount: 2 }));
    load.mockReset().mockImplementation(async (v: VideoInformation) => loaded(v));
    TestBed.configureTestingModule({
      providers: [
        { provide: VideosService, useValue: { getMyVideos } },
        { provide: GroupsService, useValue: { getGroupVideos } },
        { provide: RecordingLoader, useValue: { load } },
      ],
    });
    await create();
  });
  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(RecordingPicker);
    fixture.componentInstance.added.subscribe((r) => added.push(r.map(({ source }) => source.id)));
    fixture.componentInstance.closed.subscribe(closed);
    el = fixture.nativeElement;
    document.body.append(el);
    fixture.detectChanges();
    await settle(fixture);
  }

  const names = () => [...el.querySelectorAll('li .name')].map((n) => n.textContent);
  const choose = (name: string) => {
    [...el.querySelectorAll('li')]
      .find((li) => li.textContent?.includes(name))!
      .querySelector('input')!
      .click();
    fixture.detectChanges();
  };

  it('lists only recordings that can be edited', async () => {
    expect(names()).toEqual(['One', 'Two', 'Three']);
    el.querySelectorAll<HTMLInputElement>('[type=radio]')[1].click();
    await settle(fixture);
    expect(names()).toEqual(['Ours']);
  });

  it('adds them in the order in which they were chosen', async () => {
    choose('Three');
    choose('One');
    choose('Two');
    choose('One');
    expect([...el.querySelectorAll('.order')].map((o) => o.lastChild?.textContent)).toEqual([
      '2',
      '1',
    ]);
    click(el, 'Add 2 recordings');
    await settle(fixture);
    expect(added).toEqual([['Three', 'Two']]);
    expect(closed).toHaveBeenCalled();
  });

  it('adds what can be read and stays open for the rest', async () => {
    load.mockRejectedValueOnce(new RecordingError('unsupported'));
    choose('One');
    choose('Two');
    click(el, 'Add 2 recordings');
    await settle(fixture);
    expect(added).toEqual([['Two']]);
    expect(closed).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('“One”');
    expect(fixture.componentInstance.chosen().map((v) => v.name)).toEqual(['One']);
  });

  it('searches by name', () => {
    const search = el.querySelector<HTMLInputElement>('[type=search]')!;
    search.value = 'tW';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['Two']);
  });

  it('can try again after an error', async () => {
    getMyVideos.mockReturnValueOnce(throwError(() => new Error('boom')));
    fixture.destroy();
    await create();
    expect(names()).toEqual([]);
    click(el, 'Try again');
    await settle(fixture);
    expect(names()).toHaveLength(3);
  });

  it('closes with Escape and gives the focus back', async () => {
    fixture.destroy();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    fixture = TestBed.createComponent(RecordingPicker);
    fixture.componentInstance.closed.subscribe(closed);
    document.body.append(fixture.nativeElement);
    await settle(fixture);
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    expect(dialog.contains(document.activeElement)).toBe(true);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(closed).toHaveBeenCalled();
    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
