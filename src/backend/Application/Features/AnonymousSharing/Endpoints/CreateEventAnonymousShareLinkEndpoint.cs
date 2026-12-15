using Application.Extensions;
using FastEndpoints;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Creates a read-only link to all recordings of an event, usable without signing in. Caller must
/// be the event's owner. The response is the only place the full link URL appears.
/// </summary>
public class CreateEventAnonymousShareLinkEndpoint : Endpoint<CreateAnonymousShareLinkRequest, CreatedAnonymousShareLinkResponse>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;
    private readonly IOptions<AppOptions> appOptions;

    public CreateEventAnonymousShareLinkEndpoint(IAnonymousShareLinkService anonymousShareLinkService, IOptions<AppOptions> appOptions)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
        this.appOptions = appOptions;
    }

    public override void Configure()
    {
        Post(ApiRoutes.AnonymousLink.ForEvent);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(CreateAnonymousShareLinkRequest req, CancellationToken ct)
    {
        var eventId = Route<Guid>("eventId");
        var userId = User.GetSubject();

        try
        {
            var created = await anonymousShareLinkService.CreateForEventAsync(eventId, userId, req.ExpirationDays, req.Name, ct);
            await Send.OkAsync(AnonymousShareLinkMapper.MapToCreatedResponse(created, appOptions.Value.AppWebsiteOrigin), ct);
        }
        catch (UnauthorizedAccessException)
        {
            await Send.ForbiddenAsync(ct);
        }
        catch (ArgumentException ex)
        {
            Logger.LogWarning(ex, "Failed to create anonymous share link for event {EventId} by user {UserId}", eventId, userId);
            AddError(ex.Message);
            await Send.ErrorsAsync(400, ct);
        }
    }
}
