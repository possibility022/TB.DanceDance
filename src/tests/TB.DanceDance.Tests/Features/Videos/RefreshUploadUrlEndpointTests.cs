using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Application;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Blobs.Specialized;
using Domain.Entities;
using FastEndpoints.Testing;
using TB.DanceDance.API.Contracts.Features.Videos;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.Videos;

/// <summary>
/// GET /api/videos/upload/{videoId} hands out a write SAS for a video's original upload, so it must
/// only serve the uploader, and only while the upload can still be unfinished (video not converted).
/// Runs through the real API host so the real access rules and response codes are covered.
/// </summary>
public class RefreshUploadUrlEndpointTests(WebAppFixture App) : TestBaseWithAssemblyFixture<WebAppFixture>
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    private static string Route(Guid videoId) =>
        ApiRoutes.Video.RefreshUploadUrl.Replace("{videoId:guid}", videoId.ToString());

    /// <summary>An uploader and another member of the same group, with a video the uploader shared to it.</summary>
    private async Task<(User Uploader, User Member, Video Video)> SeedGroupVideo(bool converted)
    {
        var uploader = new UserDataBuilder().Build();
        var member = new UserDataBuilder().Build();
        var groupBuilder = new GroupDataBuilder();
        var group = groupBuilder.Build();
        var videoBuilder = new VideoDataBuilder().OwnedBy(uploader).Converted(converted).ShareWithGroup(group, uploader);
        if (converted)
            videoBuilder.WithBlobId(Guid.NewGuid().ToString());
        var video = videoBuilder.Build();

        await using var db = App.CreateDbContext();
        db.AddRange(uploader, member, group, video);
        db.AddRange(groupBuilder.AddMember(uploader), groupBuilder.AddMember(member));
        db.AddRange(videoBuilder.BuildShares());
        await db.SaveChangesAsync(Cancellation);
        return (uploader, member, video);
    }

    [Fact]
    public async Task Uploader_UnconvertedVideo_GetsWorkingUploadUrlForSourceBlob()
    {
        var (uploader, _, video) = await SeedGroupVideo(converted: false);
        var client = App.CreateAuthorizedClient(uploader.Id, ApiScopes.Read);

        var response = await client.GetAsync(Route(video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<RefreshUploadUrlResponse>(JsonOptions, Cancellation);
        Assert.NotNull(body);
        Assert.Equal(video.Id, body.VideoId);
        Assert.True(body.ExpireAt > DateTimeOffset.UtcNow);

        // The SAS points at the video's source blob and supports what the clients do with it: stage
        // blocks, and read the block list back (the mobile app does that to resume).
        var blob = new BlockBlobClient(new Uri(body.Sas));
        Assert.Equal(video.SourceBlobId, blob.Name);
        var blockId = Convert.ToBase64String(BitConverter.GetBytes(0));
        await blob.StageBlockAsync(blockId, new MemoryStream(Encoding.UTF8.GetBytes("part")), cancellationToken: Cancellation);
        var blocks = await blob.GetBlockListAsync(BlockListTypes.Uncommitted, cancellationToken: Cancellation);
        Assert.Equal(blockId, Assert.Single(blocks.Value.UncommittedBlocks).Name);
    }

    [Fact]
    public async Task OtherGroupMember_WhoCanWatchTheVideo_IsForbidden()
    {
        var (_, member, video) = await SeedGroupVideo(converted: false);
        var client = App.CreateAuthorizedClient(member.Id, ApiScopes.Read);

        var response = await client.GetAsync(Route(video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.DoesNotContain("sig=", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task OtherGroupMember_ConvertedVideo_IsForbidden()
    {
        var (_, member, video) = await SeedGroupVideo(converted: true);
        var client = App.CreateAuthorizedClient(member.Id, ApiScopes.Read);

        var response = await client.GetAsync(Route(video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Uploader_ConvertedVideo_IsRefusedWithConflict()
    {
        var (uploader, _, video) = await SeedGroupVideo(converted: true);
        var client = App.CreateAuthorizedClient(uploader.Id, ApiScopes.Read);

        var response = await client.GetAsync(Route(video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.DoesNotContain("sig=", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task UserWithoutAccess_GetsNotFound_LikeForAnUnknownVideo()
    {
        var (_, _, video) = await SeedGroupVideo(converted: false);
        var stranger = new UserDataBuilder().Build();
        await using (var db = App.CreateDbContext())
        {
            db.Add(stranger);
            await db.SaveChangesAsync(Cancellation);
        }
        var client = App.CreateAuthorizedClient(stranger.Id, ApiScopes.Read);

        var existing = await client.GetAsync(Route(video.Id), Cancellation);
        var unknown = await client.GetAsync(Route(Guid.NewGuid()), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, existing.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public async Task PrivateVideo_SomeoneElse_GetsNotFound()
    {
        var uploader = new UserDataBuilder().Build();
        var other = new UserDataBuilder().Build();
        var videoBuilder = new VideoDataBuilder().OwnedBy(uploader).ShareAsPrivate(uploader);
        var video = videoBuilder.Build();
        await using (var db = App.CreateDbContext())
        {
            db.AddRange(uploader, other, video);
            db.AddRange(videoBuilder.BuildShares());
            await db.SaveChangesAsync(Cancellation);
        }

        var otherResponse = await App.CreateAuthorizedClient(other.Id, ApiScopes.Read).GetAsync(Route(video.Id), Cancellation);
        var uploaderResponse = await App.CreateAuthorizedClient(uploader.Id, ApiScopes.Read).GetAsync(Route(video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, otherResponse.StatusCode);
        Assert.Equal(HttpStatusCode.OK, uploaderResponse.StatusCode);
    }
}
