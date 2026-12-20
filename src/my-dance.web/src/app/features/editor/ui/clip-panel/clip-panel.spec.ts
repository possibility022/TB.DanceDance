import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EditorProject } from '../../model/project';
import { SessionFixture, click, openSession, projectWith } from '../testing/editor-fixture';
import { ClipPanel } from './clip-panel';

describe('ClipPanel', () => {
  let opened: SessionFixture;
  let fixture: ComponentFixture<ClipPanel>;
  let el: HTMLElement;

  const open = (project: EditorProject) => {
    opened = openSession(project);
    fixture = TestBed.createComponent(ClipPanel);
    el = fixture.nativeElement;
    document.body.append(el);
    fixture.detectChanges();
  };
  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  const clip = () => opened.session.selected()!.clip;
  const choose = (label: string) => {
    [...el.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!.click();
    fixture.detectChanges();
  };
  const control = (label: string) => {
    const id = [...el.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!;
    return el.querySelector<HTMLInputElement>(`#${id.htmlFor}`)!;
  };
  const input = (field: HTMLInputElement | HTMLTextAreaElement, value: string, done = true) => {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    if (done) field.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  it('changes speed by button and by number, within the limits', () => {
    open(projectWith({}));
    choose('0.5x');
    expect(clip().speed).toBe(0.5);
    const field = control('Exact speed');
    input(field, '0.85');
    expect(clip().speed).toBe(0.85);
    input(field, '9');
    expect(clip().speed).toBe(2);
    expect(field.value).toBe('2');
    input(field, '');
    expect(clip().speed).toBe(2);
    expect(field.value).toBe('2');
  });

  it('mirrors', () => {
    open(projectWith({}));
    el.querySelector<HTMLInputElement>('[role=switch]')!.click();
    expect(clip().mirrored).toBe(true);
  });

  it('trims to the playhead and stays on the same picture', () => {
    open(projectWith({}, {}));
    opened.session.select('c2');
    opened.session.seek(14);
    fixture.detectChanges();
    click(el, 'Start at playhead');
    expect(clip().in).toBeCloseTo(4);
    expect(opened.player.time()).toBe(10);
    fixture.detectChanges();
    opened.session.seek(12);
    fixture.detectChanges();
    click(el, 'End at playhead');
    expect(clip()).toMatchObject({ in: 4, out: 6 });
  });

  it('still shows the playhead buttons of the trim fields', () => {
    open(projectWith({}));
    const names = [...el.querySelectorAll('app-time-field button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(names).toEqual(['Start at playhead', 'End at playhead']);
  });

  it('makes one undo step of a slider drag', () => {
    open(projectWith({}));
    const volume = control('Volume');
    for (const value of ['80', '60', '40']) input(volume, value, false);
    volume.dispatchEvent(new Event('change'));
    expect(clip().volume).toBeCloseTo(0.4);
    opened.session.undo();
    expect(clip().volume).toBe(1);
  });

  // Dragging back to where it started fires no `change`.
  it('ends the undo step when a drag ends without a change', () => {
    open(projectWith({}, {}));
    const volume = control('Volume');
    input(volume, '50', false);
    input(volume, '100', false);
    volume.dispatchEvent(new Event('pointerup'));
    input(volume, '30', false);
    volume.dispatchEvent(new Event('change'));
    opened.session.undo();
    expect(clip().volume).toBe(1);
    expect(opened.session.canUndo()).toBe(true);
  });

  it('keeps slider changes of different clips apart', () => {
    open(projectWith({}, {}));
    const [first, second] = opened.session.project().clips;
    opened.session.updateClip(first.id, { volume: 0.5 }, 'volume');
    opened.session.updateClip(second.id, { volume: 0.2 }, 'volume');
    opened.session.undo();
    expect(opened.session.project().clips.map((c) => c.volume)).toEqual([0.5, 1]);
  });

  it('offers the position only when zoomed in, and resets', () => {
    open(projectWith({}));
    expect(el.textContent).not.toContain('Left or right');
    input(control('Zoom'), '2');
    input(control('Left or right'), '-0.5');
    click(el, 'Rotate 90°');
    expect(clip()).toMatchObject({ zoom: 2, panX: -0.5, rotation: 90 });
    fixture.detectChanges();
    click(el, 'Reset');
    expect(clip()).toMatchObject({ zoom: 1, panX: 0, rotation: 0 });
  });

  it('adds a caption of three seconds at the playhead and opens it', () => {
    open(projectWith({ speed: 0.5 }));
    opened.session.seek(4);
    click(el, 'Add caption');
    fixture.detectChanges();
    expect(clip().captions[0]).toMatchObject({ start: 2, end: 3.5, position: 'bottom' });
    const text = el.querySelector('textarea')!;
    expect(document.activeElement).toBe(text);
    input(text, 'Pro', false);
    input(text, 'Promenada');
    expect(clip().captions[0].text).toBe('Promenada');
    opened.session.undo();
    expect(clip().captions[0].text).toBe('New caption');
    choose('Top');
    expect(clip().captions[0].position).toBe('top');
    click(el, 'Delete caption');
    expect(clip().captions).toEqual([]);
  });

  it('starts a caption earlier at the very end of a clip', () => {
    open(projectWith({}));
    opened.session.seek(10);
    click(el, 'Add caption');
    expect(clip().captions[0]).toMatchObject({ start: 9, end: 10 });
  });

  it('shows the format of the whole video when no clip is selected', () => {
    open(projectWith({}));
    click(el, 'Video format');
    fixture.detectChanges();
    expect(el.querySelector('h2')?.textContent).toBe('Video format');
    choose('9:16');
    choose('1080p');
    expect(opened.session.project().output).toEqual({ aspect: '9:16', quality: 1080, fps: 30 });
  });
});
