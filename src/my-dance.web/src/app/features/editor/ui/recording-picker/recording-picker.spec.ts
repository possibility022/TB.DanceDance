import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { AccessService } from '../../../../core/api/access.service';
import { VideoInformation } from '../../../../core/api/api-models';
import { EventsService } from '../../../../core/api/events.service';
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
  const getVideosForGroup = vi.fn();
  const getEventVideos = vi.fn();
  const getMyAccess = vi.fn();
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
    getVideosForGroup.mockReset().mockReturnValue(of({ items: group, totalCount: 2 }));
    const event = [video('Someone’s', { isOwner: false })];
    getEventVideos.mockReset().mockReturnValue(of({ items: event, totalCount: 1 }));
    const assigned = {
      groups: [{ id: 'g1', name: 'Salsa' }],
      events: [{ id: 'e1', name: 'Gala' }],
    };
    getMyAccess.mockReset().mockReturnValue(of({ assigned }));
    load.mockReset().mockImplementation(async (v: VideoInformation) => loaded(v));
    TestBed.configureTestingModule({
      providers: [
        { provide: VideosService, useValue: { getMyVideos } },
        { provide: GroupsService, useValue: { getVideosForGroup } },
        { provide: EventsService, useValue: { getEventVideos } },
        { provide: AccessService, useValue: { getMyAccess } },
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

  const show = async (label: string) => {
    const select = el.querySelector('select')!;
    select.selectedIndex = [...select.options].findIndex((o) => o.text === label);
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
  };

  it('lists only recordings that can be edited, from each place', async () => {
    expect(names()).toEqual(['One', 'Two', 'Three']);
    await show('Group: Salsa');
    expect(names()).toEqual(['Ours']);
    expect(getVideosForGroup).toHaveBeenCalledWith('g1', 1, expect.any(Number));
    getEventVideos.mockReturnValue(of({ items: [video('Show')], totalCount: 1 }));
    await show('Event: Gala');
    expect(names()).toEqual(['Show']);
    expect(getEventVideos).toHaveBeenCalledWith('e1', 1, expect.any(Number));
    await show('Private library');
    expect(names()).toEqual(['One', 'Two', 'Three']);
    expect(getMyVideos).toHaveBeenCalledTimes(1);
  });

  it('says so when nothing in a place belongs to the user', async () => {
    await show('Event: Gala');
    expect(names()).toEqual([]);
    expect(el.querySelector('.empty')?.textContent).toContain('nothing to edit in “Event: Gala”');
  });

  it('offers the private library when the places cannot be loaded', async () => {
    getMyAccess.mockReturnValue(throwError(() => new Error('boom')));
    fixture.destroy();
    await create();
    expect(el.textContent).toContain('Your groups and events couldn’t be loaded.');
    expect(names()).toHaveLength(3);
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
    click(el, 'Done');
    expect(closed).toHaveBeenCalled();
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
