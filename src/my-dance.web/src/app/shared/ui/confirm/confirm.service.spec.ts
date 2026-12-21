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
});
