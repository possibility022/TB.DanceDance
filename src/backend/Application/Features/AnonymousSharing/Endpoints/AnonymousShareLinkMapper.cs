using Domain.Entities;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Projects <see cref="AnonymousShareLink"/>s to their API contracts. Mirrors the Invites/Sharing
/// features' mappers.
/// </summary>
internal static class AnonymousShareLinkMapper
{
    /// <summary>The public, front-end URL of a link. Only known at creation, when the token is.</summary>
    public static string ResolveUrl(string appWebsiteOrigin, string token)
        => $"{appWebsiteOrigin}/view/{token}";

    public static string ResolveStatus(AnonymousShareLink link, DateTimeOffset now)
    {
        if (link.RevokedAt != null)
            return "Revoked";
        return link.ExpireAt <= now ? "Expired" : "Active";
    }

    public static AnonymousShareLinkResponse MapToResponse(AnonymousShareLink link)
        => Fill(new AnonymousShareLinkResponse(), link);

    public static CreatedAnonymousShareLinkResponse MapToCreatedResponse(CreatedAnonymousShareLink created, string appWebsiteOrigin)
    {
        var response = Fill(new CreatedAnonymousShareLinkResponse(), created.Link);
        response.Url = ResolveUrl(appWebsiteOrigin, created.Token);
        return response;
    }

    private static T Fill<T>(T response, AnonymousShareLink link) where T : AnonymousShareLinkResponse
    {
        response.Id = link.Id;
        response.GroupId = link.GroupId;
        response.EventId = link.EventId;
        response.Name = link.Name;
        // The creator isn't loaded right after creation; the list call includes it.
        response.CreatedByName = link.CreatedByUser is { } user
            ? $"{user.FirstName} {user.LastName}".Trim()
            : string.Empty;
        response.CreatedAt = link.CreatedAt;
        response.ExpireAt = link.ExpireAt;
        response.RevokedAt = link.RevokedAt;
        response.Status = ResolveStatus(link, DateTimeOffset.UtcNow);
        return response;
    }
}
