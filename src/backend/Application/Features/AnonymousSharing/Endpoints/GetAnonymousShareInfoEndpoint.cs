using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// The name of the group/event behind an anonymous share link. Anonymous access allowed; 404 for
/// an unknown, expired or revoked link (they are not told apart).
/// </summary>
public class GetAnonymousShareInfoEndpoint : EndpointWithoutRequest<AnonymousShareInfoResponse>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;

    public GetAnonymousShareInfoEndpoint(IAnonymousShareLinkService anonymousShareLinkService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
    }

    public override void Configure()
    {
        Get(ApiRoutes.AnonymousLink.GetInfo);
        AllowAnonymous();
        Throttle(AnonymousSharingThrottle.InfoRequests, AnonymousSharingThrottle.WindowSeconds);
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var token = Route<string>("token") ?? string.Empty;
        var target = await anonymousShareLinkService.GetTargetAsync(token, ct);

        if (target == null)
        {
            await Send.NotFoundAsync(ct);
            return;
        }

        await Send.OkAsync(new AnonymousShareInfoResponse
        {
            TargetType = target.TargetType,
            Name = target.TargetName,
            ExpireAt = target.ExpireAt,
        }, ct);
    }
}
