namespace Application.Features.Videos;

/// <summary>
/// How clients send the original video file to blob storage.
/// </summary>
public enum UploadMode
{
    /// <summary>
    /// The client uploads straight to blob storage with a SAS URL issued by the API (the default).
    /// </summary>
    Direct,

    /// <summary>
    /// For environments where clients cannot reach blob storage but the API can: the upload URL the
    /// API issues points back at the API, which streams what it receives into blob storage. The URL
    /// speaks the same subset of the Blob REST API the clients' Azure SDK uses, so clients need no
    /// changes.
    /// </summary>
    ProxyThroughApi
}

/// <summary>
/// The <c>Upload</c> configuration section (e.g. <c>Upload__Mode=ProxyThroughApi</c> as an
/// environment variable).
/// </summary>
public class UploadOptions
{
    public const string Position = "Upload";

    /// <summary>Azure's own limit for a single Put Block request (4000 MiB).</summary>
    public const long DefaultMaxProxyRequestBodyBytes = 4000L * 1024 * 1024;

    public UploadMode Mode { get; set; } = UploadMode.Direct;

    /// <summary>
    /// Public base address of the API (e.g. <c>https://api.example.com</c>) used to build proxy upload
    /// URLs. Leave empty to use the scheme and host of the request that asked for the URL; set it when
    /// the API sits behind a reverse proxy that changes them.
    /// </summary>
    public string? PublicBaseUrl { get; set; }

    /// <summary>
    /// Largest request body one proxy upload request may carry. Clients send files in blocks of a few
    /// MB, so this only stops abuse; it replaces Kestrel's 30 MB default for the proxy endpoint.
    /// </summary>
    public long MaxProxyRequestBodyBytes { get; set; } = DefaultMaxProxyRequestBodyBytes;
}
