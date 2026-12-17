using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Application;
using Domain;
using Domain.Entities;
using FastEndpoints.Testing;
using Microsoft.EntityFrameworkCore;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;
using TB.DanceDance.API.Contracts.Models;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.AnonymousSharing;

/// <summary>
/// End-to-end coverage of anonymous share links through the real API host (Testcontainers
/// Postgres + Azurite, real auth policies and throttling): status codes, what the anonymous
/// responses leave out, and streaming. Service rules are covered by
/// <see cref="AnonymousShareLinkServiceTests"/>.
/// </summary>
public class AnonymousShareLinkEndpointTests(WebAppFixture App) : TestBaseWithAssemblyFixture<WebAppFixture>
{
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    private static string GroupLinksRoute(Guid groupId) =>
        ApiRoutes.AnonymousLink.ForGroup.Replace("{groupId:guid}", groupId.ToString());

    private static string EventLinksRoute(Guid eventId) =>
        ApiRoutes.AnonymousLink.ForEvent.Replace("{eventId:guid}", eventId.ToString());

    private static string RevokeRoute(Guid linkId) =>
        ApiRoutes.AnonymousLink.Revoke.Replace("{linkId:guid}", linkId.ToString());

    private static string InfoRoute(string token) =>
        ApiRoutes.AnonymousLink.GetInfo.Replace("{token}", token);

    private static string VideosRoute(string token) =>
        ApiRoutes.AnonymousLink.Videos.Replace("{token}", token);

    private static string StreamRoute(string token, Guid videoId) =>
        ApiRoutes.AnonymousLink.GetVideoStream.Replace("{token}", token).Replace("{videoId:guid}", videoId.ToString());

    /// <summary>
    /// A signed-out client. The anonymous endpoints are throttled per X-Forwarded-For value, so
    /// every client gets its own address and tests don't share a request budget.
    /// </summary>
    private HttpClient AnonymousClient()
    {
        var client = App.CreateAnonymousClient();
        client.DefaultRequestHeaders.Add("X-Forwarded-For", $"10.{Random.Shared.Next(256)}.{Random.Shared.Next(256)}.{Random.Shared.Next(1, 255)}");
        return client;
    }

    private async Task<(User admin, Group group)> SeedGroupWithAdmin()
    {
        var admin = new UserDataBuilder().Build();
        var group = new GroupDataBuilder().Build();
        await using var db = App.CreateDbContext();
        db.AddRange(admin, group);
        db.GroupsAdmins.Add(new GroupAdmin { Id = Guid.NewGuid(), GroupId = group.Id, UserId = admin.Id });
        await db.SaveChangesAsync(Cancellation);
        return (admin, group);
    }

    private async Task<(User owner, Event evt)> SeedEventWithOwner()
    {
        var owner = new UserDataBuilder().Build();
        var evt = new EventDataBuilder().WithOwner(owner).Build();
        await using var db = App.CreateDbContext();
        db.AddRange(owner, evt);
        await db.SaveChangesAsync(Cancellation);
        return (owner, evt);
    }

    private async Task<Video> SeedGroupVideo(User owner, Group group, string? thumbnailBlobId = null)
    {
        var builder = new VideoDataBuilder()
            .OwnedBy(owner)
            .Converted()
            .WithBlobId($"blob-{Guid.NewGuid():N}")
            .WithThumbnailBlobId(thumbnailBlobId)
            .ShareWithGroup(group, owner);
        var video = builder.Build();
        await using var db = App.CreateDbContext();
        db.Add(video);
        db.AddRange(builder.BuildShares());
        await db.SaveChangesAsync(Cancellation);
        return video;
    }

    private async Task<(AnonymousShareLink link, string token)> SeedLink(Action<AnonymousShareLinkDataBuilder> configure)
    {
        var builder = new AnonymousShareLinkDataBuilder();
        configure(builder);
        var link = builder.Build();
        await using var db = App.CreateDbContext();
        db.Add(link);
        await db.SaveChangesAsync(Cancellation);
        return (link, builder.Token);
    }

    // --- Create ---

    [Fact]
    public async Task CreateGroupLink_Admin_ReturnsTheUrlOnce_AndStoresOnlyTheHash()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(GroupLinksRoute(group.Id), new CreateAnonymousShareLinkRequest { ExpirationDays = 30, Name = "Parents" }, Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<CreatedAnonymousShareLinkResponse>(JsonOptions, Cancellation);
        Assert.NotNull(body);
        Assert.Equal(group.Id, body!.GroupId);
        Assert.Equal("Active", body.Status);
        Assert.Equal("Parents", body.Name);
        Assert.Equal(TimeSpan.FromDays(30), body.ExpireAt - body.CreatedAt);

        var token = body.Url[(body.Url.LastIndexOf("/view/", StringComparison.Ordinal) + "/view/".Length)..];
        Assert.True(AnonymousShareLinkToken.IsWellFormed(token));
        await using var db = App.CreateDbContext();
        var stored = await db.AnonymousShareLinks.AsNoTracking().SingleAsync(l => l.Id == body.Id, Cancellation);
        Assert.Equal(AnonymousShareLinkToken.Hash(token), stored.TokenHash);

        // The fresh link works straight away.
        var info = await AnonymousClient().GetAsync(InfoRoute(token), Cancellation);
        Assert.Equal(HttpStatusCode.OK, info.StatusCode);
    }

    [Fact]
    public async Task CreateGroupLink_WithoutExpiration_DefaultsToThirtyDays()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(GroupLinksRoute(group.Id), new { }, Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<CreatedAnonymousShareLinkResponse>(JsonOptions, Cancellation);
        Assert.Equal(TimeSpan.FromDays(AnonymousShareLink.DefaultExpirationDays), body!.ExpireAt - body.CreatedAt);
    }

    [Theory]
    [InlineData(366)]
    [InlineData(3650)]
    [InlineData(0)]
    public async Task CreateGroupLink_ExpirationOutsideOneDayToOneYear_ReturnsBadRequest(int expirationDays)
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(GroupLinksRoute(group.Id), new CreateAnonymousShareLinkRequest { ExpirationDays = expirationDays }, Cancellation);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await using var db = App.CreateDbContext();
        Assert.False(await db.AnonymousShareLinks.AnyAsync(l => l.GroupId == group.Id, Cancellation));
    }

    [Fact]
    public async Task CreateGroupLink_OneYear_IsAccepted()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(GroupLinksRoute(group.Id), new CreateAnonymousShareLinkRequest { ExpirationDays = 365 }, Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task CreateGroupLink_GroupMemberWhoIsNotAdmin_ReturnsForbidden()
    {
        var (_, group) = await SeedGroupWithAdmin();
        var memberBuilder = new UserDataBuilder();
        await using (var db = App.CreateDbContext())
        {
            db.Add(memberBuilder.Build());
            db.AssingedToGroups.Add(memberBuilder.AssignTo(group, DateTime.UtcNow.AddYears(-1)));
            await db.SaveChangesAsync(Cancellation);
        }
        var client = App.CreateAuthorizedClient(memberBuilder.UserId, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(GroupLinksRoute(group.Id), new CreateAnonymousShareLinkRequest(), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task CreateGroupLink_SignedOut_ReturnsUnauthorized()
    {
        var (_, group) = await SeedGroupWithAdmin();

        var response = await AnonymousClient().PostAsJsonAsync(GroupLinksRoute(group.Id), new CreateAnonymousShareLinkRequest(), Cancellation);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task CreateEventLink_Owner_ReturnsOk()
    {
        var (owner, evt) = await SeedEventWithOwner();
        var client = App.CreateAuthorizedClient(owner.Id, ApiScopes.Read);

        var response = await client.PostAsJsonAsync(EventLinksRoute(evt.Id), new CreateAnonymousShareLinkRequest { ExpirationDays = 7 }, Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<CreatedAnonymousShareLinkResponse>(JsonOptions, Cancellation);
        Assert.Equal(evt.Id, body!.EventId);
    }

    [Fact]
    public async Task CreateEventLink_NonOwner_ReturnsForbidden()
    {
        var (_, evt) = await SeedEventWithOwner();
        var client = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Read);

        var response = await client.PostAsJsonAsync(EventLinksRoute(evt.Id), new CreateAnonymousShareLinkRequest(), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    // --- List / revoke ---

    [Fact]
    public async Task ListGroupLinks_Admin_ReturnsLinksWithoutTokens()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (link, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var response = await client.GetAsync(GroupLinksRoute(group.Id), Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync(Cancellation);
        Assert.DoesNotContain(token, raw);
        Assert.DoesNotContain(link.TokenHash, raw);
        var body = JsonSerializer.Deserialize<ListAnonymousShareLinksResponse>(raw, JsonOptions);
        var listed = Assert.Single(body!.Links);
        Assert.Equal(link.Id, listed.Id);
        Assert.Equal("Active", listed.Status);
        Assert.Equal($"{admin.FirstName} {admin.LastName}", listed.CreatedByName);
    }

    [Fact]
    public async Task ListGroupLinks_ShowsExpiredAndRevokedStatus()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (expired, _) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());
        var (revoked, _) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Revoked());
        var client = App.CreateAuthorizedClient(admin.Id, ApiScopes.Read);

        var body = await client.GetFromJsonAsync<ListAnonymousShareLinksResponse>(GroupLinksRoute(group.Id), JsonOptions, Cancellation);

        Assert.Equal("Expired", body!.Links.Single(l => l.Id == expired.Id).Status);
        Assert.Equal("Revoked", body.Links.Single(l => l.Id == revoked.Id).Status);
    }

    [Fact]
    public async Task ListGroupLinks_NonAdmin_ReturnsForbidden()
    {
        var (_, group) = await SeedGroupWithAdmin();
        var client = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Read);

        var response = await client.GetAsync(GroupLinksRoute(group.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task ListEventLinks_NonOwner_ReturnsForbidden()
    {
        var (_, evt) = await SeedEventWithOwner();
        var client = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Read);

        var response = await client.GetAsync(EventLinksRoute(evt.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task RevokeLink_Admin_ReturnsNoContent_AndTheLinkStopsWorking()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var video = await SeedGroupVideo(admin, group);
        var (link, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        var visitor = AnonymousClient();
        Assert.Equal(HttpStatusCode.OK, (await visitor.GetAsync(InfoRoute(token), Cancellation)).StatusCode);

        var response = await App.CreateAuthorizedClient(admin.Id, ApiScopes.Read).DeleteAsync(RevokeRoute(link.Id), Cancellation);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(InfoRoute(token), Cancellation)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(VideosRoute(token), Cancellation)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(StreamRoute(token, video.Id), Cancellation)).StatusCode);
    }

    [Fact]
    public async Task RevokeLink_NonAdmin_ReturnsForbidden()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (link, _) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        var client = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Read);

        var response = await client.DeleteAsync(RevokeRoute(link.Id), Cancellation);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task RevokeLink_Unknown_ReturnsNotFound()
    {
        var client = App.CreateAuthorizedClient(TestDataBuilder.RandomUserId(), ApiScopes.Read);

        var response = await client.DeleteAsync(RevokeRoute(Guid.NewGuid()), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    // --- Anonymous viewing ---

    [Fact]
    public async Task Info_ValidLink_ReturnsTheGroupNameOnly()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).WithName("Parents"));

        var response = await AnonymousClient().GetAsync(InfoRoute(token), Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync(Cancellation);
        var body = JsonSerializer.Deserialize<AnonymousShareInfoResponse>(raw, JsonOptions);
        Assert.Equal("Group", body!.TargetType);
        Assert.Equal(group.Name, body.Name);
        // Nothing about the admin who made it, nor the admin-only label.
        Assert.DoesNotContain(admin.Id, raw);
        Assert.DoesNotContain(admin.Email, raw);
        Assert.DoesNotContain("Parents", raw);
    }

    [Fact]
    public async Task Info_ExpiredLink_ReturnsNotFound()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());

        var response = await AnonymousClient().GetAsync(InfoRoute(token), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Info_RevokedLink_ReturnsNotFound()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Revoked());

        var response = await AnonymousClient().GetAsync(InfoRoute(token), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Info_UnknownToken_ReturnsNotFound()
    {
        var response = await AnonymousClient().GetAsync(InfoRoute(AnonymousShareLinkToken.Generate()), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Videos_ValidLink_ListsTheGroupRecordings_WithoutOwnerOrBlobData()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, otherGroup) = await SeedGroupWithAdmin();
        var video = await SeedGroupVideo(admin, group, thumbnailBlobId: $"{Guid.NewGuid()}/thumbnail.jpg");
        var otherVideo = await SeedGroupVideo(admin, otherGroup);
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));

        var response = await AnonymousClient().GetAsync($"{VideosRoute(token)}?page=1&pageSize=10", Cancellation);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync(Cancellation);
        var body = JsonSerializer.Deserialize<PagedResponse<AnonymousSharedVideo>>(raw, JsonOptions);
        var item = Assert.Single(body!.Items);
        Assert.Equal(video.Id, item.VideoId);
        Assert.Equal(video.Name, item.Name);
        Assert.False(string.IsNullOrEmpty(item.ThumbnailUrl));
        Assert.DoesNotContain(otherVideo.Id.ToString(), raw);
        Assert.DoesNotContain(video.BlobId!, raw);
        Assert.DoesNotContain(admin.Id, raw);
        Assert.DoesNotContain("commentVisibility", raw, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Videos_ExpiredLink_ReturnsNotFound()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        await SeedGroupVideo(admin, group);
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());

        var response = await AnonymousClient().GetAsync(VideosRoute(token), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Stream_RecordingOfTheGroup_StreamsWithRangeSupport()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var video = await SeedGroupVideo(admin, group);
        byte[] content = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        await App.CreateBlobFactory().GetBlobDataService(BlobContainer.Videos).Upload(video.BlobId!, new MemoryStream(content));
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));

        var request = new HttpRequestMessage(HttpMethod.Get, StreamRoute(token, video.Id));
        request.Headers.Range = new RangeHeaderValue(2, 5);
        var response = await AnonymousClient().SendAsync(request, Cancellation);

        Assert.Equal(HttpStatusCode.PartialContent, response.StatusCode);
        Assert.Equal(content[2..6], await response.Content.ReadAsByteArrayAsync(Cancellation));
    }

    [Fact]
    public async Task Stream_RecordingOutsideTheGroup_ReturnsNotFound()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, otherGroup) = await SeedGroupWithAdmin();
        var otherVideo = await SeedGroupVideo(admin, otherGroup);
        await App.CreateBlobFactory().GetBlobDataService(BlobContainer.Videos).Upload(otherVideo.BlobId!, new MemoryStream([1, 2, 3]));
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));

        var response = await AnonymousClient().GetAsync(StreamRoute(token, otherVideo.Id), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Stream_ExpiredLink_ReturnsNotFound()
    {
        var (admin, group) = await SeedGroupWithAdmin();
        var video = await SeedGroupVideo(admin, group);
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin).Expired());

        var response = await AnonymousClient().GetAsync(StreamRoute(token, video.Id), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Token_IsNotAcceptedByTheSingleVideoShareOrCommentEndpoints()
    {
        // Read-only: the token must not open the comment endpoints of single-video shared links.
        var (admin, group) = await SeedGroupWithAdmin();
        var (_, token) = await SeedLink(l => l.ForGroup(group).CreatedBy(admin));
        var visitor = AnonymousClient();

        var info = await visitor.GetAsync(ApiRoutes.Share.GetInfo.Replace("{linkId}", token), Cancellation);
        var comments = await visitor.GetAsync(ApiRoutes.Comments.ListByLink.Replace("{linkId}", token), Cancellation);
        var post = await visitor.PostAsJsonAsync(ApiRoutes.Comments.Create.Replace("{linkId}", token), new { content = "hi", authorName = "x", anonymousId = "a" }, Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, info.StatusCode);
        // Like any unknown link id, the comment list is empty (or refused) for the token.
        if (comments.IsSuccessStatusCode)
        {
            var page = await comments.Content.ReadFromJsonAsync<PagedResponse<JsonElement>>(JsonOptions, Cancellation);
            Assert.Equal(0, page!.TotalCount);
        }
        Assert.False(post.IsSuccessStatusCode);
    }

    [Fact]
    public async Task Info_IsThrottledPerClient()
    {
        var visitor = AnonymousClient();
        var token = AnonymousShareLinkToken.Generate();

        // 60 requests a minute are allowed (AnonymousSharingThrottle.InfoRequests); the 61st is refused.
        HttpStatusCode last = HttpStatusCode.OK;
        for (var i = 0; i <= 60; i++)
        {
            last = (await visitor.GetAsync(InfoRoute(token), Cancellation)).StatusCode;
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, last);
        // Another client is not affected.
        Assert.Equal(HttpStatusCode.NotFound, (await AnonymousClient().GetAsync(InfoRoute(token), Cancellation)).StatusCode);
    }
}
