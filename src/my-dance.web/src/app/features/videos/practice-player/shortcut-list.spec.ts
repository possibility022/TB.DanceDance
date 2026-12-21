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
      .filter((row) => row.querySelector('dt span')?.textContent === '(Select part)')
      .map((row) => row.querySelector('dt')!.textContent!.replace('(Select part)', '').trim());
    expect(marked).toEqual(['Slower or faster', 'Normal speed']);
  });

  it('says which keys need the options', () => {
    expect(el.querySelector('details p')?.textContent).toBe(
      'Speed keys work only while Select part is open.',
    );
  });

  it('lists the loop keys without the mark', () => {
    const loop = rows().find((row) => row.textContent?.includes('Loop on or off'))!;
    expect(loop.querySelector('dt span')).toBeNull();
    expect(loop.querySelector('kbd')?.textContent).toBe('L');
  });

  describe('folded or flat', () => {
    const make = (folded?: boolean) => {
      const fixture = TestBed.createComponent(ShortcutList);
      if (folded !== undefined) fixture.componentRef.setInput('folded', folded);
      fixture.detectChanges();
      return fixture;
    };

    it('is folded by default', () => {
      expect(make().nativeElement.querySelector('details.shortcuts')).not.toBeNull();
      expect(make(true).nativeElement.querySelector('details.shortcuts')).not.toBeNull();
    });

    it('is flat with folded off: no details, no summary, the same content', () => {
      const flat = make(false).nativeElement as HTMLElement;
      expect(flat.querySelector('details')).toBeNull();
      expect(flat.querySelector('summary')).toBeNull();
      expect(flat.querySelector('div.shortcuts')).not.toBeNull();
      expect(flat.querySelector('p.title')?.textContent).toBe('Keyboard shortcuts');
      expect(flat.querySelector('p:not(.title)')?.textContent).toBe(
        'Speed keys work only while Select part is open.',
      );
      expect(flat.querySelectorAll('dl > div')).toHaveLength(SHORTCUT_LIST.length);
      expect(flat.querySelectorAll('dt span')).toHaveLength(2);
    });

    it('has the same rows folded and flat', () => {
      const text = (host: HTMLElement) =>
        [...host.querySelectorAll('dl > div')].map((row) => row.textContent?.replace(/\s+/g, ' '));
      expect(text(make(false).nativeElement)).toEqual(text(make(true).nativeElement));
    });

    it('switches while it is shown', () => {
      const fixture = make(true);
      fixture.componentRef.setInput('folded', false);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('details')).toBeNull();
      expect(fixture.nativeElement.querySelectorAll('dl > div')).toHaveLength(SHORTCUT_LIST.length);
      fixture.componentRef.setInput('folded', true);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('details')).not.toBeNull();
      expect(fixture.nativeElement.querySelectorAll('dl > div')).toHaveLength(SHORTCUT_LIST.length);
    });

    it('lists Esc as the way to close the options and the list, without an Options tag', () => {
      const flat = make(false).nativeElement as HTMLElement;
      const row = [...flat.querySelectorAll('dl > div')].find((r) =>
        r.textContent?.includes('Close the options / this list'),
      )!;
      expect(row.querySelector('kbd')!.textContent).toBe('Esc');
      expect(row.querySelector('dt span')).toBeNull();
    });
  });
});
