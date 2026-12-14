using Application.Features.AccessManagement;
using Application.Features.Videos;
using Domain;
using Domain.Entities;
using Domain.Models;
using Infrastructure.Data;
using Infrastructure.Data.BlobStorage;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using TB.DanceDance.API.Contracts.Features.Videos;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.Videos;

public class VideoServiceTests : BaseTestClass
{
    private readonly BlobStorageFixture blobStorageFixture;

    private BlobDataServiceFactory factory = null!;
    private readonly IVideoUploaderService uploaderService;
    private readonly IAccessService accessService;

    private VideoService videoService = null!;

    public VideoServiceTests(DanceDbFixture danceDbFixture, BlobStorageFixture blobStorageFixture) : base(
        danceDbFixture)
    {
        uploaderService = Substitute.For<IVideoUploaderService>();
        accessService = Substitute.For<IAccessService>();
        this.blobStorageFixture = blobStorageFixture;
    }

    protected override ValueTask Initialize(DanceDbContext runtimeDbContext)
    {
        factory = new BlobDataServiceFactory(blobStorageFixture.GetConnectionString());
        videoService = new VideoService(runtimeDbContext, factory, uploaderService, accessService);
        return ValueTask.CompletedTask;
    }

    [Fact]
    public async Task GetVideoByBlobAsync_ReturnsNull_WhenAccessDenied()
    {
        var user = new UserDataBuilder().Build();
        var video = new VideoDataBuilder().OwnedBy(user).WithBlobId(Guid.NewGuid().ToString()).Build();
        SeedDbContext.AddRange(user, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        accessService.DoesUserHasAccessAsync(video.BlobId!, user.Id, TestContext.Current.CancellationToken)
            .Returns(false);

        var result = await videoService.GetVideoByBlobAsync(user.Id, video.BlobId!, TestContext.Current.CancellationToken);
        Assert.Null(result);
    }

    [Fact]
    public async Task GetVideoByBlobAsync_ReturnsVideo_WhenAccessGranted()
    {
        var user = new UserDataBuilder().Build();
        var video = new VideoDataBuilder().OwnedBy(user).WithBlobId(Guid.NewGuid().ToString()).Build();
        SeedDbContext.AddRange(user, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        accessService.DoesUserHasAccessAsync(video.BlobId!, user.Id, TestContext.Current.CancellationToken)
            .Returns(true);

        var result = await videoService.GetVideoByBlobAsync(user.Id, video.BlobId!, TestContext.Current.CancellationToken);
        Assert.NotNull(result);
        Assert.Equal(video.Id, result!.Id);
    }

    [Fact]
    public async Task RenameVideoAsync_UpdatesName_AndReturnsTrue()
    {
        var user = new UserDataBuilder().Build();
        var video = new VideoDataBuilder().OwnedBy(user).WithName("Old Name").Build();
        SeedDbContext.AddRange(user, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var ok = await videoService.RenameVideoAsync(video.Id, "New Name", TestContext.Current.CancellationToken);
        SeedDbContext.ChangeTracker.Clear();
        Assert.True(ok);
        var updated = await SeedDbContext.Videos.FindAsync([video.Id], TestContext.Current.CancellationToken);
        Assert.Equal("New Name", updated!.Name);
    }

    [Fact]
    public async Task RenameVideoAsync_ReturnsFalse_WhenNotFound()
    {
        var ok = await videoService.RenameVideoAsync(Guid.NewGuid(), "Name", TestContext.Current.CancellationToken);
        Assert.False(ok);
    }

    [Fact]
    public async Task GetUploadLinkToResumeAsync_Uploader_ReturnsContext_FromUploaderService()
    {
        var user = new UserDataBuilder().Build();
        var video = new VideoDataBuilder().OwnedBy(user).WithSourceBlobId("src-123").Build();
        SeedDbContext.AddRange(user, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var sas = new SharedBlob { BlobId = video.SourceBlobId, Sas = new Uri("https://example/sas"), ExpiresAt = DateTimeOffset.UtcNow.AddHours(1) };
        uploaderService.GetUploadSasUri(video.SourceBlobId).Returns(sas);

        var result = await videoService.GetUploadLinkToResumeAsync(video.Id, user.Id, TestContext.Current.CancellationToken);
        Assert.Equal(RefreshUploadUrlStatus.Issued, result.Status);
        var ctx = result.Upload;
        Assert.NotNull(ctx);
        Assert.Equal(video.Id, ctx!.VideoId);
        Assert.Equal(video.SourceBlobId, ctx.SourceBlobId);
        Assert.Equal(sas.Sas, ctx.Sas);
    }

    [Fact]
    public async Task GetUploadLinkToResumeAsync_ReturnsNotFound_WhenVideoMissing()
    {
        var result = await videoService.GetUploadLinkToResumeAsync(Guid.NewGuid(), TestDataBuilder.RandomUserId(), TestContext.Current.CancellationToken);
        Assert.Equal(RefreshUploadUrlStatus.NotFound, result.Status);
        Assert.Null(result.Upload);
    }

    [Fact]
    public async Task GetSharingLink_CreatesVideo_AndShare_ForEvent()
    {
        var user = new UserDataBuilder().Build();
        var evtB = new EventDataBuilder();
        var owner = evtB.BuildOwner();
        var evt = evtB.Build();
        SeedDbContext.AddRange(owner, evt, user);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var shared = new SharedBlob { BlobId = Guid.NewGuid().ToString(), Sas = new Uri("https://upload/sas1"), ExpiresAt = DateTimeOffset.UtcNow.AddHours(1) };
        uploaderService.GetUploadSasUri().Returns(shared);

        var ctx = await videoService.GetSharingLink(user.Id, "VidName", "file.mp4", SharingWithType.Event, sharedWith: evt.Id, TestContext.Current.CancellationToken);

        // Verify persisted
        SeedDbContext.ChangeTracker.Clear();
        var saved = await SeedDbContext.Videos.AsQueryable().Where(v => v.Id == ctx.VideoId).FirstAsync(TestContext.Current.CancellationToken);
        Assert.Equal(shared.BlobId, saved.SourceBlobId);
        Assert.Equal(user.Id, saved.OwnerUserId);
        Assert.False(saved.Converted);
        // SharedWith
        var link = SeedDbContext.SharedWith.Single(sw => sw.VideoId == saved.Id);
        Assert.Equal(user.Id, link.UserId);
        Assert.Equal(evt.Id, link.EventId);
        Assert.Null(link.GroupId);

        uploaderService.Received(1).GetUploadSasUri();
    }

    [Fact]
    public async Task GetSharingLink_CreatesVideo_AndShare_ForGroup()
    {
        var user = new UserDataBuilder().Build();
        var group = new GroupDataBuilder().Build();
        SeedDbContext.AddRange(user, group);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var shared = new SharedBlob { BlobId = Guid.NewGuid().ToString(), Sas = new Uri("https://upload/sas2"), ExpiresAt = DateTimeOffset.UtcNow.AddHours(1) };
        uploaderService.GetUploadSasUri().Returns(shared);

        var ctx = await videoService.GetSharingLink(user.Id, "VidName", "file.mp4", SharingWithType.Group, sharedWith: group.Id, TestContext.Current.CancellationToken);

        SeedDbContext.ChangeTracker.Clear();
        var saved = await SeedDbContext.Videos.AsQueryable().Where(v => v.Id == ctx.VideoId).FirstAsync(TestContext.Current.CancellationToken);
        Assert.Equal(shared.BlobId, saved.SourceBlobId);
        var link = SeedDbContext.SharedWith.Single(sw => sw.VideoId == saved.Id);
        Assert.Equal(user.Id, link.UserId);
        Assert.Equal(group.Id, link.GroupId);
        Assert.Null(link.EventId);

        uploaderService.Received(1).GetUploadSasUri();
    }

    [Fact]
    public async Task OpenStream_ReturnsStream_ForExistingBlob()
    {
        // Arrange: upload a small blob to the container used by VideoService
        var blobSvc = factory.GetBlobDataService(BlobContainer.Videos);
        var blobId = Guid.NewGuid().ToString();
        await blobSvc.Upload(blobId, new MemoryStream([1,2,3,4]));

        // Act
        await using var stream = await videoService.OpenStream(blobId, TestContext.Current.CancellationToken);

        // Assert
        Assert.NotNull(stream);
        var buffer = new byte[4];
        var read = await stream.ReadAsync(buffer, TestContext.Current.CancellationToken);
        Assert.Equal(4, read);
        Assert.Equal(new byte[] {1,2,3,4}, buffer);
    }

    [Fact]
    public async Task GetContentType_FallsBackToVideoWebm_ForBlobUploadedWithoutContentType()
    {
        // Arrange: plain Upload() leaves Azure's default application/octet-stream content type,
        // mirroring blobs uploaded before the converter daemon started setting Content-Type.
        var blobSvc = factory.GetBlobDataService(BlobContainer.Videos);
        var blobId = Guid.NewGuid().ToString();
        await blobSvc.Upload(blobId, new MemoryStream([1, 2, 3, 4]));

        // Act
        var contentType = await videoService.GetContentType(blobId, TestContext.Current.CancellationToken);

        // Assert
        Assert.Equal("video/webm", contentType);
    }

    [Fact]
    public async Task GetSharingLink_CreatesVideo_AndShare_ForPrivateVideo()
    {
        // Arrange
        var user = new UserDataBuilder().Build();
        SeedDbContext.Add(user);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var shared = new SharedBlob { BlobId = Guid.NewGuid().ToString(), Sas = new Uri("https://upload/sas-private"), ExpiresAt = DateTimeOffset.UtcNow.AddHours(1) };
        uploaderService.GetUploadSasUri().Returns(shared);

        // Act
        var ctx = await videoService.GetSharingLink(user.Id, "MyPrivateVideo", "private.mp4", SharingWithType.Private, sharedWith: null, TestContext.Current.CancellationToken);

        // Assert
        Assert.NotNull(ctx);
        Assert.Equal(shared.Sas, ctx.Sas);
        Assert.Equal(shared.BlobId, ctx.SourceBlobId);

        // Verify video was persisted
        SeedDbContext.ChangeTracker.Clear();
        var saved = await SeedDbContext.Videos.AsQueryable().Where(v => v.Id == ctx.VideoId).FirstAsync(TestContext.Current.CancellationToken);
        Assert.Equal(shared.BlobId, saved.SourceBlobId);
        Assert.Equal(user.Id, saved.OwnerUserId);
        Assert.Equal("MyPrivateVideo", saved.Name);
        Assert.False(saved.Converted);

        // Verify SharedWith entry: both EventId and GroupId should be null for private videos
        var link = SeedDbContext.SharedWith.Single(sw => sw.VideoId == saved.Id);
        Assert.Equal(user.Id, link.UserId);
        Assert.Null(link.EventId);
        Assert.Null(link.GroupId);

        uploaderService.Received(1).GetUploadSasUri();
    }

    [Fact]
    public async Task GetSharingLink_ThrowsArgumentException_ForInvalidSharingType()
    {
        // Arrange
        var user = new UserDataBuilder().Build();
        SeedDbContext.Add(user);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var shared = new SharedBlob { BlobId = Guid.NewGuid().ToString(), Sas = new Uri("https://upload/sas"), ExpiresAt = DateTimeOffset.UtcNow.AddHours(1) };
        uploaderService.GetUploadSasUri().Returns(shared);

        // Act & Assert
        await Assert.ThrowsAsync<ArgumentException>(async () =>
        {
            await videoService.GetSharingLink(user.Id, "Video", "file.mp4", SharingWithType.NotSpecified, sharedWith: null, TestContext.Current.CancellationToken);
        });
    }

    #region UpdateCommentVisibilityAsync Tests

    [Fact]
    public async Task UpdateCommentVisibility_VideoOwner_UpdatesSuccessfully()
    {
        // Arrange
        var owner = new UserDataBuilder().Build();
        var video = new VideoDataBuilder()
            .OwnedBy(owner)
            .WithCommentVisibility(CommentVisibility.Public)
            .Build();

        SeedDbContext.AddRange(owner, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);
        SeedDbContext.ChangeTracker.Clear();

        // Act
        var result = await videoService.UpdateCommentVisibilityAsync(
            video.Id,
            owner.Id,
            CommentVisibility.OwnerOnly,
            TestContext.Current.CancellationToken);

        // Assert
        Assert.True(result);
        SeedDbContext.ChangeTracker.Clear();
        var updated = await SeedDbContext.Videos.FindAsync([video.Id], TestContext.Current.CancellationToken);
        Assert.Equal(CommentVisibility.OwnerOnly, updated!.CommentVisibility);
    }

    [Fact]
    public async Task UpdateCommentVisibility_NotVideoOwner_ReturnsFalse()
    {
        // Arrange
        var owner = new UserDataBuilder().Build();
        var otherUser = new UserDataBuilder().WithId("other-user-id").Build();
        var video = new VideoDataBuilder()
            .OwnedBy(owner)
            .WithCommentVisibility(CommentVisibility.Public)
            .Build();

        SeedDbContext.AddRange(owner, otherUser, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);
        SeedDbContext.ChangeTracker.Clear();

        // Act
        var result = await videoService.UpdateCommentVisibilityAsync(
            video.Id,
            otherUser.Id,
            CommentVisibility.OwnerOnly,
            TestContext.Current.CancellationToken);

        // Assert
        Assert.False(result);
        SeedDbContext.ChangeTracker.Clear();
        var unchanged = await SeedDbContext.Videos.FindAsync([video.Id], TestContext.Current.CancellationToken);
        Assert.Equal(CommentVisibility.Public, unchanged!.CommentVisibility);
    }

    [Fact]
    public async Task UpdateCommentVisibility_NonExistentVideo_ReturnsFalse()
    {
        // Arrange
        var user = new UserDataBuilder().Build();
        SeedDbContext.Add(user);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        // Act
        var result = await videoService.UpdateCommentVisibilityAsync(
            Guid.NewGuid(),
            user.Id,
            CommentVisibility.OwnerOnly,
            TestContext.Current.CancellationToken);

        // Assert
        Assert.False(result);
    }

    #endregion

    #region DeleteVideoAsync Tests

    private async Task UploadBlobAsync(BlobContainer container, string blobId)
    {
        var svc = factory.GetBlobDataService(container);
        await svc.Upload(blobId, new MemoryStream([1, 2, 3, 4]));
    }

    private Task<bool> BlobExistsAsync(BlobContainer container, string blobId)
        => factory.GetBlobDataService(container).BlobExistsAsync(blobId);

    [Fact]
    public async Task DeleteVideoAsync_Owner_RemovesVideoRelatedRowsAndBlobs()
    {
        // Arrange: a fully populated video — shared-with, a shared link, an authenticated
        // comment and an anonymous comment via the link, plus all three blobs.
        var owner = new UserDataBuilder().Build();
        var sourceBlobId = $"src-{Guid.NewGuid():N}";
        var convertedBlobId = Guid.NewGuid().ToString();
        var thumbnailBlobId = $"{Guid.NewGuid()}/thumbnail.jpg";

        var video = new VideoDataBuilder()
            .OwnedBy(owner)
            .Converted()
            .WithSourceBlobId(sourceBlobId)
            .WithBlobId(convertedBlobId)
            .WithThumbnailBlobId(thumbnailBlobId)
            .Build();

        var sharedWith = new SharedWith { Id = Guid.NewGuid(), VideoId = video.Id, UserId = owner.Id };
        var link = new SharedLinkDataBuilder().ForVideo(video).SharedBy(owner).Build();
        var userComment = new CommentDataBuilder().ForVideo(video).ByUser(owner).Build();
        var anonComment = new CommentDataBuilder().ForVideo(video).ByAnonymous(link).Build();

        SeedDbContext.AddRange(owner, video, sharedWith, link, userComment, anonComment);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        await UploadBlobAsync(BlobContainer.VideosToConvert, sourceBlobId);
        await UploadBlobAsync(BlobContainer.Videos, convertedBlobId);
        await UploadBlobAsync(BlobContainer.Thumbnails, thumbnailBlobId);

        // Act
        var result = await videoService.DeleteVideoAsync(video.Id, owner.Id, TestContext.Current.CancellationToken);

        // Assert
        Assert.Equal(DeleteVideoResult.Deleted, result);

        SeedDbContext.ChangeTracker.Clear();
        Assert.False(await SeedDbContext.Videos.AnyAsync(v => v.Id == video.Id, TestContext.Current.CancellationToken));
        Assert.False(await SeedDbContext.SharedWith.AnyAsync(s => s.VideoId == video.Id, TestContext.Current.CancellationToken));
        Assert.False(await SeedDbContext.SharedLinks.AnyAsync(l => l.VideoId == video.Id, TestContext.Current.CancellationToken));
        Assert.False(await SeedDbContext.Comments.AnyAsync(c => c.VideoId == video.Id, TestContext.Current.CancellationToken));

        Assert.False(await BlobExistsAsync(BlobContainer.VideosToConvert, sourceBlobId));
        Assert.False(await BlobExistsAsync(BlobContainer.Videos, convertedBlobId));
        Assert.False(await BlobExistsAsync(BlobContainer.Thumbnails, thumbnailBlobId));
    }

    [Fact]
    public async Task DeleteVideoAsync_NotOwner_ReturnsForbidden_AndKeepsEverything()
    {
        var owner = new UserDataBuilder().Build();
        var otherUser = new UserDataBuilder().Build();
        var sourceBlobId = $"src-{Guid.NewGuid():N}";
        var convertedBlobId = Guid.NewGuid().ToString();

        var video = new VideoDataBuilder()
            .OwnedBy(owner)
            .Converted()
            .WithSourceBlobId(sourceBlobId)
            .WithBlobId(convertedBlobId)
            .Build();

        SeedDbContext.AddRange(owner, otherUser, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        await UploadBlobAsync(BlobContainer.VideosToConvert, sourceBlobId);
        await UploadBlobAsync(BlobContainer.Videos, convertedBlobId);

        var result = await videoService.DeleteVideoAsync(video.Id, otherUser.Id, TestContext.Current.CancellationToken);

        Assert.Equal(DeleteVideoResult.Forbidden, result);

        SeedDbContext.ChangeTracker.Clear();
        Assert.True(await SeedDbContext.Videos.AnyAsync(v => v.Id == video.Id, TestContext.Current.CancellationToken));
        Assert.True(await BlobExistsAsync(BlobContainer.VideosToConvert, sourceBlobId));
        Assert.True(await BlobExistsAsync(BlobContainer.Videos, convertedBlobId));
    }

    [Fact]
    public async Task DeleteVideoAsync_UnknownVideo_ReturnsNotFound()
    {
        var user = new UserDataBuilder().Build();
        SeedDbContext.Add(user);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        var result = await videoService.DeleteVideoAsync(Guid.NewGuid(), user.Id, TestContext.Current.CancellationToken);

        Assert.Equal(DeleteVideoResult.NotFound, result);
    }

    [Fact]
    public async Task DeleteVideoAsync_UnconvertedVideo_DeletesWithoutConvertedOrThumbnailBlobs()
    {
        // A video that hasn't been converted yet has no BlobId/ThumbnailBlobId — only the source blob exists.
        var owner = new UserDataBuilder().Build();
        var sourceBlobId = $"src-{Guid.NewGuid():N}";

        var video = new VideoDataBuilder()
            .OwnedBy(owner)
            .WithSourceBlobId(sourceBlobId)
            .WithBlobId(null)
            .Build();

        SeedDbContext.AddRange(owner, video);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        await UploadBlobAsync(BlobContainer.VideosToConvert, sourceBlobId);

        var result = await videoService.DeleteVideoAsync(video.Id, owner.Id, TestContext.Current.CancellationToken);

        Assert.Equal(DeleteVideoResult.Deleted, result);
        SeedDbContext.ChangeTracker.Clear();
        Assert.False(await SeedDbContext.Videos.AnyAsync(v => v.Id == video.Id, TestContext.Current.CancellationToken));
        Assert.False(await BlobExistsAsync(BlobContainer.VideosToConvert, sourceBlobId));
    }

    [Fact]
    public async Task DeleteVideoAsync_DuringRollbackWindow_ReturnsBlocked_AndKeepsVideo()
    {
        var sender = new UserDataBuilder().Build();
        var recipient = new UserDataBuilder().Build();
        var sourceBlobId = $"src-{Guid.NewGuid():N}";
        var convertedBlobId = Guid.NewGuid().ToString();

        var video = new VideoDataBuilder()
            .OwnedBy(recipient)
            .Converted()
            .WithSourceBlobId(sourceBlobId)
            .WithBlobId(convertedBlobId)
            .WithThumbnailBlobId($"{Guid.NewGuid()}/thumbnail.jpg") // keep it out of the thumbnail-eligible pool
            .Build();

        var transfer = new VideoTransferDataBuilder()
            .CreatedBy(sender)
            .WithVideo(video)
            .AcceptedBy(recipient, DateTimeOffset.UtcNow.AddDays(-5)) // well within the 30-day window
            .Build();

        SeedDbContext.AddRange(sender, recipient, video, transfer);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        await UploadBlobAsync(BlobContainer.VideosToConvert, sourceBlobId);
        await UploadBlobAsync(BlobContainer.Videos, convertedBlobId);

        var result = await videoService.DeleteVideoAsync(video.Id, recipient.Id, TestContext.Current.CancellationToken);

        Assert.Equal(DeleteVideoResult.RollbackPending, result);

        SeedDbContext.ChangeTracker.Clear();
        Assert.True(await SeedDbContext.Videos.AnyAsync(v => v.Id == video.Id, TestContext.Current.CancellationToken));
        Assert.True(await BlobExistsAsync(BlobContainer.VideosToConvert, sourceBlobId));
        Assert.True(await BlobExistsAsync(BlobContainer.Videos, convertedBlobId));
    }

    [Fact]
    public async Task DeleteVideoAsync_AfterRollbackWindowExpires_Deletes()
    {
        var sender = new UserDataBuilder().Build();
        var recipient = new UserDataBuilder().Build();
        var sourceBlobId = $"src-{Guid.NewGuid():N}";
        var convertedBlobId = Guid.NewGuid().ToString();

        var video = new VideoDataBuilder()
            .OwnedBy(recipient)
            .Converted()
            .WithSourceBlobId(sourceBlobId)
            .WithBlobId(convertedBlobId)
            .WithThumbnailBlobId($"{Guid.NewGuid()}/thumbnail.jpg") // keep it out of the thumbnail-eligible pool
            .Build();

        var transfer = new VideoTransferDataBuilder()
            .CreatedBy(sender)
            .WithVideo(video)
            .AcceptedBy(recipient, DateTimeOffset.UtcNow.AddDays(-31)) // past the 30-day window
            .Build();

        SeedDbContext.AddRange(sender, recipient, video, transfer);
        await SeedDbContext.SaveChangesAsync(TestContext.Current.CancellationToken);

        await UploadBlobAsync(BlobContainer.VideosToConvert, sourceBlobId);
        await UploadBlobAsync(BlobContainer.Videos, convertedBlobId);

        var result = await videoService.DeleteVideoAsync(video.Id, recipient.Id, TestContext.Current.CancellationToken);

        Assert.Equal(DeleteVideoResult.Deleted, result);

        SeedDbContext.ChangeTracker.Clear();
        Assert.False(await SeedDbContext.Videos.AnyAsync(v => v.Id == video.Id, TestContext.Current.CancellationToken));
        Assert.False(await BlobExistsAsync(BlobContainer.VideosToConvert, sourceBlobId));
        Assert.False(await BlobExistsAsync(BlobContainer.Videos, convertedBlobId));
    }

    #endregion
}