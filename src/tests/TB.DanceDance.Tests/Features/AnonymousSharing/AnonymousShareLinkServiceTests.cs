using Application.Features.AnonymousSharing;
using Application.Features.Groups;
using Application.Features.Videos;
using Domain.Entities;
using Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.AnonymousSharing;

public class AnonymousShareLinkServiceTests : BaseTestClass
{
    private IAnonymousShareLinkService service = null!;

    public AnonymousShareLinkServiceTests(DanceDbFixture danceDbFixture) : base(danceDbFixture)
    {
    }

    protected override ValueTask Initialize(DanceDbContext runtimeDbContext)
    {
        service = new AnonymousShareLinkService(
            runtimeDbContext, new GroupService(runtimeDbContext, Substitute.For<IThumbnailUrlService>()));
        return ValueTask.CompletedTask;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private (User admin, Group group) SeedGroupWithAdmin()
    {
        var admin = new UserDataBuilder().Build();
        var group = new GroupDataBuilder().Build();
        SeedDbContext.AddRange(admin, group);
        SeedDbContext.GroupsAdmins.Add(new GroupAdmin { Id = Guid.NewGuid(), GroupId = group.Id, UserId = admin.Id });
        return (admin, group);
    }

    private (User owner, Event evt) SeedEventWithOwner()
    {
        var owner = new UserDataBuilder().Build();
        var evt = new EventDataBuilder().WithOwner(owner).Build();
        SeedDbContext.AddRange(owner, evt);
        return (owner, evt);
    }

    private Video SeedVideo(User owner, Action<VideoDataBuilder> configure)
    {
        var builder = new VideoDataBuilder()
            .OwnedBy(owner)
            .Converted()
            .WithBlobId($"blob-{Guid.NewGuid():N}");
        configure(builder);
        var video = builder.Build();
        SeedDbContext.Add(video);
        SeedDbContext.AddRange(builder.BuildShares());
        return video;
    }

    private string SeedLink(Action<AnonymousShareLinkDataBuilder> configure)
    {
        var builder = new AnonymousShareLinkDataBuilder();
        configure(builder);
        SeedDbContext.Add(builder.Build());
        return builder.Token;
    }

    // --- Create ---

    [Fact]
    public async Task CreateForGroupAsync_Admin_ReturnsTokenAndStoresOnlyItsHash()
    {
        var (admin, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        var created = await service.CreateForGroupAsync(group.Id, admin.Id, 30, "  Parents  ", Ct);

        Assert.Equal(AnonymousShareLinkToken.Length, created.Token.Length);
        Assert.True(AnonymousShareLinkToken.IsWellFormed(created.Token));
        Assert.Equal(group.Id, created.Link.GroupId);
        Assert.Null(created.Link.EventId);
        Assert.Equal("Parents", created.Link.Name);
        Assert.Equal(TimeSpan.FromDays(30), created.Link.ExpireAt - created.Link.CreatedAt);

        var stored = await SeedDbContext.AnonymousShareLinks.AsNoTracking().SingleAsync(l => l.Id == created.Link.Id, Ct);
        Assert.Equal(AnonymousShareLinkToken.Hash(created.Token), stored.TokenHash);
        Assert.NotEqual(created.Token, stored.TokenHash);
        Assert.DoesNotContain(created.Token, stored.TokenHash);
    }

    [Fact]
    public async Task CreateForGroupAsync_GeneratesADifferentTokenEachTime()
    {
        var (admin, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        var first = await service.CreateForGroupAsync(group.Id, admin.Id, 7, null, Ct);
        var second = await service.CreateForGroupAsync(group.Id, admin.Id, 7, null, Ct);

        Assert.NotEqual(first.Token, second.Token);
        Assert.NotEqual(first.Link.TokenHash, second.Link.TokenHash);
    }

    [Fact]
    public async Task CreateForGroupAsync_MemberWhoIsNotAdmin_Throws()
    {
        var (_, group) = SeedGroupWithAdmin();
        var memberBuilder = new UserDataBuilder();
        SeedDbContext.Add(memberBuilder.Build());
        SeedDbContext.AssingedToGroups.Add(memberBuilder.AssignTo(group, DateTime.UtcNow.AddYears(-1)));
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.CreateForGroupAsync(group.Id, memberBuilder.UserId, 30, null, Ct));
        Assert.False(await SeedDbContext.AnonymousShareLinks.AnyAsync(l => l.GroupId == group.Id, Ct));
    }

    [Fact]
    public async Task CreateForGroupAsync_AdminOfAnotherGroup_Throws()
    {
        var (otherAdmin, _) = SeedGroupWithAdmin();
        var (_, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.CreateForGroupAsync(group.Id, otherAdmin.Id, 30, null, Ct));
    }

    [Fact]
    public async Task CreateForEventAsync_Owner_Succeeds()
    {
        var (owner, evt) = SeedEventWithOwner();
        await SeedDbContext.SaveChangesAsync(Ct);

        var created = await service.CreateForEventAsync(evt.Id, owner.Id, 14, null, Ct);

        Assert.Equal(evt.Id, created.Link.EventId);
        Assert.Null(created.Link.GroupId);
        Assert.Null(created.Link.Name);
    }

    [Fact]
    public async Task CreateForEventAsync_ParticipantWhoIsNotOwner_Throws()
    {
        var (_, evt) = SeedEventWithOwner();
        var participantBuilder = new UserDataBuilder();
        var participant = participantBuilder.Build();
        SeedDbContext.Add(participant);
        SeedDbContext.AssingedToEvents.Add(participantBuilder.AssignTo(evt));
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.CreateForEventAsync(evt.Id, participant.Id, 30, null, Ct));
    }

    [Fact]
    public async Task Create_OneYear_IsTheLongestAllowed()
    {
        var (admin, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        var created = await service.CreateForGroupAsync(group.Id, admin.Id, AnonymousShareLink.MaxExpirationDays, null, Ct);

        Assert.Equal(TimeSpan.FromDays(365), created.Link.ExpireAt - created.Link.CreatedAt);
    }

    [Theory]
    [InlineData(366)]
    [InlineData(10_000)]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task Create_ExpirationOutsideOneDayToOneYear_Throws(int expirationDays)
    {
        var (admin, group) = SeedGroupWithAdmin();
        var (owner, evt) = SeedEventWithOwner();
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            service.CreateForGroupAsync(group.Id, admin.Id, expirationDays, null, Ct));
        await Assert.ThrowsAsync<ArgumentException>(() =>
            service.CreateForEventAsync(evt.Id, owner.Id, expirationDays, null, Ct));
        Assert.False(await SeedDbContext.AnonymousShareLinks.AnyAsync(l => l.GroupId == group.Id || l.EventId == evt.Id, Ct));
    }

    [Fact]
    public async Task Create_NameLongerThanTheLimit_Throws()
    {
        var (admin, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            service.CreateForGroupAsync(group.Id, admin.Id, 30, new string('x', AnonymousShareLink.MaxNameLength + 1), Ct));
    }

    [Fact]
    public async Task Database_RejectsALinkValidForMoreThanOneYear()
    {
        // The service is the first line; the check constraint stops anything that bypasses it.
        var (admin, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);
        var now = DateTimeOffset.UtcNow;
        SeedDbContext.Add(new AnonymousShareLinkDataBuilder()
            .ForGroup(group)
            .CreatedBy(admin)
            .CreatedAt(now)
            .ExpiresAt(now.AddDays(365).AddMinutes(1))
            .Build());

        await Assert.ThrowsAsync<DbUpdateException>(() => SeedDbContext.SaveChangesAsync(Ct));
    }

    // --- Resolve ---

    [Fact]
    public async Task GetTargetAsync_ActiveGroupLink_ReturnsGroupName()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        await SeedDbContext.SaveChangesAsync(Ct);

        var target = await service.GetTargetAsync(token, Ct);

        Assert.NotNull(target);
        Assert.Equal("Group", target!.TargetType);
        Assert.Equal(group.Name, target.TargetName);
    }

    [Fact]
    public async Task GetTargetAsync_ActiveEventLink_ReturnsEventName()
    {
        var (owner, evt) = SeedEventWithOwner();
        var token = SeedLink(l => l.ForEvent(evt).CreatedBy(owner));
        await SeedDbContext.SaveChangesAsync(Ct);

        var target = await service.GetTargetAsync(token, Ct);

        Assert.Equal("Event", target!.TargetType);
        Assert.Equal(evt.Name, target.TargetName);
    }

    [Fact]
    public async Task GetTargetAsync_ExpiredLink_ReturnsNull()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.GetTargetAsync(token, Ct));
    }

    [Fact]
    public async Task GetTargetAsync_RevokedLink_ReturnsNull()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Revoked());
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.GetTargetAsync(token, Ct));
    }

    [Theory]
    [InlineData("")]
    [InlineData("short")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!")]
    public async Task GetTargetAsync_MalformedToken_ReturnsNull(string token)
    {
        Assert.Null(await service.GetTargetAsync(token, Ct));
    }

    [Fact]
    public async Task GetTargetAsync_UnknownWellFormedToken_ReturnsNull()
    {
        Assert.Null(await service.GetTargetAsync(AnonymousShareLinkToken.Generate(), Ct));
    }

    [Fact]
    public async Task GetTargetAsync_TheStoredHashIsNotAToken()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var builder = new AnonymousShareLinkDataBuilder().ForGroup(group).CreatedBy(admin);
        var link = builder.Build();
        SeedDbContext.Add(link);
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.GetTargetAsync(link.TokenHash, Ct));
    }

    // --- Recordings ---

    [Fact]
    public async Task ListVideosAsync_GroupLink_ReturnsOnlyPlayableRecordingsOfThatGroup_NewestFirst()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var (_, otherGroup) = SeedGroupWithAdmin();
        var (owner, evt) = SeedEventWithOwner();
        var older = SeedVideo(owner, v => v.RecordedAt(DateTime.UtcNow.AddDays(-10)).ShareWithGroup(group, owner));
        var newer = SeedVideo(owner, v => v.RecordedAt(DateTime.UtcNow.AddDays(-2)).ShareWithGroup(group, owner));
        SeedVideo(owner, v => v.ShareWithGroup(otherGroup, owner));
        SeedVideo(owner, v => v.ShareWithEvent(evt, owner));
        SeedVideo(owner, v => v.ShareAsPrivate(owner));
        SeedVideo(owner, v => v.Converted(false).WithBlobId(null).ShareWithGroup(group, owner));
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        await SeedDbContext.SaveChangesAsync(Ct);

        var page = await service.ListVideosAsync(token, 1, 20, Ct);

        Assert.NotNull(page);
        Assert.Equal(2, page!.Value.TotalCount);
        Assert.Equal([newer.Id, older.Id], page.Value.Items.Select(v => v.Id));
    }

    [Fact]
    public async Task ListVideosAsync_EventLink_ReturnsOnlyRecordingsOfThatEvent()
    {
        var (owner, evt) = SeedEventWithOwner();
        var (_, otherEvent) = SeedEventWithOwner();
        var (_, group) = SeedGroupWithAdmin();
        var inEvent = SeedVideo(owner, v => v.ShareWithEvent(evt, owner));
        SeedVideo(owner, v => v.ShareWithEvent(otherEvent, owner));
        SeedVideo(owner, v => v.ShareWithGroup(group, owner));
        var token = SeedLink(l => l.ForEvent(evt).CreatedBy(owner));
        await SeedDbContext.SaveChangesAsync(Ct);

        var page = await service.ListVideosAsync(token, 1, 20, Ct);

        Assert.Equal([inEvent.Id], page!.Value.Items.Select(v => v.Id));
    }

    [Fact]
    public async Task ListVideosAsync_Pages()
    {
        var (admin, group) = SeedGroupWithAdmin();
        for (var i = 0; i < 5; i++)
        {
            var day = i;
            SeedVideo(admin, v => v.RecordedAt(DateTime.UtcNow.AddDays(-day)).ShareWithGroup(group, admin));
        }
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        await SeedDbContext.SaveChangesAsync(Ct);

        var secondPage = await service.ListVideosAsync(token, 2, 2, Ct);

        Assert.Equal(5, secondPage!.Value.TotalCount);
        Assert.Equal(2, secondPage.Value.Items.Count);
    }

    [Fact]
    public async Task ListVideosAsync_ExpiredOrRevokedLink_ReturnsNull()
    {
        var (admin, group) = SeedGroupWithAdmin();
        SeedVideo(admin, v => v.ShareWithGroup(group, admin));
        var expired = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());
        var revoked = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Revoked());
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.ListVideosAsync(expired, 1, 20, Ct));
        Assert.Null(await service.ListVideosAsync(revoked, 1, 20, Ct));
    }

    [Fact]
    public async Task GetVideoAsync_RecordingOfTheGroup_IsReturned()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var video = SeedVideo(admin, v => v.ShareWithGroup(group, admin));
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        await SeedDbContext.SaveChangesAsync(Ct);

        var found = await service.GetVideoAsync(token, video.Id, Ct);

        Assert.Equal(video.BlobId, found?.BlobId);
    }

    [Fact]
    public async Task GetVideoAsync_RecordingOutsideTheGroup_ReturnsNull()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var (_, otherGroup) = SeedGroupWithAdmin();
        var (owner, evt) = SeedEventWithOwner();
        var otherGroupVideo = SeedVideo(admin, v => v.ShareWithGroup(otherGroup, admin));
        var eventVideo = SeedVideo(owner, v => v.ShareWithEvent(evt, owner));
        var privateVideo = SeedVideo(admin, v => v.ShareAsPrivate(admin));
        var token = SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.GetVideoAsync(token, otherGroupVideo.Id, Ct));
        Assert.Null(await service.GetVideoAsync(token, eventVideo.Id, Ct));
        Assert.Null(await service.GetVideoAsync(token, privateVideo.Id, Ct));
        Assert.Null(await service.GetVideoAsync(token, Guid.NewGuid(), Ct));
    }

    [Fact]
    public async Task GetVideoAsync_ExpiredOrRevokedLink_ReturnsNull()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var video = SeedVideo(admin, v => v.ShareWithGroup(group, admin));
        var expired = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());
        var revoked = SeedLink(l => l.ForGroup(group).CreatedBy(admin).Revoked());
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Null(await service.GetVideoAsync(expired, video.Id, Ct));
        Assert.Null(await service.GetVideoAsync(revoked, video.Id, Ct));
    }

    // --- Manage ---

    [Fact]
    public async Task ListForGroupAsync_AnyAdmin_SeesLinksCreatedByAnotherAdmin()
    {
        var (creator, group) = SeedGroupWithAdmin();
        var secondAdmin = new UserDataBuilder().Build();
        SeedDbContext.Add(secondAdmin);
        SeedDbContext.GroupsAdmins.Add(new GroupAdmin { Id = Guid.NewGuid(), GroupId = group.Id, UserId = secondAdmin.Id });
        SeedLink(l => l.ForGroup(group).CreatedBy(creator).WithName("Parents"));
        await SeedDbContext.SaveChangesAsync(Ct);

        var links = await service.ListForGroupAsync(group.Id, secondAdmin.Id, Ct);

        var link = Assert.Single(links);
        Assert.Equal("Parents", link.Name);
        Assert.Equal(creator.FirstName, link.CreatedByUser.FirstName);
    }

    [Fact]
    public async Task ListForGroupAsync_NonAdmin_Throws()
    {
        var (_, group) = SeedGroupWithAdmin();
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.ListForGroupAsync(group.Id, TestDataBuilder.RandomUserId(), Ct));
    }

    [Fact]
    public async Task ListForEventAsync_NonOwner_Throws()
    {
        var (_, evt) = SeedEventWithOwner();
        await SeedDbContext.SaveChangesAsync(Ct);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.ListForEventAsync(evt.Id, TestDataBuilder.RandomUserId(), Ct));
    }

    [Fact]
    public async Task RevokeAsync_OtherAdminOfTheGroup_RevokesAndTheLinkStopsWorking()
    {
        var (creator, group) = SeedGroupWithAdmin();
        var secondAdmin = new UserDataBuilder().Build();
        SeedDbContext.Add(secondAdmin);
        SeedDbContext.GroupsAdmins.Add(new GroupAdmin { Id = Guid.NewGuid(), GroupId = group.Id, UserId = secondAdmin.Id });
        var builder = new AnonymousShareLinkDataBuilder().ForGroup(group).CreatedBy(creator);
        var link = builder.Build();
        SeedDbContext.Add(link);
        await SeedDbContext.SaveChangesAsync(Ct);

        var result = await service.RevokeAsync(link.Id, secondAdmin.Id, Ct);

        Assert.Equal(RevokeAnonymousShareLinkResult.Revoked, result);
        Assert.Null(await service.GetTargetAsync(builder.Token, Ct));
        var stored = await SeedDbContext.AnonymousShareLinks.AsNoTracking().SingleAsync(l => l.Id == link.Id, Ct);
        Assert.NotNull(stored.RevokedAt);
    }

    [Fact]
    public async Task RevokeAsync_AlreadyRevoked_KeepsTheFirstRevocationTime()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var revokedAt = DateTimeOffset.UtcNow.AddDays(-1);
        var link = new AnonymousShareLinkDataBuilder().ForGroup(group).CreatedBy(admin)
            .CreatedAt(revokedAt.AddDays(-1)).Revoked(revokedAt).Build();
        SeedDbContext.Add(link);
        await SeedDbContext.SaveChangesAsync(Ct);

        var result = await service.RevokeAsync(link.Id, admin.Id, Ct);

        Assert.Equal(RevokeAnonymousShareLinkResult.Revoked, result);
        var stored = await SeedDbContext.AnonymousShareLinks.AsNoTracking().SingleAsync(l => l.Id == link.Id, Ct);
        Assert.Equal(revokedAt.ToUnixTimeMilliseconds(), stored.RevokedAt!.Value.ToUnixTimeMilliseconds());
    }

    [Fact]
    public async Task RevokeAsync_NonAdmin_IsRefusedAndTheLinkKeepsWorking()
    {
        var (admin, group) = SeedGroupWithAdmin();
        var builder = new AnonymousShareLinkDataBuilder().ForGroup(group).CreatedBy(admin);
        var link = builder.Build();
        SeedDbContext.Add(link);
        await SeedDbContext.SaveChangesAsync(Ct);

        var result = await service.RevokeAsync(link.Id, TestDataBuilder.RandomUserId(), Ct);

        Assert.Equal(RevokeAnonymousShareLinkResult.NotAuthorized, result);
        Assert.NotNull(await service.GetTargetAsync(builder.Token, Ct));
    }

    [Fact]
    public async Task RevokeAsync_EventOwner_Revokes()
    {
        var (owner, evt) = SeedEventWithOwner();
        var link = new AnonymousShareLinkDataBuilder().ForEvent(evt).CreatedBy(owner).Build();
        SeedDbContext.Add(link);
        await SeedDbContext.SaveChangesAsync(Ct);

        Assert.Equal(RevokeAnonymousShareLinkResult.Revoked, await service.RevokeAsync(link.Id, owner.Id, Ct));
    }

    [Fact]
    public async Task RevokeAsync_UnknownLink_ReturnsNotFound()
    {
        Assert.Equal(RevokeAnonymousShareLinkResult.NotFound, await service.RevokeAsync(Guid.NewGuid(), TestDataBuilder.RandomUserId(), Ct));
    }
}
