import { TestBed } from '@angular/core/testing';

import { SHORTCUT_LIST } from './player-shortcuts';
import { ShortcutList } from './shortcut-list';

describe('ShortcutList', () => {
  let el: HTMLElement;
  const rows = () => [...el.querySelectorAll<HTMLElement>('dl > div')];

  beforeEach(() => {
    const fixture = TestBed.createComponent(ShortcutList);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('is folded away behind a summary', () => {
    const details = el.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('Keyboard shortcuts');
  });

  it('can be shown flat, without the summary', () => {
    const fixture = TestBed.createComponent(ShortcutList);
    fixture.componentRef.setInput('folded', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('dl > div')).toHaveLength(SHORTCUT_LIST.length);
  });

  it('lists every shortcut with its keys', () => {
    expect(rows()).toHaveLength(SHORTCUT_LIST.length);
    SHORTCUT_LIST.forEach((item, i) => {
      expect(rows()[i].querySelector('dt')?.textContent).toContain(item.text);
      expect(rows()[i].querySelector('kbd')?.textContent).toBe(item.keys);
    });
  });

  it('marks only the speed shortcuts as working with the options open', () => {
    const marked = rows()
      .filter((row) => row.querySelector('dt span')?.textContent === '(Options)')
      .map((row) => row.querySelector('dt')!.textContent!.replace('(Options)', '').trim());
    expect(marked).toEqual(['Slower or faster', 'Normal speed']);
  });

  it('says which keys need the options', () => {
    expect(el.querySelector('details p')?.textContent).toBe(
      'Speed keys work only while Options is open.',
    );
  });

  it('lists the loop keys without the mark', () => {
    const loop = rows().find((row) => row.textContent?.includes('Loop on or off'))!;
    expect(loop.querySelector('dt span')).toBeNull();
    expect(loop.querySelector('kbd')?.textContent).toBe('L');
  });
});
