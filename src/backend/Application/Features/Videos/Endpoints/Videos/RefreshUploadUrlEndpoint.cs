using Application.Extensions;
using Application.Features.Videos.UploadProxy;
using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.Videos;
using Void = FastEndpoints.Void;

namespace Application.Features.Videos.Endpoints.Videos;

/// <summary>
/// Gives the uploader of a video a new upload URL for its source blob (a SAS, or a proxy URL in
/// Upload:Mode = ProxyThroughApi), so an interrupted upload can be resumed. Only the uploader gets one, and only until the video is converted.
/// </summary>
public class RefreshUploadUrlEndpoint : EndpointWithoutRequest<RefreshUploadUrlResponse>
{
    private readonly IVideoService videoService;
    private readonly IUploadUrlProvider uploadUrls;

    public RefreshUploadUrlEndpoint(IVideoService videoService, IUploadUrlProvider uploadUrls)
    {
        this.videoService = videoService;
        this.uploadUrls = uploadUrls;
    }

    public override void Configure()
    {
        Get(ApiRoutes.Video.RefreshUploadUrl);
        Policies(ApiScopes.Read);
    }

    public override async Task<Void> HandleAsync(CancellationToken ct)
    {
        var videoId = Route<Guid>("videoId");
        string user  = User.GetSubject();

        var result = await videoService.GetUploadLinkToResumeAsync(videoId, user, ct);

        switch (result.Status)
        {
            case RefreshUploadUrlStatus.NotFound:
                return await Send.NotFoundAsync(ct);
            case RefreshUploadUrlStatus.Forbidden:
                return await Send.ForbiddenAsync(ct);
            case RefreshUploadUrlStatus.AlreadyConverted:
                AddError("This recording is already uploaded and processed.");
                return await Send.ErrorsAsync(409, ct);
        }

        var upload = result.Upload!;
        return await Send.OkAsync(
            new RefreshUploadUrlResponse()
            {
                Sas = uploadUrls.GetUploadUrl(upload, user, HttpContext.Request),
                VideoId = upload.VideoId,
                ExpireAt = upload.ExpireAt
            }, ct);
    }
}
