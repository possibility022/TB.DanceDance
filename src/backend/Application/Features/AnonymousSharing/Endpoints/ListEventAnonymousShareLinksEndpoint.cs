using Application.Extensions;
using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Lists an event's anonymous share links. Caller must be the event's owner.
/// </summary>
public class ListEventAnonymousShareLinksEndpoint : EndpointWithoutRequest<ListAnonymousShareLinksResponse>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;

    public ListEventAnonymousShareLinksEndpoint(IAnonymousShareLinkService anonymousShareLinkService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
    }

    public override void Configure()
    {
        Get(ApiRoutes.AnonymousLink.ForEvent);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var eventId = Route<Guid>("eventId");
        var userId = User.GetSubject();

        try
        {
            var links = await anonymousShareLinkService.ListForEventAsync(eventId, userId, ct);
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
