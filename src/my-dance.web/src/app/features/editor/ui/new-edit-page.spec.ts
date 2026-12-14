import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { GroupsService } from '../../../core/api/groups.service';
import { VideosService } from '../../../core/api/videos.service';
import { AuthService } from '../../../core/auth/auth.service';
import { DraftError } from '../drafts/draft-database';
import { DraftStore } from '../drafts/draft-store';
import { NewEditPage } from './new-edit-page';
import { RecordingError, RecordingLoader } from './recordings/recording-loader';
import { SOURCE, settle, stubBrowser } from './testing/editor-fixture';

describe('NewEditPage', () => {
  const loadById = vi.fn();
  const save = vi.fn();
  let navigate: ReturnType<typeof vi.spyOn>;
  let fixture: ComponentFixture<NewEditPage>;
  let el: HTMLElement;

  async function open(from?: string): Promise<void> {
    stubBrowser();
    const empty = () => of({ items: [], totalCount: 0 });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: RecordingLoader, useValue: { loadById } },
        { provide: DraftStore, useValue: { save } },
        { provide: AuthService, useValue: { login: vi.fn() } },
        { provide: VideosService, useValue: { getMyVideos: empty } },
        { provide: GroupsService, useValue: { getGroupVideos: empty } },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(NewEditPage);
    fixture.componentRef.setInput('from', from);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await settle(fixture);
  }

  beforeEach(() => {
    loadById.mockReset().mockResolvedValue({ source: SOURCE, fps: 60 });
    save.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  it('makes a draft of the recording and replaces itself with the editor', async () => {
    await open('b1');
    const project = save.mock.calls[0][0];
    expect(project).toMatchObject({ name: 'Waltz', output: { quality: 1080, fps: 60 } });
    expect(project.clips).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith(['/editor', project.id], { replaceUrl: true });
  });

  it('says why a recording cannot be edited', async () => {
    loadById.mockRejectedValue(new RecordingError('not-owner'));
    await open('b1');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Only the owner');
    expect(save).not.toHaveBeenCalled();
  });

  it('says that the edit cannot be stored', async () => {
    save.mockRejectedValue(new DraftError('full'));
    await open('b1');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('no space left');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('ignores a recording that was asked for before the newest one', async () => {
    let finishFirst!: () => void;
    loadById.mockImplementationOnce(
      () => new Promise((resolve) => (finishFirst = () => resolve({ source: SOURCE, fps: 30 }))),
    );
    await open('old');
    loadById.mockImplementationOnce(() => new Promise(() => undefined));
    fixture.componentRef.setInput('from', 'new');
    fixture.detectChanges();
    await settle(fixture);
    finishFirst();
    await settle(fixture);
    expect(save).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Opening the recording');
  });

  it('does not show the problem of a load that was replaced', async () => {
    let failFirst!: () => void;
    loadById.mockImplementationOnce(
      () => new Promise((_, reject) => (failFirst = () => reject(new RecordingError('not-owner')))),
    );
    await open('old');
    fixture.componentRef.setInput('from', 'new');
    fixture.detectChanges();
    await settle(fixture);
    failFirst();
    await settle(fixture);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('makes the draft of chosen recordings only when the picker closes', async () => {
    await open();
    const page = fixture.componentInstance;
    page.collect([{ source: SOURCE, fps: 30 }]);
    await settle(fixture);
    expect(save).not.toHaveBeenCalled();
    page.onPickerClosed();
    await settle(fixture);
    expect(save.mock.calls[0][0].clips).toHaveLength(1);
    expect(save.mock.calls[0][1]).toEqual({ create: true });
    expect(navigate).toHaveBeenCalled();
  });

  it('lets the user choose when there is no recording yet', async () => {
    await open();
    expect(el.querySelector('dialog')).not.toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
