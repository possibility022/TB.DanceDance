using Application.Features.Videos;
using Application.Features.Videos.UploadProxy;
using Domain.Models;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using NSubstitute;

namespace TB.DanceDance.Tests.Features.Videos;

public class UploadUrlProviderTests
{
    private static readonly UploadContext Upload = new()
    {
        VideoId = Guid.NewGuid(),
        SourceBlobId = "source-blob",
        Sas = new Uri("https://storage.example.com/videostoconvert/source-blob?sv=2025&sig=abc"),
        ExpireAt = DateTimeOffset.UtcNow.AddDays(7)
    };

    private readonly UploadProxyTokenService tokens = new(new EphemeralDataProtectionProvider());

    private UploadUrlProvider Provider(UploadOptions options)
    {
        var monitor = Substitute.For<IOptionsMonitor<UploadOptions>>();
        monitor.CurrentValue.Returns(options);
        return new UploadUrlProvider(monitor, tokens);
    }

    private static HttpRequest Request(string scheme, string host, string pathBase = "")
    {
        var context = new DefaultHttpContext();
        context.Request.Scheme = scheme;
        context.Request.Host = new HostString(host);
        context.Request.PathBase = pathBase;
        return context.Request;
    }

    [Fact]
    public void DirectMode_GivesTheSas()
    {
        var url = Provider(new UploadOptions()).GetUploadUrl(Upload, "user-1", Request("https", "api.example.com"));

        Assert.Equal(Upload.Sas.ToString(), url);
    }

    [Fact]
    public void ProxyMode_GivesAnApiUrl_OnTheRequestHost_WithATokenForTheVideoAndUser()
    {
        var url = new Uri(Provider(new UploadOptions { Mode = UploadMode.ProxyThroughApi })
            .GetUploadUrl(Upload, "user-1", Request("https", "api.example.com:8443", "/dance")));

        Assert.Equal("https://api.example.com:8443", url.GetLeftPart(UriPartial.Authority));
        Assert.StartsWith("/dance/api/videos/upload/proxy/", url.AbsolutePath);
        Assert.Empty(url.Query);
        var token = url.AbsolutePath["/dance/api/videos/upload/proxy/".Length..];
        Assert.Equal(new UploadProxyGrant(Upload.VideoId, "user-1"), tokens.ReadToken(token));
    }

    [Fact]
    public void ProxyMode_WithPublicBaseUrl_UsesIt()
    {
        var url = Provider(new UploadOptions { Mode = UploadMode.ProxyThroughApi, PublicBaseUrl = "https://public.example.com/" })
            .GetUploadUrl(Upload, "user-1", Request("http", "internal:8080"));

        Assert.StartsWith("https://public.example.com/api/videos/upload/proxy/", url);
    }
}
