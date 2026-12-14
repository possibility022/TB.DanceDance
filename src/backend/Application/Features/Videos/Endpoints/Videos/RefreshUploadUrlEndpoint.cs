using Application.Extensions;
using FastEndpoints;
using TB.DanceDance.API.Contracts.Features.Videos;
using Void = FastEndpoints.Void;

namespace Application.Features.Videos.Endpoints.Videos;

/// <summary>
/// Gives the uploader of a video a new upload SAS for its source blob, so an interrupted upload can be
/// resumed. Only the uploader gets one, and only until the video is converted.
/// </summary>
public class RefreshUploadUrlEndpoint : EndpointWithoutRequest<RefreshUploadUrlResponse>
{
    private readonly IVideoService videoService;

    public RefreshUploadUrlEndpoint(IVideoService videoService)
    {
        this.videoService = videoService;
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
                Sas = upload.Sas.ToString(), VideoId = upload.VideoId, ExpireAt = upload.ExpireAt
            }, ct);
    }
}
