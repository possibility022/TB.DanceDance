import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { EmptyState } from './empty-state';

@Component({
  imports: [EmptyState],
  template: `
    <app-empty-state heading="No edits yet" message="Start one from a recording.">
      <a class="button" href="/new">New edit</a>
    </app-empty-state>
  `,
})
class Host {}

describe('EmptyState', () => {
  it('shows the heading, the message and the projected next step', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.title')?.textContent?.trim()).toBe('No edits yet');
    expect(el.textContent).toContain('Start one from a recording.');
    expect(el.querySelector('a.button')?.getAttribute('href')).toBe('/new');
  });

  it('uses no heading element, so the page heading order stays intact', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull();
  });
});
