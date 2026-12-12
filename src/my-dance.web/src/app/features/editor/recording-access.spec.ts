import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';

import { VideosService } from '../../core/api/videos.service';
import { AuthService } from '../../core/auth/auth.service';
import { RecordingAccess } from './recording-access';

describe('RecordingAccess', () => {
  const getVideo = vi.fn();
  const getAccessToken = vi.fn();
  const renewAccessToken = vi.fn();
  let access: RecordingAccess;

  beforeEach(() => {
    getVideo.mockReset();
    getAccessToken.mockReset();
    renewAccessToken.mockReset();
    const streamUrl = (id: string, token?: string) => (token ? `/${id}?token=${token}` : `/${id}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: VideosService, useValue: { getVideo, streamUrl } },
        { provide: AuthService, useValue: { getAccessToken, renewAccessToken } },
      ],
    });
    access = TestBed.inject(RecordingAccess);
  });

  it('uses a new token for each URL, and gives none when the session has expired', async () => {
    getAccessToken.mockReturnValueOnce(of('t1')).mockReturnValueOnce(of('t2'));
    expect(await access.streamUrl('b1')).toBe('/b1?token=t1');
    expect(await access.streamUrl('b1')).toBe('/b1?token=t2');
    getAccessToken.mockReturnValue(of(''));
    await expect(access.streamUrl('b1')).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('puts the token of a stream request in a header', async () => {
    getAccessToken.mockReturnValue(of('t1'));
    expect(await access.streamRequest('b1')).toEqual({
      url: '/b1',
      headers: { Authorization: 'Bearer t1' },
    });
    getAccessToken.mockReturnValue(of(''));
    await expect(access.streamRequest('b1')).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('renews the token once for requests refused together', async () => {
    const renewed = new Subject<string>();
    renewAccessToken.mockReturnValue(renewed);
    const both = Promise.all([access.streamRequest('a', true), access.streamRequest('b', true)]);
    renewed.next('t2');
    renewed.complete();
    const targets = await both;
    expect(targets.map((t) => t.headers['Authorization'])).toEqual(['Bearer t2', 'Bearer t2']);
    expect(renewAccessToken).toHaveBeenCalledTimes(1);
    expect(getAccessToken).not.toHaveBeenCalled();

    renewAccessToken.mockReturnValue(throwError(() => new Error('refresh failed')));
    await expect(access.streamRequest('a', true)).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'not-found'],
    [404, 'not-found'],
    [500, 'network'],
    [0, 'network'],
  ])('explains a refused stream when the recording answers %s', async (status, reason) => {
    getVideo.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
    expect(await access.whyRefused('b1')).toBe(reason);
    await expect(access.getVideo('b1')).rejects.toMatchObject({ code: reason });
  });

  it('does not blame the session or the recording when both are fine', async () => {
    getVideo.mockReturnValue(of({ videoInformation: { blobId: 'b1' } }));
    expect(await access.whyRefused('b1')).toBe('network');
  });
});
