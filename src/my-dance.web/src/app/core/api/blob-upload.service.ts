import { Injectable, InjectionToken, inject } from '@angular/core';
import { BlockBlobClient } from '@azure/storage-blob';
import { Observable } from 'rxjs';

/** The slice of {@link BlockBlobClient} this service depends on. */
export type UploadClient = Pick<BlockBlobClient, 'uploadData'>;

/**
 * Builds the Azure blob client for a SAS URL. Injectable so tests can supply a
 * fake without mocking the `@azure/storage-blob` module (module mocking proved
 * unreliable across environments).
 */
export const BLOCK_BLOB_CLIENT_FACTORY = new InjectionToken<(sasUrl: string) => UploadClient>(
  'BLOCK_BLOB_CLIENT_FACTORY',
  { providedIn: 'root', factory: () => (sasUrl: string) => new BlockBlobClient(sasUrl) },
);

/**
 * Size of one uploaded block, and the largest file still sent in one request.
 * In the browser the SDK sends through `fetch`, which cannot report bytes as
 * they leave, so progress only moves when a request finishes. The SDK's default
 * sends files up to 256 MB in one request: the bar stayed at 0% until the end.
 */
const BLOCK_BYTES = 4 * 1024 * 1024;

/**
 * Uploads a file to Azure Blob Storage using a SAS URL issued by the API. When
 * the API runs with `Upload:Mode=ProxyThroughApi`, the URL points at the API
 * instead, which speaks the same blob protocol and relays to storage; nothing
 * changes here. The SDK sends through `fetch`, not Angular's HttpClient, so the
 * OIDC interceptor never attaches a bearer token: the URL itself authorizes.
 *
 * Delegates to the Azure SDK's {@link BlockBlobClient.uploadData}, which chunks
 * files into blocks, uploads them in parallel, and commits the block list
 * automatically. Emits overall progress as a whole-number percentage, one step
 * per finished block, and completes once the blob is committed. Unsubscribing
 * aborts the upload.
 */
@Injectable({ providedIn: 'root' })
export class BlobUploadService {
  private readonly createClient = inject(BLOCK_BLOB_CLIENT_FACTORY);

  upload(sasUrl: string, file: File): Observable<number> {
    return new Observable<number>((subscriber) => {
      const client = this.createClient(sasUrl);
      const controller = new AbortController();

      client
        .uploadData(file, {
          abortSignal: controller.signal,
          blockSize: BLOCK_BYTES,
          maxSingleShotSize: BLOCK_BYTES,
          blobHTTPHeaders: { blobContentType: file.type || 'application/octet-stream' },
          onProgress: ({ loadedBytes }) => {
            subscriber.next(file.size > 0 ? Math.round((100 * loadedBytes) / file.size) : 100);
          },
        })
        .then(() => {
          subscriber.next(100);
          subscriber.complete();
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            subscriber.error(error);
          }
        });

      return () => controller.abort();
    });
  }
}
