using System;
using TB.DanceDance.API.Contracts.Models;

namespace TB.DanceDance.API.Contracts.Features.AnonymousSharing
{
    /// <summary>Creates a read-only link to all recordings of a group or an event.</summary>
    public class CreateAnonymousShareLinkRequest
    {
        /// <summary>Number of days until the link expires (1-365). Default 30.</summary>
        public int ExpirationDays { get; set; } = 30;

        /// <summary>Optional label, shown only to admins (max 100 characters).</summary>
        public string? Name { get; set; }
    }

    /// <summary>An anonymous share link as seen by an admin. Never contains the secret token.</summary>
    public class AnonymousShareLinkResponse
    {
        public Guid Id { get; set; }
        public Guid? GroupId { get; set; }
        public Guid? EventId { get; set; }
        public string? Name { get; set; }
        /// <summary>Display name of the admin who created the link.</summary>
        public string CreatedByName { get; set; } = string.Empty;
        public DateTimeOffset CreatedAt { get; set; }
        public DateTimeOffset ExpireAt { get; set; }
        public DateTimeOffset? RevokedAt { get; set; }
        /// <summary>Active / Expired / Revoked.</summary>
        public string Status { get; set; } = string.Empty;
    }

    /// <summary>
    /// Returned once, by the create call: the only response that carries the full link URL, since
    /// the server keeps just a hash of its token.
    /// </summary>
    public class CreatedAnonymousShareLinkResponse : AnonymousShareLinkResponse
    {
        public string Url { get; set; } = string.Empty;
    }

    public class ListAnonymousShareLinksResponse
    {
        public AnonymousShareLinkResponse[] Links { get; set; } = Array.Empty<AnonymousShareLinkResponse>();
    }

    /// <summary>What an anonymous visitor sees about the group/event behind a link.</summary>
    public class AnonymousShareInfoResponse
    {
        /// <summary>"Group" or "Event".</summary>
        public string TargetType { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public DateTimeOffset ExpireAt { get; set; }
    }

    /// <summary>Paging of the recordings listed through an anonymous share link.</summary>
    public class ListAnonymousSharedVideosRequest : PagedRequest
    {
    }

    /// <summary>A recording as listed to an anonymous visitor: no owner, blob or comment data.</summary>
    public class AnonymousSharedVideo
    {
        public Guid VideoId { get; set; }
        public string Name { get; set; } = string.Empty;
        public DateTime RecordedDateTime { get; set; }
        public TimeSpan? Duration { get; set; }
        /// <summary>Short-lived read URL of the thumbnail image, if the recording has one.</summary>
        public string? ThumbnailUrl { get; set; }
    }
}
