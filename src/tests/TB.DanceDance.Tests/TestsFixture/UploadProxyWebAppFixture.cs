using FastEndpoints.Testing;
using Microsoft.AspNetCore.Hosting;

namespace TB.DanceDance.Tests.TestsFixture;

/// <summary>
/// <see cref="WebAppFixture"/> with <c>Upload:Mode = ProxyThroughApi</c>: upload URLs point back at the
/// API. A separate host (with its own containers), as the mode is read from configuration; without
/// <see cref="DisableWafCacheAttribute"/> FastEndpoints would hand out the cached default host.
/// </summary>
[DisableWafCache]
public class UploadProxyWebAppFixture : WebAppFixture
{
    protected override void ConfigureApp(IWebHostBuilder builder)
    {
        base.ConfigureApp(builder);
        builder.UseSetting("Upload:Mode", "ProxyThroughApi");
    }
}
