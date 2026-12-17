import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';

import { AnonymousLinksService } from './anonymous-links.service';
import { ConfigService } from '../config/config.service';

const BASE = 'https://api.test';

describe('AnonymousLinksService', () => {
  let service: AnonymousLinksService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ConfigService,
          useValue: { config: signal({ apiBaseUrl: BASE, authUrl: '', redirectUri: '' }) },
        },
      ],
    });
    service = TestBed.inject(AnonymousLinksService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('create() POSTs the request to the group endpoint', () => {
    const body = { expirationDays: 30, name: 'Parents' };
    service.create('group', 'g1', body).subscribe();
    const req = httpMock.expectOne(`${BASE}/api/groups/g1/anonymous-links`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    req.flush({ id: 'l1', url: 'https://app/view/t' });
  });

  it('create() POSTs to the event endpoint for an event', () => {
    service.create('event', 'e1', { expirationDays: 7 }).subscribe();
    const req = httpMock.expectOne(`${BASE}/api/events/e1/anonymous-links`);
    expect(req.request.method).toBe('POST');
    req.flush({});
  });

  it('list() GETs the links of a group or an event', () => {
    service.list('group', 'g/1').subscribe();
    httpMock.expectOne(`${BASE}/api/groups/g%2F1/anonymous-links`).flush({ links: [] });

    service.list('event', 'e1').subscribe();
    const req = httpMock.expectOne(`${BASE}/api/events/e1/anonymous-links`);
    expect(req.request.method).toBe('GET');
    req.flush({ links: [] });
  });

  it('revoke() DELETEs the link by id', () => {
    service.revoke('l1').subscribe();
    const req = httpMock.expectOne(`${BASE}/api/anonymous-links/l1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });

  it('getInfo() GETs the url-encoded token', () => {
    service.getInfo('a-b_c').subscribe();
    const req = httpMock.expectOne(`${BASE}/api/anonymous-links/view/a-b_c`);
    expect(req.request.method).toBe('GET');
    req.flush({ name: 'Beginners' });
  });

  it('listVideos() GETs a page of the recordings', () => {
    service.listVideos('tok', 2, 24).subscribe();
    const req = httpMock.expectOne((r) => r.url === `${BASE}/api/anonymous-links/view/tok/videos`);
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('pageSize')).toBe('24');
    req.flush({ items: [], totalCount: 0 });
  });

  it('streamUrl() builds the public stream url without any user token', () => {
    const url = service.streamUrl('tok', 'v1');
    expect(url).toBe(`${BASE}/api/anonymous-links/view/tok/videos/v1/stream`);
    expect(url).not.toContain('token=');
  });
});
