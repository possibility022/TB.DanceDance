using Application.Extensions;
using Application.Features.Groups;
using Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Application.Features.AnonymousSharing;

public class AnonymousShareLinkService : IAnonymousShareLinkService
{
    public const string GroupTargetType = "Group";
    public const string EventTargetType = "Event";

    private readonly IApplicationContext dbContext;
    private readonly IGroupService groupService;

    public AnonymousShareLinkService(IApplicationContext dbContext, IGroupService groupService)
    {
        this.dbContext = dbContext;
        this.groupService = groupService;
    }

    public async Task<CreatedAnonymousShareLink> CreateForGroupAsync(Guid groupId, string userId, int expirationDays, string? name, CancellationToken cancellationToken)
    {
        if (!await groupService.IsGroupAdmin(groupId, userId, cancellationToken))
        {
            throw new UnauthorizedAccessException($"User {userId} is not an admin of group {groupId}.");
        }

        return await CreateAsync(groupId, null, userId, expirationDays, name, cancellationToken);
    }

    public async Task<CreatedAnonymousShareLink> CreateForEventAsync(Guid eventId, string userId, int expirationDays, string? name, CancellationToken cancellationToken)
    {
        if (!await IsEventOwnerAsync(eventId, userId, cancellationToken))
        {
            throw new UnauthorizedAccessException($"User {userId} is not the owner of event {eventId}.");
        }

        return await CreateAsync(null, eventId, userId, expirationDays, name, cancellationToken);
    }

    public async Task<IReadOnlyCollection<AnonymousShareLink>> ListForGroupAsync(Guid groupId, string userId, CancellationToken cancellationToken)
    {
        if (!await groupService.IsGroupAdmin(groupId, userId, cancellationToken))
        {
            throw new UnauthorizedAccessException($"User {userId} is not an admin of group {groupId}.");
        }

        return await ListAsync(dbContext.AnonymousShareLinks.Where(l => l.GroupId == groupId), cancellationToken);
    }

    public async Task<IReadOnlyCollection<AnonymousShareLink>> ListForEventAsync(Guid eventId, string userId, CancellationToken cancellationToken)
    {
        if (!await IsEventOwnerAsync(eventId, userId, cancellationToken))
        {
            throw new UnauthorizedAccessException($"User {userId} is not the owner of event {eventId}.");
        }

        return await ListAsync(dbContext.AnonymousShareLinks.Where(l => l.EventId == eventId), cancellationToken);
    }

    public async Task<RevokeAnonymousShareLinkResult> RevokeAsync(Guid linkId, string userId, CancellationToken cancellationToken)
    {
        var link = await dbContext.AnonymousShareLinks.FirstOrDefaultAsync(l => l.Id == linkId, cancellationToken);
        if (link == null)
        {
            return RevokeAnonymousShareLinkResult.NotFound;
        }

        var canManage = link.GroupId is { } groupId
            ? await groupService.IsGroupAdmin(groupId, userId, cancellationToken)
            : await IsEventOwnerAsync(link.EventId!.Value, userId, cancellationToken);

        if (!canManage)
        {
            return RevokeAnonymousShareLinkResult.NotAuthorized;
        }

        if (link.RevokedAt == null)
        {
            link.RevokedAt = DateTimeOffset.UtcNow;
            await dbContext.SaveChangesAsync(cancellationToken);
        }

        return RevokeAnonymousShareLinkResult.Revoked;
    }

    public async Task<AnonymousShareTarget?> GetTargetAsync(string token, CancellationToken cancellationToken)
    {
        var link = await FindActiveLinkAsync(token, cancellationToken);
        if (link == null)
        {
            return null;
        }

        if (link.GroupId is { } groupId)
        {
            var groupName = await dbContext.Groups
                .Where(g => g.Id == groupId)
                .Select(g => g.Name)
                .FirstOrDefaultAsync(cancellationToken);
            return new AnonymousShareTarget(GroupTargetType, groupName ?? string.Empty, link.ExpireAt);
        }

        var eventName = await dbContext.Events
            .Where(e => e.Id == link.EventId)
            .Select(e => e.Name)
            .FirstOrDefaultAsync(cancellationToken);
        return new AnonymousShareTarget(EventTargetType, eventName ?? string.Empty, link.ExpireAt);
    }

    public async Task<(IReadOnlyCollection<Video> Items, int TotalCount)?> ListVideosAsync(string token, int pageNumber, int pageSize, CancellationToken cancellationToken)
    {
        var link = await FindActiveLinkAsync(token, cancellationToken);
        if (link == null)
        {
            return null;
        }

        return await PlayableVideos(link)
            .OrderByDescending(v => v.RecordedDateTime)
            .ThenBy(v => v.Id)
            .ToPagedResultAsync(pageNumber, pageSize, cancellationToken);
    }

    public async Task<Video?> GetVideoAsync(string token, Guid videoId, CancellationToken cancellationToken)
    {
        var link = await FindActiveLinkAsync(token, cancellationToken);
        if (link == null)
        {
            return null;
        }

        return await PlayableVideos(link).FirstOrDefaultAsync(v => v.Id == videoId, cancellationToken);
    }

    /// <summary>
    /// The converted recordings shared with the link's group or event. Unlike the members' own
    /// listing there is no join-date cut-off: the link stands for the group as a whole, and its
    /// admins already decide what members see through their join dates.
    /// </summary>
    private IQueryable<Video> PlayableVideos(AnonymousShareLink link)
    {
        var shares = link.GroupId is { } groupId
            ? dbContext.SharedWith.Where(s => s.GroupId == groupId)
            : dbContext.SharedWith.Where(s => s.EventId == link.EventId);

        return dbContext.Videos
            .AsNoTracking()
            .Where(v => v.Converted && v.BlobId != null && shares.Any(s => s.VideoId == v.Id));
    }

    private async Task<AnonymousShareLink?> FindActiveLinkAsync(string token, CancellationToken cancellationToken)
    {
        if (!AnonymousShareLinkToken.IsWellFormed(token))
        {
            return null;
        }

        var tokenHash = AnonymousShareLinkToken.Hash(token);
        var link = await dbContext.AnonymousShareLinks
            .AsNoTracking()
            .FirstOrDefaultAsync(l => l.TokenHash == tokenHash, cancellationToken);

        return link != null && link.IsActive(DateTimeOffset.UtcNow) ? link : null;
    }

    private async Task<IReadOnlyCollection<AnonymousShareLink>> ListAsync(IQueryable<AnonymousShareLink> links, CancellationToken cancellationToken)
    {
        var result = await links
            .AsNoTracking()
            .Include(l => l.CreatedByUser)
            .OrderByDescending(l => l.CreatedAt)
            .ToListAsync(cancellationToken);

        return result.AsReadOnly();
    }

    private Task<bool> IsEventOwnerAsync(Guid eventId, string userId, CancellationToken cancellationToken)
    {
        return dbContext.Events.AnyAsync(e => e.Id == eventId && e.Owner == userId, cancellationToken);
    }

    private async Task<CreatedAnonymousShareLink> CreateAsync(Guid? groupId, Guid? eventId, string userId, int expirationDays, string? name, CancellationToken cancellationToken)
    {
        // The one-year cap is enforced here for every caller (and once more by a check constraint
        // in the database), not only by the UI.
        if (expirationDays < AnonymousShareLink.MinExpirationDays || expirationDays > AnonymousShareLink.MaxExpirationDays)
        {
            throw new ArgumentException(
                $"Expiration days must be between {AnonymousShareLink.MinExpirationDays} and {AnonymousShareLink.MaxExpirationDays}.",
                nameof(expirationDays));
        }

        var trimmedName = string.IsNullOrWhiteSpace(name) ? null : name.Trim();
        if (trimmedName is { Length: > AnonymousShareLink.MaxNameLength })
        {
            throw new ArgumentException(
                $"Link name must be at most {AnonymousShareLink.MaxNameLength} characters long.",
                nameof(name));
        }

        var token = AnonymousShareLinkToken.Generate();
        var now = DateTimeOffset.UtcNow;
        var link = new AnonymousShareLink
        {
            Id = Guid.NewGuid(),
            TokenHash = AnonymousShareLinkToken.Hash(token),
            GroupId = groupId,
            EventId = eventId,
            Name = trimmedName,
            CreatedBy = userId,
            CreatedAt = now,
            ExpireAt = now.AddDays(expirationDays),
        };

        dbContext.AnonymousShareLinks.Add(link);
        await dbContext.SaveChangesAsync(cancellationToken);

        return new CreatedAnonymousShareLink(link, token);
    }
}
