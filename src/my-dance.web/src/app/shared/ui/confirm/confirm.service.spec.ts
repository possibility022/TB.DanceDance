import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { ConfirmService } from './confirm.service';

@Component({ template: '' })
class Blank {}

describe('ConfirmService', () => {
  let service: ConfirmService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'other', component: Blank }])],
    });
    service = TestBed.inject(ConfirmService);
  });

  it('cancels the open question when the user leaves the page', async () => {
    const confirm = service.confirm({ title: 'Delete?', message: 'Sure?' });
    await TestBed.inject(Router).navigateByUrl('/other');
    await expect(confirm).resolves.toBe(false);
    expect(service.request()).toBeNull();
    const prompt = service.prompt({ title: 'Rename', label: 'Name' });
    await TestBed.inject(Router).navigateByUrl('/');
    await expect(prompt).resolves.toBeNull();
  });

  it('shows a confirm and resolves true when answered yes', async () => {
    const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
    expect(service.request()?.kind).toBe('confirm');
    service.answer(true);
    await expect(answer).resolves.toBe(true);
    expect(service.request()).toBeNull();
  });

  it('resolves a confirm to false when cancelled', async () => {
    const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
    service.answer(null);
    await expect(answer).resolves.toBe(false);
  });

  it('resolves a prompt to the text, or null when cancelled', async () => {
    const first = service.prompt({ title: 'Rename', label: 'Name' });
    service.answer('New');
    await expect(first).resolves.toBe('New');
    const second = service.prompt({ title: 'Rename', label: 'Name' });
    service.answer(null);
    await expect(second).resolves.toBeNull();
  });

  it('cancels the open question when a new one is asked', async () => {
    const first = service.confirm({ title: 'One', message: '1' });
    const second = service.confirm({ title: 'Two', message: '2' });
    await expect(first).resolves.toBe(false);
    expect(service.request()?.options.title).toBe('Two');
    service.answer(true);
    await expect(second).resolves.toBe(true);
  });

  it('ignores an answer when nothing is open', () => {
    expect(() => service.answer(true)).not.toThrow();
  });

  it('cancels an open prompt with null when a confirm replaces it, and the other way round', async () => {
    const prompt = service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
    const confirm = service.confirm({ title: 'Delete?', message: 'Sure?' });
    await expect(prompt).resolves.toBeNull();
    expect(service.request()?.kind).toBe('confirm');
    void service.prompt({ title: 'Rename', label: 'Name' });
    await expect(confirm).resolves.toBe(false);
    expect(service.request()?.kind).toBe('prompt');
  });

  it('answers each question once: a late second answer does not reach the next one', async () => {
    const first = service.confirm({ title: 'One', message: '1' });
    service.answer(true);
    service.answer(false);
    await expect(first).resolves.toBe(true);
    const second = service.confirm({ title: 'Two', message: '2' });
    expect(service.request()?.options.title).toBe('Two');
    service.answer(true);
    await expect(second).resolves.toBe(true);
  });

  it('only takes yes for a confirm and text for a prompt', async () => {
    const confirm = service.confirm({ title: 'Delete?', message: 'Sure?' });
    service.answer('yes');
    await expect(confirm).resolves.toBe(false);
    const prompt = service.prompt({ title: 'Rename', label: 'Name' });
    service.answer(true);
    await expect(prompt).resolves.toBeNull();
  });

  it('keeps a question asked after leaving the page open', async () => {
    await TestBed.inject(Router).navigateByUrl('/other');
    const done = vi.fn();
    void service.confirm({ title: 'Delete?', message: 'Sure?' }).then(done);
    await Promise.resolve();
    expect(service.request()?.options.title).toBe('Delete?');
    expect(done).not.toHaveBeenCalled();
  });
});
