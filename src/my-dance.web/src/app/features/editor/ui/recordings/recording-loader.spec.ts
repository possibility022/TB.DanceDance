import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { VideoInformation } from '../../../../core/api/api-models';
import { VideosService } from '../../../../core/api/videos.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { tinyWebm } from '../../media/webm-fixture';
import { RecordingLoader, nameWithoutExtension } from './recording-loader';

const VIDEO: VideoInformation = { blobId: 'b1', name: 'Waltz.mp4', converted: true, isOwner: true };

describe('RecordingLoader', () => {
  const getVideo = vi.fn();
  const getAccessToken = vi.fn();
  const renewAccessToken = vi.fn();
  let loader: RecordingLoader;

  beforeEach(() => {
    getVideo.mockReset();
    getAccessToken.mockReset().mockReturnValue(of('token'));
    renewAccessToken.mockReset().mockReturnValue(of('renewed'));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: VideosService,
          useValue: { getVideo, streamUrl: (id: string) => `/${id}` },
        },
        { provide: AuthService, useValue: { getAccessToken, renewAccessToken } },
      ],
    });
    loader = TestBed.inject(RecordingLoader);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [{ isOwner: false }, 'not-owner'],
    [{ converted: false }, 'not-ready'],
  ])('refuses a recording with %o', async (patch, problem) => {
    getVideo.mockReturnValue(of({ videoInformation: { ...VIDEO, ...patch } }));
    await expect(loader.loadById('b1')).rejects.toMatchObject({ problem });
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'not-found'],
    [404, 'not-found'],
    [500, 'network'],
    [0, 'network'],
  ])('explains the status %s', async (status, problem) => {
    getVideo.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
    await expect(loader.loadById('b1')).rejects.toMatchObject({ problem });
  });

  it('refuses a file that is not a video', async () => {
    const headers = { 'Content-Length': '20' };
    vi.stubGlobal('fetch', async () => new Response('this is only a text!', { headers }));
    await expect(loader.load(VIDEO)).rejects.toMatchObject({ problem: 'unsupported' });
  });

  it('measures the file instead of believing the stored information', async () => {
    const file = tinyWebm();
    const headers = { 'Content-Length': String(file.length) };
    vi.stubGlobal('fetch', async () => new Response(file as BodyInit, { headers }));
    const video = { ...VIDEO, duration: '00:05:10', recordedDateTime: '2026-01-02T03:04:05Z' };
    const { source, fps } = await loader.load(video as unknown as VideoInformation);
    expect(source).toMatchObject({
      id: 'b1',
      name: 'Waltz',
      recordedAt: '2026-01-02T03:04:05.000Z',
      hasAudio: true,
    });
    expect(source.duration).toBeGreaterThan(0.5);
    expect(source.duration).toBeLessThan(5);
    expect(source.width).toBeGreaterThan(0);
    expect(fps).toBeGreaterThan(5);
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'not-found'],
  ])('asks for the recording when the stream is refused: %s', async (status, problem) => {
    const sent: (string | null)[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      expect(url).not.toContain('token');
      sent.push(new Headers(init.headers).get('Authorization'));
      return new Response(null, { status: 401 });
    });
    getVideo.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
    await expect(loader.load(VIDEO)).rejects.toMatchObject({ problem });
    expect(sent).toEqual(['Bearer token', 'Bearer renewed']);
  });
});

describe('nameWithoutExtension', () => {
  it.each([
    ['20240107_143311.mp4', '20240107_143311'],
    ['Waltz.MOV', 'Waltz'],
    ['Lesson 2.5', 'Lesson 2.5'],
    ['.mp4', '.mp4'],
    [' Promenada ', 'Promenada'],
  ])('%s', (name, expected) => {
    expect(nameWithoutExtension(name)).toBe(expected);
  });
});
