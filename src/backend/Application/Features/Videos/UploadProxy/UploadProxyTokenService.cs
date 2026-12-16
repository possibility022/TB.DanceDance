using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Application.Features.Videos.UploadProxy;

/// <summary>Who may write the original upload of which video, read back from a proxy upload token.</summary>
public record UploadProxyGrant(Guid VideoId, string UserId);

/// <summary>
/// Issues and reads the tokens in proxy upload URLs (<see cref="UploadMode.ProxyThroughApi"/>).
/// A token plays the part of a SAS: the clients' blob SDK sends no bearer token, so the URL itself
/// has to prove the right to upload. It is signed and encrypted by ASP.NET Core Data Protection and
/// expires when the SAS it stands in for would. The access checks are made when the URL is issued.
/// </summary>
public interface IUploadProxyTokenService
{
    string CreateToken(Guid videoId, string userId, DateTimeOffset expiresAt);

    /// <summary>Null when the token is malformed, tampered with or expired.</summary>
    UploadProxyGrant? ReadToken(string token);
}

/// <remarks>
/// Tokens are only readable by API instances that share the Data Protection key ring, and stop
/// working when the key ring is lost (e.g. a container without a persisted key directory is
/// recreated). Clients then ask for a new upload URL, as after a SAS expires.
/// </remarks>
public class UploadProxyTokenService : IUploadProxyTokenService
{
    private const string Purpose = "TB.DanceDance.UploadProxy.v1";
    private const char Separator = '\n';

    private readonly ITimeLimitedDataProtector protector;

    public UploadProxyTokenService(IDataProtectionProvider dataProtectionProvider)
    {
        protector = dataProtectionProvider.CreateProtector(Purpose).ToTimeLimitedDataProtector();
    }

    public string CreateToken(Guid videoId, string userId, DateTimeOffset expiresAt)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(userId);
        return protector.Protect($"{videoId:N}{Separator}{userId}", expiresAt);
    }

    public UploadProxyGrant? ReadToken(string token)
    {
        if (string.IsNullOrWhiteSpace(token))
            return null;

        string payload;
        try
        {
            payload = protector.Unprotect(token, out _);
        }
        catch (CryptographicException)
        {
            return null;
        }
        catch (FormatException)
        {
            return null;
        }

        var parts = payload.Split(Separator, 2);
        if (parts.Length != 2 || !Guid.TryParseExact(parts[0], "N", out var videoId) || parts[1].Length == 0)
            return null;

        return new UploadProxyGrant(videoId, parts[1]);
    }
}
