using Application.Features.Videos.UploadProxy;
using Microsoft.AspNetCore.DataProtection;

namespace TB.DanceDance.Tests.Features.Videos;

public class UploadProxyTokenServiceTests
{
    private readonly EphemeralDataProtectionProvider provider = new();

    [Fact]
    public void CreatedToken_ReadsBackToTheSameVideoAndUser()
    {
        var service = new UploadProxyTokenService(provider);
        var videoId = Guid.NewGuid();

        var token = service.CreateToken(videoId, "user-1", DateTimeOffset.UtcNow.AddHours(1));

        Assert.Equal(new UploadProxyGrant(videoId, "user-1"), service.ReadToken(token));
    }

    [Fact]
    public void Token_IsSafeToPutInAUrlPath()
    {
        var token = new UploadProxyTokenService(provider)
            .CreateToken(Guid.NewGuid(), "user-1", DateTimeOffset.UtcNow.AddHours(1));

        Assert.Matches("^[A-Za-z0-9_-]+$", token);
    }

    [Fact]
    public void ExpiredToken_IsRejected()
    {
        var service = new UploadProxyTokenService(provider);

        var token = service.CreateToken(Guid.NewGuid(), "user-1", DateTimeOffset.UtcNow.AddSeconds(-1));

        Assert.Null(service.ReadToken(token));
    }

    [Fact]
    public void TamperedToken_IsRejected()
    {
        var service = new UploadProxyTokenService(provider);
        var token = service.CreateToken(Guid.NewGuid(), "user-1", DateTimeOffset.UtcNow.AddHours(1));
        var middle = token.Length / 2;
        var tampered = token[..middle] + (token[middle] == 'A' ? 'B' : 'A') + token[(middle + 1)..];

        Assert.Null(service.ReadToken(tampered));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-a-token")]
    [InlineData("%%%")]
    public void Garbage_IsRejected(string token)
    {
        Assert.Null(new UploadProxyTokenService(provider).ReadToken(token));
    }

    [Fact]
    public void DataProtectedForAnotherPurpose_IsRejected()
    {
        var other = provider.CreateProtector("Something.Else").ToTimeLimitedDataProtector()
            .Protect($"{Guid.NewGuid():N}\nuser-1", DateTimeOffset.UtcNow.AddHours(1));

        Assert.Null(new UploadProxyTokenService(provider).ReadToken(other));
    }
}
