using System.Globalization;
using System.Security;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Domain;
using Domain.Exceptions;
using Domain.Models;
using Domain.Services;
using FastEndpoints;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Void = FastEndpoints.Void;

namespace Application.Features.Videos.UploadProxy;

/// <summary>
/// The upload URL handed out in <see cref="UploadMode.ProxyThroughApi"/> mode. It answers the part of
/// the Azure Blob REST API that the clients' blob SDKs use to upload a block blob, and relays each
/// request to the video's source blob, so the web app and the mobile app upload through the API with
/// the code they use for a SAS URL:
/// <list type="bullet">
/// <item><c>PUT ?comp=block&amp;blockid=…</c> (Put Block)</item>
/// <item><c>PUT ?comp=blocklist</c> (Put Block List: commits the upload)</item>
/// <item><c>PUT</c> with <c>x-ms-blob-type: BlockBlob</c> (Put Blob: a whole small file)</item>
/// <item><c>GET ?comp=blocklist</c> (Get Block List: the mobile app resumes from it)</item>
/// <item><c>HEAD</c> (Get Blob Properties)</item>
/// </list>
/// Bodies are streamed: Put Blob goes to storage in 4 MB blocks; a Put Block body is buffered to a
/// temporary file beyond 1 MB (the storage SDK needs to know its length and be able to resend it).
/// The token in the URL stands in for the SAS signature (<see cref="IUploadProxyTokenService"/>): the
/// access checks were made when it was issued. Each request still checks that the video exists, was
/// uploaded by the user the token names, and, for writes, is not converted yet.
/// Once the block list is committed, the source blob exists and the converter picks the video up, as
/// after a direct upload.
/// </summary>
public class UploadProxyEndpoint : EndpointWithoutRequest
{
    private const int BlockMemoryBufferBytes = 1024 * 1024;
    private const long MaxBlockListBodyBytes = 16 * 1024 * 1024;
    private const string StorageApiVersion = "2025-11-05";

    private readonly IUploadProxyTokenService tokens;
    private readonly IApplicationContext dbContext;
    private readonly IBlobDataService sourceBlobs;
    private readonly IOptionsMonitor<UploadOptions> options;
    private readonly ILogger<UploadProxyEndpoint> logger;

    public UploadProxyEndpoint(
        IUploadProxyTokenService tokens,
        IApplicationContext dbContext,
        IBlobDataServiceFactory blobServiceFactory,
        IOptionsMonitor<UploadOptions> options,
        ILogger<UploadProxyEndpoint> logger)
    {
        this.tokens = tokens;
        this.dbContext = dbContext;
        sourceBlobs = blobServiceFactory.GetBlobDataService(BlobContainer.VideosToConvert);
        this.options = options;
        this.logger = logger;
    }

    public override void Configure()
    {
        Verbs(Http.PUT, Http.GET, Http.HEAD);
        Routes(ApiRoutes.Video.UploadProxy);
        // The blob SDK sends no bearer token; the token in the URL authorizes the request.
        AllowAnonymous();
        Description(b => b.ExcludeFromDescription());
    }

    public override async Task<Void> HandleAsync(CancellationToken ct)
    {
        AddCommonHeaders();

        var settings = options.CurrentValue;
        if (settings.Mode != UploadMode.ProxyThroughApi)
            return await SendErrorAsync(404, "ResourceNotFound", "Uploads through the API are turned off.", ct);

        var grant = tokens.ReadToken(Route<string>("token") ?? string.Empty);
        if (grant is null)
            return await SendErrorAsync(403, "AuthenticationFailed", "The upload URL is invalid or has expired.", ct);

        var video = await dbContext.Videos
            .AsNoTracking()
            .Where(v => v.Id == grant.VideoId)
            .Select(v => new { v.SourceBlobId, v.UploadedByUserId, v.Converted })
            .FirstOrDefaultAsync(ct);

        if (video is null)
            return await SendErrorAsync(404, "ResourceNotFound", "The recording no longer exists.", ct);

        if (video.UploadedByUserId != grant.UserId)
        {
            logger.LogWarning("Upload proxy token of user {UserId} used for video {VideoId} uploaded by someone else.",
                grant.UserId, grant.VideoId);
            return await SendErrorAsync(403, "AuthorizationPermissionMismatch", "This upload URL is not for this recording.", ct);
        }

        var method = HttpContext.Request.Method;
        var comp = Query<string>("comp", isRequired: false)?.ToLowerInvariant();
        var isWrite = HttpMethods.IsPut(method);

        if (isWrite && video.Converted)
            return await SendErrorAsync(409, "VideoAlreadyConverted", "This recording is already uploaded and processed.", ct);

        if (isWrite && HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } sizeLimit)
            sizeLimit.MaxRequestBodySize = comp == "blocklist" ? MaxBlockListBodyBytes : settings.MaxProxyRequestBodyBytes;

        try
        {
            return (method, comp) switch
            {
                ("PUT", "block") => await PutBlockAsync(video.SourceBlobId, settings.MaxProxyRequestBodyBytes, ct),
                ("PUT", "blocklist") => await PutBlockListAsync(video.SourceBlobId, grant.VideoId, ct),
                ("PUT", null) => await PutBlobAsync(video.SourceBlobId, grant.VideoId, ct),
                ("GET", "blocklist") => await GetBlockListAsync(video.SourceBlobId, ct),
                ("HEAD", null) => await GetPropertiesAsync(video.SourceBlobId, ct),
                _ => await SendErrorAsync(400, "UnsupportedHttpVerb", "This operation is not supported on an upload URL.", ct)
            };
        }
        catch (BlobStorageException ex)
        {
            // Client mistakes (unknown block, bad block id, ...) go back as storage reported them;
            // anything else is the API's problem with storage, not the client's.
            if (ex.Status is >= 400 and < 500 && ex.Status != 401 && ex.Status != 403)
                return await SendErrorAsync(ex.Status, ex.ErrorCode ?? "InvalidInput", ex.Message, ct);

            logger.LogError(ex, "Blob storage refused a proxied upload request for blob {BlobId}.", video.SourceBlobId);
            return await SendErrorAsync(502, "UpstreamStorageError", "Blob storage could not handle the request.", ct);
        }
    }

    private async Task<Void> PutBlockAsync(string blobId, long maxBlockBytes, CancellationToken ct)
    {
        var blockId = Query<string>("blockid", isRequired: false);
        if (string.IsNullOrEmpty(blockId))
            return await SendErrorAsync(400, "MissingRequiredQueryParameter", "The blockid query parameter is required.", ct);

        var request = HttpContext.Request;
        // Memory up to 1 MB, a temporary file beyond: never the whole block in memory.
        request.EnableBuffering(bufferThreshold: BlockMemoryBufferBytes, bufferLimit: maxBlockBytes);
        await request.Body.CopyToAsync(Stream.Null, ct);
        request.Body.Position = 0;

        await sourceBlobs.StageBlockAsync(blobId, blockId, request.Body, ct);

        HttpContext.Response.Headers["x-ms-request-server-encrypted"] = "true";
        return await Send.StatusCodeAsync(StatusCodes.Status201Created, ct);
    }

    private async Task<Void> PutBlockListAsync(string blobId, Guid videoId, CancellationToken ct)
    {
        IReadOnlyList<string>? blockIds;
        try
        {
            blockIds = await ReadBlockListAsync(HttpContext.Request.Body, ct);
        }
        catch (XmlException)
        {
            blockIds = null;
        }

        if (blockIds is null)
            return await SendErrorAsync(400, "InvalidXmlDocument", "The block list is not valid.", ct);

        var result = await sourceBlobs.CommitBlockListAsync(blobId, blockIds, BlobContentType(), ct);
        logger.LogInformation("Upload of video {VideoId} committed through the API ({Blocks} blocks).", videoId, blockIds.Count);

        AddWriteHeaders(result);
        return await Send.StatusCodeAsync(StatusCodes.Status201Created, ct);
    }

    private async Task<Void> PutBlobAsync(string blobId, Guid videoId, CancellationToken ct)
    {
        var blobType = HttpContext.Request.Headers["x-ms-blob-type"].ToString();
        if (!string.Equals(blobType, "BlockBlob", StringComparison.OrdinalIgnoreCase))
            return await SendErrorAsync(400, "InvalidHeaderValue", "Only block blobs can be uploaded (x-ms-blob-type: BlockBlob).", ct);

        var contentType = BlobContentType() ?? NullIfEmpty(HttpContext.Request.ContentType);
        var result = await sourceBlobs.UploadAsync(blobId, HttpContext.Request.Body, contentType, ct);
        logger.LogInformation("Upload of video {VideoId} written through the API in one request.", videoId);

        AddWriteHeaders(result);
        return await Send.StatusCodeAsync(StatusCodes.Status201Created, ct);
    }

    private async Task<Void> GetBlockListAsync(string blobId, CancellationToken ct)
    {
        var filter = Query<string>("blocklisttype", isRequired: false)?.ToLowerInvariant() switch
        {
            null or "" or "committed" => BlockListFilter.Committed,
            "uncommitted" => BlockListFilter.Uncommitted,
            "all" => BlockListFilter.All,
            _ => (BlockListFilter?)null
        };
        if (filter is null)
            return await SendErrorAsync(400, "InvalidQueryParameterValue", "blocklisttype must be committed, uncommitted or all.", ct);

        var list = await sourceBlobs.GetBlockListAsync(blobId, filter.Value, ct);

        var headers = HttpContext.Response.Headers;
        if (list.ETag is not null)
            headers.ETag = list.ETag;
        if (list.LastModified is { } lastModified)
            headers.LastModified = lastModified.ToString("R", CultureInfo.InvariantCulture);
        if (list.ContentLength is { } length)
            headers["x-ms-blob-content-length"] = length.ToString(CultureInfo.InvariantCulture);

        return await Send.StringAsync(WriteBlockList(list, filter.Value), StatusCodes.Status200OK, "application/xml", ct);
    }

    private async Task<Void> GetPropertiesAsync(string blobId, CancellationToken ct)
    {
        StoredBlobProperties properties;
        try
        {
            properties = await sourceBlobs.GetPropertiesAsync(blobId, ct);
        }
        catch (BlobStorageException ex) when (ex.Status == 404)
        {
            return await SendErrorAsync(404, ex.ErrorCode ?? "BlobNotFound", ex.Message, ct);
        }

        return await Send.HeadersAsync(headers =>
        {
            headers.ContentLength = properties.ContentLength;
            headers.ContentType = properties.ContentType ?? "application/octet-stream";
            if (properties.ETag is not null)
                headers.ETag = properties.ETag;
            headers.LastModified = properties.LastModified.ToString("R", CultureInfo.InvariantCulture);
            headers["x-ms-blob-type"] = "BlockBlob";
            headers.AcceptRanges = "bytes";
        }, StatusCodes.Status200OK, ct);
    }

    /// <summary>
    /// Reads a Put Block List body: <c>&lt;BlockList&gt;</c> with <c>Latest</c>, <c>Committed</c> or
    /// <c>Uncommitted</c> entries, in order. Null when it is not one.
    /// </summary>
    private static async Task<IReadOnlyList<string>?> ReadBlockListAsync(Stream body, CancellationToken ct)
    {
        var settings = new XmlReaderSettings
        {
            Async = true,
            DtdProcessing = DtdProcessing.Prohibit,
            XmlResolver = null,
            IgnoreComments = true,
            IgnoreWhitespace = true
        };
        using var reader = XmlReader.Create(body, settings);
        var document = await XDocument.LoadAsync(reader, LoadOptions.None, ct);

        if (document.Root is not { Name.LocalName: "BlockList" } root)
            return null;

        var ids = new List<string>();
        foreach (var element in root.Elements())
        {
            if (element.Name.LocalName is not ("Latest" or "Committed" or "Uncommitted") || element.HasElements)
                return null;
            if (string.IsNullOrWhiteSpace(element.Value))
                return null;
            ids.Add(element.Value.Trim());
        }

        return ids;
    }

    private static string WriteBlockList(StoredBlockList list, BlockListFilter filter)
    {
        static XElement Blocks(string name, IEnumerable<StoredBlock> blocks) =>
            new(name, blocks.Select(b => new XElement("Block",
                new XElement("Name", b.Name),
                new XElement("Size", b.Size.ToString(CultureInfo.InvariantCulture)))));

        var root = new XElement("BlockList");
        if (filter is BlockListFilter.Committed or BlockListFilter.All)
            root.Add(Blocks("CommittedBlocks", list.Committed));
        if (filter is BlockListFilter.Uncommitted or BlockListFilter.All)
            root.Add(Blocks("UncommittedBlocks", list.Uncommitted));

        return new XDeclaration("1.0", "utf-8", null) + root.ToString(SaveOptions.DisableFormatting);
    }

    private string? BlobContentType() => NullIfEmpty(HttpContext.Request.Headers["x-ms-blob-content-type"].ToString());

    private static string? NullIfEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    private void AddCommonHeaders()
    {
        var request = HttpContext.Request;
        var headers = HttpContext.Response.Headers;
        headers["x-ms-request-id"] = Guid.NewGuid().ToString();
        var version = request.Headers["x-ms-version"].ToString();
        headers["x-ms-version"] = string.IsNullOrEmpty(version) ? StorageApiVersion : version;
        var clientRequestId = request.Headers["x-ms-client-request-id"].ToString();
        if (!string.IsNullOrEmpty(clientRequestId))
            headers["x-ms-client-request-id"] = clientRequestId;
    }

    private void AddWriteHeaders(BlobWriteResult result)
    {
        var headers = HttpContext.Response.Headers;
        if (result.ETag is not null)
            headers.ETag = result.ETag;
        if (result.LastModified is { } lastModified)
            headers.LastModified = lastModified.ToString("R", CultureInfo.InvariantCulture);
        headers["x-ms-request-server-encrypted"] = "true";
    }

    /// <summary>An error the way blob storage reports one, so the clients' SDKs surface it as usual.</summary>
    private Task<Void> SendErrorAsync(int status, string code, string message, CancellationToken ct)
    {
        HttpContext.Response.Headers["x-ms-error-code"] = code;

        if (HttpMethods.IsHead(HttpContext.Request.Method))
            return Send.StatusCodeAsync(status, ct);

        var body = new StringBuilder()
            .Append("<?xml version=\"1.0\" encoding=\"utf-8\"?><Error><Code>")
            .Append(SecurityElement.Escape(code))
            .Append("</Code><Message>")
            .Append(SecurityElement.Escape(message))
            .Append("</Message></Error>")
            .ToString();
        return Send.StringAsync(body, status, "application/xml", ct);
    }
}
