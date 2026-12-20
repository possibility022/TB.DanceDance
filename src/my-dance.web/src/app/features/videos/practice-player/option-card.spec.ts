import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { OptionCard } from './option-card';

@Component({
  imports: [OptionCard],
  template: `
    <app-option-card title="Speed"><button type="button">Inside</button></app-option-card>
    <app-option-card title="Repeat"><p>Text</p></app-option-card>
  `,
})
class Host {}

describe('OptionCard', () => {
  let el: HTMLElement;
  const cards = () => [...el.querySelectorAll<HTMLElement>('app-option-card')];

  beforeEach(() => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('shows its title as a heading', () => {
    expect(cards().map((c) => c.querySelector('h2')?.textContent?.trim())).toEqual([
      'Speed',
      'Repeat',
    ]);
  });

  it('is a group named by its heading', () => {
    for (const card of cards()) {
      expect(card.getAttribute('role')).toBe('group');
      expect(card.getAttribute('aria-labelledby')).toBe(card.querySelector('h2')!.id);
    }
  });

  it('gives every card its own heading id', () => {
    const ids = cards().map((c) => c.querySelector('h2')!.id);
    expect(ids[0]).toBeTruthy();
    expect(new Set(ids).size).toBe(2);
  });

  it('shows what is put inside it, after the heading', () => {
    expect(cards()[0].querySelector('button')?.textContent).toBe('Inside');
    expect(cards()[0].firstElementChild?.tagName).toBe('H2');
    expect(cards()[1].querySelector('p')?.textContent).toBe('Text');
  });
});
