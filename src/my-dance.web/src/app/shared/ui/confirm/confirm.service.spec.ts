import { TestBed } from '@angular/core/testing';

import { ConfirmService } from './confirm.service';

describe('ConfirmService', () => {
  let service: ConfirmService;

  beforeEach(() => {
    service = TestBed.inject(ConfirmService);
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
