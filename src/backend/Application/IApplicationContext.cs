using Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Application;
public interface IApplicationContext
{
    DbSet<GroupAdmin> GroupsAdmins { get; }
    DbSet<Video> Videos { get; }
    DbSet<VideoMetadata> VideoMetadata { get; }
    DbSet<GroupAssigmentRequest> GroupAssigmentRequests { get; }
    DbSet<EventAssigmentRequest> EventAssigmentRequests { get; }
    DbSet<SharedWith> SharedWith { get; }
    DbSet<Group> Groups { get; }
    DbSet<Event> Events { get; }
    DbSet<AssignedToGroup> AssingedToGroups { get; }
    DbSet<AssignedToEvent> AssingedToEvents { get; }
    DbSet<User> Users { get; }
    DbSet<SharedLink> SharedLinks { get; }
    DbSet<VideoTransfer> VideoTransfers { get; }
    DbSet<VideoTransferItem> VideoTransferItems { get; }
    DbSet<Comment> Comments { get; }
    DbSet<Competition> Competitions { get; }
    DbSet<InviteLink> InviteLinks { get; }
    DbSet<AnonymousShareLink> AnonymousShareLinks { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
