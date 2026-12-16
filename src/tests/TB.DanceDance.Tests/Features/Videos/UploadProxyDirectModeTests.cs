using System.Net;
using Application;
using Application.Features.Videos.UploadProxy;
using FastEndpoints.Testing;
using Microsoft.Extensions.DependencyInjection;
using TB.DanceDance.Tests.TestsFixture;

namespace TB.DanceDance.Tests.Features.Videos;

/// <summary>
/// Upload:Mode = Direct (the default host): clients get SAS URLs (covered by
/// <see cref="RefreshUploadUrlEndpointTests"/>), and the upload proxy is closed even to a valid token.
/// </summary>
public class UploadProxyDirectModeTests(WebAppFixture App) : TestBaseWithAssemblyFixture<WebAppFixture>
{
    [Fact]
    public async Task ProxyEndpoint_InDirectMode_IsNotFound()
    {
        var token = App.Services.GetRequiredService<IUploadProxyTokenService>()
            .CreateToken(Guid.NewGuid(), TestDataBuilder.RandomUserId(), DateTimeOffset.UtcNow.AddHours(1));
        var route = ApiRoutes.Video.UploadProxy.Replace("{token}", token);

        var response = await App.CreateClient().PutAsync(route + "?comp=block&blockid=AAAAAA%3D%3D",
            new ByteArrayContent([1, 2, 3]), Cancellation);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("ResourceNotFound", response.Headers.GetValues("x-ms-error-code").Single());
    }
}
