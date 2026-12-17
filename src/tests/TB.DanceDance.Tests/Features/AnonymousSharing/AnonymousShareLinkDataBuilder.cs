using Domain.Entities;

namespace TB.DanceDance.Tests.Features.AnonymousSharing;

/// <summary>
/// Builds <see cref="AnonymousShareLink"/> rows with a known token, so tests can seed a link
/// straight into the database and then use it the way a visitor would.
/// </summary>
public class AnonymousShareLinkDataBuilder
{
    private Guid _id = Guid.NewGuid();
    private string _token = AnonymousShareLinkToken.Generate();
    private Guid? _groupId;
    private Guid? _eventId;
    private string? _name;
    private string _createdBy = TestDataBuilder.RandomUserId();
    private DateTimeOffset _createdAt = DateTimeOffset.UtcNow;
    private DateTimeOffset _expireAt = DateTimeOffset.UtcNow.AddDays(AnonymousShareLink.DefaultExpirationDays);
    private DateTimeOffset? _revokedAt;

    public AnonymousShareLinkDataBuilder ForGroup(Group group) { _groupId = group.Id; _eventId = null; return this; }
    public AnonymousShareLinkDataBuilder ForEvent(Event evt) { _eventId = evt.Id; _groupId = null; return this; }
    public AnonymousShareLinkDataBuilder WithName(string? name) { _name = name; return this; }
    public AnonymousShareLinkDataBuilder CreatedBy(User user) { _createdBy = user.Id; return this; }
    public AnonymousShareLinkDataBuilder CreatedAt(DateTimeOffset createdAt) { _createdAt = createdAt; return this; }
    public AnonymousShareLinkDataBuilder ExpiresAt(DateTimeOffset expireAt) { _expireAt = expireAt; return this; }

    /// <summary>A link that was valid for a day and ran out an hour ago.</summary>
    public AnonymousShareLinkDataBuilder Expired()
    {
        _createdAt = DateTimeOffset.UtcNow.AddDays(-1).AddHours(-1);
        _expireAt = DateTimeOffset.UtcNow.AddHours(-1);
        return this;
    }

    public AnonymousShareLinkDataBuilder Revoked(DateTimeOffset? revokedAt = null)
    {
        _revokedAt = revokedAt ?? DateTimeOffset.UtcNow;
        return this;
    }

    /// <summary>The secret token of the link (what a visitor has in the URL).</summary>
    public string Token => _token;

    public AnonymousShareLink Build() => new()
    {
        Id = _id,
        TokenHash = AnonymousShareLinkToken.Hash(_token),
        GroupId = _groupId,
        EventId = _eventId,
        Name = _name,
        CreatedBy = _createdBy,
        CreatedAt = _createdAt,
        ExpireAt = _expireAt,
        RevokedAt = _revokedAt,
    };
}
