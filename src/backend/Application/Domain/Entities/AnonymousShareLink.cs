namespace Domain.Entities;

/// <summary>
/// A read-only link that lets anyone who holds it, without signing in, browse and play the
/// recordings of one whole group or one event. Unlike <see cref="SharedLink"/> (a single video or
/// competition, with comment settings) and <see cref="InviteLink"/> (joins the group for a signed-in
/// user), it grants no membership and no commenting.
/// </summary>
/// <remarks>
/// The secret token is never stored: only its SHA-256 hash is (see <see cref="AnonymousShareLinkToken"/>),
/// so the full URL can be shown just once, when the link is created.
/// </remarks>
public class AnonymousShareLink
{
    /// <summary>Validity used when the creator doesn't choose one.</summary>
    public const int DefaultExpirationDays = 30;
    public const int MinExpirationDays = 1;

    /// <summary>Hard upper bound of a link's validity (one year).</summary>
    public const int MaxExpirationDays = 365;

    public const int MaxNameLength = 100;

    /// <summary>Non-secret id, used by admins to list and revoke the link.</summary>
    public Guid Id { get; set; }

    /// <summary>Lower-case hex SHA-256 of the secret token in the link URL.</summary>
    public string TokenHash { get; set; } = null!;

    /// <summary>The group this link targets, if any. Exactly one of <see cref="GroupId"/> / <see cref="EventId"/> is set.</summary>
    public Guid? GroupId { get; set; }

    /// <summary>The event this link targets, if any. Exactly one of <see cref="GroupId"/> / <see cref="EventId"/> is set.</summary>
    public Guid? EventId { get; set; }

    /// <summary>Optional label, visible only to admins, to tell links apart (e.g. "Parents").</summary>
    public string? Name { get; set; }

    /// <summary>User id of the admin who created the link.</summary>
    public string CreatedBy { get; set; } = null!;

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpireAt { get; set; }

    /// <summary>When an admin revoked the link; null while it hasn't been revoked.</summary>
    public DateTimeOffset? RevokedAt { get; set; }

    public Group? Group { get; set; }
    public Event? Event { get; set; }
    public User CreatedByUser { get; set; } = null!;

    /// <summary>True when the link has not been revoked and has not expired at <paramref name="now"/>.</summary>
    public bool IsActive(DateTimeOffset now) => RevokedAt == null && ExpireAt > now;
}
