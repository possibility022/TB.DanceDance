using Domain.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;

namespace Application.Features.Videos.UploadProxy;

/// <summary>
/// Picks the upload URL a client gets for a video's source blob, by <see cref="UploadOptions.Mode"/>:
/// the blob storage SAS URL (<see cref="UploadMode.Direct"/>), or an API URL that relays the upload to
/// blob storage (<see cref="UploadMode.ProxyThroughApi"/>). Both go in the response's <c>Sas</c> field
/// and work with the same client code, so clients need not know the mode.
/// </summary>
public interface IUploadUrlProvider
{
    string GetUploadUrl(UploadContext upload, string userId, HttpRequest request);
}

public class UploadUrlProvider : IUploadUrlProvider
{
    private readonly IOptionsMonitor<UploadOptions> options;
    private readonly IUploadProxyTokenService tokens;

    public UploadUrlProvider(IOptionsMonitor<UploadOptions> options, IUploadProxyTokenService tokens)
    {
        this.options = options;
        this.tokens = tokens;
    }

    public string GetUploadUrl(UploadContext upload, string userId, HttpRequest request)
    {
        var settings = options.CurrentValue;
        if (settings.Mode != UploadMode.ProxyThroughApi)
            return upload.Sas.ToString();

        var baseUrl = string.IsNullOrWhiteSpace(settings.PublicBaseUrl)
            ? $"{request.Scheme}://{request.Host}{request.PathBase}"
            : settings.PublicBaseUrl;

        var token = tokens.CreateToken(upload.VideoId, userId, upload.ExpireAt);
        var path = ApiRoutes.Video.UploadProxy.Replace("{token}", token);
        return $"{baseUrl.TrimEnd('/')}/{path}";
    }
}
