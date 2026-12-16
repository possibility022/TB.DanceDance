using Domain;
using Domain.Exceptions;
using Domain.Models;
using Infrastructure.Data.BlobStorage;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Infrastructure;


public class BlobDataServiceTests
{
    private readonly BlobDataServiceFactory factory;

    public BlobDataServiceTests(BlobStorageFixture blobStorageFixture)
    {
        this.factory = new BlobDataServiceFactory(blobStorageFixture.GetConnectionString());
    }

    [Fact]
    public async Task GetBlobSizeAsync_ReturnsCorrectSize_ForExistingBlob()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Videos);
        var blobId = Guid.NewGuid().ToString();
        var testData = new byte[4096]; // 4KB
        Array.Fill(testData, (byte)42);
        await blobService.Upload(blobId, new MemoryStream(testData));

        // Act
        var size = await blobService.GetBlobSizeAsync(blobId);

        // Assert
        Assert.Equal(4096, size);
    }

    [Fact]
    public async Task GetBlobSizeAsync_ReturnsZero_ForEmptyBlob()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Videos);
        var blobId = Guid.NewGuid().ToString();
        await blobService.Upload(blobId, new MemoryStream([]));

        // Act
        var size = await blobService.GetBlobSizeAsync(blobId);

        // Assert
        Assert.Equal(0, size);
    }

    [Fact]
    public async Task GetBlobSizeAsync_Throws_ForNonExistentBlob()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Videos);
        var nonExistentBlobId = Guid.NewGuid().ToString();

        // Act & Assert
        await Assert.ThrowsAsync<Azure.RequestFailedException>(async () =>
        {
            await blobService.GetBlobSizeAsync(nonExistentBlobId);
        });
    }

    [Fact]
    public async Task GetBlobSizeAsync_ReturnsCorrectSize_ForLargeBlob()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.VideosToConvert);
        var blobId = Guid.NewGuid().ToString();
        var testData = new byte[1024 * 1024]; // 1MB
        Array.Fill(testData, (byte)255);
        await blobService.Upload(blobId, new MemoryStream(testData));

        // Act
        var size = await blobService.GetBlobSizeAsync(blobId);

        // Assert
        Assert.Equal(1024 * 1024, size);
    }

    [Fact]
    public async Task GetContentTypeAsync_ReturnsNull_ForBlobUploadedWithoutContentType()
    {
        // Arrange — plain Upload() sets no headers, so Azure defaults to application/octet-stream.
        var blobService = factory.GetBlobDataService(BlobContainer.Videos);
        var blobId = Guid.NewGuid().ToString();
        await blobService.Upload(blobId, new MemoryStream(new byte[10]));

        // Act
        var contentType = await blobService.GetContentTypeAsync(blobId, CancellationToken.None);

        // Assert
        Assert.Null(contentType);
    }

    [Fact]
    public async Task GetContentTypeAsync_Throws_ForNonExistentBlob()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Videos);
        var nonExistentBlobId = Guid.NewGuid().ToString();

        // Act & Assert
        await Assert.ThrowsAsync<Azure.RequestFailedException>(async () =>
        {
            await blobService.GetContentTypeAsync(nonExistentBlobId, CancellationToken.None);
        });
    }

    [Fact]
    public void GetReadSas_WithExplicitExpiry_ProducesByteIdenticalUrls_ForSameExpiry()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Thumbnails);
        var blobId = Guid.NewGuid().ToString();
        var expiresOn = new DateTimeOffset(2026, 6, 7, 10, 30, 0, TimeSpan.Zero);

        // Act
        var first = blobService.GetReadSas(blobId, expiresOn);
        var second = blobService.GetReadSas(blobId, expiresOn);

        // Assert
        Assert.Equal(first.ToString(), second.ToString());
        Assert.Equal(first.Query, second.Query);
    }

    [Fact]
    public void GetReadSas_WithExplicitExpiry_ProducesDifferentUrls_ForDifferentExpiry()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Thumbnails);
        var blobId = Guid.NewGuid().ToString();

        // Act
        var first = blobService.GetReadSas(blobId, new DateTimeOffset(2026, 6, 7, 10, 30, 0, TimeSpan.Zero));
        var second = blobService.GetReadSas(blobId, new DateTimeOffset(2026, 6, 7, 11, 0, 0, TimeSpan.Zero));

        // Assert
        Assert.NotEqual(first.ToString(), second.ToString());
    }

    [Fact]
    public void GetReadSas_WithoutExplicitExpiry_StillProducesAReadableSasUri()
    {
        // Arrange
        var blobService = factory.GetBlobDataService(BlobContainer.Thumbnails);
        var blobId = Guid.NewGuid().ToString();

        // Act
        var sas = blobService.GetReadSas(blobId);

        // Assert
        Assert.Contains("sig=", sas.Query);
    }

    [Fact]
    public async Task GetBlobSizeAsync_WorksAcrossDifferentContainers()
    {
        // Arrange
        var videosService = factory.GetBlobDataService(BlobContainer.Videos);
        var toConvertService = factory.GetBlobDataService(BlobContainer.VideosToConvert);

        var blobId1 = Guid.NewGuid().ToString();
        var blobId2 = Guid.NewGuid().ToString();

        var data1 = new byte[100];
        var data2 = new byte[200];

        await videosService.Upload(blobId1, new MemoryStream(data1));
        await toConvertService.Upload(blobId2, new MemoryStream(data2));

        // Act
        var size1 = await videosService.GetBlobSizeAsync(blobId1);
        var size2 = await toConvertService.GetBlobSizeAsync(blobId2);

        // Assert
        Assert.Equal(100, size1);
        Assert.Equal(200, size2);
    }

    private static string BlockId(int index) => Convert.ToBase64String(BitConverter.GetBytes(index));

    [Fact]
    public async Task UploadAsync_NonSeekableStreamLargerThanOneBlock_StoresWholeContentAndType()
    {
        var blobService = factory.GetBlobDataService(BlobContainer.VideosToConvert);
        var blobId = Guid.NewGuid().ToString();
        var data = new byte[9 * 1024 * 1024 + 123];
        new Random(7).NextBytes(data);

        var result = await blobService.UploadAsync(blobId, new NonSeekableStream(data), "video/mp4",
            TestContext.Current.CancellationToken);

        var properties = await blobService.GetPropertiesAsync(blobId, TestContext.Current.CancellationToken);
        Assert.Equal(data.Length, properties.ContentLength);
        Assert.Equal("video/mp4", properties.ContentType);
        Assert.Equal(result.ETag, properties.ETag);
        await using var stored = await blobService.OpenStream(blobId, TestContext.Current.CancellationToken);
        using var copy = new MemoryStream();
        await stored.CopyToAsync(copy, TestContext.Current.CancellationToken);
        Assert.Equal(data, copy.ToArray());
    }

    [Fact]
    public async Task StageAndCommitBlocks_BlobAppearsOnlyAfterCommit()
    {
        var blobService = factory.GetBlobDataService(BlobContainer.VideosToConvert);
        var blobId = Guid.NewGuid().ToString();
        var ct = TestContext.Current.CancellationToken;

        await blobService.StageBlockAsync(blobId, BlockId(0), new MemoryStream([1, 2, 3]), ct);
        await blobService.StageBlockAsync(blobId, BlockId(1), new MemoryStream([4, 5]), ct);

        var staged = await blobService.GetBlockListAsync(blobId, BlockListFilter.All, ct);
        Assert.Empty(staged.Committed);
        Assert.Equal([new StoredBlock(BlockId(0), 3), new StoredBlock(BlockId(1), 2)], staged.Uncommitted.OrderBy(b => b.Name, StringComparer.Ordinal));
        Assert.Null(staged.ETag);
        Assert.False(await blobService.BlobExistsAsync(blobId));

        var commit = await blobService.CommitBlockListAsync(blobId, [BlockId(0), BlockId(1)], "video/webm", ct);

        var committed = await blobService.GetBlockListAsync(blobId, BlockListFilter.Committed, ct);
        Assert.Equal([BlockId(0), BlockId(1)], committed.Committed.Select(b => b.Name));
        Assert.Equal(5, committed.ContentLength);
        Assert.Equal(commit.ETag, committed.ETag);
        var properties = await blobService.GetPropertiesAsync(blobId, ct);
        Assert.Equal("video/webm", properties.ContentType);
        Assert.Equal(5, properties.ContentLength);
    }

    [Fact]
    public async Task BlockOperations_ReportStorageErrorsWithStatusAndCode()
    {
        var blobService = factory.GetBlobDataService(BlobContainer.VideosToConvert);
        var blobId = Guid.NewGuid().ToString();
        var ct = TestContext.Current.CancellationToken;

        var missing = await Assert.ThrowsAsync<BlobStorageException>(() => blobService.GetPropertiesAsync(blobId, ct));
        Assert.Equal(404, missing.Status);

        var invalid = await Assert.ThrowsAsync<BlobStorageException>(
            () => blobService.CommitBlockListAsync(blobId, [BlockId(42)], null, ct));
        Assert.Equal(400, invalid.Status);
        Assert.Equal("InvalidBlockList", invalid.ErrorCode);
    }

    /// <summary>Like a request body: readable once, front to back, length unknown.</summary>
    private sealed class NonSeekableStream(byte[] data) : Stream
    {
        private readonly MemoryStream inner = new(data);
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }
        public override int Read(byte[] buffer, int offset, int count) => inner.Read(buffer, offset, count);
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
