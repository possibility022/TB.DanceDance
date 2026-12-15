using Application.Extensions;
using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Lists a group's anonymous share links. Caller must be a current admin of the group, regardless
/// of which admin created any given link.
/// </summary>
public class ListGroupAnonymousShareLinksEndpoint : EndpointWithoutRequest<ListAnonymousShareLinksResponse>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;

    public ListGroupAnonymousShareLinksEndpoint(IAnonymousShareLinkService anonymousShareLinkService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
    }

    public override void Configure()
    {
        Get(ApiRoutes.AnonymousLink.ForGroup);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var groupId = Route<Guid>("groupId");
        var userId = User.GetSubject();

        try
        {
            var links = await anonymousShareLinkService.ListForGroupAsync(groupId, userId, ct);
            await Send.OkAsync(new ListAnonymousShareLinksResponse
            {
                Links = links.Select(AnonymousShareLinkMapper.MapToResponse).ToArray(),
            }, ct);
        }
        catch (UnauthorizedAccessException)
        {
            await Send.ForbiddenAsync(ct);
        }
    }
}
