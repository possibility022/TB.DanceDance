import { createPreview } from './create-preview';

it('keeps its videos in the page, out of sight, until it is destroyed', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockReturnValue();
  const { player, thumbnails } = createPreview({
    streamUrl: async (id) => id,
    whyRefused: async () => 'network',
  });
  const videos = [...document.querySelectorAll('video')];
  expect(videos.length).toBeGreaterThan(0);
  for (const video of videos) {
    expect(video.getAttribute('aria-hidden')).toBe('true');
    expect(video.style.opacity).toBe('0');
  }
  player.destroy();
  thumbnails.destroy();
  expect(document.querySelector('video')).toBeNull();
  vi.restoreAllMocks();
});
