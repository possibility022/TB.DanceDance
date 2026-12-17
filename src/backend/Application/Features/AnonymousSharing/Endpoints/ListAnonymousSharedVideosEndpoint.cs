using Application.Features.Videos;
using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.AnonymousSharing;
using TB.DanceDance.API.Contracts.Models;

namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// One page of the playable recordings of the group/event behind an anonymous share link, newest
/// first. Anonymous access allowed; 404 when the link isn't valid.
/// </summary>
public class ListAnonymousSharedVideosEndpoint : Endpoint<ListAnonymousSharedVideosRequest, PagedResponse<AnonymousSharedVideo>>
{
    private readonly IAnonymousShareLinkService anonymousShareLinkService;
    private readonly IThumbnailUrlService thumbnailUrlService;

    public ListAnonymousSharedVideosEndpoint(IAnonymousShareLinkService anonymousShareLinkService, IThumbnailUrlService thumbnailUrlService)
    {
        this.anonymousShareLinkService = anonymousShareLinkService;
        this.thumbnailUrlService = thumbnailUrlService;
    }

    public override void Configure()
    {
        Get(ApiRoutes.AnonymousLink.Videos);
        AllowAnonymous();
        Throttle(AnonymousSharingThrottle.VideoListRequests, AnonymousSharingThrottle.WindowSeconds);
    }

    public override async Task HandleAsync(ListAnonymousSharedVideosRequest req, CancellationToken ct)
    {
        var token = Route<string>("token") ?? string.Empty;
        var pageNumber = req.NormalizedPage;
        var pageSize = req.NormalizedPageSize;

        var page = await anonymousShareLinkService.ListVideosAsync(token, pageNumber, pageSize, ct);
        if (page is not { } result)
        {
            await Send.NotFoundAsync(ct);
            return;
        }

        await Send.OkAsync(new PagedResponse<AnonymousSharedVideo>
        {
            Items = result.Items
                .Select(v => new AnonymousSharedVideo
                {
                    VideoId = v.Id,
                    Name = v.Name,
                    RecordedDateTime = v.RecordedDateTime,
                    Duration = v.Duration,
                    ThumbnailUrl = thumbnailUrlService.GetThumbnailUrl(v.ThumbnailBlobId),
                })
                .ToArray(),
            TotalCount = result.TotalCount,
            PageNumber = pageNumber,
            PageSize = pageSize,
        }, ct);
    }
}
