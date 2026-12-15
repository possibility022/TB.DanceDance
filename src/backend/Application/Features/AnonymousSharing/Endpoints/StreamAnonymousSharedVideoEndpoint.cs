using Application.Features.Videos;
using FastEndpoints;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Streams one recording through an anonymous share link, with range support for the video
/// element. The token in the path authorizes it, so no user token is needed; the recording must be
/// shared with the link's group/event, otherwise 404.
/// </summary>
public class StreamAnonymousSharedVideoEndpoint : EndpointWithoutRequest
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;
    private readonly IVideoService videoService;

    public StreamAnonymousSharedVideoEndpoint(IAnonymousShareLinkService anonymousShareLinkService, IVideoService videoService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
        this.videoService = videoService;
    }

    public override void Configure()
    {
        Get(ApiRoutes.AnonymousLink.GetVideoStream);
        AllowAnonymous();
        Throttle(AnonymousSharingThrottle.StreamRequests, AnonymousSharingThrottle.WindowSeconds);
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var token = Route<string>("token") ?? string.Empty;
        var videoId = Route<Guid>("videoId");

        var video = await anonymousShareLinkService.GetVideoAsync(token, videoId, ct);
        if (string.IsNullOrEmpty(video?.BlobId))
        {
            await Send.NotFoundAsync(ct);
            return;
        }

        var contentType = await videoService.GetContentType(video.BlobId, ct);
        var stream = await videoService.OpenStream(video.BlobId, ct);
        await Send.StreamAsync(stream, contentType: contentType, enableRangeProcessing: true, cancellation: ct);
    }
}
