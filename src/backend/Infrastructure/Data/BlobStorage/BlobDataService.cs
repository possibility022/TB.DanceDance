using Azure;
using Azure.Storage;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Blobs.Specialized;
using Azure.Storage.Sas;
using Domain.Exceptions;
using Domain.Models;
using Domain.Services;

namespace Infrastructure.Data.BlobStorage;

public class BlobDataService : IBlobDataService
{
    private readonly string blobConnectionString;
    private BlobContainerClient container = null!;

    public BlobDataService(string blobConnectionString, string containerName)
    {
        this.blobConnectionString =
            blobConnectionString ?? throw new ArgumentNullException(nameof(blobConnectionString));
        ConfigureBlob(containerName);
    }

    private void ConfigureBlob(string containerName)
    {
        container = new BlobContainerClient(blobConnectionString, containerName);
        container.CreateIfNotExists();
    }

    public Task<Stream> OpenStream(string blobName, CancellationToken cancellationToken)
    {
        var client = container.GetBlobClient(blobName);
        return client.OpenReadAsync(new BlobOpenReadOptions(false), cancellationToken);
    }

    public Task Upload(string blobId, Stream stream)
    {
        var client = container.GetBlobClient(blobId);
        return client.UploadAsync(stream);
    }

    public Uri GetReadSas(string blobId)
    {
        return GetReadSas(blobId, DateTimeOffset.Now.AddMinutes(60));
    }

    public Uri GetReadSas(string blobId, DateTimeOffset expiresOn)
    {
        var client = container.GetBlobClient(blobId);
        var sasBuilder = new BlobSasBuilder();
        sasBuilder.ExpiresOn = expiresOn;
        sasBuilder.SetPermissions(BlobAccountSasPermissions.Read);

        var sas = client.GenerateSasUri(sasBuilder);
        return sas;
    }

    public SharedBlob GetUploadSas(string? blobId = null)
    {
        if (blobId is null)
            blobId = Guid.NewGuid().ToString();

        var blobClient = container.GetBlobClient(blobId);

        var sasBuilder = new BlobSasBuilder {
            // Be careful with SAS start time. If you set the start time for a SAS to the current time, failures might occur intermittently for the first few minutes.
            // This is due to different machines having slightly different current times (known as clock skew).
            // In general, set the start time to be at least 15 minutes in the past.
            // Or, don't set it at all, which will make it valid immediately in all cases.
            // The same generally applies to expiry time as well--remember that you may observe up to 15 minutes of clock skew in either direction on any request. For clients using a REST version prior to 2012-02-12,
            // the maximum duration for a SAS that does not reference a stored access policy is 1 hour. Any policies that specify a longer term than 1 hour will fail.
            //sasBuilder.StartsOn = DateTimeOffset.Now.AddMinutes(-25);
            Resource = "b",
            ExpiresOn = DateTimeOffset.Now.AddDays(7) 
        };

        sasBuilder.SetPermissions(BlobSasPermissions.Create | 
                                  BlobSasPermissions.Add | 
                                  BlobSasPermissions.Read |
                                  BlobSasPermissions.Write);
        var sas = blobClient.GenerateSasUri(sasBuilder);
        return new SharedBlob()
        {
            Sas = sas,
            BlobId = blobClient.Name,
            ExpiresAt = sasBuilder.ExpiresOn
        };
    }

    public async Task<bool> BlobExistsAsync(string blobId)
    {
        var response = await container.GetBlobClient(blobId).ExistsAsync();
        return response.Value;
    }

    public async Task<long> GetBlobSizeAsync(string blobId)
    {
        var blobClient = container.GetBlobClient(blobId);
        var properties = await blobClient.GetPropertiesAsync();
        return properties.Value.ContentLength;
    }

    public async Task<string?> GetContentTypeAsync(string blobId, CancellationToken cancellationToken)
    {
        var blobClient = container.GetBlobClient(blobId);
        var properties = await blobClient.GetPropertiesAsync(cancellationToken: cancellationToken);
        var contentType = properties.Value.ContentType;

        if (string.IsNullOrEmpty(contentType) || contentType == "application/octet-stream")
            return null;

        return contentType;
    }

    public Task DeleteAsync(string blobId, CancellationToken cancellationToken = default)
    {
        var client = container.GetBlobClient(blobId);
        return client.DeleteIfExistsAsync(DeleteSnapshotsOption.IncludeSnapshots, cancellationToken: cancellationToken);
    }

    /// <summary>
    /// Size of the blocks a non-seekable stream is cut into by <see cref="UploadAsync"/>. With
    /// <see cref="UploadConcurrency"/> it bounds the memory one upload takes.
    /// </summary>
    private const int UploadTransferBytes = 4 * 1024 * 1024;
    private const int UploadConcurrency = 2;

    public Task<BlobWriteResult> UploadAsync(string blobId, Stream content, string? contentType, CancellationToken cancellationToken)
    {
        var client = container.GetBlockBlobClient(blobId);
        var options = new BlobUploadOptions
        {
            HttpHeaders = ToHttpHeaders(contentType),
            TransferOptions = new StorageTransferOptions
            {
                InitialTransferSize = UploadTransferBytes,
                MaximumTransferSize = UploadTransferBytes,
                MaximumConcurrency = UploadConcurrency
            }
        };

        return Translate(async () =>
        {
            var response = await client.UploadAsync(content, options, cancellationToken);
            return new BlobWriteResult(response.Value.ETag.ToString("H"), response.Value.LastModified);
        });
    }

    public Task StageBlockAsync(string blobId, string blockId, Stream content, CancellationToken cancellationToken)
    {
        var client = container.GetBlockBlobClient(blobId);
        return Translate(async () =>
        {
            await client.StageBlockAsync(blockId, content, options: null, cancellationToken);
            return true;
        });
    }

    public Task<BlobWriteResult> CommitBlockListAsync(string blobId, IReadOnlyList<string> blockIds, string? contentType, CancellationToken cancellationToken)
    {
        var client = container.GetBlockBlobClient(blobId);
        var options = new CommitBlockListOptions { HttpHeaders = ToHttpHeaders(contentType) };
        return Translate(async () =>
        {
            var response = await client.CommitBlockListAsync(blockIds, options, cancellationToken);
            return new BlobWriteResult(response.Value.ETag.ToString("H"), response.Value.LastModified);
        });
    }

    public Task<StoredBlockList> GetBlockListAsync(string blobId, BlockListFilter filter, CancellationToken cancellationToken)
    {
        var client = container.GetBlockBlobClient(blobId);
        var types = filter switch
        {
            BlockListFilter.Committed => BlockListTypes.Committed,
            BlockListFilter.Uncommitted => BlockListTypes.Uncommitted,
            _ => BlockListTypes.All
        };

        return Translate(async () =>
        {
            var list = (await client.GetBlockListAsync(types, cancellationToken: cancellationToken)).Value;
            // Storage reports an ETag even while only uncommitted blocks exist; describe the blob
            // only once something is committed.
            var committed = list.CommittedBlocks.Any();
            return new StoredBlockList(
                list.CommittedBlocks.Select(b => new StoredBlock(b.Name, b.SizeLong)).ToList(),
                list.UncommittedBlocks.Select(b => new StoredBlock(b.Name, b.SizeLong)).ToList(),
                committed ? list.ETag.ToString("H") : null,
                committed ? list.LastModified : null,
                committed ? list.BlobContentLength : null);
        });
    }

    public Task<StoredBlobProperties> GetPropertiesAsync(string blobId, CancellationToken cancellationToken)
    {
        var client = container.GetBlockBlobClient(blobId);
        return Translate(async () =>
        {
            var properties = (await client.GetPropertiesAsync(cancellationToken: cancellationToken)).Value;
            return new StoredBlobProperties(
                properties.ContentLength,
                properties.ContentType,
                properties.ETag.ToString("H"),
                properties.LastModified);
        });
    }

    private static BlobHttpHeaders? ToHttpHeaders(string? contentType) =>
        string.IsNullOrEmpty(contentType) ? null : new BlobHttpHeaders { ContentType = contentType };

    private static async Task<T> Translate<T>(Func<Task<T>> call)
    {
        try
        {
            return await call();
        }
        catch (RequestFailedException ex)
        {
            // The SDK's message also lists the response headers; the first line is enough.
            var message = ex.Message.Split('\n', 2)[0].Trim();
            throw new BlobStorageException(ex.Status, ex.ErrorCode, message, ex);
        }
    }
}
