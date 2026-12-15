using Domain.Entities;

namespace Application.Features.AnonymousSharing;

/// <summary>A newly created link together with its secret token, which is never stored or returned again.</summary>
public record CreatedAnonymousShareLink(AnonymousShareLink Link, string Token);

/// <summary>What an anonymous visitor may learn about the target of a valid link.</summary>
public record AnonymousShareTarget(string TargetType, string TargetName, DateTimeOffset ExpireAt);

/// <summary>Outcome of an attempt to revoke an anonymous share link.</summary>
public enum RevokeAnonymousShareLinkResult
{
    /// <summary>The link is revoked now (also when it already was).</summary>
    Revoked,
    NotAuthorized,
    NotFound,
}

/// <summary>
/// Read-only links that let people without an account browse and play all recordings of one group
/// or one event. Group links are managed by the group's current admins, event links by the event's
/// owner, independent of which admin created a given link.
/// </summary>
public interface IAnonymousShareLinkService
{
    /// <summary>Creates a link to a group's recordings. Caller must be a current admin of the group.</summary>
    /// <exception cref="UnauthorizedAccessException">The caller is not an admin of the group.</exception>
    /// <exception cref="ArgumentException">
    /// <paramref name="expirationDays"/> is outside 1-365 or <paramref name="name"/> is too long.
    /// </exception>
    Task<CreatedAnonymousShareLink> CreateForGroupAsync(Guid groupId, string userId, int expirationDays, string? name, CancellationToken cancellationToken);

    /// <summary>Creates a link to an event's recordings. Caller must be the event's owner.</summary>
    /// <exception cref="UnauthorizedAccessException">The caller is not the event's owner.</exception>
    /// <exception cref="ArgumentException">
    /// <paramref name="expirationDays"/> is outside 1-365 or <paramref name="name"/> is too long.
    /// </exception>
    Task<CreatedAnonymousShareLink> CreateForEventAsync(Guid eventId, string userId, int expirationDays, string? name, CancellationToken cancellationToken);

    /// <summary>All links of a group, newest first, with their creators. Caller must be a current admin of the group.</summary>
    /// <exception cref="UnauthorizedAccessException">The caller is not an admin of the group.</exception>
    Task<IReadOnlyCollection<AnonymousShareLink>> ListForGroupAsync(Guid groupId, string userId, CancellationToken cancellationToken);

    /// <summary>All links of an event, newest first, with their creators. Caller must be the event's owner.</summary>
    /// <exception cref="UnauthorizedAccessException">The caller is not the event's owner.</exception>
    Task<IReadOnlyCollection<AnonymousShareLink>> ListForEventAsync(Guid eventId, string userId, CancellationToken cancellationToken);

    /// <summary>Revokes a link. Caller must currently administer the link's group/event.</summary>
    Task<RevokeAnonymousShareLinkResult> RevokeAsync(Guid linkId, string userId, CancellationToken cancellationToken);

    /// <summary>
    /// The target behind a token. Null when the token is malformed or unknown, or the link is
    /// expired or revoked.
    /// </summary>
    Task<AnonymousShareTarget?> GetTargetAsync(string token, CancellationToken cancellationToken);

    /// <summary>
    /// One page of the playable recordings of the link's group/event, newest first. Null when the
    /// link is not valid (see <see cref="GetTargetAsync"/>).
    /// </summary>
    Task<(IReadOnlyCollection<Video> Items, int TotalCount)?> ListVideosAsync(string token, int pageNumber, int pageSize, CancellationToken cancellationToken);

    /// <summary>
    /// A playable recording reachable through the link: it must be shared with the link's
    /// group/event. Null otherwise, or when the link is not valid.
    /// </summary>
    Task<Video?> GetVideoAsync(string token, Guid videoId, CancellationToken cancellationToken);
}
