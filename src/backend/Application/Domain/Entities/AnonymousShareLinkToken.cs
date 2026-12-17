using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;

namespace Domain.Entities;

/// <summary>
/// Creates and hashes the secret tokens of <see cref="AnonymousShareLink"/>s. A token is 32 bytes
/// from a cryptographic random number generator (256 bits, so it can't be guessed or enumerated),
/// encoded as URL-safe Base64 without padding (43 characters).
/// </summary>
public static class AnonymousShareLinkToken
{
    private const int TokenBytes = 32;

    /// <summary>Length of an encoded token.</summary>
    public const int Length = 43;

    /// <summary>Generates a new random token.</summary>
    public static string Generate() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(TokenBytes));

    /// <summary>
    /// The value stored in <see cref="AnonymousShareLink.TokenHash"/>: lower-case hex SHA-256 of the token.
    /// A plain hash is enough here: the token carries 256 bits of entropy, so it can't be brute-forced
    /// from the hash.
    /// </summary>
    public static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    /// <summary>
    /// Cheap shape check so obviously malformed values are rejected without a database lookup.
    /// </summary>
    public static bool IsWellFormed(string? token)
    {
        if (token is null || token.Length != Length)
            return false;

        foreach (var c in token)
        {
            var valid = c is (>= 'A' and <= 'Z') or (>= 'a' and <= 'z') or (>= '0' and <= '9') or '-' or '_';
            if (!valid)
                return false;
        }

        return true;
    }
}
