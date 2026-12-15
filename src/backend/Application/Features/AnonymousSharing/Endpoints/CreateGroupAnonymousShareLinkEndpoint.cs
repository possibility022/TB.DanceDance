using Application.Extensions;
using FastEndpoints;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Creates a read-only link to all recordings of a group, usable without signing in. Caller must
/// be a current admin of the group. The response is the only place the full link URL appears.
/// </summary>
public class CreateGroupAnonymousShareLinkEndpoint : Endpoint<CreateAnonymousShareLinkRequest, CreatedAnonymousShareLinkResponse>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;
    private readonly IOptions<AppOptions> appOptions;

    public CreateGroupAnonymousShareLinkEndpoint(IAnonymousShareLinkService anonymousShareLinkService, IOptions<AppOptions> appOptions)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
        this.appOptions = appOptions;
    }

    public override void Configure()
    {
        Post(ApiRoutes.AnonymousLink.ForGroup);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(CreateAnonymousShareLinkRequest req, CancellationToken ct)
    {
        var groupId = Route<Guid>("groupId");
        var userId = User.GetSubject();

        try
        {
            var created = await anonymousShareLinkService.CreateForGroupAsync(groupId, userId, req.ExpirationDays, req.Name, ct);
            await Send.OkAsync(AnonymousShareLinkMapper.MapToCreatedResponse(created, appOptions.Value.AppWebsiteOrigin), ct);
        }
        catch (UnauthorizedAccessException)
        {
            await Send.ForbiddenAsync(ct);
        }
        catch (ArgumentException ex)
        {
            Logger.LogWarning(ex, "Failed to create anonymous share link for group {GroupId} by user {UserId}", groupId, userId);
            AddError(ex.Message);
            await Send.ErrorsAsync(400, ct);
        }
    }
}
