import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { VideosService } from '../../core/api/videos.service';
import { AuthService } from '../../core/auth/auth.service';
import { RecordingAccess } from './recording-access';

describe('RecordingAccess', () => {
  const getVideo = vi.fn();
  const getAccessToken = vi.fn();
  let access: RecordingAccess;

  beforeEach(() => {
    getVideo.mockReset();
    getAccessToken.mockReset();
    const streamUrl = (id: string, token: string) => `/${id}?token=${token}`;
    TestBed.configureTestingModule({
      providers: [
        { provide: VideosService, useValue: { getVideo, streamUrl } },
        { provide: AuthService, useValue: { getAccessToken } },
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
