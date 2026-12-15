using Application.Extensions;
using FastEndpoints;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Revokes an anonymous share link, by its non-secret id. Caller must currently administer the
/// link's group (any admin) or own its event. Revoking an already revoked link succeeds.
/// </summary>
public class RevokeAnonymousShareLinkEndpoint : EndpointWithoutRequest
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;

    public RevokeAnonymousShareLinkEndpoint(IAnonymousShareLinkService anonymousShareLinkService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
    }

    public override void Configure()
    {
        Delete(ApiRoutes.AnonymousLink.Revoke);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var linkId = Route<Guid>("linkId");
        var userId = User.GetSubject();

        var result = await anonymousShareLinkService.RevokeAsync(linkId, userId, ct);

        switch (result)
        {
            case RevokeAnonymousShareLinkResult.Revoked:
                await Send.NoContentAsync(ct);
                return;
            case RevokeAnonymousShareLinkResult.NotAuthorized:
                await Send.ForbiddenAsync(ct);
                return;
            case RevokeAnonymousShareLinkResult.NotFound:
            default:
                await Send.NotFoundAsync(ct);
                return;
        }
    }
}
