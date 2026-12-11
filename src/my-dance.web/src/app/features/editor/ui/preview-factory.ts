import { InjectionToken, inject } from '@angular/core';

import { Preview, createPreview } from '../preview/create-preview';
import { RecordingLoader } from './recordings/recording-loader';

/** Makes the preview for one open edit. Replaced in tests, where there is no video. */
export const PREVIEW_FACTORY = new InjectionToken<() => Preview>('PREVIEW_FACTORY', {
  providedIn: 'root',
  factory: () => {
    const loader = inject(RecordingLoader);
    return () => createPreview({ streamUrl: (blobId) => loader.streamUrl(blobId) });
  },
});
