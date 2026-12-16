using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Application;
using Application.Features.Videos.UploadProxy;
using Azure;
using Azure.Core.Pipeline;
using Azure.Storage;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Blobs.Specialized;
using Domain;
using Domain.Entities;
using FastEndpoints.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TB.DanceDance.API.Contracts.Features.Videos;
using TB.DanceDance.API.Contracts.Features.Videos.Converter;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.Videos;

/// <summary>
/// Upload:Mode = ProxyThroughApi. The upload URL the API issues points at the API itself, and the
/// clients upload to it with the Azure blob SDK, as they do to a SAS URL. These tests drive the
/// proxy with the real .NET blob SDK (what the mobile app's BlobUploader uses) through the real API
/// host, and check the result in the real (Azurite) storage.
/// </summary>
public class UploadProxyEndpointTests(UploadProxyWebAppFixture App) : TestBase<UploadProxyWebAppFixture>
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    private static string BlockId(int index) => Convert.ToBase64String(BitConverter.GetBytes(index));

    private static byte[] RandomBytes(int length, int seed)
    {
        var data = new byte[length];
        new Random(seed).NextBytes(data);
        return data;
    }

    /// <summary>A blob client that talks to the in-memory API host instead of the network.</summary>
    private BlockBlobClient BlobClientFor(string uploadUrl) =>
        new(new Uri(uploadUrl), new BlobClientOptions
        {
            Transport = new HttpClientTransport(App.CreateClient()),
            Retry = { MaxRetries = 0 }
        });

    private async Task<User> SeedUser()
    {
        var user = new UserDataBuilder().Build();
        await using var db = App.CreateDbContext();
        db.Add(user);
        await db.SaveChangesAsync(Cancellation);
        return user;
    }

    /// <summary>Asks for an upload URL for a new private recording, as the clients do.</summary>
    private async Task<ProduceUploadUrlResponse> ProduceUploadUrl(User user)
    {
        var client = App.CreateAuthorizedClient(user.Id, ApiScopes.Read);
        var response = await client.PostAsJsonAsync(ApiRoutes.Video.GetUploadUrl, new ProduceUploadUrlRequest
        {
            NameOfVideo = "Proxied upload",
            FileName = "clip.mp4",
            SharingWithType = SharingWithType.Private
        }, Cancellation);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<ProduceUploadUrlResponse>(JsonOptions, Cancellation);
        Assert.NotNull(body);
        return body;
    }

    private async Task<string> SourceBlobIdOf(Guid videoId)
    {
        await using var db = App.CreateDbContext();
        return await db.Videos.Where(v => v.Id == videoId).Select(v => v.SourceBlobId).SingleAsync(Cancellation);
    }

    private async Task<byte[]> ReadSourceBlob(string sourceBlobId)
    {
        var blobs = App.CreateBlobFactory().GetBlobDataService(BlobContainer.VideosToConvert);
        await using var stream = await blobs.OpenStream(sourceBlobId, Cancellation);
        using var copy = new MemoryStream();
        await stream.CopyToAsync(copy, Cancellation);
        return copy.ToArray();
    }

    private string UploadUrlWithToken(string token) =>
        new Uri(App.CreateClient().BaseAddress!, ApiRoutes.Video.UploadProxy.Replace("{token}", token)).ToString();

    private string CreateToken(Guid videoId, string userId, DateTimeOffset? expiresAt = null) =>
        App.Services.GetRequiredService<IUploadProxyTokenService>()
            .CreateToken(videoId, userId, expiresAt ?? DateTimeOffset.UtcNow.AddHours(1));

    [Fact]
    public async Task ProduceUploadUrl_PointsAtTheApi_NotAtBlobStorage()
    {
        var user = await SeedUser();

        var upload = await ProduceUploadUrl(user);

        var url = new Uri(upload.Sas);
        Assert.Equal(App.CreateClient().BaseAddress!.Authority, url.Authority);
        Assert.StartsWith("/api/videos/upload/proxy/", url.AbsolutePath);
        Assert.DoesNotContain("sig=", upload.Sas);
        Assert.True(upload.ExpireAt > DateTimeOffset.UtcNow);
    }

    [Fact]
    public async Task UploadInBlocks_LikeTheMobileApp_StoresTheSourceBlob_AndTheConverterPicksItUp()
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);
        var blob = BlobClientFor(upload.Sas);
        // Bigger than the 1 MB the proxy keeps in memory, so the temporary file path is used too.
        var first = RandomBytes(5 * 1024 * 1024 + 17, seed: 1);
        var second = RandomBytes(1000, seed: 2);

        // Before anything is uploaded, both calls the mobile app starts with report 404.
        var properties = await Assert.ThrowsAsync<RequestFailedException>(() => blob.GetPropertiesAsync(cancellationToken: Cancellation));
        Assert.Equal(404, properties.Status);
        var blockList = await Assert.ThrowsAsync<RequestFailedException>(() => blob.GetBlockListAsync(BlockListTypes.All, cancellationToken: Cancellation));
        Assert.Equal(404, blockList.Status);

        await blob.StageBlockAsync(BlockId(0), new MemoryStream(first), cancellationToken: Cancellation);
        await blob.StageBlockAsync(BlockId(1), new MemoryStream(second), cancellationToken: Cancellation);

        var staged = (await blob.GetBlockListAsync(BlockListTypes.All, cancellationToken: Cancellation)).Value;
        Assert.Empty(staged.CommittedBlocks);
        Assert.Equal(
            [(BlockId(0), (long)first.Length), (BlockId(1), (long)second.Length)],
            staged.UncommittedBlocks.Select(b => (b.Name, b.SizeLong)).OrderBy(b => b.Item2).Reverse());

        await blob.CommitBlockListAsync([BlockId(0), BlockId(1)],
            new CommitBlockListOptions { HttpHeaders = new BlobHttpHeaders { ContentType = "video/mp4" } }, Cancellation);

        var committed = (await blob.GetPropertiesAsync(cancellationToken: Cancellation)).Value;
        Assert.Equal(first.Length + second.Length, committed.ContentLength);
        Assert.Equal("video/mp4", committed.ContentType);

        var sourceBlobId = await SourceBlobIdOf(upload.VideoId);
        Assert.Equal(first.Concat(second).ToArray(), await ReadSourceBlob(sourceBlobId));

        // From here on it is the same as after a direct upload: the converter gets the video.
        await using (var db = App.CreateDbContext())
        {
            foreach (var other in await db.Videos.Where(v => v.Id != upload.VideoId).ToListAsync(Cancellation))
                other.LockedTill = DateTime.UtcNow.AddYears(10);
            await db.SaveChangesAsync(Cancellation);
        }
        var converter = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Convert);
        var next = await converter.GetFromJsonAsync<VideoToTransformResponse>(ApiRoutes.Converter.Videos, JsonOptions, Cancellation);
        Assert.NotNull(next);
        Assert.True(next.VideoExists);
        Assert.Equal(upload.VideoId, next.VideoToTransform!.Id);
    }

    [Theory]
    [InlineData(1000)]                   // one Put Blob request
    [InlineData(9 * 1024 * 1024 + 5)]    // parallel 4 MB blocks and a commit, like the web app
    public async Task SdkUpload_LikeTheWebApp_StoresTheWholeFile(int length)
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);
        var data = RandomBytes(length, seed: length);

        await BlobClientFor(upload.Sas).UploadAsync(new MemoryStream(data), new BlobUploadOptions
        {
            HttpHeaders = new BlobHttpHeaders { ContentType = "video/webm" },
            TransferOptions = new StorageTransferOptions
            {
                InitialTransferSize = 4 * 1024 * 1024,
                MaximumTransferSize = 4 * 1024 * 1024,
                MaximumConcurrency = 5
            }
        }, Cancellation);

        var sourceBlobId = await SourceBlobIdOf(upload.VideoId);
        Assert.Equal(data, await ReadSourceBlob(sourceBlobId));
        var properties = await App.CreateBlobFactory().GetBlobDataService(BlobContainer.VideosToConvert)
            .GetPropertiesAsync(sourceBlobId, Cancellation);
        Assert.Equal("video/webm", properties.ContentType);
    }

    [Fact]
    public async Task InterruptedUpload_ResumesWithARefreshedUrl()
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);
        var first = RandomBytes(2048, seed: 3);
        var second = RandomBytes(512, seed: 4);
        await BlobClientFor(upload.Sas).StageBlockAsync(BlockId(0), new MemoryStream(first), cancellationToken: Cancellation);

        var refreshResponse = await App.CreateAuthorizedClient(user.Id, ApiScopes.Read)
            .GetAsync(ApiRoutes.Video.RefreshUploadUrl.Replace("{videoId:guid}", upload.VideoId.ToString()), Cancellation);
        Assert.Equal(HttpStatusCode.OK, refreshResponse.StatusCode);
        var refreshed = await refreshResponse.Content.ReadFromJsonAsync<RefreshUploadUrlResponse>(JsonOptions, Cancellation);
        Assert.NotNull(refreshed);
        Assert.StartsWith("/api/videos/upload/proxy/", new Uri(refreshed.Sas).AbsolutePath);

        var blob = BlobClientFor(refreshed.Sas);
        var staged = (await blob.GetBlockListAsync(BlockListTypes.All, cancellationToken: Cancellation)).Value;
        Assert.Equal(BlockId(0), Assert.Single(staged.UncommittedBlocks).Name);
        await blob.StageBlockAsync(BlockId(1), new MemoryStream(second), cancellationToken: Cancellation);
        await blob.CommitBlockListAsync([BlockId(0), BlockId(1)], cancellationToken: Cancellation);

        Assert.Equal(first.Concat(second).ToArray(), await ReadSourceBlob(await SourceBlobIdOf(upload.VideoId)));
    }

    [Fact]
    public async Task ProduceUploadUrl_ForAGroupTheUserIsNotIn_IsStillRefused()
    {
        var user = await SeedUser();
        var group = new GroupDataBuilder().Build();
        await using (var db = App.CreateDbContext())
        {
            db.Add(group);
            await db.SaveChangesAsync(Cancellation);
        }

        var response = await App.CreateAuthorizedClient(user.Id, ApiScopes.Read).PostAsJsonAsync(
            ApiRoutes.Video.GetUploadUrl,
            new ProduceUploadUrlRequest
            {
                NameOfVideo = "Not my group",
                FileName = "clip.mp4",
                SharingWithType = SharingWithType.Group,
                SharedWith = group.Id
            }, Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task InvalidToken_IsRejected()
    {
        var blob = BlobClientFor(UploadUrlWithToken("not-a-valid-token"));

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => blob.StageBlockAsync(BlockId(0), new MemoryStream([1]), cancellationToken: Cancellation));

        Assert.Equal(403, error.Status);
        Assert.Equal("AuthenticationFailed", error.ErrorCode);
    }

    [Fact]
    public async Task ExpiredToken_IsRejected()
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);
        var blob = BlobClientFor(UploadUrlWithToken(CreateToken(upload.VideoId, user.Id, DateTimeOffset.UtcNow.AddSeconds(-1))));

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => blob.StageBlockAsync(BlockId(0), new MemoryStream([1]), cancellationToken: Cancellation));

        Assert.Equal(403, error.Status);
    }

    [Fact]
    public async Task TokenOfAnotherUser_CannotWriteSomeoneElsesUpload()
    {
        var uploader = await SeedUser();
        var upload = await ProduceUploadUrl(uploader);
        var blob = BlobClientFor(UploadUrlWithToken(CreateToken(upload.VideoId, TestDataBuilder.RandomUserId())));

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => blob.StageBlockAsync(BlockId(0), new MemoryStream([1]), cancellationToken: Cancellation));

        Assert.Equal(403, error.Status);
        Assert.Equal("AuthorizationPermissionMismatch", error.ErrorCode);
    }

    [Fact]
    public async Task ConvertedVideo_RefusesWrites()
    {
        var uploader = new UserDataBuilder().Build();
        var videoBuilder = new VideoDataBuilder().OwnedBy(uploader).Converted().WithBlobId(Guid.NewGuid().ToString()).ShareAsPrivate(uploader);
        var video = videoBuilder.Build();
        await using (var db = App.CreateDbContext())
        {
            db.AddRange(uploader, video);
            db.AddRange(videoBuilder.BuildShares());
            await db.SaveChangesAsync(Cancellation);
        }
        var blob = BlobClientFor(UploadUrlWithToken(CreateToken(video.Id, uploader.Id)));

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => blob.StageBlockAsync(BlockId(0), new MemoryStream([1]), cancellationToken: Cancellation));

        Assert.Equal(409, error.Status);
    }

    [Fact]
    public async Task DeletedRecording_IsNotFound()
    {
        var blob = BlobClientFor(UploadUrlWithToken(CreateToken(Guid.NewGuid(), TestDataBuilder.RandomUserId())));

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => blob.StageBlockAsync(BlockId(0), new MemoryStream([1]), cancellationToken: Cancellation));

        Assert.Equal(404, error.Status);
    }

    [Fact]
    public async Task CommitOfABlockThatWasNeverStaged_IsPassedOnAsStorageReportsIt()
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);

        var error = await Assert.ThrowsAsync<RequestFailedException>(
            () => BlobClientFor(upload.Sas).CommitBlockListAsync([BlockId(7)], cancellationToken: Cancellation));

        Assert.Equal(400, error.Status);
        Assert.Equal("InvalidBlockList", error.ErrorCode);
    }

    [Theory]
    [InlineData("not xml")]
    [InlineData("<Other><Latest>AAAAAA==</Latest></Other>")]
    [InlineData("<BlockList><Latest><Nested/></Latest></BlockList>")]
    [InlineData("<!DOCTYPE BlockList [<!ENTITY x \"AAAAAA==\">]><BlockList><Latest>&x;</Latest></BlockList>")]
    public async Task MalformedBlockList_IsRejected(string body)
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);

        var response = await App.CreateClient().PutAsync(upload.Sas + "?comp=blocklist",
            new StringContent(body, Encoding.UTF8, "application/xml"), Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("InvalidXmlDocument", response.Headers.GetValues("x-ms-error-code").Single());
    }

    [Fact]
    public async Task UnsupportedOperation_IsRejected()
    {
        var user = await SeedUser();
        var upload = await ProduceUploadUrl(user);

        // A plain GET would download the blob from a SAS URL; the upload proxy does not serve reads.
        var response = await App.CreateClient().GetAsync(upload.Sas, Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
