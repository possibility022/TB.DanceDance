using Domain.Models;

namespace Domain.Services;

public interface IBlobDataService
{
    Uri GetReadSas(string blobId);
    Uri GetReadSas(string blobId, DateTimeOffset expiresOn);
    Task<Stream> OpenStream(string blobName, CancellationToken cancellationToken);
    Task Upload(string blobId, Stream stream);
    SharedBlob GetUploadSas(string? blobId = null);
    Task<bool> BlobExistsAsync(string blobId);
    Task<long> GetBlobSizeAsync(string blobId);

    /// <summary>
    /// Returns the blob's stored Content-Type, or null when it has none / is the Azure
    /// default ("application/octet-stream") — callers should fall back to a sensible
    /// default in that case (e.g. for blobs uploaded before Content-Type was set on upload).
    /// </summary>
    Task<string?> GetContentTypeAsync(string blobId, CancellationToken cancellationToken);

    /// <summary>
    /// Deletes the blob (including snapshots) if it exists. No-op when the blob is absent.
    /// </summary>
    Task DeleteAsync(string blobId, CancellationToken cancellationToken = default);

    // Block blob operations, used when the API relays uploads (Upload:Mode = ProxyThroughApi).
    // They throw BlobStorageException when blob storage refuses the request.

    /// <summary>
    /// Writes <paramref name="content"/> as the whole blob, replacing what was there. The stream need
    /// not be seekable; it is read and sent in blocks of a few MB, never held in memory as a whole.
    /// </summary>
    Task<BlobWriteResult> UploadAsync(string blobId, Stream content, string? contentType, CancellationToken cancellationToken);

    /// <summary>Stages one uncommitted block. <paramref name="content"/> must be seekable.</summary>
    Task StageBlockAsync(string blobId, string blockId, Stream content, CancellationToken cancellationToken);

    /// <summary>Commits the given blocks, in order, as the blob's content.</summary>
    Task<BlobWriteResult> CommitBlockListAsync(string blobId, IReadOnlyList<string> blockIds, string? contentType, CancellationToken cancellationToken);

    Task<StoredBlockList> GetBlockListAsync(string blobId, BlockListFilter filter, CancellationToken cancellationToken);

    Task<StoredBlobProperties> GetPropertiesAsync(string blobId, CancellationToken cancellationToken);
}